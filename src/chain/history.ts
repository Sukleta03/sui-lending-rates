import { graphqlQuery, paginate, type GraphqlQuery } from './graphql.ts';
import { asArray, asObject, asSafeInt, asString } from './json.ts';

/** Where an epoch ended: its last checkpoint and that checkpoint's time. */
export interface EpochEnd {
  epoch: number;
  checkpoint: number;
  atMs: number;
}

/** An object the service has no state for at a checkpoint: it did not exist then (or was wrapped or deleted). */
export class AbsentObjectError extends Error {}

/** Reads of past chain state. An interface so tests can stand in for the service. */
export interface ChainHistory {
  /** The last checkpoint of each given epoch, in order. Fails for an epoch that has not ended. */
  epochEnds(epochs: number[]): Promise<EpochEnd[]>;
  /**
   * JSON content of each object as of the end of the given checkpoint, in order. An object that
   * did not exist then comes back as an `Error` in its place.
   */
  objectsAt(keys: Array<{ objectId: string; checkpoint: number }>): Promise<Array<unknown | Error>>;
}

/** An object found by its type, with its current JSON content. */
export interface TypedObject {
  address: string;
  /** Full Move type, type arguments included. */
  type: string;
  json: unknown;
}

/**
 * Finds every live object of a Move type. Programs a protocol adds later are found this way, so
 * no list of their ids has to be kept.
 */
export interface TypeIndex {
  /** `type` may leave out type arguments to match every instance of a generic struct. */
  objectsOfType(type: string): Promise<TypedObject[]>;
}

/** An event a transaction left behind. */
export interface ChainEvent {
  atMs: number;
  json: unknown;
}

/** Finds every event of a Move type, oldest first. */
export interface EventIndex {
  eventsOfType(type: string): Promise<ChainEvent[]>;
}

function epochEndOf(epoch: number, node: unknown): EpochEnd {
  const path = `epoch ${epoch}`;
  if (node == null) throw new Error(`${path}: the service does not know it`);
  const info = asObject(node, path);
  // An epoch without an end is still running; its last checkpoint is not final.
  if (info.endTimestamp == null) throw new Error(`${path} has not ended`);
  const [last] = asArray(asObject(info.checkpoints, `${path}.checkpoints`).nodes, `${path}.checkpoints.nodes`);
  if (last === undefined) throw new Error(`${path}: no checkpoints`);
  const checkpoint = asObject(last, `${path} last checkpoint`);
  const atMs = Date.parse(asString(checkpoint.timestamp, `${path} last checkpoint.timestamp`));
  if (!Number.isFinite(atMs)) throw new Error(`${path}: unreadable checkpoint time`);
  return { epoch, checkpoint: asSafeInt(checkpoint.sequenceNumber, `${path} last checkpoint.sequenceNumber`), atMs };
}

/**
 * Each epoch looked up costs the service a store query; it takes at most 21 in one request
 * ("Exceeded the maximum number (21) of queries that require dedicated access", 2026-12-09).
 */
const MAX_EPOCHS_PER_REQUEST = 10;
/** Keys per multi-get: the service refuses a query over 5,000 bytes, about 40 object keys. */
const MAX_KEYS_PER_REQUEST = 30;

/** `ChainHistory`, `TypeIndex` and `EventIndex` over Mysten's GraphQL service. */
export class GraphqlHistory implements ChainHistory, TypeIndex, EventIndex {
  readonly #query: GraphqlQuery;

  constructor(...service: Parameters<typeof graphqlQuery>) {
    this.#query = graphqlQuery(...service);
  }

  async epochEnds(epochs: number[]): Promise<EpochEnd[]> {
    const ends: EpochEnd[] = [];
    for (let start = 0; start < epochs.length; start += MAX_EPOCHS_PER_REQUEST) {
      for (const end of await this.#epochEnds(epochs.slice(start, start + MAX_EPOCHS_PER_REQUEST))) {
        if (end instanceof Error) throw end;
        ends.push(end);
      }
    }
    return ends;
  }

  /**
   * Like `epochEnds`, with an `Error` in place of each epoch that has no end to read (not ended,
   * not yet known to the service, unreadable), so one such epoch does not cost the rest. A failed
   * request still throws.
   */
  async epochEndsEach(epochs: number[]): Promise<Array<EpochEnd | Error>> {
    const ends: Array<EpochEnd | Error> = [];
    for (let start = 0; start < epochs.length; start += MAX_EPOCHS_PER_REQUEST) {
      ends.push(...(await this.#epochEnds(epochs.slice(start, start + MAX_EPOCHS_PER_REQUEST))));
    }
    return ends;
  }

  async #epochEnds(epochs: number[]): Promise<Array<EpochEnd | Error>> {
    const fields = epochs.map(
      (epoch, i) => `e${i}: epoch(epochId: ${epoch}) { endTimestamp checkpoints(last: 1) { nodes { sequenceNumber timestamp } } }`,
    );
    const data = await this.#query(`{ ${fields.join(' ')} }`);
    return epochs.map((epoch, i) => {
      try {
        return epochEndOf(epoch, data[`e${i}`]);
      } catch (error) {
        return error instanceof Error ? error : new Error(String(error));
      }
    });
  }

  async objectsAt(keys: Array<{ objectId: string; checkpoint: number }>): Promise<Array<unknown | Error>> {
    return (await this.typedObjectsAt(keys)).map((object) => (object instanceof Error ? object : object.json));
  }

  /** Like `objectsAt`, with each object's Move type. */
  async typedObjectsAt(
    keys: Array<{ objectId: string; checkpoint: number }>,
  ): Promise<Array<{ json: unknown; type: string } | Error>> {
    const results: Array<{ json: unknown; type: string } | Error> = [];
    for (let start = 0; start < keys.length; start += MAX_KEYS_PER_REQUEST) {
      const chunk = keys.slice(start, start + MAX_KEYS_PER_REQUEST);
      const data = await this.#query(
        'query($keys: [ObjectKey!]!) { multiGetObjects(keys: $keys) { address asMoveObject { contents { json type { repr } } } } }',
        { keys: chunk.map(({ objectId, checkpoint }) => ({ address: objectId, atCheckpoint: checkpoint })) },
      );
      const objects = asArray(data.multiGetObjects, 'multiGetObjects');
      // Answers are matched to keys by position: a shorter or longer list would pair the wrong ones.
      if (objects.length !== chunk.length) throw new Error(`multiGetObjects: ${objects.length} answers for ${chunk.length} keys`);
      chunk.forEach(({ objectId, checkpoint }, i) => {
        const contents = (
          objects[i] as { asMoveObject?: { contents?: { json?: unknown; type?: { repr?: unknown } } } } | null | undefined
        )?.asMoveObject?.contents;
        const type = contents?.type?.repr;
        results.push(
          contents?.json == null
            ? new AbsentObjectError(`object ${objectId} at checkpoint ${checkpoint}: the service returned no JSON content`)
            : { json: contents.json, type: typeof type === 'string' ? type : '' },
        );
      });
    }
    return results;
  }

  async objectsOfType(type: string): Promise<TypedObject[]> {
    return paginate(this.#query, {
      text: 'query($type: String!, $after: String) { objects(filter: { type: $type }, first: 50, after: $after) { pageInfo { hasNextPage endCursor } nodes { address asMoveObject { contents { json type { repr } } } } } }',
      variables: { type },
      name: 'objects',
      list: (data) => asObject(data.objects, 'objects'),
      entry: (node, i) => {
        const path = `objects of ${type}[${i}]`;
        const object = asObject(node, path);
        const contents = asObject(asObject(object.asMoveObject, `${path}.asMoveObject`).contents, `${path}.contents`);
        return {
          address: asString(object.address, `${path}.address`),
          type: asString(asObject(contents.type, `${path}.type`).repr, `${path}.type.repr`),
          json: contents.json,
        };
      },
      what: `objects of ${type}`,
    });
  }

  async eventsOfType(type: string): Promise<ChainEvent[]> {
    return paginate(this.#query, {
      text: 'query($type: String!, $after: String) { events(filter: { type: $type }, first: 50, after: $after) { pageInfo { hasNextPage endCursor } nodes { timestamp contents { json } } } }',
      variables: { type },
      name: 'events',
      list: (data) => asObject(data.events, 'events'),
      entry: (node, i) => {
        const path = `events of ${type}[${i}]`;
        const event = asObject(node, path);
        const atMs = Date.parse(asString(event.timestamp, `${path}.timestamp`));
        if (!Number.isFinite(atMs)) throw new Error(`${path}: unreadable time`);
        return { atMs, json: asObject(event.contents, `${path}.contents`).json };
      },
      what: `events of ${type}`,
    });
  }
}

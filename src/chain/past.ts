import type { SuiGrpcClient } from './client.ts';

/** Objects as they were at the end of a checkpoint: JSON and Move type, or an `Error` in place. */
export interface PastObjects {
  typedObjectsAt(keys: Array<{ objectId: string; checkpoint: number }>): Promise<Array<{ json: unknown; type: string } | Error>>;
}

/** Listings of dynamic fields, kept across days: an entry's object id never changes. */
export type FieldListings = Map<string, Promise<unknown>>;

/**
 * A view of `live` that reads objects as they were at the end of `checkpoint`, so the protocol
 * readers can be run on a past day unchanged. Dynamic fields are listed as they are now: an
 * entry's object id is derived from its table and key and never changes, so reading today's
 * entries at a past checkpoint gives their past state; an entry added since comes back as an
 * error. Listings are kept in `listings` and shared by every day read with it.
 */
export function pastClient(live: SuiGrpcClient, past: PastObjects, checkpoint: number, listings: FieldListings): SuiGrpcClient {
  const read = async (objectIds: string[]) =>
    (await past.typedObjectsAt(objectIds.map((objectId) => ({ objectId, checkpoint })))).map((object, i) =>
      object instanceof Error ? object : { objectId: objectIds[i]!, json: object.json, type: object.type },
    );
  return new Proxy(live, {
    get(target, property) {
      if (property === 'getObjects') {
        return async (options: { objectIds: string[] }) => ({ objects: await read(options.objectIds) });
      }
      if (property === 'getObject') {
        return async (options: { objectId: string }) => {
          const [object] = await read([options.objectId]);
          if (object === undefined || object instanceof Error) throw object ?? new Error(`object ${options.objectId}: not read`);
          return { object };
        };
      }
      if (property === 'listDynamicFields') {
        return (options: unknown) => {
          const key = JSON.stringify(options);
          let listing = listings.get(key);
          if (listing === undefined) {
            listing = (target.listDynamicFields as (o: unknown) => Promise<unknown>)(options);
            // A failed listing is not kept: the next day tries again.
            listing.catch(() => listings.delete(key));
            listings.set(key, listing);
          }
          return listing;
        };
      }
      const value: unknown = Reflect.get(target, property, target);
      return typeof value === 'function' ? value.bind(target) : value;
    },
  });
}

import type { SuiGrpcClient } from './client.ts';
import { describeError } from './errors.ts';

const BATCH = 50;

/** A field attached to an object: the Move type of its key and the field's JSON. */
export interface AttachedField {
  keyType: string;
  json: unknown;
}

export interface FieldRef {
  fieldId: string;
  /** Move type of the field's key. */
  keyType: string;
}

/** Every dynamic field of an object: entries of a table or bag, or fields attached to it. */
export async function listFields(client: SuiGrpcClient, parentId: string): Promise<FieldRef[]> {
  const fields: FieldRef[] = [];
  let cursor: string | null = null;
  do {
    const page = await fieldPage(client, parentId, cursor);
    for (const field of page.dynamicFields) fields.push({ fieldId: field.fieldId, keyType: field.name.type });
    cursor = page.hasNextPage ? page.cursor : null;
  } while (cursor !== null);
  return fields;
}

/** Object ids of every entry of a table or bag. */
export async function listFieldIds(client: SuiGrpcClient, parentId: string): Promise<string[]> {
  return (await listFields(client, parentId)).map((field) => field.fieldId);
}

function fieldPage(client: SuiGrpcClient, parentId: string, cursor: string | null) {
  return client.listDynamicFields({ parentId, cursor });
}

/**
 * JSON content of the given objects, in order. An object that could not be read, or has no
 * JSON content, comes back as an `Error` in its place.
 */
export async function readJsonObjects(client: SuiGrpcClient, objectIds: string[]): Promise<Array<unknown | Error>> {
  const contents: Array<unknown | Error> = [];
  for (let start = 0; start < objectIds.length; start += BATCH) {
    const batch = objectIds.slice(start, start + BATCH);
    const { objects } = await client.getObjects({ objectIds: batch, include: { json: true } });
    batch.forEach((objectId, i) => {
      const object = objects[i];
      if (object === undefined) contents.push(new Error(`object ${objectId}: the node returned nothing`));
      else if (object instanceof Error) contents.push(object);
      else if (object.json == null) contents.push(new Error(`object ${objectId}: the node returned no JSON content`));
      else contents.push(object.json);
    });
  }
  return contents;
}

/** JSON of every entry of a table. */
export async function readTable(client: SuiGrpcClient, tableId: string): Promise<Array<unknown | Error>> {
  return readJsonObjects(client, await listFieldIds(client, tableId));
}

/** Every field attached to each object, with the type of its key; the values read in one go. */
export async function readAttached(client: SuiGrpcClient, objectIds: string[]): Promise<AttachedField[][]> {
  const lists = await Promise.all(objectIds.map((objectId) => listFields(client, objectId)));
  const jsons = await readJsonObjects(client, lists.flat().map((entry) => entry.fieldId));
  let next = 0;
  return lists.map((fields) =>
    fields.map((entry) => {
      const json = jsons[next++];
      if (json instanceof Error) throw json;
      return { keyType: entry.keyType, json };
    }),
  );
}

/** Each entry parsed; one that cannot be read or parsed is reported as `what: reason` and left out. */
export function parseEach<T>(fields: Array<unknown | Error>, parse: (json: unknown) => T, what: string, problems: string[]): T[] {
  const parsed: T[] = [];
  for (const field of fields) {
    try {
      if (field instanceof Error) throw field;
      parsed.push(parse(field));
    } catch (error) {
      problems.push(`${what}: ${describeError(error)}`);
    }
  }
  return parsed;
}

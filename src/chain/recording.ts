import type { SuiGrpcClient } from './client.ts';

/**
 * A view of `client` that also keeps the JSON of every object read through it, by object id.
 * Used to archive exactly what a pass saw, so a field nobody parsed can still be recovered.
 */
export function recordingClient(client: SuiGrpcClient, into: Map<string, unknown>): SuiGrpcClient {
  const keep = (objectId: string, object: unknown): void => {
    if (object === null || typeof object !== 'object' || object instanceof Error) return;
    const json = (object as { json?: unknown }).json;
    if (json != null) into.set(objectId, json);
  };
  return new Proxy(client, {
    get(target, property) {
      if (property === 'getObjects') {
        return async (options: { objectIds: string[] }) => {
          const result = await (target.getObjects as (o: unknown) => Promise<{ objects: unknown[] }>)(options);
          options.objectIds.forEach((objectId, i) => keep(objectId, result.objects[i]));
          return result;
        };
      }
      if (property === 'getObject') {
        return async (options: { objectId: string }) => {
          const result = await (target.getObject as (o: unknown) => Promise<{ object: unknown }>)(options);
          keep(options.objectId, result.object);
          return result;
        };
      }
      const value: unknown = Reflect.get(target, property, target);
      return typeof value === 'function' ? value.bind(target) : value;
    },
  });
}

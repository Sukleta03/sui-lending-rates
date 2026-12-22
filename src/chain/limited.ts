import type { SuiGrpcClient } from './client.ts';

/** Waits before each retry of a request the node turned away for its rate limit. */
const RETRY_WAITS_MS = [1_000, 3_000, 8_000];

/**
 * A view of `client` that runs at most `concurrency` requests at a time, and retries one the
 * node turns away for its rate limit. For readers that walk many small tables: fired all at once
 * they trip the public node's limit.
 */
export function limitedClient(client: SuiGrpcClient, concurrency: number, retryWaitsMs: readonly number[] = RETRY_WAITS_MS): SuiGrpcClient {
  let running = 0;
  const waiting: Array<() => void> = [];
  const run = async <T>(call: () => Promise<T>): Promise<T> => {
    // A finished call hands its slot straight to the next waiting one.
    if (running >= concurrency) await new Promise<void>((resolve) => waiting.push(resolve));
    else running++;
    try {
      for (let attempt = 0; ; attempt++) {
        try {
          return await call();
        } catch (error) {
          const wait = retryWaitsMs[attempt];
          if (wait === undefined || (error as { code?: unknown } | null)?.code !== 'RESOURCE_EXHAUSTED') throw error;
          await new Promise((resolve) => setTimeout(resolve, wait));
        }
      }
    } finally {
      const next = waiting.shift();
      if (next === undefined) running--;
      else next();
    }
  };
  return new Proxy(client, {
    get(target, property) {
      const value: unknown = Reflect.get(target, property, target);
      if (typeof value !== 'function') return value;
      if (property === 'getObjects' || property === 'getObject' || property === 'listDynamicFields') {
        return (...args: unknown[]) => run(() => (value as (...a: unknown[]) => Promise<unknown>).apply(target, args));
      }
      return value.bind(target);
    },
  });
}

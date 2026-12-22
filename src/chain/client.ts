import { SuiGrpcClient } from '@mysten/sui/grpc';

/** The default node. Fine for development; a service should use its own (`SUI_GRPC_URL`). */
const PUBLIC_MAINNET_GRPC_URL = 'https://fullnode.mainnet.sui.io:443';

/**
 * Requests in flight to the node at most, across every reader of a pass. The node may serve other
 * clients too, so a pass must not burst: unbounded, one pass reached 43.
 */
const MAX_REQUESTS_IN_FLIGHT = 8;

/**
 * A node request that has not answered by then fails, so a stalled connection cannot hold one of
 * the few slots, and with it the whole pass, until the pass is declared hung. Node calls take
 * milliseconds.
 */
const REQUEST_TIMEOUT_MS = 20_000;

/**
 * `fetch` that runs at most `limit` requests at a time; the others wait their turn in order. A
 * request fails after `timeoutMs` once it has started; waiting for a slot does not count.
 */
export function cappedFetch(limit: number, inner: typeof fetch = globalThis.fetch, timeoutMs = REQUEST_TIMEOUT_MS): typeof fetch {
  let running = 0;
  const waiting: Array<() => void> = [];
  return async (input, init) => {
    // A finished request hands its slot straight to the next waiting one.
    if (running >= limit) await new Promise<void>((resolve) => waiting.push(resolve));
    else running++;
    try {
      const deadline = AbortSignal.timeout(timeoutMs);
      const signal = init?.signal ? AbortSignal.any([init.signal, deadline]) : deadline;
      return await inner(input, { ...init, signal });
    } finally {
      const next = waiting.shift();
      if (next === undefined) running--;
      else next();
    }
  };
}

/** gRPC client for the node named by `SUI_GRPC_URL`. */
export function createClient(env: NodeJS.ProcessEnv = process.env): SuiGrpcClient {
  const baseUrl = env.SUI_GRPC_URL?.trim() || PUBLIC_MAINNET_GRPC_URL;
  return new SuiGrpcClient({ network: 'mainnet', baseUrl, fetch: cappedFetch(MAX_REQUESTS_IN_FLIGHT) });
}

export type { SuiGrpcClient };

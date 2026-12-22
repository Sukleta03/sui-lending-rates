import { asArray, asObject, asString } from './json.ts';

/**
 * Mysten's public GraphQL service for mainnet. It serves object state at past checkpoints, which
 * the gRPC node does not; token yields are measured from it.
 */
const MAINNET_GRAPHQL_URL = 'https://graphql.mainnet.sui.io/graphql';

const TIMEOUT_MS = 20_000;
/** Waits before each retry of a request the service turned away (429), failed (5xx, a cut-off body) or never answered. */
const RETRY_WAITS_MS = [2_000, 5_000, 15_000, 30_000];
/** More pages than this means the type matches far more objects than any protocol keeps. */
const MAX_PAGES = 40;

type Fetch = (url: string, init: RequestInit) => Promise<Response>;

/** One request to the service: its `data`, or an error. */
export type GraphqlQuery = (query: string, variables?: Record<string, unknown>) => Promise<Record<string, unknown>>;

/** Requests to a GraphQL service, retried while it is busy or failing. */
export function graphqlQuery(url: string = MAINNET_GRAPHQL_URL, fetchImpl: Fetch = fetch, retryWaitsMs: readonly number[] = RETRY_WAITS_MS): GraphqlQuery {
  return async (query, variables) => {
    const body = JSON.stringify(variables === undefined ? { query } : { query, variables });
    let parsed: unknown;
    for (let attempt = 0; ; attempt++) {
      const wait = retryWaitsMs[attempt];
      let response: Response;
      try {
        response = await fetchImpl(url, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body,
          signal: AbortSignal.timeout(TIMEOUT_MS),
        });
        if (response.ok) parsed = await response.json();
      } catch (error) {
        // A dropped connection, a timeout or a cut-off body is the service failing, like a 5xx.
        if (wait === undefined) throw error;
        await new Promise((done) => setTimeout(done, wait));
        continue;
      }
      if (response.ok) break;
      if ((response.status !== 429 && response.status < 500) || wait === undefined) throw new Error(`GraphQL ${url}: HTTP ${response.status}`);
      // The service asks clients to slow down: wait as long as it says, or longer each time.
      const asked = Number(response.headers.get('retry-after')) * 1000;
      await new Promise((done) => setTimeout(done, Number.isFinite(asked) && asked > 0 ? Math.max(asked, wait) : wait));
    }
    const reply = asObject(parsed, 'GraphQL response');
    if (Array.isArray(reply.errors) && reply.errors.length > 0) {
      const first = reply.errors[0] as { message?: unknown };
      throw new Error(`GraphQL ${url}: ${typeof first?.message === 'string' ? first.message : 'error'}`);
    }
    return asObject(reply.data, 'GraphQL response.data');
  };
}

/**
 * Every entry of a list the service gives in pages of 50: `text` takes `$after`, the cursor of
 * the page before, `list` finds the paged list in an answer (`name` in error messages). A list
 * of more than `MAX_PAGES` pages is refused; `what` names it.
 */
export async function paginate<T>(
  query: GraphqlQuery,
  { text, variables, name, list, entry, what }: {
    text: string;
    variables: Record<string, unknown>;
    name: string;
    list: (data: Record<string, unknown>) => Record<string, unknown>;
    entry: (node: unknown, i: number) => T;
    what: string;
  },
): Promise<T[]> {
  const found: T[] = [];
  let after: string | null = null;
  for (let page = 0; page < MAX_PAGES; page++) {
    const connection = list(await query(text, { ...variables, after }));
    for (const [i, node] of asArray(connection.nodes, `${name}.nodes`).entries()) found.push(entry(node, i));
    const pageInfo = asObject(connection.pageInfo, `${name}.pageInfo`);
    if (pageInfo.hasNextPage !== true) return found;
    after = asString(pageInfo.endCursor, `${name}.pageInfo.endCursor`);
  }
  throw new Error(`${what}: more than ${MAX_PAGES * 50}, refusing to read them all`);
}

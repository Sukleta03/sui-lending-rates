import { describeError } from '../chain/errors.ts';

/**
 * What Ondo itself redeems USDY at, from its price contract on Ethereum (`RWADynamicOracle`). The
 * price grows by a set rate every day, while the market price the apps on Sui keep moves by about
 * 0.1% a day around it: over a month that is a point and more of yearly yield either way. The contract
 * answers for past moments too, so no archive node is needed. Checked on 2026-12-24.
 */

const ONDO_USDY_ORACLE = '0xA0219AA5B31e65Bc920B5b6DFb8EdF0988121De0';
/** `getPriceHistorical(uint256 timestamp)`: dollars per USDY, scaled by 1e18. */
const GET_PRICE_HISTORICAL = '0xa712c9c7';
/** Public Ethereum nodes that take a batch of calls and need no key, tried in turn, twice. */
const ETHEREUM_RPCS = ['https://ethereum-rpc.publicnode.com', 'https://rpc.mevblocker.io'];
const TIMEOUT_MS = 10_000;
/** USDY started at a dollar in 2023 and grows by a few percent a year: anything else is a misreading. */
const PLAUSIBLE = { min: 1, max: 2 };

type Fetch = (url: string, init: RequestInit) => Promise<Response>;

/** Ondo's price of USDY at each of `atMs` (ms since 1970, none in the future), in their order. Throws when no node answers for all. */
export async function ondoPrices(atMs: readonly number[], fetchImpl: Fetch = fetch): Promise<number[]> {
  if (atMs.length === 0) return [];
  const failures: string[] = [];
  for (const url of [...ETHEREUM_RPCS, ...ETHEREUM_RPCS]) {
    try {
      return await pricesFrom(url, atMs, fetchImpl);
    } catch (error) {
      failures.push(`${new URL(url).host}: ${describeError(error)}`);
    }
  }
  throw new Error(`Ondo's price not read: ${failures.join('; ')}`);
}

async function pricesFrom(url: string, atMs: readonly number[], fetchImpl: Fetch): Promise<number[]> {
  const calls = atMs.map((ms, id) => ({
    jsonrpc: '2.0',
    id,
    method: 'eth_call',
    params: [{ to: ONDO_USDY_ORACLE, data: GET_PRICE_HISTORICAL + BigInt(Math.floor(ms / 1000)).toString(16).padStart(64, '0') }, 'latest'],
  }));
  const response = await fetchImpl(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(calls),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const answers = (await response.json()) as Array<{ id?: number; result?: string }>;
  if (!Array.isArray(answers)) throw new Error('not a batch of answers');
  const byId = new Map(answers.map((answer) => [answer.id, answer.result]));
  return atMs.map((ms, id) => {
    const result = byId.get(id);
    const price = result === undefined || !/^0x[0-9a-f]{64}$/i.test(result) ? NaN : Number(BigInt(result)) / 1e18;
    if (!(price >= PLAUSIBLE.min && price <= PLAUSIBLE.max)) throw new Error(`no price for ${new Date(ms).toISOString()}`);
    return price;
  });
}

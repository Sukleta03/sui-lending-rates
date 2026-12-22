import type { SiteProfiles } from '../profiles/types.ts';
import type { SiteRates } from '../site/types.ts';
import { aprText } from './topics.ts';
import type { Fact, SiteData } from './types.ts';

/**
 * What a post is made from: the published site's own files (what readers see) and two public
 * market figures, the SUI price (CoinGecko) and the TVL of all Sui (DefiLlama). No keys.
 */

/** Rates older than this are not posted: the site's file is put up every 5 minutes. */
const RATES_MOST_AGE_MS = 15 * 60_000;

async function json<T>(url: string): Promise<T> {
  const response = await fetch(url, { headers: { accept: 'application/json' }, signal: AbortSignal.timeout(30_000) });
  if (!response.ok) throw new Error(`${new URL(url).host}: HTTP ${response.status}`);
  return (await response.json()) as T;
}

/** The site's rates and profiles; refuses rates older than RATES_MOST_AGE_MS. */
export async function siteData(site: string, nowMs: number): Promise<SiteData> {
  const [rates, profiles] = await Promise.all([json<SiteRates>(`${site}/rates.json`), json<SiteProfiles>(`${site}/protocols.json`)]);
  const age = nowMs - rates.updatedAtMs;
  if (!(age <= RATES_MOST_AGE_MS)) throw new Error(`the site's rates are ${Math.round(age / 60_000)} minutes old`);
  return { rates, profiles };
}

function usdText(usd: number): string {
  return usd >= 1e9 ? `$${(usd / 1e9).toFixed(2)}B` : `$${(usd / 1e6).toFixed(1)}M`;
}

/** SUI's price and Sui's TVL as facts; a source that fails is left out. */
export async function marketFacts(): Promise<Fact[]> {
  const facts: Fact[] = [];
  try {
    const price = await json<{ sui?: { usd?: number; usd_24h_change?: number } }>('https://api.coingecko.com/api/v3/simple/price?ids=sui&vs_currencies=usd&include_24hr_change=true');
    if (price.sui?.usd) facts.push({ label: 'SUI price', value: `$${price.sui.usd.toFixed(2)}`, amount: null, unit: 'text' });
    if (price.sui?.usd_24h_change !== undefined) facts.push({ label: 'SUI price change over 24 hours', value: aprText(price.sui.usd_24h_change / 100), amount: null, unit: 'text' });
  } catch {}
  try {
    const days = await json<Array<{ date: number; tvl: number }>>('https://api.llama.fi/v2/historicalChainTvl/Sui');
    const last = days.at(-1);
    const weekAgo = days.at(-8);
    if (last) facts.push({ label: 'Value locked in all of Sui DeFi (DefiLlama)', value: usdText(last.tvl), amount: null, unit: 'text' });
    if (last && weekAgo && weekAgo.tvl > 0) facts.push({ label: 'Change in Sui DeFi value locked over 7 days', value: aprText(last.tvl / weekAgo.tvl - 1), amount: null, unit: 'text' });
  } catch {}
  return facts;
}

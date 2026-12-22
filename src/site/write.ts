import { describeError } from '../chain/errors.ts';
import { writeFileAtomic } from '../files.ts';
import type { Snapshot } from '../model.ts';
import { quotedPrices, type SwapQuoter } from '../swaps/quotes.ts';
import { toSiteRates } from './export.ts';
import { restoreSwapQuotes, swapQuotes } from './swap-quotes.ts';
import { toSiteVaults, unpricedVaultCoins } from './vaults.ts';
import type { SiteRates, SiteVault } from './types.ts';

/**
 * Writes the file the site shows, with the cost of the swaps its loops need quoted through
 * `quoter`. `maxRefresh` limits how many swaps one call quotes anew; with that limit set, the first
 * call also takes over the quotes of the file it replaces. Swap quotes that fail are reported and leave the
 * loops' swaps unpriced. A snapshot with nothing to offer leaves the previous file in place: a
 * visitor is better served by rates a few minutes old than by an empty page.
 */
export async function publishSiteRates(
  path: string,
  snapshot: Snapshot,
  quoter: SwapQuoter,
  maxRefresh = Infinity,
): Promise<{ rates: SiteRates; problems: string[] }> {
  const rates = toSiteRates(snapshot);
  if (rates.coins.length === 0) return { rates: writeRatesFile(path, rates), problems: [] };
  // Without a limit (the one-off export) everything is quoted anyway.
  if (maxRefresh !== Infinity) restoreSwapQuotes(path, snapshot.takenAtMs);
  const decimalsOf = (coinType: string) => snapshot.coins[coinType]?.decimals ?? null;
  // Staking tokens listed but no exchange rates: their read failed. A tracked token's swaps would
  // then be measured against the apps' oracle prices rather than its exchange rate and replace
  // good kept quotes, so the kept ones are shown and none are quoted anew.
  const noTokenRates = snapshot.tokenRates.length === 0 && rates.legs.some((leg) => leg.kind === 'staked-sui');
  let quoted: { swaps: SiteRates['swaps']; problems: string[] };
  try {
    quoted = await swapQuotes(rates, decimalsOf, snapshot.tokenRates, quoter, snapshot.takenAtMs, noTokenRates ? 0 : maxRefresh, snapshot.shareWays);
    if (noTokenRates) quoted.problems.push('swap quotes not refreshed: no staking token exchange rates in this snapshot');
  } catch (error) {
    quoted = { swaps: [], problems: [`swap quotes failed: ${describeError(error)}`] };
  }
  const priced = await vaultsAtQuotedPrices(rates, snapshot, quoter, decimalsOf);
  return {
    rates: writeRatesFile(path, { ...rates, swaps: quoted.swaps ?? [], ...(priced.vaults === null ? {} : { vaults: priced.vaults }) }),
    problems: [...quoted.problems, ...priced.problems],
  };
}

/**
 * The vaults again, with deposit coins no oracle prices (Bucket's USDB) priced by a swap quote
 * against the largest listed stablecoin; `null` when every vault coin has an oracle price.
 */
async function vaultsAtQuotedPrices(
  rates: SiteRates,
  snapshot: Snapshot,
  quoter: SwapQuoter,
  decimalsOf: (coinType: string) => number | null,
): Promise<{ vaults: SiteVault[] | null; problems: string[] }> {
  const coins = unpricedVaultCoins(snapshot).flatMap((coinType) => {
    const decimals = decimalsOf(coinType);
    return decimals === null ? [] : [{ coinType, decimals }];
  });
  const stable = rates.coins.find((coin) => coin.kind === 'stablecoin');
  const stableDecimals = stable === undefined ? null : decimalsOf(stable.coinType);
  if (coins.length === 0 || stable === undefined || stableDecimals === null) return { vaults: null, problems: [] };
  try {
    const { prices, problems } = await quotedPrices(quoter, coins, { coinType: stable.coinType, priceUsd: stable.priceUsd, decimals: stableDecimals }, snapshot.takenAtMs);
    return { vaults: toSiteVaults(snapshot, prices), problems };
  } catch (error) {
    return { vaults: null, problems: [`vault coin prices: ${describeError(error)}`] };
  }
}

function writeRatesFile(path: string, rates: SiteRates): SiteRates {
  if (rates.coins.length === 0) throw new Error('no offers to publish; the previous file is kept');
  writeFileAtomic(path, `${JSON.stringify(rates)}\n`);
  return rates;
}

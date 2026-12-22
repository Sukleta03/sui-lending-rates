import { createClient } from '../chain/client.ts';
import { coinTypeTail } from '../chain/coin-type.ts';
import { CoinDirectory } from '../chain/coins.ts';
import { collectSnapshot } from '../collect.ts';
import type { ReserveSnapshot, RewardStream, Snapshot } from '../model.ts';

/**
 * One-shot read of all supported protocols.
 *   node src/cli/snapshot.ts          tables of open reserves per market, largest first
 *   node src/cli/snapshot.ts --all    include reserves closed to deposits and borrows
 *   node src/cli/snapshot.ts --json   the full snapshot as JSON
 */
async function main(): Promise<void> {
  const client = createClient();
  const snapshot = await collectSnapshot(client, new CoinDirectory(client));

  if (process.argv.includes('--json')) {
    process.stdout.write(`${JSON.stringify(snapshot, null, 2)}\n`);
  } else {
    printTables(snapshot, process.argv.includes('--all'));
  }
  if (snapshot.problems.length > 0) process.exitCode = 2;
}

function printTables(snapshot: Snapshot, showAll: boolean): void {
  // Reserves closed to both deposits and borrows are wound-down assets; their prices are often stale.
  const shown = snapshot.reserves.filter((reserve) => showAll || isOpen(reserve));
  const markets = Map.groupBy(shown, (reserve) => `${reserve.protocol} ${reserve.marketLabel}`);
  const bySize = [...markets].sort(([, a], [, b]) => suppliedUsd(b) - suppliedUsd(a));

  for (const [market, reserves] of bySize) {
    console.log(`\n${market}: $${usd(suppliedUsd(reserves))} supplied`);
    const rows = reserves
      .sort((a, b) => b.supplied * b.priceUsd - a.supplied * a.priceUsd)
      .map((reserve) => toRow(reserve, snapshot));
    console.table(rows);
  }

  const hidden = snapshot.reserves.length - shown.length;
  if (hidden > 0) console.log(`\n${hidden} closed reserves hidden, pass --all to list them`);

  if (snapshot.tokenRates.length > 0) {
    const symbol = (coinType: string) => snapshot.coins[coinType]?.symbol ?? coinTypeTail(coinType);
    console.log("\nToken exchange rates (their growth is the token's own yield):");
    for (const token of snapshot.tokenRates) {
      console.log(`  1 ${symbol(token.coinType)} = ${token.rate.toFixed(6)} ${symbol(token.baseCoinType)}`);
    }
  }
  for (const problem of snapshot.problems) console.error(`PROBLEM: ${problem}`);
}

function isOpen(reserve: ReserveSnapshot): boolean {
  return (reserve.depositCapacity ?? Infinity) > 0 || reserve.borrowCapacity > 0;
}

function suppliedUsd(reserves: ReserveSnapshot[]): number {
  return reserves
    .filter((reserve) => reserve.priceTrusted)
    .reduce((sum, reserve) => sum + reserve.supplied * reserve.priceUsd, 0);
}

function toRow(reserve: ReserveSnapshot, snapshot: Snapshot): Record<string, string> {
  return {
    asset: snapshot.coins[reserve.coinType]?.symbol ?? coinTypeTail(reserve.coinType),
    'supplied $': usd(reserve.supplied * reserve.priceUsd),
    'borrowed $': usd(reserve.borrowed * reserve.priceUsd),
    util: pct(reserve.utilization),
    'supply base': pct(reserve.supplyApr),
    'supply net': pct(reserve.supplyApr + reserve.supplyRewardApr) + unpriced(reserve.supplyRewards),
    'borrow base': pct(reserve.borrowApr),
    'borrow net': pct(reserve.borrowApr - reserve.borrowRewardApr) + unpriced(reserve.borrowRewards),
    'deposit room $': reserve.depositCapacity === null ? '-' : usd(reserve.depositCapacity * reserve.priceUsd),
    'borrow room $': usd(reserve.borrowCapacity * reserve.priceUsd),
    'open LTV': pct(reserve.openLtv, 0),
    'liq at': pct(reserve.liquidationThreshold, 0),
    bonus: pct(reserve.liquidationBonus, 1),
  };
}

/** Marks a rate that leaves out a reward program whose value could not be computed. */
function unpriced(rewards: RewardStream[]): string {
  return rewards.some((reward) => reward.apr === null) ? ' +?' : '';
}

function usd(value: number): string {
  return Math.round(value).toLocaleString('en-US');
}

function pct(fraction: number, digits = 2): string {
  return `${(fraction * 100).toFixed(digits)}%`;
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});

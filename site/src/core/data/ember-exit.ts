import { closeSwapCostOf, type SiteRates, type Strategy } from '../backend.ts';
import { appOf } from './apps.ts';
import { costText } from './strategy.ts';

/**
 * Leaving a loop on an Ember share (eEARN, PPLUS). Ember Atomic buys the share at a small fee out of
 * a shared reserve, but it sends the money to a wallet rather than into the same transaction, so a
 * loan cannot be repaid with it in one go: the loop comes down in steps, each taking out what the
 * app lets go, selling it and repaying. A DEX, where one trades the share, does it in one go.
 */
export interface EmberExit {
  /** The shares sold: "eEARN", "eEARN and PPLUS" for a loop across two apps. */
  symbol: string;
  /** The apps they are taken out of: "NAVI · eEARN/USDC". */
  apps: string;
  /** The part of a sale paid at once, a fraction; the rest comes days later. */
  paidAtOnce: number;
  /** Rounds of withdraw, sell and repay until the loan is gone; `null` when not worked out (two apps) or more than `STEPS_MOST`. */
  steps: number | null;
  /** Ember Atomic's smallest sale in dollars, where the first round sells less: closing has to begin with some of one's own coins. */
  minimumUsd: number | null;
  /** What closing in one go through DEXes costs, a fraction of own money; 'none' when no route takes the position, `null` when a DEX swap has no quote. */
  dexCost: number | 'none' | null;
}

/** Past this many steps the count is not printed: nobody closes that way. */
const STEPS_MOST = 99;

/** How `loop` is left through Ember Atomic; `null` when it does not need to be. */
export function emberExitOf(loop: Strategy, rates: SiteRates): EmberExit | null {
  const sales = loop.swaps.flatMap((swap) => {
    const back = rates.swaps?.find((quote) => quote.fromCoinType === swap.toCoinType && quote.toCoinType === swap.fromCoinType);
    return back?.via === 'atomic' ? [{ coinType: swap.toCoinType, symbol: swap.toSymbol, paidAtOnce: back.paidAtOnce ?? 1, minUsd: back.minUsd ?? 0 }] : [];
  });
  const first = sales[0];
  if (first === undefined) return null;
  const sold = loop.holdings.filter((holding) => holding.side === 'deposit' && sales.some((sale) => sale.coinType === holding.coinType));
  const dex = closeSwapCostOf(loop, rates, true);
  const { steps, firstSaleUsd } = stepsOut(loop, rates, first.paidAtOnce);
  return {
    symbol: namesOf(sales.map((sale) => sale.symbol)),
    apps: namesOf(sold.map((holding) => appOf(holding.protocol).name)),
    paidAtOnce: first.paidAtOnce,
    steps,
    minimumUsd: firstSaleUsd !== null && firstSaleUsd < first.minUsd ? first.minUsd : null,
    dexCost: dex.overLimit ? 'none' : dex.cost,
  };
}

function namesOf(names: string[]): string {
  return [...new Set(names)].join(' and ');
}

/** The rounds that bring a one-app loop's loan to nothing, and what the first one sells, in dollars. */
function stepsOut(loop: Strategy, rates: SiteRates, paidAtOnce: number): { steps: number | null; firstSaleUsd: number | null } {
  const [backing, owed] = loop.holdings;
  const risk = loop.risks[0];
  if (loop.kind !== 'loop' || !backing || !owed || !risk) return { steps: null, firstSaleUsd: null };
  const leg = (coinType: string) => rates.legs.find((candidate) => candidate.protocol === risk.protocol && candidate.coinType === coinType);
  const pair = rates.pairs.find((mode) => mode.protocol === risk.protocol && mode.collateralCoinType === backing.coinType && mode.debtCoinType === owed.coinType);
  const most = risk.pairMode && pair ? pair.openLtv : (leg(backing.coinType)?.openLtv ?? 0) / (leg(owed.coinType)?.borrowWeight || 1);
  let [deposit, debt] = [backing.multiple, owed.multiple];
  let firstSaleUsd: number | null = null;
  for (let step = 1; step <= STEPS_MOST; step++) {
    // What can be taken out while the rest still backs the loan at the app's own opening limit.
    const free = deposit - debt / most;
    if (!(free > 0)) break;
    const sold = Math.min(free, debt / paidAtOnce);
    firstSaleUsd ??= sold * loop.amountUsd;
    deposit -= sold;
    debt -= sold * paidAtOnce;
    if (debt < 1e-6) return { steps: step, firstSaleUsd };
  }
  return { steps: null, firstSaleUsd };
}

/** The way out through a DEX beside Ember Atomic's: "In one go on a DEX: 2.05%." */
export function dexExitText({ dexCost }: EmberExit): string {
  if (dexCost === null) return 'No DEX quote right now.';
  return dexCost === 'none' ? 'No DEX takes it in one go.' : `In one go on a DEX: ${costText(dexCost)}.`;
}

/** Both ways out in full, for the notes. */
export function emberExitNote(exit: EmberExit, loop: Strategy): string {
  const { symbol, apps, paidAtOnce, steps, minimumUsd, dexCost } = exit;
  const later = Math.round((1 - paidAtOnce) * 100);
  const rounds =
    loop.kind === 'relay'
      ? `one sale does it, but about ${later}% of the loan stays open until the rest is paid, unless you repay it from your own pocket`
      : steps === 1
      ? 'one step does it at this leverage'
      : `it comes down in steps of withdrawing from ${apps}, selling and repaying${loop.kind !== 'loop' ? '' : steps === null ? `, more than ${STEPS_MOST} of them at this leverage` : `, about ${steps} of them at this leverage`}`;
  const minimum = minimumUsd !== null ? ` Ember Atomic takes no sale under $${Math.round(minimumUsd)}, more than the first step frees here, so you would have to begin by repaying a part from your own pocket.` : '';
  const dex = dexCost === null ? 'A DEX has no quote for it right now.' : dexCost === 'none' ? 'No DEX takes a position this size in one go.' : `A DEX closes it in one go for ${costText(dexCost)} of your money.`;
  return (
    `To leave, ${symbol} ${symbol.includes(' and ') ? 'are' : 'is'} sold to Ember Atomic: ${Math.round(paidAtOnce * 100)}% is paid at once and the rest days later, out of a reserve shared with everyone and refilled at Ember's discretion. ` +
    `The money comes to your wallet, not into the transaction that repays the loan, so ${rounds}.${minimum} ${dex}`
  );
}

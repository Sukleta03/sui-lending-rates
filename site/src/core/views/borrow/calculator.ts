/** The calculator of a page of loans: what each app charges for the visitor's loan and the price that liquidates it. */

import { upToUsd } from '../../backend.ts';
import type { AppLink } from '../../data/apps.ts';
import { money } from '../../data/format.ts';
import type { CoinLoan } from './against.ts';
import { BORROW_TABLE_TEXT, LOAN_TEXT } from './copy.ts';

/** The loan the calculator starts with: three tenths of the collateral's value, to one significant digit. */
export function startingLoan(loans: CoinLoan[], held: number): string {
  const threeTenths = (loans[0]?.priceUsd ?? 0) * held * 0.3;
  if (!(threeTenths >= 1)) return '100';
  const step = 10 ** Math.floor(Math.log10(threeTenths));
  return String(Math.max(1, Math.round(threeTenths / step)) * step);
}

/** One app's row of the calculator. */
export interface LoanResultRow {
  id: string;
  protocol: string;
  name: string;
  href: string | null;
  symbol: string;
  /** What is paid a year in all, "$12.40", or "You get $3.10"; null when the app does not lend this much. */
  netText: string | null;
  /** The loan alone: "$20.00", "You get $1.10" when rewards outweigh the interest; null likewise. */
  costText: string | null;
  /** What the collateral earns: "$7.60", or the dash; null likewise. */
  earnsText: string | null;
  /** "$1.12"; null when the app does not lend this much. */
  priceText: string | null;
  /** "62%"; null when the app does not lend this much. */
  fallText: string | null;
  /** "5.99%", or the dash where not read; null when the app does not lend this much. */
  penaltyText: string | null;
  /** Why the app does not lend this much. */
  refusal: string | null;
  /** The way to the coin's market in the app: "Borrow"; null when the app does not lend this much. */
  open: AppLink | null;
}

/** Dollars of a coin's price: tenths of a cent below a dollar, cents above, whole dollars from a thousand. */
function priceText(usd: number): string {
  if (usd >= 1_000) return `$${Math.round(usd).toLocaleString('en-US')}`;
  return `$${usd < 1 ? usd.toFixed(3) : money(usd)}`;
}

/** Dollars paid a year, or got when below zero. */
function paidText(usd: number): string {
  return usd <= -0.005 ? LOAN_TEXT.gets(`$${money(-usd)}`) : `$${money(Math.max(0, usd))}`;
}

/** The loan of `loanUsd` dollars against `held` of the coin on every app, what is paid least first; empty until both are amounts. */
export function loanResults(loans: CoinLoan[], held: number, loanUsd: number, symbol: string): LoanResultRow[] {
  if (!(held > 0) || !(loanUsd > 0)) return [];
  const net = (loan: CoinLoan) => loanUsd * loan.cost - held * loan.priceUsd * loan.earns;
  const rows = [...loans].sort((a, b) => net(a) - net(b)).map((loan): LoanResultRow => {
    const worth = held * loan.priceUsd;
    const most = worth * loan.terms.most;
    const base = { id: loan.id, protocol: loan.protocol, name: loan.name, href: loan.href, symbol: loan.symbol };
    const full = loan.takesUsd !== null && worth > loan.takesUsd ? LOAN_TEXT.fullOf(upToUsd(loan.takesUsd), symbol) : null;
    const refusal =
      full !== null ? full.charAt(0).toUpperCase() + full.slice(1) : loanUsd > most ? LOAN_TEXT.tooMuch(upToUsd(most)) : loanUsd > loan.roomUsd ? LOAN_TEXT.noRoom(loan.roomText) : null;
    if (refusal !== null) return { ...base, netText: null, costText: null, earnsText: null, priceText: null, fallText: null, penaltyText: null, refusal, open: null };
    const price = loanUsd / (loan.terms.liquidation * held);
    const earned = worth * loan.earns;
    return {
      ...base,
      netText: paidText(net(loan)),
      costText: paidText(loanUsd * loan.cost),
      earnsText: earned >= 0.005 ? `$${money(earned)}` : BORROW_TABLE_TEXT.none,
      priceText: priceText(price),
      // Rounded down: never promises more room to fall than there is.
      fallText: `${Math.floor((1 - price / loan.priceUsd) * 100)}%`,
      penaltyText: loan.terms.penalty === undefined ? BORROW_TABLE_TEXT.none : `${+(loan.terms.penalty * 100).toFixed(2)}%`,
      refusal: null,
      open: loan.open,
    };
  });
  return [...rows.filter((row) => row.refusal === null), ...rows.filter((row) => row.refusal !== null)];
}

/** The borrow pages' views over the rates as they refresh, and the calculator's state. */

import { useEffect, useMemo, useState } from 'react';
import { amountOf, type SiteRates } from '../../backend.ts';
import { amountFieldNote, useAmountField, type AmountField } from '../../data/amount-field.ts';
import { coinHrefOf } from '../../data/coins.ts';
import { asOfView, type AsOfView } from '../../data/format.ts';
import { useRates, useRatesData } from '../../data/store.ts';
import { backingsOf, chosenBacking, fullAppsOf, loansAgainst, loansAnswer, onwardNote, roomNote, type Backing, type CoinLoan } from './against.ts';
import { loanResults, startingLoan, type LoanResultRow } from './calculator.ts';
import { borrowPagesOf, borrowTablesView, type BorrowTableView } from './coins.ts';
import { BORROW_PATH, type AgainstPage } from './copy.ts';
import { hasScallopBonus } from './terms.ts';

/** Every coin's loans, refreshed with the rates. */
export function useBorrowTables(initial: SiteRates): BorrowTableView[] {
  const rates = useRatesData(initial);
  return useMemo(() => borrowTablesView(rates), [rates]);
}

export interface BorrowCoinView {
  table: BorrowTableView;
  asOf: AsOfView;
  /** The coin's deposit rates; null when it has no such page. */
  earnHref: string | null;
  backHref: string;
}

/** One coin's loans, refreshed with the rates; null once fewer than two markets lend it. */
export function useBorrowCoin(initial: SiteRates, slug: string): BorrowCoinView | null {
  const rates = useRatesData(initial);
  const atMs = useRates(initial).updatedAtMs;
  const table = useMemo(() => borrowPagesOf(rates).find((one) => one.slug === slug), [rates, slug]);
  return useMemo(
    () => (table === undefined ? null : { table, asOf: asOfView(atMs), earnHref: coinHrefOf(table.coinType, rates), backHref: `${BORROW_PATH}#${table.slug}` }),
    [table, atMs, rates],
  );
}

/** An amount field of the calculator. */
export interface LoanFieldView {
  /** What the visitor typed, or the start. */
  text: string;
  /** The line under it (`amountFieldNote`); null for none. */
  note: string | null;
  /** The amounts it has just refused in a row, 0 for none. */
  refusals: number;
  type: (raw: string) => void;
}

function loanField(field: AmountField, text: string): LoanFieldView {
  return { text, note: amountFieldNote(text, field.refusals), refusals: field.refusals, type: field.type };
}

export interface LoansView {
  /** The coin put up. */
  held: Backing;
  /** The coins to choose from; null when there is one. */
  options: Array<{ id: string; label: string; symbol: string; pressed: boolean }> | null;
  choose: (coinType: string) => void;
  loans: CoinLoan[];
  rewards: boolean;
  /** True when a loan counts Scallop's borrow bonus: the table gets a note. */
  scallopBonus: boolean;
  answer: string;
  asOf: AsOfView;
  /** Which apps are almost full of the coin; empty for none. */
  room: string;
  onward: ReturnType<typeof onwardNote>;
  /** The calculator's two fields: the coin put up and the dollars borrowed. */
  amount: LoanFieldView;
  loan: LoanFieldView;
  results: LoanResultRow[];
}

/** A page's loans against the coin chosen and the calculator over them, refreshed with the rates. */
export function useLoansAgainst(initial: SiteRates, page: Pick<AgainstPage, 'kind' | 'start'>): LoansView | null {
  const rates = useRatesData(initial);
  const atMs = useRates(initial).updatedAtMs;
  const [chosen, choose] = useState<string | null>(null);
  const backings = useMemo(() => backingsOf(rates, page.kind), [rates, page.kind]);
  const held = chosenBacking(backings, chosen);
  // A coin's own page links here with the coin in the hash.
  useEffect(() => {
    const own = backings.find((backing) => `#${backing.slug}` === window.location.hash);
    if (own) choose(own.coinType);
    // Only on arrival: a refresh must not undo the visitor’s choice.
  }, []);
  const heldType = held?.coinType;
  const loans = useMemo(() => (heldType === undefined ? [] : loansAgainst(rates, heldType)), [rates, heldType]);
  const full = useMemo(() => (heldType === undefined ? [] : fullAppsOf(rates, heldType)), [rates, heldType]);
  const onward = useMemo(() => onwardNote(rates), [rates]);
  const amountInput = useAmountField();
  const loanInput = useAmountField();
  const amountText = amountInput.typed ?? page.start;
  const amount = amountOf(amountText);
  // Until the visitor types: three tenths of the collateral's value.
  const loanText = loanInput.typed ?? startingLoan(loans, amount > 0 ? amount : amountOf(page.start));
  const symbol = held?.symbol ?? '';
  const results = useMemo(() => loanResults(loans, amount, amountOf(loanText), symbol), [loans, amount, loanText, symbol]);
  if (held === undefined) return null;
  return {
    held,
    options: backings.length > 1 ? backings.map((backing) => ({ id: backing.coinType, label: backing.name, symbol: backing.symbol, pressed: backing === held })) : null,
    choose,
    loans,
    rewards: loans.some((loan) => loan.rewardText !== null),
    scallopBonus: hasScallopBonus(loans),
    answer: loansAnswer(loans, held.name),
    asOf: asOfView(atMs),
    room: roomNote(loans, symbol, full),
    onward,
    amount: loanField(amountInput, amountText),
    loan: loanField(loanInput, loanText),
    results,
  };
}

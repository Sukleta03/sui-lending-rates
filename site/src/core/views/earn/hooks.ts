import { useEffect, useMemo } from 'react';
import { hasLoopPartner, type SiteRates } from '../../backend.ts';
import { amountFieldNote, useAmountField } from '../../data/amount-field.ts';
import { comparable } from '../../data/coins.ts';
import { datedText, asOfView, type AsOfView } from '../../data/format.ts';
import { dataOf } from '../../data/same-data.ts';
import { useRates, useRatesData, useSelectedCoin } from '../../data/store.ts';
import { sharedSettings } from '../share.ts';
import { type RateCardView, rateCardsView, type RateBoardRow, rateBoardView } from './cards.ts';
import { type CoinTableView, coinTablesView, type CoinLoopLink, coinLoopsOf, type CoinPageView, coinPageView } from './coin-pages.ts';
import { type FinderView, finderView, finderAt, finderStartingAmount, type FinderOffersView, finderOffersView, coinOffersView } from './finder.ts';

/**
 * The deposit rates pages in the browser: their views, following the minute's refresh, the coin the
 * finder shows and what the visitor typed.
 */

/** The finder's view and what changes it. */
export interface FinderState {
  /** The finder; null when `comparable` finds no coin (none offered by two apps with a best rate of at least 0.05%). */
  view: FinderView | null;
  /** Takes what the visitor typed in the amount field, or refuses it when it is too long (`nextAmount`). */
  setAmount(raw: string): void;
  /** The line under the amount field (`amountFieldNote`); null for none. */
  amountNote: string | null;
  /** The amounts the field has just refused in a row, 0 for none. */
  amountRefusals: number;
  /** Picks a coin by symbol, here and for every other island on the page. */
  pick(symbol: string): void;
}

/**
 * The finder: the rates refresh every 60 s, the picked coin is shared with the rate cards, the
 * amount's text stays as typed. Until the visitor types, the amount is
 * about $1,000 of the picked coin (`finderStartingAmount`) and follows the coin; once typed, it stays.
 */
export function useFinder(initial: SiteRates): FinderState {
  const rates = useRates(initial);
  const data = dataOf(rates);
  const choices = useMemo(() => comparable(data), [data]);
  const [coin, pick] = useSelectedCoin(choices);
  const { typed, refusals: amountRefusals, type: setAmount } = useAmountField();
  const symbol = coin?.symbol ?? null;
  const amount = typed ?? finderStartingAmount(coin);
  // The figures follow the data, the coin and the amount; a new time only rewrites the time's words.
  const figures = useMemo(() => finderView(data, symbol, amount), [data, symbol, amount]);
  const view = useMemo(() => (figures === null ? null : finderAt(figures, rates.updatedAtMs)), [figures, rates.updatedAtMs]);
  // A shared address (`/earn?coin=USDC&d=1000`) picks the coin and sets the amount once.
  useEffect(() => {
    const asked = sharedSettings(window.location.search);
    const known = asked.coin !== null && choices.some((choice) => choice.symbol === asked.coin);
    if (known) pick(asked.coin!);
    // An amount meant for a coin the page does not list is not put on another coin.
    if (asked.amount !== null && (asked.coin === null || known)) setAmount(asked.amount);
    // No dependencies, on purpose: once, on arrival, so that a refresh never reads the address again.
  }, []);
  const amountNote = amountFieldNote(amount, amountRefusals);
  return useMemo(() => ({ view, setAmount, amountNote, amountRefusals, pick }), [view, setAmount, amountNote, amountRefusals, pick]);
}

/**
 * The finder's coin and its offers for islands that follow the finder but print neither the
 * amount nor the rates' time (the rate history): a refresh that changes only the time leaves them be.
 * With `pinned` (a coin's own page), that coin instead of the finder's.
 */
export function useFinderOffers(initial: SiteRates, pinned?: string): FinderOffersView | null {
  const rates = useRatesData(initial);
  const choices = useMemo(() => comparable(rates), [rates]);
  const [coin] = useSelectedCoin(choices);
  const symbol = coin?.symbol ?? null;
  return useMemo(() => (pinned === undefined ? finderOffersView(rates, symbol) : coinOffersView(rates, pinned)), [rates, symbol, pinned]);
}

/** The rate board, refreshed with the rates every 60 s. */
export function useRateBoard(initial: SiteRates): RateBoardRow[] {
  const rates = useRatesData(initial);
  return useMemo(() => rateBoardView(rates), [rates]);
}

/** The rate cards, refreshed with the rates every 60 s (they print no time). */
export function useRateCards(initial: SiteRates): RateCardView[] {
  const rates = useRatesData(initial);
  return useMemo(() => rateCardsView(rates), [rates]);
}

/** The tables of /earn, refreshed with the rates every 60 s (they print no time). */
export function useCoinTables(initial: SiteRates): CoinTableView[] {
  const rates = useRatesData(initial);
  return useMemo(() => coinTablesView(rates), [rates]);
}

/** The time of the page's rates, following the minute's refresh. */
export function useAsOf(initial: SiteRates): AsOfView {
  const rates = useRates(initial);
  return useMemo(() => asOfView(rates.updatedAtMs), [rates.updatedAtMs]);
}

/** A coin's page in the browser, following the minute's refresh: null once the coin has no page. */
export function useCoinPage(initial: SiteRates, slug: string): CoinPageView | null {
  const rates = useRatesData(initial);
  const atMs = useRates(initial).updatedAtMs;
  const figures = useMemo(() => coinPageView(rates, slug), [rates, slug]);
  return useMemo(() => {
    if (figures === null || figures.lead.atMs === atMs) return figures;
    return { ...figures, asOf: asOfView(atMs), lead: { ...figures.lead, atMs }, leadText: datedText(figures.lead, atMs) };
  }, [figures, atMs]);
}

/** Whether no loop can hold the coin (`hasLoopPartner`), in the browser. */
export function useLoopless(initial: SiteRates, coinType: string): boolean {
  const rates = useRatesData(initial);
  return useMemo(() => !hasLoopPartner(coinType, rates), [rates, coinType]);
}

/**
 * The loops from a coin in the browser: `built` (worked out when the page was built) while the
 * figures are the build's, then worked out again from each new rates file.
 */
export function useCoinLoops(initial: SiteRates, coinType: string, built: CoinLoopLink[]): CoinLoopLink[] {
  const rates = useRatesData(initial);
  return useMemo(() => (rates === initial ? built : coinLoopsOf(rates, coinType)), [rates, initial, built, coinType]);
}

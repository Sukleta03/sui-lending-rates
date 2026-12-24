import { useEffect, useMemo, useState } from 'react';
import { amountOf, LISTED_LOOP_USD, type SiteRates } from '../../backend.ts';
import { useAmountField } from '../../data/amount-field.ts';
import { startingAmount } from '../../data/coins.ts';
import { useHistory, useNow, useRatesData, useRatesFetched } from '../../data/store.ts';
import { historyOf, listedLoop, priceOf, strategyAt } from '../../data/strategy.ts';
import { NOT_FOUND_TITLE } from '../not-found.ts';
import { sharedSettings, withPosition } from '../share.ts';
import { loopIdFromAddress, goneLoopTarget, builtPageOf, loopPageTitle } from './address.ts';
import { DEFAULT_HISTORY_RANGE, HISTORY_SETTLE_MS, pastAverage, type PastAverage } from './history.ts';
import { rewardsView, type LoopPageView, loopPageView } from './page.ts';
import { levelAsked, levelForSlider, openingLevel } from './position.ts';

/**
 * The page of one loop in the browser: its controls, the rates and the history as they arrive, and the
 * tab's title of the fallback page.
 */

/** `value` once it has stayed the same for `ms`. */
function useSettled<T>(value: T, ms: number): T {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), ms);
    return () => clearTimeout(timer);
  }, [value, ms]);
  return settled;
}

/** The controls must rest this long (ms) before the address takes them: browsers limit how often it may change. */
const ADDRESS_SETTLE_MS = 300;

/** The page's view and the actions of its controls. */
export interface LoopPageState {
  /** What the page shows now. */
  view: LoopPageView;
  /** The chart's range in days. */
  range: number;
  /** Takes what the visitor typed in the amount field, or refuses it when it is too long (`nextAmount`). */
  setAmountText: (raw: string) => void;
  /** Takes the slider's value (a leverage); the top end means the highest leverage. */
  setLeverage: (wanted: number) => void;
  /** Picks the chart's range in days (30, 90 or 180). */
  setRange: (days: number) => void;
}

/**
 * The page of one loop with its controls: owns the amount, the leverage and the chart's range,
 * follows the rates as they refresh every 60 s, works the history out again once the leverage
 * has rested for 180 ms and ticks the bonus end dates every minute. A built page passes `loopId`
 * and keeps its built title. The fallback page leaves it out and reads the loop from the address:
 * an old address (`?s=<id>`) of a loop with a built page moves there; otherwise it draws the loop
 * in place and sets the tab's title. What the visitor sets is written into the address (`?x=&d=`,
 * history.replaceState), so Back from an app or another loop finds the same position.
 * `builtAverage` is the loop's 90-day average as the build had it, shown until the history arrives.
 */
export function useLoopPage(initial: SiteRates, loopId?: string, builtAverage: PastAverage | null = null): LoopPageState {
  // The figures only: a refresh that changes nothing but the rates' time keeps this object, so the
  // page is not worked out again; the notes print the time through `notesAt`.
  const rates = useRatesData(initial);
  const fetched = useRatesFetched();
  // A built page knows its loop; the fallback page reads it from the address once in the browser.
  const [id, setId] = useState<string | null>(loopId ?? null);
  // The level picked on the slider, 1 being the highest leverage the apps allow; null until the
  // visitor moves it: the calculator then stands where a link asks (`asked`), or at a calm health.
  const [picked, setLevel] = useState<number | null>(null);
  // Until the visitor types: about $1,000 in the loop's first coin.
  const { typed, refusals, type } = useAmountField();
  // An old address whose loop has a page of its own: worked out once, from the rates the pages were built from.
  const [builtPage] = useState(() => (loopId === undefined && typeof window !== 'undefined' ? builtPageOf(window.location.search, initial) : null));

  useEffect(() => {
    if (loopId !== undefined) return;
    if (builtPage !== null) {
      // A shared leverage and amount go along.
      const kept = new URLSearchParams([...new URLSearchParams(window.location.search)].filter(([key]) => key === 'x' || key === 'd'));
      window.location.replace(kept.size > 0 ? `${builtPage}?${kept}` : builtPage);
      return;
    }
    const found = loopIdFromAddress(undefined, window.location.search, window.location.pathname, rates, fetched);
    // A loop that is gone: its family's page shows the ones there are now.
    const gone = goneLoopTarget(found, window.location.pathname, rates);
    if (gone !== null) {
      window.location.replace(gone);
      return;
    }
    setId(found);
  }, [loopId, builtPage, rates, fetched]);

  const top = useMemo(() => (id ? listedLoop(id, rates) : null), [id, rates]);
  // A shared address (`?x=6.42&d=940`) sets the leverage and the amount once, when the loop is known.
  const [shared, setShared] = useState(false);
  const [asked, setAsked] = useState<number | null>(null);
  // The level of the leverage asked for, at the rates shown: kept as a level it would turn into
  // another leverage when fresher rates move the loop's highest one.
  const askedLevel = useMemo(() => (id && top && asked !== null ? levelAsked(id, rates, top, asked) : null), [id, rates, top, asked]);
  const askedLeverage = top && asked !== null && asked > top.leverage + 0.005 ? asked : null;
  const chosen = picked ?? askedLevel;
  const level = chosen ?? (top ? openingLevel(top) : 1);
  useEffect(() => {
    if (shared || !id || !top) return;
    setShared(true);
    const link = sharedSettings(window.location.search);
    if (link.amount !== null) type(link.amount);
    if (link.leverage !== null) setAsked(link.leverage);
  }, [shared, id, top, type]);
  const amountText = typed ?? (top ? startingAmount(priceOf(top.holdings[0]!, rates)) : '1000');
  const amount = amountOf(amountText);
  const ownUsd = top ? amount * priceOf(top.holdings[0]!, rates) : 0;
  const loop = useMemo(() => (id ? strategyAt(id, rates, level, ownUsd) : null), [id, rates, level, ownUsd]);
  const base = useMemo(() => (id ? strategyAt(id, rates, level, LISTED_LOOP_USD) : null), [id, rates, level]);
  // The address follows what the visitor set; one that nobody touched stays as it came.
  const [touched, setTouched] = useState(false);
  const position = `${chosen === null || !loop ? '' : loop.leverage.toFixed(2)}|${typed ?? ''}`;
  const settledPosition = useSettled(position, ADDRESS_SETTLE_MS);
  useEffect(() => {
    if (!touched || settledPosition !== position) return;
    const [x = '', d = ''] = [position.slice(0, position.indexOf('|')), position.slice(position.indexOf('|') + 1)];
    const href = withPosition(window.location.href, x === '' ? null : Number(x), d === '' ? null : d);
    if (href !== window.location.href) window.history.replaceState(window.history.state, '', href);
  }, [touched, position, settledPosition]);
  const history = useHistory();
  // The history follows the slider once it rests: a year of days redrawn on every step of a drag jerks.
  const settledLevel = useSettled(level, HISTORY_SETTLE_MS);
  const past = useMemo(() => (id && history ? historyOf(id, rates, history, settledLevel) : []), [id, rates, history, settledLevel]);
  const average = useMemo(() => (top && history ? pastAverage(top, rates, history) : builtAverage), [top, rates, history, builtAverage]);
  const [range, setRange] = useState(DEFAULT_HISTORY_RANGE);
  // Null on the server: the built page shows the end day only, the browser adds how far off it is.
  const now = useNow(60_000);

  // Worked out again only when a figure, a control or the history changes; the minute's tick
  // redoes the bonus end dates alone.
  const still = useMemo(
    () =>
      loopPageView(
        { top, amountText, amount, ownUsd, loop, base, refusals, askedLeverage },
        { id, rates, fromAddress: loopId === undefined, history, past, range, nowMs: null, average },
      ),
    [top, amountText, amount, ownUsd, loop, base, refusals, askedLeverage, id, rates, loopId, history, past, range, average],
  );
  const view = useMemo<LoopPageView>(
    () => (still.status === 'ready' && still.rewards && loop && now !== null ? { ...still, rewards: rewardsView(loop, rates, now) } : still),
    [still, loop, rates, now],
  );
  // A built page keeps the title it was built with; the fallback page names what it drew.
  const title = loopId !== undefined ? null : view.status === 'ready' && top ? loopPageTitle(top, rates) : view.status === 'missing' ? NOT_FOUND_TITLE : null;
  useEffect(() => {
    if (title !== null) document.title = title;
  }, [title]);

  return {
    view,
    range,
    setAmountText: (raw) => {
      setTouched(true);
      type(raw);
    },
    setLeverage: (wanted) => {
      if (!id || !top) return;
      setTouched(true);
      setAsked(null);
      setLevel(levelForSlider(id, rates, top, wanted));
    },
    setRange,
  };
}

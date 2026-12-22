import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { hrefOfCoinPage } from '../../core/data/coins.ts';
import { homeOf } from '../../core/data/apps.ts';
import { percent } from '../../core/data/format.ts';
import { useHistory, useRatesData } from '../../core/data/store.ts';
import type { AppRatings } from '../../core/views/apps/ratings.ts';
import { coinPagesOf } from '../../core/views/earn/coin-pages.ts';
import { FINDER_ANCHOR, FINDER_TEXT } from '../../core/views/earn/copy.ts';
import { startingView, type FinderView, type OfferBarView } from '../../core/views/earn/finder.ts';
import { useFinder } from '../../core/views/earn/hooks.ts';
import { depositShare } from '../../core/views/share.ts';
import { monthAverageOf, type BuiltMonthAverages } from '../../lib/charts.ts';
import { pageRates } from '../../lib/page-rates.ts';
import { typeset } from '../../lib/typeset.ts';
import AmountNote from '../AmountNote.tsx';
import ChoiceTabs from '../ChoiceTabs.tsx';
import Figure from '../Figure.tsx';
import Flap from '../Flap.tsx';
import { Icon } from '../Icon.tsx';
import { InkButton, OpenLink } from '../Links.tsx';
import RatingLink from '../RatingLink.tsx';
import ListingTable, { type ListingColumn } from '../ListingTable.tsx';
import { AppIcon, CoinIcon } from '../Logo.tsx';
import Share from '../share/Share.tsx';
import SplitBar, { splitParts } from '../SplitBar.tsx';
import './Finder.css';
import '../Type.css';

/**
 * Finder: the deposit-rates page's calculator, printed as a clipping to cut out (dashed rule, the
 * scissors on it), the target of every `#finder` link. The core's `useFinder` drives all of it:
 *
 * - the ask: "I have [1000] USDC" (amount field, with a line under it where the text can be read two ways) and the coins as
 *   chips with their logos (a group named "Coin", aria-pressed);
 * - the answer: the best rate for the amount (the first app with room for all of it; a line says when
 *   the amount itself lowers the rate, another names a higher rate passed over because its pool is too full) as a big split-flap figure printed from two plates, the app it is on,
 *   what the amount earns in a year (flaps as you type), the best offer's split as a bar of its
 *   parts with the core's sentence, the deposit button (the app's own site, new tab) and the note;
 * - every app's offer for the coin, best first, as a ranked listing: each rate split into its parts
 *   on one scale (SplitBar: interest in ink, bonus rewards in blue, the coin's own price growth in
 *   the lighter spot, with its own column when the coin has it), the parts' figures, the total, the
 *   room left;
 * - the coin's notes (who posts its share price, whom its issuer does not sell to) under the answer.
 *
 * A new coin flips the figure, slides the bars and plates the rows into their new order (FLIP).
 *
 *   <Finder client:load ratings={ratings} />
 */

/** Design words of the finder (figures and sentences are the core's). */
const FINDER_WORDS = {
  kicker: 'Your coins',
  title: 'What yours would earn',
  offersLead: 'Every app for',
  offers: (symbol: string) => `Every app for ${symbol}`,
  app: 'App',
  split: 'Where the rate comes from',
  interest: 'Interest',
  rewards: 'Bonus rewards',
  growth: 'Price growth',
  total: 'Rate',
  none: '—',
  /** Under the best place: what it paid on average, beside what it pays now. */
  month: (days: number, apr: string) => `${days}-day average ${apr}%`,
} as const;

/** The status line (read by screen readers) waits this long after the last key before it speaks. */
const FINDER_STATUS_DELAY_MS = 700;

interface OfferRow extends OfferBarView {
  rank: number;
}

/**
 * `ratings`: the apps' rating levels; the one of the best place's app stands under its name.
 * `averages`: what the first coin's offers paid over 30 days, from the build, until history.json arrives.
 */
export default function Finder({ ratings = {}, averages = null }: { ratings?: AppRatings; averages?: BuiltMonthAverages | null }) {
  const initial = pageRates();
  const rates = useRatesData(initial);
  const { view, setAmount, amountNote, amountRefusals, pick } = useFinder(initial);
  const offers = view?.offers;
  const symbol = view?.symbol ?? '';

  // The rows print no time: the offers stay the same list through a refresh that changes only the time.
  const rows = useMemo<OfferRow[]>(() => (offers ?? []).map((offer, i) => ({ ...offer, rank: i + 1 })), [offers]);

  // Today's best rate may be a spike: what the same place paid over 30 days stands beside it. None
  // for an app whose bonus has no daily record: its average would leave out what the rate counts.
  const history = useHistory();
  const place = offers?.find((offer) => offer.protocol === view?.bestProtocol);
  const placeId = place && !place.rewardsOffRecord ? place.protocol : null;
  const month = useMemo(() => {
    if (placeId === null) return null;
    if (history) return monthAverageOf(rates, history, placeId, symbol);
    return averages?.symbol === symbol ? (averages.apps[placeId] ?? null) : null;
  }, [placeId, symbol, history, rates, averages]);

  // The short answer for screen readers: said once typing settles, at once for a new coin.
  const status = view ? `${view.aprText}% ${FINDER_TEXT.aYearOn} ${view.appName}, about ${view.earnings.earnedText} ${view.symbol} ${FINDER_TEXT.earnAfter}.` : '';
  const [said, setSaid] = useState(status);
  const saidFor = useRef(symbol);
  useEffect(() => {
    if (saidFor.current !== symbol) {
      saidFor.current = symbol;
      setSaid(status);
      return;
    }
    const timer = window.setTimeout(() => setSaid(status), FINDER_STATUS_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [status, symbol]);

  if (!view) return null;

  // Every row's bar on the top rate's scale (the best place for the amount may pay less).
  const topApr = view.offers[0]?.apr ?? view.apr;
  // A coin that earns by its own price (USDY, eEARN) gets the growth as a part of its own.
  const growth = rows.some((row) => row.split.hasGrowth);

  const best = view.offers.find((offer) => offer.protocol === view.bestProtocol);
  const split = view.split;
  const level = ratings[homeOf(view.bestProtocol)];

  return (
    <section id={FINDER_ANCHOR} className="finder" aria-labelledby="finder-title">
      <span className="finder__scissors" aria-hidden="true">
        <Icon name="scissors" />
      </span>
      <header className="finder__head">
        <p className="finder__kicker">{FINDER_WORDS.kicker}</p>
        <h2 className="finder__title" id="finder-title">
          {FINDER_WORDS.title}
        </h2>
      </header>

      <div className="finder__ask">
        <label className="finder__label" htmlFor="earn-amount">
          {FINDER_TEXT.amountLabel}
        </label>
        <div className="finder__field">
          <CoinIcon symbol={view.symbol} size="m" decorative />
          <input
            id="earn-amount"
            className="finder__input"
            inputMode="decimal"
            autoComplete="off"
            spellCheck={false}
            value={view.amount}
            aria-describedby="earn-amount-note"
            onChange={(event) => setAmount(event.target.value)}
          />
          <span className="finder__symbol">{view.symbol}</span>
        </div>
        <AmountNote id="earn-amount-note" note={amountNote} refusals={amountRefusals} />
        <ChoiceTabs
          label={FINDER_TEXT.choicesLabel}
          size="s"
          options={view.choices.map((choice) => ({ id: choice.symbol, label: choice.symbol, pressed: choice.selected }))}
          onChoose={pick}
          className="finder__coins"
          render={(option) => (
            <>
              <CoinIcon symbol={option.id} size="s" decorative />
              <span className="finder__coin">{option.label}</span>
            </>
          )}
        />
        <p className="finder__earn">
          {FINDER_TEXT.earnBefore}{' '}
          <strong className="finder__earned">
            <Flap value={view.earnings.earnedText} className="flap--data" /> {view.symbol}
          </strong>{' '}
          {FINDER_TEXT.earnAfter} <span className="finder__usd">{view.earnedUsdNote}</span>
        </p>
      </div>

      <div className="finder__answer">
        <Figure value={view.aprText} label={`${view.aprText}%`} before={FINDER_TEXT.bestLabel} size="section" plates mount="view" className="finder__figure" />
        <p className="finder__where">
          {FINDER_TEXT.aYearOn}{' '}
          {best ? (
            <a href={best.href} className="finder__app hit">
              <AppIcon protocol={view.bestProtocol} size="s" decorative />
              {view.appName}
            </a>
          ) : (
            view.appName
          )}
        </p>
        {month !== null && <p className="finder__month">{typeset(FINDER_WORDS.month(month.days, percent(month.apr)))}</p>}
        {best && level !== undefined && <RatingLink name={view.homeName} level={level} href={best.href} className="finder__rating" />}
        {view.loweredText && <p className="finder__skipped">{typeset(view.loweredText)}</p>}
        {view.skippedText && <p className="finder__skipped">{typeset(view.skippedText)}</p>}
        <div className="finder__split">
          <SplitBar parts={splitParts(split, growth)} />
          <p className="finder__split-text">{typeset(split.text)}</p>
        </div>
        <div className="finder__go">
          <div className="finder__buttons">
            <InkButton href={view.depositHref} external>
              {view.depositLabel}
            </InkButton>
            <Share make={(showAmounts) => depositShare(builtPageOnly(showAmounts ? view : startingView(rates, view)), showAmounts)} />
          </div>
          <p className="finder__note">{typeset(view.note)}</p>
        </div>
        {view.coinNotes.length > 0 && (
          <ul className="finder__coin-notes" role="list">
            {view.coinNotes.map((note) => (
              <li key={note}>{typeset(note)}</li>
            ))}
          </ul>
        )}
        <p className="sr-only" role="status">
          {said}
        </p>
      </div>

      <div className="finder__offers">
        <div className="finder__offers-head">
          <h3 className="finder__offers-title">
            {FINDER_WORDS.offersLead} <span className="headline__keep">{view.symbol}</span>
          </h3>
          <p className="finder__key" aria-hidden="true">
            <span className="finder__swatch finder__swatch--ink" /> {FINDER_WORDS.interest}
            <span className="finder__swatch finder__swatch--blue" /> {FINDER_WORDS.rewards}
            {growth && (
              <>
                <span className="finder__swatch finder__swatch--sui" /> {FINDER_WORDS.growth}
              </>
            )}
          </p>
        </div>
        <OfferListing symbol={view.symbol} rows={rows} topApr={topApr} bestProtocol={view.bestProtocol} growth={growth} />
      </div>
    </section>
  );
}

/**
 * The view with its coin page only if this page's build made one: the live rates may give a coin a
 * page the next build makes, and a shared link to it must not land on the not-found page.
 */
function builtPageOnly(view: FinderView): FinderView {
  const built = view.pageHref !== null && coinPagesOf(pageRates()).some((page) => hrefOfCoinPage(page.slug) === view.pageHref);
  return built ? view : { ...view, pageHref: null };
}

interface OfferListingProps {
  symbol: string;
  rows: OfferRow[];
  topApr: number;
  bestProtocol: string;
  growth: boolean;
}

/**
 * Every app's offer for the coin, ranked. Drawn again only when its rows or the best app change:
 * the note above it follows the rates' time every minute, the table does not.
 */
const OfferListing = memo(function OfferListing({ symbol, rows, topApr, bestProtocol, growth }: OfferListingProps) {
  const columns: ListingColumn<OfferRow>[] = [
    {
      id: 'app',
      label: FINDER_WORDS.app,
      title: true,
      span: 4,
      cell: (row) => (
        <span className="offer__app">
          <span className="offer__rank" aria-hidden="true">
            {row.rank}
          </span>
          <AppIcon protocol={row.protocol} size="s" decorative />
          <a href={row.href} className="offer__name" data-row-link="">
            {row.name}
          </a>
          <span className="offer__room">
            {row.roomText} <OpenLink link={row.open} />
            {row.marketText !== null && <> <span className="offer__market">{row.marketText}</span></>}
          </span>
        </span>
      ),
    },
    {
      id: 'split',
      label: FINDER_WORDS.split,
      span: growth ? 2.7 : 4,
      phoneLabel: null,
      cell: (row) => (
        <span className="offer__bar">
          <SplitBar parts={splitParts(row.split, growth)} scale={topApr} />
        </span>
      ),
    },
    {
      id: 'interest',
      label: FINDER_WORDS.interest,
      align: 'end',
      span: 1.3,
      phoneLabel: FINDER_WORDS.interest.toLowerCase(),
      cell: (row) => <span className="offer__part">{`${row.split.interestAprText}%`}</span>,
    },
    {
      id: 'rewards',
      label: FINDER_WORDS.rewards,
      align: 'end',
      span: 1.4,
      phoneLabel: 'rewards',
      cell: (row) => <span className="offer__part offer__part--rewards">{row.split.hasRewards ? `${row.split.rewardAprText}%` : FINDER_WORDS.none}</span>,
    },
    ...(growth
      ? [
          {
            id: 'growth',
            label: FINDER_WORDS.growth,
            align: 'end',
            span: 1.3,
            phoneLabel: 'growth',
            cell: (row) => <span className="offer__part offer__part--growth">{row.split.hasGrowth ? `${row.split.tokenAprText}%` : FINDER_WORDS.none}</span>,
          } satisfies ListingColumn<OfferRow>,
        ]
      : []),
    {
      id: 'total',
      label: FINDER_WORDS.total,
      align: 'end',
      span: 1.3,
      phone: 'figure',
      cell: (row, pulse) => (
        <span className="offer__figure">
          <Flap value={`${row.aprText}%`} pulse={pulse} className={`flap--data offer__total${row.protocol === bestProtocol ? ' is-best' : ''}`} />
          {row.split.todayText !== null && <span className="offer__today">{row.split.todayText}</span>}
        </span>
      ),
    },
  ];

  return <ListingTable caption={FINDER_WORDS.offers(symbol)} columns={columns} rows={rows} rowKey={(row) => row.protocol} className="offers" />;
});

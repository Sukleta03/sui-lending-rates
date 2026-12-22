import { soloReason } from '../../core/data/strategy.ts';
import { TODAY_NOTE } from '../../core/data/words.ts';
import type { CoinLoopLink } from '../../core/views/earn/coin-pages.ts';
import { COIN_PAGE_TEXT, EARN_COINS_SECTION } from '../../core/views/earn/copy.ts';
import { useCoinLoops, useCoinPage, useLoopless } from '../../core/views/earn/hooks.ts';
import type { BuiltRateHistory } from '../../lib/charts.ts';
import { pageRates } from '../../lib/page-rates.ts';
import { typeset } from '../../lib/typeset.ts';
import { JumpLink } from '../Links.tsx';
import { AppIcon } from '../Logo.tsx';
import CoinTable from './CoinTable.tsx';
import RateHistory from './RateHistory.tsx';
import '../coin/CoinPage.css';
import '../coin/CoinTables.css';
import '../Type.css';

/**
 * CoinPage: the body of a coin's page (/earn/<slug>) under its static head (crumbs, kicker, H1):
 * the dated answer first (`useCoinPage`: best rate, app, room left, how many apps, the range), the
 * coin's notes, every app's offer (CoinTable), how its rates moved (RateHistory pinned to the coin),
 * the best loops that start from it and the apps behind its rates, each with a link. All of it is
 * in the built page; the rates refresh every minute. A refresh that no longer has the coin offered
 * by two apps says so and links to every coin's rates.
 *
 *   <CoinPage client:load slug="usdc" symbol="USDC" coinType="0x…::usdc::USDC" loops={built} history={built} borrowHref="/borrow/usdc" against={null} />
 */
export default function CoinPage({
  slug,
  symbol,
  coinType,
  loops: builtLoops,
  history,
  borrowHref,
  against,
}: {
  slug: string;
  symbol: string;
  coinType: string;
  loops: CoinLoopLink[];
  history: BuiltRateHistory | null;
  /** The coin's borrow rates; null when it has no such page. */
  borrowHref: string | null;
  /** The page of dollar loans against the coin; null when no app lends them. */
  against: { path: string; heading: string } | null;
}) {
  const initial = pageRates();
  const page = useCoinPage(initial, slug);
  const loops = useCoinLoops(initial, coinType, builtLoops);
  const loopless = useLoopless(initial, coinType);

  if (page === null) {
    return (
      <p className="cpage__lead">
        {COIN_PAGE_TEXT.gone(symbol)} <a href={COIN_PAGE_TEXT.crumbsHomeHref}>{EARN_COINS_SECTION.heading}</a>.
      </p>
    );
  }
  const { table } = page;
  return (
    <div className="cpage">
      <div className="cpage__answer">
        <p className="cpage__lead">
          {page.lead.before}
          <time dateTime={page.asOf.iso}>{page.asOf.stampText}</time>
          {typeset(page.lead.after)}
        </p>
        {table.coinNotes.map((note) => (
          <p key={note} className="coin__note">
            {typeset(note)}
          </p>
        ))}
      </div>

      <section className="cpage__offers" aria-labelledby="cpage-offers-title">
        <div className="cpage__band">
          <h2 className="headline headline--section" id="cpage-offers-title">
            {COIN_PAGE_TEXT.offersHeading}{' '}
            <span className="headline__keep">{table.name}</span>
          </h2>
          <p className="cpage__asof">{page.asOf.text}</p>
        </div>
        <CoinTable table={table} />
        {table.today && <p className="coin__note">{typeset(TODAY_NOTE)}</p>}
        {page.finderHref && <JumpLink href={page.finderHref}>{COIN_PAGE_TEXT.finder(table.name)}</JumpLink>}
      </section>

      <div>
        <RateHistory symbol={table.symbol} built={history} />
      </div>

      <div className="cpage__more">
        <section className="cpage__loops" aria-labelledby="cpage-loops-title">
          <h2 className="cpage__more-title" id="cpage-loops-title">
            {loopless ? COIN_PAGE_TEXT.looplessHeading(table.name) : COIN_PAGE_TEXT.loopsHeading(table.name)}
          </h2>
          <p className="cpage__more-lead">{loopless ? typeset(soloReason(table.name)) : COIN_PAGE_TEXT.loopsLead}</p>
          {loops.length > 0 ? (
            <ol className="cpage__list" role="list">
              {loops.map((loop) => (
                <li key={loop.href} className="cpage__item">
                  <a href={loop.href} className="cpage__link hit">
                    {loop.title} {loop.appsText}
                  </a>
                  {/* A space in the page's text between the loop and its rate; the grid draws none. */}{' '}
                  <span className="cpage__fact">{typeset(loop.text)}</span>
                </li>
              ))}
            </ol>
          ) : (
            !loopless && <p className="cpage__more-lead">{COIN_PAGE_TEXT.loopsNone(table.name)}</p>
          )}
        </section>
        <section className="cpage__apps" aria-labelledby="cpage-apps-title">
          <h2 className="cpage__more-title" id="cpage-apps-title">
            {COIN_PAGE_TEXT.appsHeading}
          </h2>
          <p className="cpage__more-lead">{COIN_PAGE_TEXT.appsLead}</p>
          <ul className="cpage__list" role="list">
            {page.apps.map((app) => (
              <li key={app.href} className="cpage__item">
                <a href={app.href} className="cpage__link cpage__app hit">
                  <AppIcon protocol={app.id} size="s" decorative />
                  {app.name}
                </a>
              </li>
            ))}
          </ul>
        </section>
      </div>

      <p className="cpage__back">
        {borrowHref && (
          <JumpLink href={borrowHref}>{COIN_PAGE_TEXT.borrow(table.name)}</JumpLink>
        )}
        {against && <JumpLink href={against.path}>{against.heading}</JumpLink>}
        <JumpLink href={page.backHref}>{COIN_PAGE_TEXT.back}</JumpLink>
      </p>
    </div>
  );
}

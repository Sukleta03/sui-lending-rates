import { SCALLOP_BOOST_NOTE, TODAY_LOAN_NOTE } from '../../core/data/words.ts';
import { AGAINST_PAGES, BORROW_COIN_TEXT, BORROW_COINS_SECTION, BORROW_PATH, useBorrowCoin } from '../../core/views/borrow.ts';
import { pageRates } from '../../lib/page-rates.ts';
import { typeset } from '../../lib/typeset.ts';
import { JumpLink } from '../Links.tsx';
import BorrowTable from './BorrowTable.tsx';
import '../coin/CoinPage.css';
import '../coin/CoinTables.css';
import '../Type.css';

/**
 * BorrowCoin: the body of a coin's borrow page (/borrow/<slug>) under its static head: the dated
 * answer, every market that lends it, what it has cost on average (`past`, worked out when the page
 * was built) and the ways on. Refreshed with the rates; once fewer than two markets lend the coin
 * it says so.
 *
 *   <BorrowCoin client:load slug="usdc" symbol="USDC" past={past} />
 */
export default function BorrowCoin({ slug, symbol, past }: { slug: string; symbol: string; past: string[] }) {
  const page = useBorrowCoin(pageRates(), slug);
  if (page === null) {
    return (
      <p className="cpage__lead">
        {BORROW_COIN_TEXT.gone(symbol)} <a href={BORROW_PATH}>{BORROW_COINS_SECTION.heading}</a>.
      </p>
    );
  }
  const { table, asOf } = page;
  return (
    <div className="cpage">
      <div className="cpage__answer">
        <p className="cpage__lead">
          As of <time dateTime={asOf.iso}>{asOf.stampText}</time>, {typeset(table.answer)}
        </p>
      </div>
      <section className="cpage__offers" aria-labelledby="bcoin-offers-title">
        <div className="cpage__band">
          <h2 className="headline headline--section" id="bcoin-offers-title">
            {BORROW_COIN_TEXT.offersHeading} <span className="headline__keep">{table.name}</span>
          </h2>
          <p className="cpage__asof">{asOf.text}</p>
        </div>
        <BorrowTable table={table} />
        {table.scallopBonus && <p className="coin__note">{typeset(SCALLOP_BOOST_NOTE)}</p>}
        {table.today && <p className="coin__note">{typeset(TODAY_LOAN_NOTE)}</p>}
      </section>
      {past.length > 0 && (
        <section className="cpage__loops" aria-labelledby="bcoin-past-title">
          <h2 className="cpage__more-title" id="bcoin-past-title">
            {BORROW_COIN_TEXT.pastHeading(table.name)}
          </h2>
          <p className="cpage__more-lead">{BORROW_COIN_TEXT.pastLead}</p>
          <ul className="cpage__list" role="list">
            {past.map((line) => (
              <li key={line} className="cpage__item">
                <span className="cpage__fact">{typeset(line)}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
      <p className="cpage__back">
        {AGAINST_PAGES.map((against) => (
          <JumpLink key={against.path} href={against.path}>
            {against.heading}
          </JumpLink>
        ))}
        {page.earnHref && (
          <JumpLink href={page.earnHref}>{`What ${table.name} earns as a deposit`}</JumpLink>
        )}
        <JumpLink href={page.backHref}>{BORROW_COIN_TEXT.back}</JumpLink>
      </p>
    </div>
  );
}

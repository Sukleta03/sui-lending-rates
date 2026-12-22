import { SCALLOP_BOOST_NOTE, TODAY_LOAN_NOTE } from '../../core/data/words.ts';
import { BORROW_COINS_SECTION, useBorrowTables } from '../../core/views/borrow.ts';
import { pageRates } from '../../lib/page-rates.ts';
import { typeset } from '../../lib/typeset.ts';
import AsOf from '../coin/AsOf.tsx';
import CoinBlock from '../coin/CoinBlock.tsx';
import BorrowTable from './BorrowTable.tsx';
import '../coin/CoinTables.css';
import '../Type.css';

/**
 * BorrowTables: every coin's loans on /borrow, one block per coin under its own anchor (`#usdc`),
 * the most borrowed first, set as the deposit tables of /earn are (CoinTables). All of it is in the
 * built page; the rates refresh every minute.
 *
 *   <BorrowTables client:idle />
 */
export default function BorrowTables() {
  const tables = useBorrowTables(pageRates());
  return (
    <section className="coins" id={BORROW_COINS_SECTION.id} aria-labelledby="coins-title">
      <div className="coins__top">
        <h2 className="headline headline--section" id="coins-title">
          {BORROW_COINS_SECTION.heading}
        </h2>
        <p className="coins__lead">{typeset(BORROW_COINS_SECTION.lead)}</p>
        {tables.some((table) => table.scallopBonus) && <p className="coin__note">{typeset(SCALLOP_BOOST_NOTE)}</p>}
        {tables.some((table) => table.today) && <p className="coin__note">{typeset(TODAY_LOAN_NOTE)}</p>}
        <AsOf className="coins__asof" />
      </div>
      {tables.map((table) => (
        <CoinBlock key={table.slug} table={table} pageLinkAfter={BORROW_COINS_SECTION.pageLinkAfter}>
          <BorrowTable table={table} />
        </CoinBlock>
      ))}
    </section>
  );
}

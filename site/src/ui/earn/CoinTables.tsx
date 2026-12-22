import { TODAY_NOTE } from '../../core/data/words.ts';
import { EARN_COINS_SECTION } from '../../core/views/earn/copy.ts';
import { useCoinTables } from '../../core/views/earn/hooks.ts';
import { pageRates } from '../../lib/page-rates.ts';
import { typeset } from '../../lib/typeset.ts';
import AsOf from '../coin/AsOf.tsx';
import CoinBlock from '../coin/CoinBlock.tsx';
import CoinTable from './CoinTable.tsx';
import '../coin/CoinTables.css';
import '../Type.css';

/**
 * CoinTables: every coin's offers on /earn, one block per coin (`useCoinTables`, largest coin
 * first), each under its own anchor (`#usdc`, where a coin's page leads back): the coin's name and
 * kind, a link to its own page when it has one, the answer in one sentence, the coin's notes and
 * the table of every app's offer (CoinTable). All of it is in the built page; the rates refresh
 * every minute.
 *
 *   <CoinTables client:idle />
 */
export default function CoinTables() {
  const tables = useCoinTables(pageRates());
  return (
    <section className="coins" id={EARN_COINS_SECTION.id} aria-labelledby="coins-title">
      <div className="coins__top">
        <h2 className="headline headline--section" id="coins-title">
          {EARN_COINS_SECTION.heading}
        </h2>
        <p className="coins__lead">{typeset(EARN_COINS_SECTION.lead)}</p>
        {tables.some((table) => table.today) && <p className="coin__note">{typeset(TODAY_NOTE)}</p>}
        <AsOf className="coins__asof" />
      </div>
      {tables.map((table) => (
        <CoinBlock key={table.slug} table={table} pageLinkAfter={EARN_COINS_SECTION.pageLinkAfter} notes={table.coinNotes}>
          <CoinTable table={table} />
        </CoinBlock>
      ))}
    </section>
  );
}

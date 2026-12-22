import { useMemo } from 'react';
import { useRatesData } from '../../core/data/store.ts';
import { tableFinePrint } from '../../core/views/loop-table.ts';
import type { PastAverage } from '../../core/views/loop/history.ts';
import { tickerFamilies } from '../../lib/edition.ts';
import { pageRates } from '../../lib/page-rates.ts';
import { typeset } from '../../lib/typeset.ts';
import { PenNote } from '../Annotation.tsx';
import LoopListing, { HealthLegend, type ListedLoop, withPast } from '../LoopListing.tsx';

/**
 * The front page's market table: the top three loops of each family (the ticker's lines), set as
 * a market page, then the core's fine print. The 60 s refresh flows through. The red pen circles
 * the health column for a newcomer: it is the figure that says how near a loop runs to liquidation.
 */

/** The pen's words: the home view's own phrase for what health measures. */
export const HEALTH_NOTE = 'how close to liquidation';

export default function TopLoops({ caption, averages }: { caption: string; /** The loops' averages of the last 90 days, from the build. */ averages: Record<string, PastAverage> }) {
  const rates = useRatesData(pageRates());
  const rows = useMemo<ListedLoop[]>(() => withPast(tickerFamilies(rates).flatMap((family) => family.rows.map((row) => ({ ...row, family: family.group.name }))), averages), [rates, averages]);
  return (
    <div className="top">
      <LoopListing caption={caption} rows={rows} notes={{ health: <PenNote text={HEALTH_NOTE} tone="risk" delay={200} /> }} />
      <HealthLegend />
      <p className="loops__fine">{typeset(tableFinePrint())}</p>
    </div>
  );
}

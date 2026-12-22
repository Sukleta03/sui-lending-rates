import { useEffect, useMemo } from 'react';
import { useHistory, useRatesData } from '../../core/data/store.ts';
import type { Group } from '../../core/data/strategy.ts';
import { GROUP_BLOCK_WORDS } from '../../core/views/home/copy.ts';
import { useGroupBlocks } from '../../core/views/home/hooks.ts';
import { type PastAverage, pastText } from '../../core/views/loop/history.ts';
import { familyLeads, familySeriesOf, type FamilySeries } from '../../lib/edition.ts';
import { pageRates } from '../../lib/page-rates.ts';
import { publishHistory } from '../../lib/store.ts';
import { typeset } from '../../lib/typeset.ts';
import Figure from '../Figure.tsx';
import { Icon, Txt } from '../Icon.tsx';
import { AppNames } from '../Links.tsx';
import { AppLogos, FamilyCoins } from '../FamilyLogos.tsx';
import Sparkline from '../Sparkline.tsx';
import './FamilyLead.css';

/**
 * The figure column of a family page's head: what the family's loops pay at most, on flaps printed
 * from two plates (they come into register and rattle with the load, and flap at every refresh);
 * the most leverage and the count; the coins and apps as logos; and the loop behind the figure,
 * its title a link that carries into the loop's page, over its daily APR of the last 90 days.
 * Nothing when the family has no block (no loop that pays 1 % a year): the market says why.
 *
 *   <FamilyLead client:load groupId="stable" series={built} />
 */
export default function FamilyLead({
  groupId,
  series: built,
  averages,
}: {
  groupId: Group['id'];
  series: FamilySeries | null;
  /** The loops' averages of the last 90 days, from the build. */
  averages: Record<string, PastAverage>;
}) {
  const initial = pageRates();
  const rates = useRatesData(initial);
  const view = useGroupBlocks(initial, groupId, true);
  const block = view.blocks.find((candidate) => candidate.current) ?? null;
  const lead = useMemo(() => familyLeads(rates).get(groupId) ?? null, [rates, groupId]);
  const history = useHistory();
  useEffect(() => publishHistory(history), [history]);
  const series = useMemo(() => (history ? familySeriesOf(rates, history, groupId) : built), [history, rates, groupId, built]);
  const past = lead && averages[lead.loopId] ? pastText(averages[lead.loopId]!) : null;
  const points = series && lead && series.loopId === lead.loopId ? series.points : history === null ? null : undefined;

  if (!block) return null;
  return (
    <div className="family-lead">
      <div className="family-lead__main">
      <Figure value={block.aprText} before={GROUP_BLOCK_WORDS.aprBefore} after={GROUP_BLOCK_WORDS.aprAfter} size="section" mount plates delay={60} />
      <p className="family-lead__facts parted">
        <span>
          {GROUP_BLOCK_WORDS.leveragePrefix}
          <strong>{block.maxLeverageText}</strong>
        </span>{' '}
        <span>{block.loopCountText}</span>
      </p>
      {past && <p className={`family-lead__past${past.below ? ' is-below' : ''}`}>{typeset(`Its ${past.text}`)}</p>}
      <div className="family-lead__logos">
        <FamilyCoins block={block} />
        <AppLogos apps={block.apps} />
      </div>
      </div>
      {lead && (
        <div className="family-lead__loop">
          <p className="family-lead__label">
            {lead.row.tag} · <AppNames apps={lead.row.apps} />
          </p>
          <a className="family-lead__title" href={lead.row.href}>
            <span data-shared="loop-title">
              <Txt>{lead.row.title}</Txt>
            </span>
            <Icon name="arrow-right" className="family-lead__arrow" />
          </a>
          <Sparkline points={points} days={90} idPrefix={`family-${groupId}`} />
        </div>
      )}
    </div>
  );
}

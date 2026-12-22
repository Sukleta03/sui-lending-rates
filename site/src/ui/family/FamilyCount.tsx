import { useRatesData } from '../../core/data/store.ts';
import { loopsOf, type Group } from '../../core/data/strategy.ts';
import { groupById, loopCountText } from '../../core/views/loop-table.ts';
import { pageRates } from '../../lib/page-rates.ts';
import { Kicker } from '../Type.tsx';

/**
 * The kicker over a family page's head: how many loops the family has, following the 60 s refresh
 * like the figure and the listing beside it. Nothing while the family has none (the market says why).
 *
 *   <FamilyCount client:load groupId="stable" />
 */
export default function FamilyCount({ groupId }: { groupId: Group['id'] }) {
  const rates = useRatesData(pageRates());
  const count = loopsOf(groupById(groupId)!, rates).length;
  return count > 0 ? <Kicker>{loopCountText(count)}</Kicker> : null;
}

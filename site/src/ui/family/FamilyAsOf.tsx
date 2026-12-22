import type { Group } from '../../core/data/strategy.ts';
import { groupPageView } from '../../core/views/loop-table.ts';
import { LiveDated } from '../LiveBadge.tsx';

/** The dated sentence at the head of a family's page, following the rates: `<FamilyAsOf client:load groupId="sui" />`. */
export default function FamilyAsOf({ groupId }: { groupId: Group['id'] }) {
  return <LiveDated sentence={(rates) => groupPageView(groupId, rates).asOf} />;
}

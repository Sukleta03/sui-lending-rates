import { earnAsOf } from '../../core/views/earn/cards.ts';
import { LiveDated } from '../LiveBadge.tsx';

/** The dated sentence at the head of /earn, following the rates: `<EarnAsOf client:load />`. */
export default function EarnAsOf() {
  return <LiveDated sentence={earnAsOf} />;
}

import { borrowAsOf } from '../../core/views/borrow.ts';
import { LiveDated } from '../LiveBadge.tsx';

/** The dated sentence at the head of /borrow, following the rates: `<BorrowAsOf client:load />`. */
export default function BorrowAsOf() {
  return <LiveDated sentence={borrowAsOf} />;
}

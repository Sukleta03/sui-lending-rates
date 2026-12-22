import { homeAsOf } from '../../core/views/home/view.ts';
import { LiveDated } from '../LiveBadge.tsx';

/** The dated sentence at the head of /, following the rates: `<HomeAsOf client:load />`. */
export default function HomeAsOf() {
  return <LiveDated sentence={homeAsOf} />;
}

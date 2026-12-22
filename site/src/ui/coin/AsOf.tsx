import { useAsOf } from '../../core/views/earn/hooks.ts';
import { pageRates } from '../../lib/page-rates.ts';

/**
 * AsOf: "Rates as of 10 Dec 2026, 20:02 UTC." with the time in a <time datetime>, following the
 * minute's refresh. Its own component, so a new time redraws this line and nothing around it.
 *
 *   <AsOf className="coins__asof" />
 */
export default function AsOf({ className = '' }: { className?: string }) {
  const asOf = useAsOf(pageRates());
  return (
    <p className={className}>
      Rates as of <time dateTime={asOf.iso}>{asOf.stampText}</time>.
    </p>
  );
}

import { useRef, type CSSProperties } from 'react';
import type { AllocationView } from '../core/views/vaults.ts';
import { useDrawOnView } from '../motion/draw.ts';
import { tonesOf } from './AllocationBar.tones.ts';
import './AllocationBar.css';

/**
 * AllocationBar: where a fund's deposits are, as one stacked bar printed in the inks (solid ink,
 * solid blue, blue halftone, ink hatch, light halftone, blue wash, blue hatch; AllocationBar.tones.ts)
 * with "not lent" left as bare paper inside a hairline. Under it the key: each place's swatch, its name (a link to
 * the app's profile when the site has one) and its share. The bar is decoration; the key carries
 * the facts. A secondary place (a NAVI Prime market beside NAVI's own) takes the lighter tones
 * (halftones, the blue wash, the blue hatch), so the main market stands solid beside its side
 * markets. Each part is sized by its left edge and width (never scaled, so its halftone keeps the
 * shape of its swatch in the key). The bar is uncovered from the left the first time it is seen,
 * and the parts slide on new shares.
 *
 *   <AllocationBar label="Where the deposits are" parts={card.allocations} />
 */

export default function AllocationBar({ label, parts, className = '' }: { label: string; parts: AllocationView[]; className?: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  useDrawOnView(ref);
  const total = parts.reduce((sum, part) => sum + Math.max(0, part.share), 0) || 1;
  let start = 0;
  const tones = tonesOf(parts);
  return (
    <div className={`alloc ${className}`.trim()}>
      <p className="alloc__label">{label}</p>
      <span ref={ref} className="alloc__bar" data-draw="0px 0px -4% 0px" aria-hidden="true">
        {parts.map((part, i) => {
          const share = Math.max(0, part.share) / total;
          const style = { '--start': start, '--share': share } as CSSProperties;
          start += share;
          return <span key={part.app} className={`alloc__part alloc__part--${tones[i]}`} style={style} />;
        })}
      </span>
      <ul className="alloc__key" role="list">
        {parts.map((part, i) => (
          <li key={part.app} className="alloc__item">
            <span className={`alloc__swatch alloc__part--${tones[i]}`} aria-hidden="true" />
            {part.href ? (
              <a className="alloc__name hit" href={part.href}>
                {part.name}
              </a>
            ) : (
              <span className="alloc__name">{part.name}</span>
            )}
            <span className="alloc__share">{part.shareText}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

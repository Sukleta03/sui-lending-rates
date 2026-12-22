import { Fragment } from 'react';
import { GLYPH_ICONS, ICONS, type IconName } from './icons.ts';
import './Icon.css';

/**
 * An icon of the set, 1em square, in the current colour; its stroke grows with the type size.
 * Decorative (aria-hidden): give the meaning in text next to it.
 */
export function Icon({ name, className = '' }: { name: IconName; className?: string }) {
  return (
    <svg className={`icon icon--${name} ${className}`.trim()} viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      {ICONS[name].map((shape, i) => (
        <path key={i} d={shape.d} className={'fill' in shape && shape.fill ? 'icon__fill' : undefined} />
      ))}
    </svg>
  );
}

const GLYPHS = new RegExp(`([${Object.keys(GLYPH_ICONS).join('')}])`, 'u');

/**
 * Text with the arrows of the view models (→ ⇄ ↗ ↓ ←) drawn as icons. The character itself stays in
 * the text for screen readers and copying; only its picture changes.
 *
 *   <Txt>{row.title}</Txt>   // "USDC / USDT ⇄ USDSUI / USDT"
 */
export function Txt({ children }: { children: string }) {
  const parts = children.split(GLYPHS);
  if (parts.length === 1) return <>{children}</>;
  return (
    <>
      {parts.map((part, i) => {
        const icon = GLYPH_ICONS[part];
        if (icon === undefined) return <Fragment key={i}>{part}</Fragment>;
        return (
          <span key={i} className="glyph">
            <Icon name={icon} />
            <span className="sr-only">{part}</span>
          </span>
        );
      })}
    </>
  );
}

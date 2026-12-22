import type { ReactNode } from 'react';
import { appOf } from '../core/data/apps.ts';
import { appIconSrc, appMark, coinIconSrc, coinMark, DROP_PATH } from '../core/icons.ts';
import './Logo.css';

/**
 * Coin and app logos, printed in the paper's two inks (a duotone filter maps dark to ink, middle
 * tones to the blue and light to paper; Defs.astro holds it). Coins are round, apps sit in a square
 * frame: the only round shapes on a page are coins and the one stamp.
 * A logo next to its own name passes `decorative` and gets an empty alt; a logo that is a link of
 * its own (`href`) is named by its alt alone (no tooltip, so the name is not said twice). A logo
 * and its name that lead to the same page are one link (`LogoName`); where they cannot be (they
 * stand apart), the logo is `decorative` with `href`: a second way in for the pointer only, out of
 * the tab order and hidden from screen readers, the name's own link being the one they use.
 */

type LogoSize = 's' | 'm' | 'l';

/** `logo` as a link to `href` when there is one; `pointerOnly` for the copy of a link its name already is. */
function linked(logo: ReactNode, href: string | null | undefined, pointerOnly: boolean): ReactNode {
  if (!href) return logo;
  return (
    <a className="logo-link" href={href} {...(pointerOnly ? { tabIndex: -1, 'aria-hidden': true } : {})}>
      {logo}
    </a>
  );
}

export function CoinIcon({ symbol, size = 'm', decorative = false, href }: { symbol: string; size?: LogoSize; decorative?: boolean; href?: string | null }) {
  const src = coinIconSrc(symbol);
  // Named by its alt where it is the link; a tooltip only on a logo that is neither decorative nor a link.
  const title = decorative || href ? undefined : symbol;
  if (src !== null) {
    return linked(<img className={`logo logo--coin logo--${size}`} src={src} alt={decorative ? '' : symbol} title={title} width={32} height={32} loading="lazy" decoding="async" />, href, decorative);
  }
  const mark = coinMark(symbol);
  return linked(
    <span className={`logo logo--coin logo--drawn logo--${size}`} role={decorative ? undefined : 'img'} aria-label={decorative ? undefined : symbol} aria-hidden={decorative || undefined} title={title}>
      <svg viewBox="0 0 32 32" aria-hidden="true" focusable="false">
        <circle cx="16" cy="16" r="15.25" className="logo__disc" />
        {mark.glyph === 'drop' ? (
          <path d={DROP_PATH} className="logo__glyph-shape" />
        ) : (
          <text x="16" y="16" dy="0.35em" textAnchor="middle" className="logo__glyph">
            {mark.glyph}
          </text>
        )}
      </svg>
    </span>,
    href,
    decorative,
  );
}

export function AppIcon({ protocol, size = 'm', decorative = false, href }: { protocol: string; size?: LogoSize; decorative?: boolean; href?: string | null }) {
  const src = appIconSrc(protocol);
  const name = appOf(protocol).name;
  if (src !== null) {
    return linked(
      <span className={`logo logo--app logo--${size}`} title={decorative || href ? undefined : name}>
        <img src={src} alt={decorative ? '' : name} width={32} height={32} loading="lazy" decoding="async" />
      </span>,
      href,
      decorative,
    );
  }
  const mark = appMark(protocol);
  return linked(
    <span className={`logo logo--app logo--drawn logo--${size}`} role={decorative ? undefined : 'img'} aria-label={decorative ? undefined : mark.name} aria-hidden={decorative || undefined} title={decorative || href ? undefined : mark.name}>
      <span className="logo__letter" aria-hidden="true">
        {mark.letter}
      </span>
    </span>,
    href,
    decorative,
  );
}

/**
 * A logo and its name, one link to their page (one tab stop: the logo is decorative), or the two as
 * plain text when there is no page. `icon` is the logo, given `decorative`.
 *
 *   <LogoName href={app.href} icon={<AppIcon protocol="navi" size="s" decorative />}>NAVI</LogoName>
 */
export function LogoName({ href, icon, children, className = '' }: { href: string | null | undefined; icon: ReactNode; children: ReactNode; className?: string }) {
  const classes = `logo-name ${className}`.trim();
  return href ? (
    <a className={classes} href={href}>
      {icon}
      {children}
    </a>
  ) : (
    <span className={classes}>
      {icon}
      {children}
    </span>
  );
}

/**
 * A row of logos with an optional "+N" for the ones left out; `stack` overlaps coins like tokens.
 * `caption`: the names of the logos as a quiet line of text under the row ("USDC, USDT, USDSUI"), for rows
 * where the logos stand alone: a touch screen has no tooltip, and a logo's alt text is not text to a reader of
 * the page. It is hidden from screen readers (the logos' own alts and the group's label say the same).
 */
export function LogoRow({ children, more, label, caption, stack = false }: { children: ReactNode; more?: string | null; label?: string; caption?: string | null; stack?: boolean }) {
  const row = (
    <span className={stack ? 'logo-row logo-row--stack' : 'logo-row'} role={label ? 'group' : undefined} aria-label={label}>
      {children}
      {more ? <span className="logo-row__more">{more}</span> : null}
    </span>
  );
  if (!caption) return row;
  return (
    <span className="logo-captioned">
      {row}
      <span className="logo-captioned__names" aria-hidden="true">
        {caption}
      </span>
    </span>
  );
}

/** The names under a row of coin logos: "USDC, USDT, USDSUI". */
export function coinNames(symbols: readonly string[]): string {
  return symbols.join(', ');
}

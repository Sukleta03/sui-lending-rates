import type { ReactNode } from 'react';
import { caseParts } from '../lib/keep-case.ts';
import './Type.css';

/**
 * The paper's typographic parts. Used statically from .astro files (no client directive) and
 * inside islands alike.
 *
 *   <Kicker>Stablecoins · 90 loops</Kicker>
 *   <Headline level={2} size="story" shared="family-stable">Stablecoin loops</Headline>
 *   <Deck>Dollar coins against each other…</Deck>
 */

type Tone = 'ink' | 'blue' | 'risk';

/** The small line over a headline: mono capitals behind a square of ink. */
export function Kicker({ children, tone = 'blue', as: Tag = 'p', className = '' }: { children: ReactNode; tone?: Tone; as?: 'p' | 'span' | 'h2' | 'h3'; className?: string }) {
  return <Tag className={`kicker kicker--${tone} ${className}`.trim()}>{children}</Tag>;
}

/** A line set in capitals in which coin symbols keep their case: "OPEN NAVI · eEARN/USDC" (wBTC and WBTC are two coins). */
export function KeepCase({ children }: { children: string }) {
  return (
    <>
      {caseParts(children).map((part, i) =>
        i % 2 === 0 ? (
          part
        ) : (
          <span key={i} className="headline__keep">
            {part}
          </span>
        ),
      )}
    </>
  );
}

type HeadlineSize = 'front' | 'section' | 'band' | 'story' | 'brief' | 'lead';

/**
 * A headline in the condensed face. `size`: front (120 px, a section front's head, in capitals;
 * 64 px on phones and tablets), lead (64 px), section (the band heads, with a heavy
 * rule above), band (the section head's type without the rule, for a band that rules its own full
 * top; also written as the class `headline headline--band` on islands' own h2s), story (36 px), brief (24 px). Lead and section are set in capitals; `caps` sets a
 * story or brief in capitals too: a family's name is in capitals at every size, so the shared
 * headline keeps its form when it morphs from a story into a section front. Never give `caps` to
 * text holding coin symbols (vSUI is not VSUI). `shared` marks it as a shared element of page
 * transitions (data-shared-name); the runtime names it only while a navigation it takes part in runs.
 */
export function Headline({
  children,
  level = 2,
  size = 'story',
  caps = false,
  shared,
  id,
  className = '',
}: {
  children: ReactNode;
  level?: 1 | 2 | 3 | 4;
  size?: HeadlineSize;
  caps?: boolean;
  shared?: string;
  id?: string;
  className?: string;
}) {
  const Tag = `h${level}` as const;
  return (
    <Tag id={id} className={`headline headline--${size}${caps ? ' headline--caps' : ''} ${className}`.trim()} data-shared-name={shared}>
      {children}
    </Tag>
  );
}

/** The deck: the italic sentence under a headline, at most 44 characters a line. */
export function Deck({ children, size = 'm', className = '' }: { children: ReactNode; size?: 's' | 'm' | 'l'; className?: string }) {
  return <p className={`deck deck--${size} ${className}`.trim()}>{children}</p>;
}

import type { LoopRow } from '../core/views/loop-table.ts';
import './HealthMark.css';

/**
 * HealthMark: how much room a loop's health leaves before liquidation, as three small blocks of the
 * same family as an app's trust level (TrustBlocks). The core's tone fills them: calm three, watch
 * two, tight one, and only tight is printed in the risk red. Lit blocks take the current colour, so
 * the mark works on paper and on the ink band.
 *
 * The tone word is given to screen readers (`word`: visible instead, for legends).
 *
 *   <HealthMark tone={row.tone} />
 */

export type HealthTone = LoopRow['tone'];

/** The tone's word, as the core names it. */
export const TONE_WORDS: Record<HealthTone, string> = { calm: 'calm', watch: 'watch', tight: 'tight' };

const LIT: Record<HealthTone, number> = { calm: 3, watch: 2, tight: 1 };

export default function HealthMark({ tone, word = false, className = '' }: { tone: HealthTone; word?: boolean; className?: string }) {
  const lit = LIT[tone];
  return (
    <span className={`health-mark health-mark--${tone} ${className}`.trim()}>
      <span className="health-mark__blocks" aria-hidden="true">
        {[0, 1, 2].map((i) => (
          <span key={i} className={i < lit ? 'health-mark__block is-lit' : 'health-mark__block'} />
        ))}
      </span>
      <span className={word ? 'health-mark__word' : 'sr-only'}>{TONE_WORDS[tone]}</span>
    </span>
  );
}

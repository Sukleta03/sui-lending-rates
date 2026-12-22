/**
 * The AllocationBar's tones (classes `alloc__part--<tone>`). Main places print in TONES, in order;
 * a sixth and seventh main place take the two lighter tones no main place has yet (the blue wash,
 * the blue hatch), so no two places share a tone until all seven are used. Secondary places (a NAVI
 * Prime market beside NAVI's own) take the lighter tones the main places left free; "not lent" is
 * bare paper.
 */

const TONES = ['ink', 'blue', 'dots', 'hatch', 'light'] as const;
/** The lighter tones of secondary places, in order; those the main places already use are skipped. */
const SECONDARY = ['dots', 'light', 'wash', 'bluehatch', 'hatch'] as const;
/** Every tone a main place can take, in order: TONES, then the lighter tones TONES lacks. */
const MAIN: readonly string[] = [...TONES, ...SECONDARY.filter((tone) => !(TONES as readonly string[]).includes(tone))];

/** Each part's tone: main places through MAIN, secondary ones through the free SECONDARY, idle bare. */
export function tonesOf(parts: Array<{ app: string; secondary: boolean }>): string[] {
  let main = 0;
  const tones = parts.map((part) => (part.app === 'idle' || part.secondary ? null : MAIN[main++ % MAIN.length]!));
  const used = new Set<string | null>(tones);
  const free = SECONDARY.filter((tone) => !used.has(tone));
  const lighter = free.length > 0 ? free : [...SECONDARY];
  let side = 0;
  return parts.map((part, i) => (part.app === 'idle' ? 'idle' : (tones[i] ?? lighter[side++ % lighter.length]!)));
}

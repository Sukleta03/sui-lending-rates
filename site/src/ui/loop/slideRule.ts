import type { SiteRates } from '../../core/backend.ts';
import { loopRule } from '../../core/views/loop/position.ts';
import { TONE_WORDS } from '../HealthMark.tsx';
import type { RuledMark, RuledZone } from '../RuledSlider.tsx';

/** The slide rule's engraving for a loop (the core's `loopRule`), each band named by its tone's word. */
export function ruleOf(id: string, rates: SiteRates, max: number): { marks: RuledMark[]; scale: RuledMark[]; zones: RuledZone[] } {
  const rule = loopRule(id, rates, max);
  return { ...rule, zones: rule.zones.map((zone) => ({ ...zone, label: TONE_WORDS[zone.tone] })) };
}

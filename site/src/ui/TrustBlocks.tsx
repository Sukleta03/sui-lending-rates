import type { BatteryView } from '../core/views/apps/battery.ts';
import './TrustBlocks.css';

/**
 * TrustBlocks: an app's level as three blocks, from core's `batteryOfLevel`. Three blocks in ink,
 * two in ink, one in red (the only level that is a risk). The level's name is printed; its text and
 * the disclaimer are the title.
 *
 *   <TrustBlocks battery={batteryOfLevel(2)} />
 */
export default function TrustBlocks({ battery, className = '' }: { battery: BatteryView; className?: string }) {
  return (
    <span className={`trust trust--${battery.level} ${className}`.trim()} title={battery.title}>
      <span className="trust__cells" aria-hidden="true">
        {battery.cells.map((lit, i) => (
          <span key={i} className={lit ? 'trust__cell is-lit' : 'trust__cell'} />
        ))}
      </span>
      <span className="trust__label">{battery.label}</span>
    </span>
  );
}

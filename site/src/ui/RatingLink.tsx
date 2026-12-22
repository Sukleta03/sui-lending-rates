import { batteryOfLevel, type BatteryLevel } from '../core/views/apps/battery.ts';
import TrustBlocks from './TrustBlocks.tsx';
import './RatingLink.css';

/**
 * RatingLink: an app's rating beside a rate, leading to the app's page, which lists what costs it
 * points. "Our rating" stands before the blocks, so the word is never read as the app's own claim.
 *
 *   <RatingLink name="Ember" level={1} href="/apps/ember" />
 */
export default function RatingLink({ name, level, href, className = '' }: { name: string; level: BatteryLevel; href: string; className?: string }) {
  return (
    <a className={`rating-link hit ${className}`.trim()} href={href} aria-label={`Our rating of ${name}: ${batteryOfLevel(level).label}. See why.`}>
      <span className="rating-link__label">Our rating</span>
      <TrustBlocks battery={batteryOfLevel(level)} />
    </a>
  );
}

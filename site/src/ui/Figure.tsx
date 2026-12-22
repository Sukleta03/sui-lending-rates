import Flap from './Flap.tsx';
import './Figure.css';

/**
 * Figure: a figure set big on flaps, "UP TO 75.72 % APR": the word before on its own line, the
 * numerals, then the unit hung from their top and the word after on their baseline. The words are
 * the view model's; the numerals flap whenever the value changes (a refresh, a slider).
 *
 * `size`: lead (the front page's, clamp 120..260), section (120, a section front), story (64),
 * brief (36). `plates` prints it from two plates; `mount` rattles it on load (true) or first view.
 * The hinge of the flaps (`cut`) shows only while they turn.
 *
 *   <Figure value="75.72" unit="%" before="Up to" after="APR" size="lead" plates mount />
 */
export interface FigureProps {
  value: string;
  /** What screen readers hear for the numerals; value + unit when omitted. */
  label?: string;
  unit?: string;
  before?: string;
  after?: string;
  size?: 'lead' | 'section' | 'story' | 'brief';
  mount?: boolean | 'view';
  delay?: number;
  plates?: boolean;
  /** Prints the numerals in the risk ink (a warning stands on the figure). */
  risk?: boolean;
  className?: string;
}

export default function Figure({ value, label, unit = '%', before, after, size = 'story', mount = false, delay = 0, plates = false, risk = false, className = '' }: FigureProps) {
  const cut = size !== 'brief';
  return (
    <p className={`figure figure--${size}${risk ? ' figure--risk' : ''} ${className}`.trim()}>
      {before && (
        <>
          <span className="figure__before">{before}</span>{' '}
        </>
      )}
      <span className="figure__numerals">
        <Flap value={value} label={label ?? `${value}${unit}`} mount={mount} delay={delay} plates={plates} cut={cut} className="flap--head" />
        <span className="figure__unit">
          {unit && <Flap value={unit} label="" plates={plates} cut={cut} className="flap--head figure__pct" />}
          {after && (
            <>
              {' '}
              <span className="figure__after">{after}</span>
            </>
          )}
        </span>
      </span>
    </p>
  );
}

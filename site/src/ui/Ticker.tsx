import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useRatesData } from '../core/data/store.ts';
import { hrefOfGroup } from '../core/data/strategy.ts';
import { tickerFamilies, type TickerFamily } from '../lib/edition.ts';
import { pageRates } from '../lib/page-rates.ts';
import { useActive } from '../motion/active.ts';
import { useReducedMotion } from '../motion/prefers.ts';
import { ms } from '../motion/tokens.ts';
import Flap from './Flap.tsx';
import HealthMark from './HealthMark.tsx';
import { Txt } from './Icon.tsx';
import './Ticker.css';

/**
 * Ticker: the tape under the nameplate. The day's top loops of every family (pair, APR, the most
 * leverage, a health mark), at a constant speed set by --ticker-speed. It pauses under the pointer,
 * off screen and in a hidden tab; the content is doubled so the loop has no seam. A small button at
 * the band's right end stops and starts it by hand (WCAG 2.2.2), on touch screens too; the band
 * persists across pages, so a stopped tape stays stopped.
 *
 * The lines are printed once in the HTML, as a static list of links: that list is what screen
 * readers, keyboards and HTML-to-text tools get. The moving tape (two copies of the lines, hidden
 * from screen readers and from the tab order) is built on the client once the island wakes; until
 * then the list stands in its place, set the same way, so the band looks the same. When keyboard
 * focus enters the list it is shown in place of the tape. With prefers-reduced-motion the static
 * list is all there is.
 */

export default function Ticker({ label = 'Top loops of the edition' }: { label?: string }) {
  // The tape prints no time: a refresh that changes only the time leaves it be.
  const rates = useRatesData(pageRates());
  const families = useMemo(() => tickerFamilies(rates), [rates]);
  const band = useRef<HTMLDivElement>(null);
  const track = useRef<HTMLDivElement>(null);
  const [repeat, setRepeat] = useState(1);
  const [duration, setDuration] = useState(0);
  const active = useActive(band);
  const reduced = useReducedMotion();
  const [held, setHeld] = useState(false);
  // A finger on the tape stops it before the tap lands, so the tap hits the item that was aimed at.
  const [touching, setTouching] = useState(false);
  // The tape exists on the client only (after hydration), so the server prints the lines once.
  const [built, setBuilt] = useState(false);
  useEffect(() => setBuilt(true), []);
  const taped = built && !reduced;

  // One copy must be wider than the band for the loop to close; its width sets the duration.
  useLayoutEffect(() => {
    const measure = () => {
      const copy = track.current?.firstElementChild as HTMLElement | null;
      const width = band.current?.clientWidth ?? 0;
      if (!copy || width === 0) return;
      const unit = copy.scrollWidth / repeat;
      if (unit === 0) return;
      const need = Math.max(1, Math.ceil(width / unit));
      if (need !== repeat) {
        setRepeat(need);
        return;
      }
      setDuration(Math.round(((unit * need) / ms('--ticker-speed')) * 1000));
    };
    if (!taped) return;
    measure();
    const observer = new ResizeObserver(measure);
    if (band.current) observer.observe(band.current);
    return () => observer.disconnect();
  }, [families, repeat, taped]);

  if (families.length === 0) return null;

  const copy = (n: number) => (
    <div className="ticker__copy" key={n}>
      {Array.from({ length: repeat }, (_, i) => (
        <Lines key={i} families={families} />
      ))}
    </div>
  );

  const rolling = taped && duration > 0;
  return (
    <div ref={band} className={`ticker${taped ? '' : ' ticker--still'}`}>
      {/* Before the lines, so the keyboard reaches it first; it stands at the band's right end. */}
      {rolling && (
        <button type="button" className="ticker__hold" aria-label="Pause the ticker" aria-pressed={held} onClick={() => setHeld((value) => !value)}>
          <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
            {held ? <path d="M7 4.5L19.5 12L7 19.5Z" /> : <path d="M6.5 5H10.5V19H6.5ZM13.5 5H17.5V19H13.5Z" />}
          </svg>
        </button>
      )}
      {taped && (
        <div
          className={`ticker__tape${active && !held && !touching ? '' : ' is-paused'}`}
          aria-hidden="true"
          onPointerDown={(event) => event.pointerType === 'touch' && setTouching(true)}
          onPointerUp={() => setTouching(false)}
          onPointerCancel={() => setTouching(false)}
        >
          <div ref={track} className={`ticker__track${rolling ? ' is-rolling' : ''}`} style={rolling ? { animationDuration: `${duration}ms` } : undefined}>
            {copy(0)}
            {copy(1)}
          </div>
        </div>
      )}
      <nav className="ticker__list" aria-label={label}>
        <ul role="list">
          {families.map((family) => (
            <li key={family.group.id} className="ticker__family">
              <a className="ticker__label" href={hrefOfGroup(family.group)}>
                {family.group.short}
              </a>
              <ul role="list">
                {family.rows.map((row) => (
                  <li key={row.id}>
                    <a className="ticker__item" href={row.href}>
                      <span className="ticker__pair" data-shared="loop-title">
                        <Txt>{row.title}</Txt>
                      </span>{' '}
                      {/* On flaps like the tape's, so the list sets to the same widths as a run of the tape. */}
                      <span className="ticker__apr">
                        <Flap value={row.aprText} className="flap--data" />%
                      </span>{' '}
                      <span className="ticker__lev">{row.leverageText}</span>{' '}
                      <span className="sr-only">health {row.healthText}, </span>
                      <HealthMark tone={row.tone} className="ticker__tone" />
                    </a>
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ul>
      </nav>
    </div>
  );
}

/** One run of the tape: every family's label and lines. */
function Lines({ families }: { families: TickerFamily[] }) {
  return (
    <>
      {families.map((family) => (
        <span className="ticker__run" key={family.group.id}>
          <a className="ticker__label" href={hrefOfGroup(family.group)} tabIndex={-1}>
            {family.group.short}
          </a>
          {family.rows.map((row) => (
            <a className="ticker__item" href={row.href} tabIndex={-1} key={row.id}>
              <span className="ticker__pair" data-shared="loop-title">
                <Txt>{row.title}</Txt>
              </span>
              <span className="ticker__apr">
                <Flap value={row.aprText} className="flap--data" />%
              </span>
              <span className="ticker__lev">{row.leverageText}</span>
              <HealthMark tone={row.tone} className="ticker__tone" />
            </a>
          ))}
        </span>
      ))}
    </>
  );
}

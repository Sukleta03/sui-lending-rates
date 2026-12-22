import { useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { reducedMotion } from '../motion/prefers.ts';
import './ChoiceTabs.css';

/**
 * ChoiceTabs: a filter or a choice set as a paper's section tabs. Mono capitals in a row of 44 px
 * tabs between hairline column rules, on a heavy rule; the tab in force is printed reversed, on a
 * plate of ink that slides under the row to the tab chosen (transform only). Each tab is a button
 * with aria-pressed inside a labelled group, so the choice is read out as a set of toggles.
 *
 * Without scripts (or before the plate is measured) the tab in force carries its own ink.
 *
 *   <ChoiceTabs label="Kind of loop" options={view.scopes} onChoose={setScope} />
 *   <ChoiceTabs label="Coin you start with" legend="I hold" size="s" options={…} render={(o) => …} />
 */

export interface ChoiceTab<T> {
  id: T;
  label: string;
  pressed: boolean;
}

export interface ChoiceTabsProps<T> {
  /** The group's accessible name. */
  label: string;
  /** Words printed before the tabs (the visible label of the group). */
  legend?: string;
  options: ReadonlyArray<ChoiceTab<T>>;
  onChoose: (id: T) => void;
  /** What a tab shows; its label when omitted. */
  render?: (option: ChoiceTab<T>) => ReactNode;
  /** 'm' section tabs, 's' smaller chips (coins). */
  size?: 'm' | 's';
  className?: string;
}

export default function ChoiceTabs<T>({ label, legend, options, onChoose, render, size = 'm', className = '' }: ChoiceTabsProps<T>) {
  const row = useRef<HTMLDivElement>(null);
  const [plate, setPlate] = useState<{ x: number; y: number; w: number; h: number } | null>(null);
  const [moved, setMoved] = useState(false);
  const pressedIndex = options.findIndex((option) => option.pressed);

  useLayoutEffect(() => {
    const element = row.current;
    if (!element) return;
    const measure = () => {
      const button = element.querySelectorAll<HTMLElement>('.tabs__tab')[pressedIndex];
      setPlate(button ? { x: button.offsetLeft, y: button.offsetTop, w: button.offsetWidth, h: button.offsetHeight } : null);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [pressedIndex, options.length]);

  const choose = (id: T) => {
    if (!reducedMotion()) setMoved(true);
    onChoose(id);
  };

  const style = plate ? ({ '--plate-x': `${plate.x}px`, '--plate-y': `${plate.y}px`, '--plate-w': plate.w, '--plate-h': `${plate.h}px` } as CSSProperties) : undefined;
  return (
    <div className={`tabs tabs--${size} ${className}`.trim()} role="group" aria-label={label}>
      {legend && (
        <span className="tabs__legend" aria-hidden="true">
          {legend}
        </span>
      )}
      <div ref={row} className={`tabs__row${plate ? ' has-plate' : ''}${moved ? ' is-moved' : ''}`} style={style}>
        {plate && <span className="tabs__plate" aria-hidden="true" />}
        {options.map((option) => (
          <button key={String(option.id)} type="button" className="tabs__tab" aria-pressed={option.pressed} onClick={() => choose(option.id)}>
            {render ? render(option) : option.label}
          </button>
        ))}
      </div>
    </div>
  );
}

import { useId, useRef } from 'react';
import { useDrawOnView } from '../motion/draw.ts';
import './Stamp.css';

/**
 * Stamp: the paper's one round mark, inked in blue at a slant: a label running round the ring and
 * a short text in the middle. It is pressed onto the page the first time it is seen.
 *
 *   <Stamp label="Coming next" text="Open a loop in one transaction" />
 */
export default function Stamp({ label, text }: { label: string; text: string }) {
  const id = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const ref = useRef<HTMLDivElement>(null);
  useDrawOnView(ref);
  const ring = `${label.toUpperCase()} · ${label.toUpperCase()} · `;
  const words = text.split(' ');
  // The middle text in up to three lines of similar length.
  const lines: string[] = [];
  const per = Math.ceil(text.length / 3);
  for (const word of words) {
    const last = lines[lines.length - 1];
    if (last !== undefined && (last + ' ' + word).length <= per + 3) lines[lines.length - 1] = `${last} ${word}`;
    else lines.push(word);
  }
  return (
    <div ref={ref} className="stamp" data-draw="">
      <p className="sr-only">
        {label}: {text}
      </p>
      <svg viewBox="0 0 200 200" aria-hidden="true" focusable="false">
        <defs>
          <path id={`${id}-ring`} d="M100 100m-74 0a74 74 0 1 1 148 0a74 74 0 1 1 -148 0" />
        </defs>
        <circle cx="100" cy="100" r="96" className="stamp__edge" />
        <circle cx="100" cy="100" r="60" className="stamp__inner" />
        <text className="stamp__ring">
          <textPath href={`#${id}-ring`} startOffset="0" textLength={465}>
            {ring}
          </textPath>
        </text>
        <text className="stamp__text" x="100" y={100 - (lines.length - 1) * 10 + 5} textAnchor="middle">
          {lines.map((line, i) => (
            <tspan key={i} x="100" dy={i === 0 ? 0 : 20}>
              {line}
            </tspan>
          ))}
        </text>
      </svg>
    </div>
  );
}

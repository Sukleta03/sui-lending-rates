import type { CSSProperties } from 'react';
import type { ResultPartsView } from '../core/views/loop/page.ts';
import { typeset } from '../lib/typeset.ts';
import Flap from '../ui/Flap.tsx';
import './ResultLedger.css';

/**
 * ResultLedger: where a position's yearly result comes from, as a printed waterfall that is also
 * the ledger. One line per part (the core's parts and shares): the label, a bar on the shared
 * scale that starts where the line above ended, and the signed figure; what is earned in ink (the
 * bonus in the blue halftone), what is paid as an ink hatch stepping back; the total under a heavy
 * rule, "You keep", in solid blue from zero. Bars slide (their clip-path) when the leverage changes;
 * figures flap.
 *
 * A table to screen readers (label, figure); the bars are decoration.
 *
 *   <ResultLedger parts={view.parts} />
 */
export default function ResultLedger({ parts }: { parts: ResultPartsView }) {
  let at = 0;
  const lines = parts.parts.map((part) => {
    const share = Math.min(1, Math.max(0, part.share));
    const from = part.tone === 'plus' ? at : Math.max(0, at - share);
    const to = part.tone === 'plus' ? Math.min(1, at + share) : at;
    at = part.tone === 'plus' ? to : from;
    return { ...part, from, to };
  });
  const fix = (value: number) => Math.round(value * 1e4) / 1e4;

  return (
    <table className="ledger">
      <caption className="sr-only">{parts.heading}</caption>
      <tbody>
        {lines.map((line) => (
          <tr key={line.label} className={`ledger__line ledger__line--${line.kind}`}>
            <th scope="row" className="ledger__label">
              {line.label}
            </th>
            <td className="ledger__bar" aria-hidden="true">
              <span className="ledger__track">
                <span className="ledger__ink" style={{ '--from': fix(line.from), '--to': fix(line.to) } as CSSProperties} />
              </span>
            </td>
            <td className="ledger__figure">
              <Flap value={typeset(line.text)} className="flap--data" />
            </td>
          </tr>
        ))}
        <tr className={`ledger__line ledger__line--net${parts.net.value < 0 ? ' is-negative' : ''}`}>
          <th scope="row" className="ledger__label">
            {parts.net.label}
          </th>
          <td className="ledger__bar" aria-hidden="true">
            <span className="ledger__track">
              <span className="ledger__ink" style={{ '--from': 0, '--to': fix(Math.min(1, Math.max(0, parts.net.share))) } as CSSProperties} />
            </span>
          </td>
          <td className="ledger__figure">
            <Flap value={typeset(parts.net.text)} className="flap--data" />
          </td>
        </tr>
      </tbody>
    </table>
  );
}

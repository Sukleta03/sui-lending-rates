import { RATE_BOARD } from '../../core/views/earn/copy.ts';
import { useRateBoard } from '../../core/views/earn/hooks.ts';
import { pageRates } from '../../lib/page-rates.ts';
import Flap from '../Flap.tsx';
import './RateBoard.css';

/**
 * The head of /earn: a bank's front engraved as the home page's explainer draws it (hatched
 * pediment, frieze with dentils, fluted columns, steps), and in its window a rate board: each of the
 * largest coins (of SUI's staking tokens, the one that pays the most) with the best rate any app pays for it, in split-flap figures (`rateBoardView`).
 * It names no app and counts none, so the drawing holds whatever apps are read; the figures follow
 * the 60 s refresh and flip when they change. The highest is printed in blue, the one the page's
 * dated sentence names. Each coin links to its page, or to its table further down the page.
 *
 * The drawing is one SVG (decorative); the frieze's words and the rows are text laid over it, placed
 * in percentages of the drawing and sized in container units, so they keep to the window at any
 * width. The window is drawn for `RATE_CARDS` (6) rows: more would need a taller window.
 */

// ---------- the drawing (viewBox 400 × 256) ----------
const VB_W = 400;
const VB_H = 256;
const CX = 200;
const W = 300;
const X0 = CX - W / 2;
const X1 = CX + W / 2;
/** The top of the frieze, the floor of the hall and the ground. */
const TOP = 40;
const FLOOR = 226;
const GROUND = 242;
/** The board, hung between the inner columns. */
const BOARD = { x0: X0 + 48, x1: X1 - 50, y0: TOP + 30, y1: FLOOR - 8 };
const FRIEZE = { x0: X0 - 4, x1: X1 + 4, y0: TOP + 4, y1: TOP + 18 };
/** Where the frieze's words go: above its dentils. */
const LETTERING = { ...FRIEZE, y0: TOP + 4.5, y1: TOP + 14.5 };
const COLUMNS = [X0 + 10, X0 + 30, X1 - 42, X1 - 22];

const dentils = Array.from({ length: Math.floor(W / 6.2) }, (_, k) => `M${(X0 + 2 + k * 6.2).toFixed(1)} ${TOP + 15}V${TOP + 18}`).join('');
const shafts = COLUMNS.map((c) => `M${c} ${TOP + 22}V${FLOOR}M${c + 12} ${TOP + 22}V${FLOOR}`).join('');
const flutes = COLUMNS.map((c) => [3, 6, 9].map((d) => `M${c + d} ${TOP + 25}V${FLOOR - 3}`).join('')).join('');

type Box = { x0: number; x1: number; y0: number; y1: number };

/** A box of the drawing as a CSS placement over it. */
const place = (box: Box) => ({
  left: `${(box.x0 / VB_W) * 100}%`,
  width: `${((box.x1 - box.x0) / VB_W) * 100}%`,
  top: `${(box.y0 / VB_H) * 100}%`,
  height: `${((box.y1 - box.y0) / VB_H) * 100}%`,
});

/** A box of the drawing as a rectangle's attributes, `inset` inside it. */
const rectOf = (box: Box, inset = 0) => ({
  x: box.x0 + inset,
  y: box.y0 + inset,
  width: box.x1 - box.x0 - 2 * inset,
  height: box.y1 - box.y0 - 2 * inset,
});

function Facade() {
  return (
    <svg className="board__drawing" viewBox={`0 0 ${VB_W} ${VB_H}`} aria-hidden="true" focusable="false">
      {/* The ground, engraved: a firm line and a few strokes of texture under it. */}
      <path className="board__line" d={`M0 ${GROUND}H${VB_W}`} />
      <path className="board__fine" d={`M70 ${GROUND + 5}H140M170 ${GROUND + 5}H392M210 ${GROUND + 10}H330`} />
      {/* Steps. */}
      <rect className="board__paper board__line" x={X0 + 6} y={FLOOR} width={W - 12} height="5" />
      <rect className="board__paper board__line" x={X0 + 2} y={FLOOR + 5} width={W - 4} height="5" />
      <rect className="board__hatch board__line" x={X0 - 3} y={FLOOR + 10} width={W + 6} height="6" />
      {/* Columns: capitals, shafts, fluting. */}
      {COLUMNS.map((c) => (
        <rect key={c} className="board__paper board__line" x={c - 2} y={TOP + 18} width="16" height="4" />
      ))}
      <path className="board__line" d={shafts} />
      <path className="board__fine" d={flutes} />
      {/* The board's frame: a double rule. */}
      <rect className="board__paper board__line" {...rectOf(BOARD)} />
      <rect className="board__fine" {...rectOf(BOARD, 3)} />
      {/* Entablature: the frieze, its dentils, the hatched pediment. */}
      <rect className="board__paper board__line" {...rectOf(FRIEZE)} />
      <path className="board__fine" d={dentils} />
      <path className="board__paper board__line" d={`M${X0 - 10} ${TOP + 4}L${CX} ${TOP - 34}L${X1 + 10} ${TOP + 4}Z`} />
      <path className="board__hatch" d={`M${X0 + 8} ${TOP + 1}L${CX} ${TOP - 27}L${X1 - 8} ${TOP + 1}Z`} />
    </svg>
  );
}

export default function RateBoard() {
  const rows = useRateBoard(pageRates());
  return (
    <figure className="board">
      <Facade />
      <figcaption className="board__frieze" style={place(LETTERING)}>
        {RATE_BOARD.title}
      </figcaption>
      <div className="board__window" style={place(BOARD)}>
        {rows.length === 0 ? (
          <p className="board__empty">{RATE_BOARD.empty}</p>
        ) : (
          <ol className="board__rows" role="list">
            {rows.map((row) => (
              <li key={row.symbol} className={`board__row${row.best ? ' is-best' : ''}`}>
                <a className="board__coin" href={row.href}>
                  {row.symbol}
                </a>
                <span className="board__dots" aria-hidden="true" />
                <Flap value={row.rateText} className="flap--data board__rate" mount="view" />
                {row.best && <span className="sr-only"> ({RATE_BOARD.highest})</span>}
              </li>
            ))}
          </ol>
        )}
      </div>
    </figure>
  );
}

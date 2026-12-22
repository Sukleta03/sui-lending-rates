import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import type { DiagramCoin, DiagramView } from '../core/views/loop/overview.ts';
import type { SpreadApp } from '../core/views/loop/position.ts';
import { reducedMotion } from '../motion/prefers.ts';
import { useActive } from '../motion/active.ts';
import Flap from '../ui/Flap.tsx';
import { AppIcon, CoinIcon, LogoName } from '../ui/Logo.tsx';
import './MoneyPath.css';

/**
 * MoneyPath: the path of the money as an infographic plate across the full width of its frame.
 * Each pile of coins is a station (the coin's logo large, its symbol, what it is and in which app,
 * how much of it sits there at the amount and leverage chosen, with a bar on one scale of dollars:
 * deposits solid ink, loans an ink hatch); the moves between them are written over the arrows (the
 * core's steps). When the money comes back (a loop), a return line runs under the stations back to
 * the first, with the core's "repeats"; a relay is a line that ends.
 *
 * Coins ride the drawn lines only (the arrows and the return), never over words: small coin discs
 * of the coin that arrives at the end of each line, more of them and faster as the leverage rises.
 * They run only while the plate is on screen and the tab is visible; with reduced motion they stand
 * still, evenly spaced. A station with nothing in it (at ×1 nothing is borrowed) is printed hollow
 * with a dash for its amount, the lines into it dashed, and no coin moves. The plate is a list in
 * reading order for screen readers; the coins are decoration. A coin's symbol (and its logo, for the
 * pointer) leads to the coin's page where it has one, the app's line to the app's page.
 *
 *   <MoneyPath diagram={view.diagram} spread={position.spread} fill={leverage.fill} usdOf={…} />
 */

const MONEY_PATH_WORDS = {
  /** The amount of an empty station. */
  none: '—',
} as const;

/** The least run of line per coin in transit, in px (a coin is 18 px across). */
const TOKEN_ROOM = 40;

export interface MoneyPathProps {
  diagram: DiagramView;
  spread: SpreadApp[];
  /** The leverage's share of its range, 0 to 1. */
  fill: number;
  /** A pile's value in dollars, from its amount in coins (puts the bars on one scale). */
  usdOf: (protocol: string, symbol: string, amount: number) => number;
}

interface Station {
  coin: DiagramCoin;
  /** The moves on the arrow that leaves this station; null for the last of a line. */
  next: string | null;
  amountText: string | null;
  usd: number;
}

/** The stations, the moves between them and the moves of the return. */
function stationsOf(diagram: DiagramView, spread: SpreadApp[], usdOf: MoneyPathProps['usdOf']): { stations: Station[]; back: string | null } {
  const pile = (coin: DiagramCoin) => {
    const app = spread.find((candidate) => candidate.protocol === coin.protocol);
    const line = app?.lines.find((candidate) => candidate.symbol === coin.label && candidate.side === (coin.borrowed ? 'debt' : 'deposit'));
    return line ? { text: line.text, usd: usdOf(coin.protocol, coin.label, line.amount) } : { text: null, usd: 0 };
  };
  const coins: DiagramCoin[] = [];
  const moves: string[][] = [];
  const leading: string[] = [];
  for (const stop of diagram.stops) {
    if (stop.kind === 'action') {
      if (coins.length === 0) leading.push(stop.label);
      else moves[coins.length - 1]!.push(stop.label);
      continue;
    }
    coins.push(stop);
    moves.push([]);
  }
  if (!diagram.closed && diagram.chain.length > 0) {
    // A line: the chain carries the moves written before each coin.
    const stations = diagram.chain.map((link, i) => {
      const found = pile(link.coin);
      return { coin: link.coin, next: diagram.chain[i + 1]?.arrowLabel ?? null, amountText: found.text, usd: found.usd };
    });
    return { stations, back: null };
  }
  const stations = coins.map((coin, i) => {
    const found = pile(coin);
    const last = i === coins.length - 1;
    return { coin, next: last ? null : moves[i]!.join(', ') || null, amountText: found.text, usd: found.usd };
  });
  const back = [...(moves[coins.length - 1] ?? []), ...leading];
  return { stations, back: back.length > 0 ? back.join(', ') : null };
}

/** A drawn line the coins ride: its points in px of the plate, and the coin that arrives at its end. */
interface Track {
  points: Array<[number, number]>;
  symbol: string;
}

/** The arrows and the return line as tracks, measured from the drawing (the arrowheads left off). */
function tracksOf(plate: HTMLElement, stations: Station[]): Track[] {
  const origin = plate.getBoundingClientRect();
  const rel = (x: number, y: number): [number, number] => [Math.round((x - origin.left) * 10) / 10, Math.round((y - origin.top) * 10) / 10];
  const head = 9;
  const tracks: Track[] = [];
  plate.querySelectorAll<HTMLElement>('.path__arrow').forEach((arrow, i) => {
    const box = arrow.getBoundingClientRect();
    const symbol = stations[i + 1]?.coin.label ?? stations[0]!.coin.label;
    if (box.width >= box.height) tracks.push({ points: [rel(box.left, box.top + 1), rel(box.right - head, box.top + 1)], symbol });
    else tracks.push({ points: [rel(box.left + 1, box.top), rel(box.left + 1, box.bottom - head)], symbol });
  });
  const back = plate.querySelector<HTMLElement>('.path__return-line');
  if (back) {
    const box = back.getBoundingClientRect();
    const symbol = stations[0]!.coin.label;
    const opensUp = getComputedStyle(back).borderTopWidth === '0px';
    tracks.push({
      symbol,
      points: opensUp
        ? // Under the row: down from the last station, along, up into the first.
          [rel(box.right - 1, box.top), rel(box.right - 1, box.bottom - 1), rel(box.left + 1, box.bottom - 1), rel(box.left + 1, box.top + head)]
        : // Phones, up the right-hand side: out from the last station, up, back into the first.
          [rel(box.left, box.bottom - 1), rel(box.right - 1, box.bottom - 1), rel(box.right - 1, box.top + 1), rel(box.left + head, box.top + 1)],
    });
  }
  return tracks;
}

/** Where along a track a distance falls. */
function pointOn(points: Array<[number, number]>, distance: number): [number, number] {
  let left = distance;
  for (let i = 1; i < points.length; i++) {
    const [x0, y0] = points[i - 1]!;
    const [x1, y1] = points[i]!;
    const length = Math.hypot(x1 - x0, y1 - y0);
    if (left <= length || i === points.length - 1) {
      const t = length > 0 ? Math.min(1, left / length) : 0;
      return [x0 + (x1 - x0) * t, y0 + (y1 - y0) * t];
    }
    left -= length;
  }
  return points[0]!;
}

function lengthOf(points: Array<[number, number]>): number {
  let total = 0;
  for (let i = 1; i < points.length; i++) total += Math.hypot(points[i]![0] - points[i - 1]![0], points[i]![1] - points[i - 1]![1]);
  return total;
}

export default function MoneyPath({ diagram, spread, fill, usdOf }: MoneyPathProps) {
  const plate = useRef<HTMLDivElement>(null);
  const layer = useRef<HTMLDivElement>(null);
  const active = useActive(plate);
  const [tracks, setTracks] = useState<Track[]>([]);
  const { stations, back } = useMemo(() => stationsOf(diagram, spread, usdOf), [diagram, spread, usdOf]);
  const most = Math.max(...stations.map((station) => station.usd), 1e-9);
  // Nothing borrowed (×1): no coin moves.
  const idle = stations.some((station) => station.amountText === null || station.usd <= 0);
  const level = Math.min(1, Math.max(0, fill));
  const perTrack = idle ? 0 : 1 + Math.round(level * 3);
  const speed = 34 + 110 * level;

  // The route's shape (not the amounts): a slider move keeps the coins running.
  const route = `${diagram.closed}:${stations.map((station) => station.coin.label).join('/')}`;
  const stationsNow = useRef(stations);
  stationsNow.current = stations;

  // The tracks are measured from the drawing once laid out, and again when the plate resizes.
  useLayoutEffect(() => {
    const element = plate.current;
    if (!element) return;
    const measure = () => setTracks(tracksOf(element, stationsNow.current));
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [route]);

  // The speed and the number of coins follow the slider through refs: a drag must not restart the
  // loop (that would send every coin back to its start), only change how fast the next frame moves.
  const speedNow = useRef(speed);
  const perTrackNow = useRef(perTrack);
  speedNow.current = speed;
  perTrackNow.current = perTrack;
  const travelled = useRef(0);
  const replace = useRef<(() => void) | null>(null);

  // The coins: each rides its own track from start to end, fading in and out at the ends.
  useEffect(() => {
    const group = layer.current;
    if (!group || tracks.length === 0 || idle) return;
    const lengths = tracks.map((track) => lengthOf(track.points));
    // A short track (a phone's arrow) carries fewer coins: they never overlap.
    const place = (distance: number) => {
      // Read each frame: the slider adds or removes coins without restarting this loop.
      const tokens = group.querySelectorAll<HTMLElement>('.path__token');
      const counts = lengths.map((length) => Math.min(perTrackNow.current, Math.max(1, Math.floor(length / TOKEN_ROOM))));
      tokens.forEach((token) => {
        const t = Number(token.dataset.track);
        const k = Number(token.dataset.k);
        const length = lengths[t] ?? 0;
        const many = counts[t] ?? 0;
        if (length <= 0 || k >= many) {
          token.style.opacity = '0';
          return;
        }
        const d = (((distance + (k * length) / many) % length) + length) % length;
        const [x, y] = pointOn(tracks[t]!.points, d);
        const edge = Math.min(d, length - d);
        token.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
        token.style.opacity = String(Math.min(1, edge / 14).toFixed(2));
      });
    };
    if (travelled.current === 0) travelled.current = lengths.reduce((a, b) => Math.min(a, b), Infinity) / (perTrackNow.current * 2);
    place(travelled.current);
    replace.current = () => place(travelled.current);
    if (!active || reducedMotion()) return () => { replace.current = null; };
    let frame = 0;
    let last: number | null = null;
    const tick = (now: number) => {
      // The distance adds up frame by frame at the speed of that moment: a change of speed bends the
      // pace from here on and never moves a coin back.
      if (last !== null) travelled.current += (Math.min(now - last, 100) / 1000) * speedNow.current;
      last = now;
      place(travelled.current);
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(frame);
      replace.current = null;
    };
  }, [tracks, active, idle]);

  // With the loop at rest the coins still follow the slider's count.
  useEffect(() => {
    replace.current?.();
  }, [perTrack]);

  const style = { '--n': stations.length } as CSSProperties;

  return (
    <div ref={plate} className={`path${idle ? ' is-idle' : ''}`} style={style}>
      <ol className="path__row">
        {stations.map((station, i) => {
          const empty = station.amountText === null || station.usd <= 0;
          return (
            <li
              key={`${station.coin.protocol}${station.coin.label}${i}`}
              className={`path__station${station.coin.borrowed ? ' is-borrowed' : ''}${empty ? ' is-empty' : ''}${stations[i + 1] && (stations[i + 1]!.amountText === null || stations[i + 1]!.usd <= 0) ? ' leads-empty' : ''}`}
            >
              <span className="path__icon">
                <CoinIcon symbol={station.coin.label} size="l" decorative href={station.coin.coinHref} />
              </span>
              <span className="path__coin">
                {station.coin.coinHref ? (
                  <a className="hit" href={station.coin.coinHref}>
                    {station.coin.label}
                  </a>
                ) : (
                  station.coin.label
                )}
              </span>
              <LogoName href={station.coin.appHref} className="path__caption" icon={<AppIcon protocol={station.coin.protocol} size="s" decorative />}>
                {station.coin.caption}
              </LogoName>
              <span className="path__pile">
                <Flap value={station.amountText ?? MONEY_PATH_WORDS.none} className="flap--head path__amount" />
                <span className="path__bar" aria-hidden="true">
                  <span className="path__bar-ink" style={{ '--share': Math.round((station.usd / most) * 1e4) / 1e4 } as CSSProperties} />
                </span>
              </span>
              {station.next !== null && (
                <span className="path__edge">
                  <span className="path__move">{station.next}</span>
                  <span className="path__arrow" aria-hidden="true" />
                </span>
              )}
            </li>
          );
        })}
      </ol>
      {diagram.closed && (
        <p className="path__return">
          <span className="path__return-line" aria-hidden="true" />
          <span className="path__return-words">
            {back && <span className="path__move">{back}</span>}
            {diagram.repeatsLabel && <span className="path__repeats">↺ {diagram.repeatsLabel}</span>}
          </span>
        </p>
      )}
      <div ref={layer} className="path__coins" aria-hidden="true">
        {tracks.flatMap((track, t) =>
          Array.from({ length: perTrack }, (_, k) => (
            <span key={`${t}-${k}`} className="path__token" data-track={t} data-k={k}>
              <CoinIcon symbol={track.symbol} size="s" decorative />
            </span>
          )),
        )}
      </div>
    </div>
  );
}

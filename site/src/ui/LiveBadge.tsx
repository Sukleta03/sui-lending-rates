import type { SiteRates } from '../core/backend.ts';
import { stamp, stampIso, type DatedText } from '../core/data/format.ts';
import { useRates } from '../core/data/store.ts';
import { LIVE_WITHIN_MS, useLiveBadge, type LiveBadgeView } from '../core/views/chrome.ts';
import { pageRates } from '../lib/page-rates.ts';
import { typeset } from '../lib/typeset.ts';
import { WrongNumber } from './report/WrongNumber.tsx';
import { badgeWords } from './LiveBadge.words.ts';
import './LiveBadge.css';

/**
 * How fresh the rates on the page are, in three states of one mark:
 * - `live` (published within seven minutes (LIVE_WITHIN_MS)): a solid blue square and the rates' age, "3 min ago"; a
 *   fuse under it burns down over those seven minutes and a fresh file refills it.
 * - `stale` (older): a small clock in ink-2 (ring and two hands), the rates' date and time.
 * - `waiting` (server, before the clock starts): the hollow square alone.
 *
 * `LiveBadge` is the compact badge of the running head (the core's short text). The edition line
 * (EditionBar) composes the same mark and words into its last item.
 *
 * `RatesTime` and `Dated` print the rates' time in page text, readable by machines too:
 *   <time datetime="2026-12-10T20:02:25Z">10 Dec 2026, 20:02 UTC</time>
 */

export type LiveState = 'live' | 'stale' | 'waiting';

export function liveStateOf(badge: LiveBadgeView): LiveState {
  if (badge.live) return 'live';
  return badge.ageSeconds === null ? 'waiting' : 'stale';
}

/** The mark alone: solid square (live), clock (stale), hollow square (waiting). Decorative: the words say it. */
export function LiveMark({ state }: { state: LiveState }) {
  return <span className={`live-mark live-mark--${state}`} aria-hidden="true" />;
}

/** The fraction of the live window still left, for the fuse. */
function fuseLeft(badge: LiveBadgeView): number {
  return badge.live && badge.ageSeconds !== null ? Math.max(0, 1 - (badge.ageSeconds * 1000) / LIVE_WITHIN_MS) : 0;
}

export function Fuse({ badge }: { badge: LiveBadgeView }) {
  if (!badge.live) return null;
  return <span className="live-fuse" aria-hidden="true" style={{ transform: `scaleX(${fuseLeft(badge)})` }} />;
}

export default function LiveBadge() {
  const badge = useLiveBadge(pageRates());
  return <LiveBadgeFace badge={badge} />;
}

/**
 * The compact badge for a given state (the running head; the styleguide shows each state). The short
 * words are shown and the rest of the full text sits among them, sr-only (LiveBadge.words.ts), so
 * each word is printed once.
 */
export function LiveBadgeFace({ badge }: { badge: LiveBadgeView }) {
  const state = liveStateOf(badge);
  const words = badgeWords(badge.text, badge.shortText);
  const shown = (text: string) => (badge.live ? text : <time dateTime={stampIso(badge.updatedAtMs)}>{text}</time>);
  return (
    <p className={`live live--${state}`}>
      <LiveMark state={state} />
      {words ? (
        <span className="live__words">
          {words.head}
          {words.extra && <span className="sr-only">{words.extra}</span>}
          {shown(words.tail)}
        </span>
      ) : (
        <>
          <span className="live__words" aria-hidden="true">
            {shown(badge.shortText)}
          </span>
          <span className="sr-only">{badge.text}</span>
        </>
      )}
      <Fuse badge={badge} />
    </p>
  );
}

/** The rates' time as the page prints it, in a <time> element: "10 Dec 2026, 20:02 UTC". */
export function RatesTime({ atMs }: { atMs: number }) {
  return <time dateTime={stampIso(atMs)}>{stamp(atMs)}</time>;
}

/**
 * A page's dated sentence worked out anew from each minute's rates, so that it never names another
 * figure than the tables under it. Each page wraps it with its own sentence (`BorrowAsOf`).
 */
export function LiveDated({ sentence }: { sentence: (rates: SiteRates) => DatedText }) {
  return <Dated text={sentence(useRates(pageRates()))} />;
}

/**
 * A dated sentence of the core (`DatedText`), its time in a <time> element; `atMs` puts a later time of the same figures in.
 * It ends with "Wrong number?": the page's dated answer is the line a reader reports (ui/report).
 */
export function Dated({ text, atMs = text.atMs }: { text: DatedText; atMs?: number }) {
  return (
    <>
      {typeset(text.before)}
      <RatesTime atMs={atMs} />
      {typeset(text.after)}
      <WrongNumber />
    </>
  );
}

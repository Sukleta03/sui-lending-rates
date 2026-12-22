import { useEffect, useRef, useState } from 'react';
import { dayText } from '../core/data/format.ts';
import { useRates } from '../core/data/store.ts';
import { useLiveBadge } from '../core/views/chrome.ts';
import { editionDate, editionTime } from '../lib/edition.ts';
import { pageRates } from '../lib/page-rates.ts';
import { useEpoch } from '../lib/store.ts';
import Flap from './Flap.tsx';
import { refreshAnnouncement } from './EditionBar.announce.ts';
import { Fuse, liveStateOf, LiveMark } from './LiveBadge.tsx';
import './EditionBar.css';

/**
 * The edition line over the nameplate, one line ending in the live mark:
 *   EPOCH 1336 EDITION · THURSDAY 10 DECEMBER 2026 · ■ RATES AS OF 17:01 UTC · 3 MIN AGO
 * The epoch is the last day of history.json (the build's, then whatever an island has loaded); the
 * day and the time are those of the rates, in UTC. While the rates are fresh their age
 * follows the time and the fuse burns under it; older rates keep the clock mark and the time.
 * When the rates refresh the time flaps to its new value; a polite live region says so on the first
 * refresh only, never once a minute.
 * Phones set it as two deliberate lines: the edition, then the date and the time; the inside pages (Masthead.astro)
 * set it as one line, "10 DEC · 17:01 UTC · 3 MIN AGO", which fits with the age in it, so its arrival moves nothing;
 * tablets drop the epoch and "Rates as of" for the same reason.
 */
export default function EditionBar({ epoch: buildEpoch }: { epoch: number | null }) {
  const initial = pageRates();
  const rates = useRates(initial);
  const badge = useLiveBadge(initial);
  const epoch = useEpoch(buildEpoch);
  const at = rates.updatedAtMs;
  const state = liveStateOf(badge);
  const announced = useAnnouncement(at);

  return (
    <div className="edition">
      <p className="edition__line">
        {epoch !== null && (
          <span className="edition__group">
            <span className="edition__item">
              Epoch <Flap value={String(epoch)} className="flap--data" /> <span>edition</span>
            </span>
          </span>
        )}
        <span className="edition__group">
          <span className="edition__item edition__date">
            <time dateTime={new Date(at).toISOString()}>
              {/* One text copy of the date (the long form); the phones' short form is drawn from data-text. */}
              <span className="edition__long">{editionDate(at)}</span>
              <span className="edition__short" aria-hidden="true" data-text={dayText(at)} />
            </time>
          </span>
          <span className={`edition__item edition__rates edition__rates--${state}`}>
            <LiveMark state={state} /> <span className="edition__words">Rates as of </span>
            <Flap value={editionTime(at)} className="flap--data" /> UTC
          </span>
          {state === 'live' && (
            <span className="edition__item">
              {badge.shortText}
              <Fuse badge={badge} />
            </span>
          )}
        </span>
      </p>
      <p className="sr-only" aria-live="polite">
        {announced}
      </p>
    </div>
  );
}

/** "Rates as of 17:02 UTC", set once, on the first refresh after load (see refreshAnnouncement). */
function useAnnouncement(at: number): string {
  const first = useRef(at);
  const announced = useRef(false);
  const [text, setText] = useState('');
  useEffect(() => {
    const next = refreshAnnouncement(first.current, at, announced.current, editionTime);
    if (next === null) return;
    announced.current = true;
    setText(next);
  }, [at]);
  return text;
}

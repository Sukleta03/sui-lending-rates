import { useEffect, useState } from 'react';
import { GONE_QUERY } from '../../core/views/loop/address.ts';
import './GoneNotice.css';

/** Said at the head of a family's page to a visitor sent there from a loop that is gone. */
const GONE_TEXT = 'There is no loop at that address now: a pool may be full, a coin may have left its app, or it no longer pays more than a plain deposit.';

/** After it, on a page that lists loops. */
const THE_REST_TEXT = ' These are the loops there are.';

/** The notice, in the browser only (the page is built without a query): `<GoneNotice client:load loops />`; `loops` when the page lists any. */
export default function GoneNotice({ loops }: { loops: boolean }) {
  const [gone, setGone] = useState(false);
  useEffect(() => {
    const [key, value] = GONE_QUERY.slice(1).split('=') as [string, string];
    setGone(new URLSearchParams(window.location.search).get(key) === value);
  }, []);
  return (
    <p className="gone" role="status">
      {gone && <span>{loops ? GONE_TEXT + THE_REST_TEXT : GONE_TEXT}</span>}
    </p>
  );
}

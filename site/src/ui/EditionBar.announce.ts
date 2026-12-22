/**
 * What the edition line's polite live region says when the rates' time becomes `at`: "Rates as of
 * 17:02 UTC" on the first refresh after load (the page has gone live), and nothing on load or on
 * any later refresh, so a screen reader is not interrupted every minute by a bare time. The time
 * itself stays on the line, to be read on demand. `time` writes the time ("17:02", editionTime).
 */
export function refreshAnnouncement(loadedAt: number, at: number, announced: boolean, time: (atMs: number) => string): string | null {
  return at !== loadedAt && !announced ? `Rates as of ${time(at)} UTC` : null;
}

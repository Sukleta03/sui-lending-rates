/// <reference types="vite/client" />
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { loadHistory, sharedHistory } from '../site/src/core/data/store.ts';

/** history.json never takes a day off the page: a cached copy older than the page's build is asked for again. */

const file = (epoch: number) => ({ updatedAtMs: epoch, days: [{ epoch: epoch - 1, atMs: 1 }, { epoch, atMs: 2 }], legs: {}, tokenRates: {} });
const answers = (...epochs: number[]) => {
  const fetched = vi.fn();
  for (const epoch of epochs) fetched.mockResolvedValueOnce({ ok: true, json: async () => file(epoch) });
  vi.stubGlobal('fetch', fetched);
  return fetched;
};
const pageOf = (epoch?: number) => vi.stubGlobal('document', { documentElement: { dataset: epoch === undefined ? {} : { epoch: String(epoch) } } });

beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('loading history.json', () => {
  it('takes a copy as new as the page, or newer, at once', async () => {
    pageOf(1345);
    answers(1345);
    expect((await loadHistory())?.updatedAtMs).toBe(1345);
    answers(1346);
    expect((await loadHistory())?.updatedAtMs).toBe(1346);
  });

  it('asks again past the cache for a copy older than the page, and gives none but the new one', async () => {
    pageOf(1345);
    const fetched = answers(1344, 1344, 1345);
    const loading = loadHistory();
    await vi.runAllTimersAsync();
    expect((await loading)?.updatedAtMs).toBe(1345);
    expect(fetched).toHaveBeenCalledTimes(3);
    expect(fetched.mock.calls[1]![1]).toEqual({ cache: 'reload' });
  });

  it('gives nothing when every copy is older, and the page keeps its own', async () => {
    pageOf(1345);
    answers(1344, 1344, 1344, 1344, 1344);
    const loading = loadHistory();
    await vi.runAllTimersAsync();
    expect(await loading).toBeNull();
  });

  it('is shared by the pages of a tab until one of a newer build comes', async () => {
    pageOf(1345);
    const fetched = answers(1345, 1346);
    const first = sharedHistory();
    expect(sharedHistory()).toBe(first);
    expect((await first)?.updatedAtMs).toBe(1345);
    pageOf(1346);
    expect((await sharedHistory())?.updatedAtMs).toBe(1346);
    // Back on a page of the older build: the newer file serves it too.
    pageOf(1345);
    expect((await sharedHistory())?.updatedAtMs).toBe(1346);
    expect(fetched).toHaveBeenCalledTimes(2);
  });

  it('takes any copy on a page that names no epoch', async () => {
    pageOf();
    answers(1200);
    expect((await loadHistory())?.updatedAtMs).toBe(1200);
  });
});

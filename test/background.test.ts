import { describe, expect, it } from 'vitest';
import { backgroundStep } from '../src/collector/background.ts';

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('backgroundStep', () => {
  it('runs one at a time, once per interval, and tells how a run went once', async () => {
    const step = backgroundStep(100, 100);
    let starts = 0;
    let finish: (note: string) => void = () => {};
    const run = () => {
      starts++;
      return new Promise<string>((resolve) => {
        finish = resolve;
      });
    };
    expect(step(0, run)).toBeUndefined();
    // Due again, but the first run is still going.
    step(200, run);
    expect(starts).toBe(1);

    finish('done');
    await settle();
    expect(step(200, run)).toBe('done');
    expect(starts).toBe(2);
    expect(step(250, run)).toBeUndefined();
  });
});

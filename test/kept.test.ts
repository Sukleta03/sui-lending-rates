import { describe, expect, it } from 'vitest';
import { keptForAnHour } from '../src/chain/kept.ts';

const AT = 1_800_000_000_000;
const MINUTE = 60 * 1000;

describe('keptForAnHour', () => {
  it('finds again an hour later or an hour earlier, not in between', async () => {
    const kept = keptForAnHour<number>();
    let calls = 0;
    const find = async () => ++calls;
    expect(await kept(AT, find)).toEqual({ failed: false, value: 1 });
    expect(await kept(AT + 59 * MINUTE, find)).toEqual({ failed: false, value: 1 });
    expect(await kept(AT + 60 * MINUTE, find)).toEqual({ failed: false, value: 2 });
    // A read of an earlier day is not served by a later day's finding.
    expect(await kept(AT - 60 * MINUTE, find)).toEqual({ failed: false, value: 3 });
  });

  it('returns a refused value without keeping it, and the last kept one with a failure', async () => {
    const kept = keptForAnHour<string>((value) => value !== 'partial');
    const failing = async (): Promise<string> => {
      throw new Error('down');
    };
    expect(await kept(AT, async () => 'partial')).toEqual({ failed: false, value: 'partial' });
    expect(await kept(AT, failing)).toMatchObject({ failed: true, value: undefined });
    await kept(AT, async () => 'whole');
    expect(await kept(AT + 60 * MINUTE, failing)).toMatchObject({ failed: true, value: 'whole' });
  });
});

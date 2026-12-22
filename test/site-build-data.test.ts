import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

let root: string;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'site-build-'));
  mkdirSync(join(root, 'public'));
  vi.spyOn(process, 'cwd').mockReturnValue(root);
  // history.json is read once per build: each test is a build of its own.
  vi.resetModules();
});

afterEach(() => {
  vi.restoreAllMocks();
  rmSync(root, { recursive: true, force: true });
});

const write = (name: string, text: string) => writeFileSync(join(root, 'public', name), text);
const build = () => import('../site/src/core/data/build.ts');

describe('the data files at build time', () => {
  it('stand in with nothing for missing profiles and history, but need the rates', async () => {
    const data = await build();
    expect(data.buildTimeProfiles()).toEqual({ updatedAtMs: 0, suiTvl: [], protocols: [] });
    expect(data.buildTimeHistory()).toBeNull();
    expect(data.buildTimeEpoch()).toBeNull();
    expect(() => data.buildTimeRates()).toThrow('ENOENT');
  });

  it('fail the build when one is cut short, rather than publish pages without it', async () => {
    write('protocols.json', '{"updatedAtMs":1,"protocols":[');
    write('history.json', '{"days":[{"epoch":');
    const data = await build();
    expect(() => data.buildTimeProfiles()).toThrow(SyntaxError);
    expect(() => data.buildTimeHistory()).toThrow(SyntaxError);
  });

  it('read the edition number from the last day of the history', async () => {
    write('history.json', '{"days":[{"epoch":7},{"epoch":8}]}');
    expect((await build()).buildTimeEpoch()).toBe(8);
  });
});

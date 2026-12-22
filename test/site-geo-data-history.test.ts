import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { readHistoryFile, writeHistoryFile } from '../src/history/legs.ts';
import type { SiteHistory } from '../src/site/types.ts';

const history: SiteHistory = {
  updatedAtMs: 1_800_000_000_000,
  days: [{ epoch: 900, atMs: 1_799_900_000_000 }],
  legs: { 'navi|0x2::sui::SUI': [[0.01, 0.002, 0.03, 0.001, 0]] },
  tokenRates: {},
  tokenWindows: {},
  vaultRates: { '0xvault': [1.01] },
};

describe('the history file writer', () => {
  let dir: string | null = null;
  afterEach(() => {
    vi.unstubAllEnvs();
    if (dir !== null) rmSync(dir, { recursive: true, force: true });
    dir = null;
  });

  it('writes the licence of its figures at the top and every field of the history after it', () => {
    dir = mkdtempSync(join(tmpdir(), 'history-'));
    const path = join(dir, 'nested', 'history.json');
    const written = writeHistoryFile(path, history, 'https://rates.example/');
    const file = JSON.parse(readFileSync(path, 'utf8')) as SiteHistory;
    expect(file).toEqual(written);
    expect(Object.keys(file)).toEqual(['license', 'updatedAtMs', 'days', 'legs', 'tokenRates', 'tokenWindows', 'vaultRates']);
    expect(file.license).toEqual({
      name: 'CC BY 4.0',
      url: 'https://creativecommons.org/licenses/by/4.0/',
      attribution: 'Sui APR Compass (https://rates.example)',
      source: 'Read from the Sui blockchain',
    });
    const { license: _license, ...rest } = file;
    expect(rest).toEqual(history);
    // Renamed into place: no temporary file is left.
    expect(readdirSync(join(dir, 'nested'))).toEqual(['history.json']);
    expect(readHistoryFile(path)).toEqual(file);
  });

  it("replaces the licence a history read from an older file carries, and credits the site by name without its address", () => {
    vi.stubEnv('SITE_URL', '');
    dir = mkdtempSync(join(tmpdir(), 'history-'));
    const path = join(dir, 'history.json');
    const old = { license: { name: 'old', url: 'x', attribution: 'y', source: 'z' }, ...history };
    writeHistoryFile(path, old);
    const file = JSON.parse(readFileSync(path, 'utf8')) as SiteHistory;
    expect(Object.keys(file)[0]).toBe('license');
    expect(file.license).toMatchObject({ name: 'CC BY 4.0', attribution: 'Sui APR Compass' });
  });
});

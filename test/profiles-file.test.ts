import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AdminHistory } from '../src/chain/admin-history.ts';
import { profilesLicense, renamedRecalls, updateProfiles } from '../src/profiles/file.ts';
import type { SiteProfiles } from '../src/profiles/types.ts';

const NOW = 1_800_000_000_000;
/** Admin reads fail: the profile keeps what it had, which these tests do not look at. */
const noAdmin = new Proxy({}, { get: () => () => Promise.reject(new Error('offline')) }) as AdminHistory;

/** DefiLlama answers for every app, with one incident and one raise each; `failing` answer 503. */
function llama(failing: (path: string) => boolean) {
  return async (url: string): Promise<Response> => {
    const path = url.replace('https://api.llama.fi', '');
    if (failing(path)) return new Response('busy', { status: 503 });
    if (path === '/hacks') return Response.json([{ defillamaId: '7', date: 1_700_000_000, name: 'old hack', amount: 1000 }]);
    if (path.startsWith('/v2/historicalChainTvl')) return Response.json([]);
    if (path.startsWith('/summary/fees')) return Response.json({ total30d: 5000 });
    return Response.json({
      id: '7',
      name: path,
      chainTvls: { Sui: { tvl: [{ date: 1_700_000_000, totalLiquidityUSD: 100 }] } },
      currentChainTvls: { Sui: 100 },
      // Raises are on the parent listing, not on the lending one.
      raises: path.endsWith('-lending') ? [] : [{ date: 1_650_000_000, amount: 2, round: 'Seed' }],
      // The team's first product went live before the lending app.
      ...(path.endsWith('-lending') ? {} : { tvl: [{ date: 1_600_000_000, totalLiquidityUSD: 5 }] }),
    });
  };
}

describe('changes kept from an earlier run', () => {
  it('no longer call Haedal’s recalls a loss; another app’s booked loss stays one', () => {
    const kept = [{ atMs: 1, digest: 'D', ok: true, actions: [{ kind: 'admin-recall', coins: ['a'] }, { kind: 'loss-recorded', coins: ['a'] }] }];
    expect(renamedRecalls('haedal', kept)[0]!.actions).toEqual([{ kind: 'admin-recall', coins: ['a'] }, { kind: 'recall-short', coins: ['a'] }]);
    expect(renamedRecalls('navi-vaults', kept)).toEqual(kept);
  });
});

describe('updateProfiles', () => {
  let dir: string | null = null;
  afterEach(() => {
    if (dir !== null) rmSync(dir, { recursive: true, force: true });
    dir = null;
  });

  it('fails on a file it cannot read and leaves it as it is', async () => {
    dir = mkdtempSync(join(tmpdir(), 'profiles-'));
    const path = join(dir, 'protocols.json');
    for (const broken of ['{"protocols":[', '{}', 'null']) {
      writeFileSync(path, broken);
      await expect(updateProfiles(path, llama(() => false), NOW, noAdmin)).rejects.toThrow();
      expect(readFileSync(path, 'utf8')).toBe(broken);
    }
  });

  it("keeps an app's last known incidents, raises, team age and fees when only those requests fail", async () => {
    dir = mkdtempSync(join(tmpdir(), 'profiles-'));
    const path = join(dir, 'protocols.json');
    await updateProfiles(path, llama(() => false), NOW, noAdmin);
    const navi = () => (JSON.parse(readFileSync(path, 'utf8')) as SiteProfiles).protocols.find((p) => p.id === 'navi')!;
    // The one DefiLlama answers with, and the one kept by hand.
    const both = ['Volo Vault', 'old hack'];
    expect(navi().incidents.map((incident) => incident.product)).toEqual(both);
    expect(navi().teamSinceMs).toBe(1_600_000_000_000);

    const failing = (path: string) => path === '/hacks' || path === '/protocol/navi-protocol' || path.startsWith('/summary/fees/navi-lending');
    const { problems } = await updateProfiles(path, llama(failing), NOW + 86_400_000, noAdmin);
    expect(navi()).toMatchObject({ fees30dUsd: 5000, revenue30dUsd: 5000 });
    expect(navi().incidents.map((incident) => incident.product)).toEqual(both);
    expect(navi().raises).toHaveLength(1);
    expect(navi().teamSinceMs).toBe(1_600_000_000_000);
    expect(problems).toContain('navi fees30dUsd: DefiLlama /summary/fees/navi-lending?dataType=dailyFees: HTTP 503, last known kept where there is one');
  });

  it('writes the licence at the top: the app facts under CC BY 4.0, the incident summaries and logos credited to DefiLlama', async () => {
    vi.stubEnv('SITE_URL', 'https://rates.example');
    try {
      dir = mkdtempSync(join(tmpdir(), 'profiles-'));
      const path = join(dir, 'protocols.json');
      const { profiles } = await updateProfiles(path, llama(() => false), NOW, noAdmin);
      const written = JSON.parse(readFileSync(path, 'utf8')) as SiteProfiles;
      expect(Object.keys(written)).toEqual(['license', 'updatedAtMs', 'suiTvl', 'protocols']);
      expect(written.license).toEqual(profilesLicense('https://rates.example'));
      expect(profiles.license).toEqual(written.license);
      expect(written.license).toMatchObject({ name: 'CC BY 4.0', url: 'https://creativecommons.org/licenses/by/4.0/', attribution: 'Sui APR Compass (https://rates.example)' });
      expect(written.license!.excluded.map((part) => [part.part, part.owner, part.url])).toEqual([
        ['Incident summaries (protocols[].incidents[].what and .description, where there is no .url)', 'DefiLlama', 'https://defillama.com/hacks'],
        ['App logos shown on the site', 'DefiLlama', 'https://defillama.com'],
      ]);

      // A file written with another licence gets the current one, once, at the top.
      vi.stubEnv('SITE_URL', '');
      await updateProfiles(path, llama(() => false), NOW + 86_400_000, noAdmin);
      const again = JSON.parse(readFileSync(path, 'utf8')) as SiteProfiles;
      expect(Object.keys(again)[0]).toBe('license');
      expect(again.license!.attribution).toBe('Sui APR Compass');
    } finally {
      vi.unstubAllEnvs();
    }
  });
});

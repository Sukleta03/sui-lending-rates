import { describe, expect, it } from 'vitest';
import { profileOf } from '../src/profiles/defillama.ts';
import { PROFILE_FACTS } from '../src/profiles/facts.ts';
import { PROFILE_SOURCES } from '../src/profiles/sources.ts';
import type { SiteIncident, SiteProfile } from '../src/profiles/types.ts';
import { incidentCoveredText, incidentLossText, trustScoreOf } from '../src/site/trust.ts';
import type { SiteRates } from '../src/site/types.ts';
import { vaultFactsOf } from '../site/src/core/data/vault-facts.ts';
import { incidentsPanelView } from '../site/src/core/views/apps/panels.ts';

/** Incidents DefiLlama does not list are kept by hand, each with a source the visitor can open. */

const NOW = Date.UTC(2026, 11, 22);
const own = Object.entries(PROFILE_FACTS).flatMap(([id, facts]) => (facts.incidents ?? []).map((incident) => ({ id, incident })));

const profile = (incidents: SiteIncident[]): SiteProfile =>
  ({ id: 'x', name: 'X', category: 'Lending', liveSinceMs: Date.UTC(2023, 0, 1), tvl: [[Date.UTC(2025, 0, 1), 37_900_000]], tvlUsd: 37_900_000, audits: [], bugBounty: null, incidents, oracles: [], raises: [], notes: [], control: null, changes: [], fees30dUsd: null, revenue30dUsd: null }) as unknown as SiteProfile;
const recordOf = (incidents: SiteIncident[]) => trustScoreOf(profile(incidents), [], { legs: [], coins: [], vaults: [] } as unknown as SiteRates, NOW).factors.find((factor) => factor.key === 'record')!;

describe('incidents kept by hand', () => {
  it('each name a source and a past day', () => {
    expect(own.map(({ id }) => id).sort()).toEqual(['deepbook-margin', 'fluid', 'haedal', 'navi', 'navi-vaults', 'suilend', 'volo']);
    for (const { incident } of own) {
      expect(incident.url).toMatch(/^https:\/\//);
      expect(incident.atMs).toBeLessThan(NOW);
      expect(incident.description.length).toBeGreaterThan(40);
    }
  });

  it('replace DefiLlama’s record of the same incident, whose summary of Volo’s does not add up', () => {
    const hack = (day: number, name: string) => ({ parentProtocolId: 'parent#navi', date: day / 1000, name, amount: 3_500_000, returnedFunds: null, description: 'The team recovered ~$3.44M (90%) of funds.' });
    const hacks = [hack(Date.UTC(2026, 3, 21), 'Volo Vault'), hack(Date.UTC(2025, 0, 5), 'Another')];
    for (const id of ['navi', 'navi-vaults']) {
      const { incidents } = profileOf(id, PROFILE_SOURCES[id]!, { parentProtocol: 'parent#navi' }, null, null, null, hacks);
      expect(incidents.map((incident) => [incident.product, incident.url !== undefined])).toEqual([['Volo Vault', true], ['Another', false]]);
      expect(incidents[0]!.description).not.toContain('90%');
      expect(incidentsPanelView(profile(incidents)).incidents[0]!.headText).toBe('21 Apr 2026: $3.5M lost, later recovered or covered');
      expect(recordOf(incidents).why.join(' ')).toContain('Volo Vault, Apr 2026: $3.5M lost, later recovered or covered (another product');
    }
  });

  it('cost Volo’s own profile as its own, not as another product’s', () => {
    const incidents = PROFILE_FACTS.volo!.incidents!;
    expect(recordOf(incidents).why.join(' ')).not.toContain('another product');
    expect(recordOf([]).points - recordOf(incidents).points).toBeCloseTo(4);
  });

  it('are linked on the page, and DefiLlama is credited only for its own', () => {
    const [mine] = PROFILE_FACTS.suilend!.incidents!;
    const theirs: SiteIncident = { ...mine!, atMs: Date.UTC(2026, 3, 26), what: 'Hack' };
    delete theirs.url;
    const alone = incidentsPanelView(profile([mine!]));
    expect(alone.credit).toBeNull();
    expect(alone.incidents[0]).toMatchObject({ headText: '9 Sep 2025: $379K of bad debt', source: { href: mine!.url } });
    const both = incidentsPanelView(profile([theirs, mine!]));
    expect(both.credit).not.toBeNull();
    expect(both.incidents.map((incident) => incident.source === null)).toEqual([true, false]);
  });

  it('cost the rating by its rule: 4 and 1 per 1% lost in the app, 2 in another product', () => {
    const clean = recordOf([]);
    expect(clean.why).toContain('We found no incident in three years');
    // $379K of $37.9M is 1%.
    expect(clean.points - recordOf(PROFILE_FACTS.suilend!.incidents!).points).toBeCloseTo(5);
    expect(clean.points - recordOf(PROFILE_FACTS.haedal!.incidents!).points).toBeCloseTo(2);
    expect(clean.points - recordOf(PROFILE_FACTS.fluid!.incidents!).points).toBeCloseTo(2);
  });

  it('say bad debt, not a loss, where depositors may have been covered', () => {
    expect(incidentLossText({ lossUsd: 21_000_000, what: 'Bad debt' })).toBe('$21M of bad debt');
    expect(incidentLossText({ lossUsd: 915_000, what: 'Contract flaw' })).toBe('$915K lost');
    expect(incidentCoveredText({ lossUsd: 240_000, returnedUsd: 240_000, what: 'Bad debt' })).toBe('');
    expect(incidentCoveredText({ lossUsd: 915_000, returnedUsd: 900_000, what: 'Contract flaw' })).toBe('');
  });
});

describe('what a vault invests in', () => {
  it('is known by its id only, and says so for leveraged credit', () => {
    expect(vaultFactsOf('0x33b41edcd060eea264f7c37417ec2891ea12fcbc8b4c8d15d0d5d9ecc917ea53')!.invests).toMatch(/^Leveraged credit/);
    expect(vaultFactsOf('0x1')).toBeUndefined();
    expect(vaultFactsOf('constructor')).toBeUndefined();
  });
});

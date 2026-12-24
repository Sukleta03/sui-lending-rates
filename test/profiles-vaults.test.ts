import { describe, expect, it } from 'vitest';
import { GraphqlAdminHistory, type AdminHistory, type ChainTransaction } from '../src/chain/admin-history.ts';
import { kindOfFunction } from '../src/profiles/changes.ts';
import { aclRoles, CONTROL_SOURCES, emberRoles, readControl } from '../src/profiles/control.ts';
import { profileOf } from '../src/profiles/defillama.ts';
import { PROFILE_FACTS } from '../src/profiles/facts.ts';
import { OWN_PROFILES } from '../src/profiles/own.ts';
import { PROFILE_SOURCES, VAULT_PROFILES } from '../src/profiles/sources.ts';
import type { SiteProfile, VaultApp } from '../src/profiles/types.ts';
import { namedFirmsOf, trustScoreOf, UNNAMED_FIRM } from '../src/site/trust.ts';
import type { SiteVault } from '../src/site/types.ts';

const APP = '0x' + 'b'.repeat(64);
const NOW = Date.UTC(2026, 11, 10);
const DAY = 86_400_000;
const SINGLE = Buffer.from([0, ...new Array(96).fill(1)]).toString('base64');

function tx(digest: string, sender: string, day: number, calls: Array<[string, string]>): ChainTransaction {
  const commands = calls.map(([module, fn]) => ({ moveCall: { package: APP, module, function: fn, typeArguments: [], arguments: [] } }));
  return { digest, atMs: NOW - day * DAY, ok: true, signature: SINGLE, json: { sender, kind: { programmableTransaction: { inputs: [], commands } } } };
}

describe('admin roles kept as addresses in an app object', () => {
  const VAULT = `${APP}::vault::Vault`;
  const CAP = `${APP}::admin::AdminCap`;
  /** One admin cap held by 0xad, one shared vault naming 0xad as admin and 0x0e as operator. */
  function history(): AdminHistory {
    return {
      holdersOfType: async (type) => {
        if (type === CAP) return [{ address: '0xcap', type, json: {}, owner: '0xad' }];
        if (type === VAULT) return [{ address: '0xvault', type: `${VAULT}<A, B>`, json: { admin: '0xad', operator: '0x0e' }, owner: null }];
        return [];
      },
      // The vault is busy: its last transactions are all deposits.
      transactionsTouching: async (id) =>
        id === '0xcap'
          ? [tx('create', '0xad', 9, [['gateway', 'create_vault']])]
          : Array.from({ length: 40 }, (_, i) => tx(`deposit${i}`, '0xuser', i / 40, [['gateway', 'deposit_asset']])),
      transactionsSentBy: async (address) =>
        address === '0xad'
          ? [
              tx('pause', '0xad', 3, [['gateway', 'set_vault_paused_status']]),
              tx('elsewhere', '0xad', 50, [['package_info', 'set_display']]),
              tx('fee', '0xad', 100, [['gateway', 'update_vault_fee_percentage_v2']]),
            ]
          : address === '0x0e'
            ? [tx('post', '0x0e', 2, [['gateway', 'update_vault_rate'], ['gateway', 'some_routine_call']])]
            : [],
      latestPackage: async () => ({ address: APP, version: 11, published: tx('publish', '0x09', 30, []) }),
      fieldValues: async () => [],
      typeOf: async () => ({ type: VAULT, json: {} }),
    };
  }
  const source = { package: APP, caps: ['admin::AdminCap'], roles: [{ type: VAULT, roles: emberRoles }] };

  it('names each role holder by its role and reads its keys from a transaction it sent', async () => {
    const { control } = await readControl(history(), source, NOW);
    expect(control.settings.map((s) => [s.address, s.role, s.kind, s.digest])).toEqual([
      ['0xad', 'Vault admin', 'single', 'pause'],
      ['0x0e', 'Vault operator', 'single', 'post'],
    ]);
  });

  it("shows a role holder's known admin calls, not depositors' calls or its routine work", async () => {
    const { changes } = await readControl(history(), source, NOW);
    expect(changes.map((c) => [c.digest, c.actions.map((a) => a.kind), c.functions])).toEqual([
      ['pause', ['pause'], undefined],
      ['create', ['new-coin'], undefined],
      ['fee', ['vault-fee'], undefined],
    ]);
  });

  it("finds a role holder's older admin call that deposits pushed out of the vault's recent transactions", async () => {
    const { changes } = await readControl(history(), source, NOW);
    expect(changes.find((c) => c.digest === 'fee')?.actions).toEqual([{ kind: 'vault-fee', coins: [] }]);
  });

  it('refuses a transaction read as sent by a holder when another address sent it', async () => {
    const wrong = { ...history(), transactionsSentBy: async () => [tx('odd', '0xother', 1, [])] };
    await expect(readControl(wrong, source, NOW)).rejects.toThrow(/has another sender/);
  });

  it('names a role holder that sent nothing read, its keys not read', async () => {
    const quiet = { ...history(), transactionsTouching: async () => [], transactionsSentBy: async () => [] };
    const { control } = await readControl(quiet, source, NOW);
    expect(control.settings.map((s) => [s.address, s.role, s.kind])).toEqual([
      ['0xad', 'Vault admin', 'unknown'],
      ['0x0e', 'Vault operator', 'unknown'],
    ]);
  });

  it('fails when the objects that name the roles are gone', async () => {
    const empty = { ...history(), holdersOfType: async (type: string) => (type === CAP ? [{ address: '0xcap', type, json: {}, owner: '0xad' }] : []) };
    await expect(readControl(empty, source, NOW)).rejects.toThrow(/no object of/);
  });
});

describe('transactions an address sent', () => {
  function node(digest: string, day: number) {
    return { digest, signatures: [], transactionJson: {}, effects: { timestamp: new Date(NOW - day * DAY).toISOString(), status: 'SUCCESS' } };
  }
  function service(pages: Array<{ nodes: unknown[]; more: boolean }>) {
    const asked: Array<Record<string, unknown>> = [];
    const fetchImpl = async (_url: string, init: RequestInit) => {
      const { variables } = JSON.parse(String(init.body)) as { variables: Record<string, unknown> };
      asked.push(variables);
      const page = pages[asked.length - 1]!;
      return new Response(JSON.stringify({ data: { transactions: { pageInfo: { hasPreviousPage: page.more, startCursor: `c${asked.length}` }, nodes: page.nodes } } }));
    };
    return { history: new GraphqlAdminHistory('http://graphql.test', fetchImpl, []), asked };
  }

  it('pages back, newest first, until the window is covered', async () => {
    const { history, asked } = service([
      { nodes: [node('b', 20), node('a', 10)], more: true },
      { nodes: [node('d', 200), node('c', 30)], more: true },
    ]);
    const sent = await history.transactionsSentBy('0xad', NOW - 180 * DAY, 300);
    expect(sent.map((t) => t.digest)).toEqual(['a', 'b', 'c', 'd']);
    expect(asked.map((v) => v.before)).toEqual([null, 'c1']);
  });

  it('stops at the most it may read', async () => {
    const { history, asked } = service([{ nodes: [node('b', 2), node('a', 1)], more: true }]);
    expect((await history.transactionsSentBy('0xad', 0, 2)).length).toBe(2);
    expect(asked).toHaveLength(1);
  });
});

describe('aclRoles', () => {
  const acl = { roles: { contents: [{ key: '0x1', value: '1' }, { key: '0x2', value: '2' }] } };

  it('names the holders of a Haedal access list', () => {
    expect(aclRoles(acl, 'acl', { 1: 'Pool admin', 2: 'Pool keeper' })).toEqual([
      { address: '0x1', role: 'Pool admin' },
      { address: '0x2', role: 'Pool keeper' },
    ]);
  });

  it('refuses a role number it has no name for', () => {
    expect(() => aclRoles(acl, 'acl', { 1: 'Pool admin' })).toThrow(/unknown role 2/);
  });
});

describe('vault providers', () => {
  it('each has a source of its profile and one of its admins', () => {
    for (const id of Object.keys(VAULT_PROFILES)) {
      expect(PROFILE_SOURCES[id] ?? OWN_PROFILES[id], id).toBeDefined();
      expect(CONTROL_SOURCES[id], id).toBeDefined();
    }
  });

  it('are profiled as vaults, with their provider', () => {
    const profile = profileOf('ember', PROFILE_SOURCES.ember!, { name: 'Ember', chains: ['Sui'], tvl: [] }, null, null, null, []);
    expect(profile.category).toBe('vaults');
    expect(profile.vault).toEqual({ provider: 'ember', sharePrice: 'operator' });
    expect(profileOf('navi', PROFILE_SOURCES.navi!, {}, null, null, null, []).category).toBe('lending');
  });

  it("map their admin functions to plain kinds, leaving routine work out", () => {
    expect(kindOfFunction('gateway::set_blacklisted_account')).toBe('access-list');
    expect(kindOfFunction('gateway::update_vault_rate')).toBeNull();
    expect(kindOfFunction('vault_admin_entry::set_targets_and_queues')).toBe('allocation-rules');
    expect(kindOfFunction('navi_vault::set_default_market_by_admin')).toBe('exit-market');
    expect(kindOfFunction('saving::update_saving_rate')).toBe('saving-rate');
  });
});

describe('Scallop price sources', () => {
  it("are what its price contract names, Pyth alone, not the plans DefiLlama lists", () => {
    const profile = profileOf('scallop', PROFILE_SOURCES.scallop!, { oracles: ['Supra', 'Switchboard', 'Pyth'], chains: ['Sui'] }, null, null, null, []);
    expect(profile.oracles).toEqual(['Pyth']);
    expect(profile.oraclesUrl).toBe('https://suiscan.xyz/mainnet/object/0x93d5bf0936b71eb27255941e532fac33b5a5c7759e377b4923af0a1359ad494f');
  });
});

describe('price sources that check only some coins', () => {
  it('stand beside Pyth for NAVI and Current, as two sources, with the price contract as their source', () => {
    for (const [id, second] of [['navi', 'Supra for some coins'], ['current', 'Stork for some coins']] as const) {
      const profile = profileOf(id, PROFILE_SOURCES[id]!, { oracles: ['Supra', 'Pyth'], chains: ['Sui'] }, null, null, null, []);
      expect(profile.oracles).toEqual(['Pyth', second]);
      expect(profile.oraclesUrl).toMatch(/^https:\/\/suiscan\.xyz\/mainnet\/object\/0x[0-9a-f]{64}$/);
    }
  });
});

describe('the audit reports kept by hand', () => {
  it('name the firm of every Ember report and link 13 different NAVI reports', () => {
    expect(namedFirmsOf(PROFILE_FACTS.ember!.audits!)).toEqual(['Asymptotic', 'OtterSec']);
    expect(PROFILE_FACTS.ember!.audits!.some((audit) => audit.firm === UNNAMED_FIRM)).toBe(false);
    const navi = PROFILE_FACTS.navi!.audits!;
    expect(new Set(navi.map((audit) => audit.url)).size).toBe(13);
    // The newest first.
    expect(navi.map((audit) => audit.date)).toEqual(navi.map((audit) => audit.date).sort().reverse());
  });
});

describe('Fluid price sources', () => {
  it("replace DefiLlama's with the ones kept by hand, with their source", () => {
    const profile = profileOf('fluid', PROFILE_SOURCES.fluid!, { oracles: ['Chainlink'], chains: ['Ethereum', 'Sui'] }, null, null, null, []);
    expect(profile.oracles).toEqual(['RedStone', 'Pyth']);
    expect(profile.oraclesUrl).toMatch(/^https:\/\/suiscan\.xyz\//);
  });
});

function vaultProfile(vault: VaultApp): SiteProfile {
  return {
    id: 'ember',
    name: 'Test',
    sourceUrl: '',
    websiteUrl: null,
    twitter: null,
    token: null,
    liveSinceMs: NOW - 365 * DAY,
    tvlUsd: 10_000_000,
    borrowedUsd: 0,
    tvl: [],
    fees30dUsd: null,
    revenue30dUsd: null,
    audits: [],
    bugBounty: null,
    incidents: [],
    oracles: ['Chainlink'],
    raises: [],
    notes: [],
    category: 'vaults',
    vault,
    control: null,
    changes: [],
  };
}

function vault(provider: SiteVault['provider'], assetsUsd: number, overrides: Partial<SiteVault> = {}): SiteVault {
  return {
    provider,
    id: '0x1',
    name: 'V',
    coinType: '0x2::sui::SUI',
    symbol: 'SUI',
    apr: null,
    aprFromMs: null,
    aprToMs: null,
    priceUsd: 1,
    assetsUsd,
    roomUsd: null,
    paused: false,
    priceUpdatedAtMs: null,
    queue: null,
    performanceFee: null,
    allocations: null,
    exit: null,
    availableUsd: null,
    ...overrides,
  };
}

describe('trust score of a vault provider', () => {
  const factor = (profile: SiteProfile, vaults: SiteVault[], key: string) =>
    trustScoreOf(profile, [], { legs: [], vaults }, NOW).factors.find((f) => f.key === key)!;

  it('counts a queued withdrawal half and an instant one in full, by dollars', () => {
    const queued = factor(vaultProfile({ provider: 'ember', sharePrice: 'operator' }), [vault('ember', 100, { queue: { requests: 3, usd: 5 } })], 'liquidity');
    expect(queued.points).toBe(7.5);
    expect(queued.losses.map((loss) => loss.text)).toEqual(['Withdrawals wait for the operator to pay them, with no deadline on chain']);
    expect(queued.why.join(' ')).toContain('3 requests, $5, waiting now');
    const instant = factor(vaultProfile({ provider: 'bucket', sharePrice: 'holdings' }), [vault('bucket', 100), vault('ember', 100, { queue: { requests: 1, usd: 1 } })], 'liquidity');
    expect(instant.points).toBe(15);
    expect(instant.losses).toEqual([]);
  });

  it('judges a vault that lends its money on by what can leave now, as a pool is judged', () => {
    const navi = (availableUsd: number | null) =>
      factor(vaultProfile({ provider: 'navi', sharePrice: 'holdings' }), [vault('navi', 1_000_000, { availableUsd })], 'liquidity');
    expect(navi(250_000).points).toBe(15);
    expect(navi(100_000).points).toBeCloseTo(6, 9);
    expect(navi(100_000).losses.map((loss) => loss.text)).toEqual(['Little can leave some vaults now: most of their money is lent out']);
    // Not read: as before, in full.
    expect(navi(null).points).toBe(15);
  });

  it('states what leaving costs without counting it', () => {
    const navi = factor(vaultProfile({ provider: 'navi', sharePrice: 'holdings' }), [vault('navi', 1_000_000, { exit: { freeUsd: 0, fee: 0.02 } })], 'liquidity');
    expect(navi.points).toBe(15);
    expect(navi.why).toContain('$0 of $1.0M can leave without a fee; the rest pays up to 2%');
  });

  it('counts a vault with no exit fee as free to leave, next to one that charges every withdrawal', () => {
    const vaults = [vault('ember', 5_000_000), vault('ember', 1_000_000, { exit: { freeUsd: 0, fee: 0.0005 } })];
    const ember = factor(vaultProfile({ provider: 'ember', sharePrice: 'operator' }), vaults, 'liquidity');
    expect(ember.why).toContain('$5.0M of $6.0M can leave without a fee; the rest pays up to 0.05%');
    expect(factor(vaultProfile({ provider: 'ember', sharePrice: 'operator' }), [vault('ember', 5_000_000)], 'liquidity').why.join(' ')).not.toContain('without a fee');
  });

  it('gives half, as not known, when none of its vaults is listed', () => {
    const none = factor(vaultProfile({ provider: 'haedal', sharePrice: 'holdings' }), [], 'liquidity');
    expect(none.points).toBe(7.5);
    expect(none.losses).toEqual([expect.objectContaining({ points: 7.5, unknown: true })]);
  });

  it('scores who sets the share price, not the oracles DefiLlama lists', () => {
    expect(factor(vaultProfile({ provider: 'ember', sharePrice: 'operator' }), [], 'oracles').points).toBe(5);
    expect(factor(vaultProfile({ provider: 'haedal', sharePrice: 'holdings' }), [], 'oracles').points).toBe(10);
  });
});

import { describe, expect, it } from 'vitest';
import type { AdminHistory, ChainTransaction } from '../src/chain/admin-history.ts';
import { kindOfFunction } from '../src/profiles/changes.ts';
import { readControl } from '../src/profiles/control.ts';

const GOV = '0x' + 'a'.repeat(64);
const APP = '0x' + 'b'.repeat(64);
const USDC = '0x' + 'c'.repeat(64) + '::usdc::USDC';
const NOW = Date.UTC(2026, 11, 10);
const SINGLE = Buffer.from([0, ...new Array(96).fill(1)]).toString('base64');

function tx(digest: string, sender: string, day: number, calls: Array<[string, string]>): ChainTransaction {
  const commands = calls.map(([module, fn]) => ({ moveCall: { package: GOV, module, function: fn, typeArguments: [USDC], arguments: [] } }));
  return { digest, atMs: NOW - day * 86_400_000, ok: true, signature: SINGLE, json: { sender, kind: { programmableTransaction: { inputs: [], commands } } } };
}

/** A shared timelock object, touched by two admin addresses. */
function history(): AdminHistory {
  return {
    holdersOfType: async (type) => (type === `${GOV}::timelock::Timelock` ? [{ address: '0x77', type, json: {}, owner: null }] : []),
    transactionsTouching: async () => [
      tx('propose', '0x01', 3, [['liquidity_gov', 'schedule_update_rate_data_v1']]),
      tx('execute', '0x02', 2, [['liquidity_gov', 'execute_update_rate_data_v1']]),
      tx('later', '0x01', 1, [['liquidity_gov', 'execute_update_token_config']]),
    ],
    transactionsSentBy: async () => [],
    latestPackage: async () => ({ address: APP, version: 1, published: tx('publish', '0x09', 30, []) }),
    fieldValues: async () => [],
    typeOf: async () => ({ type: `${APP}::market::Market`, json: {} }),
  };
}

describe('admin log of an app run through a shared governance object', () => {
  it('takes each sender of its transactions as a key holder and skips the proposals', async () => {
    const { control, changes } = await readControl(history(), { package: APP, caps: [`${GOV}::timelock::Timelock`], upgradesInGovernance: true }, NOW);
    expect(control.settings.map((s) => [s.address, s.digest])).toEqual([
      ['0x01', 'later'],
      ['0x02', 'execute'],
    ]);
    // Upgrade rights sit in the timelock, so who published the code is not shown as who upgrades it.
    expect(control.upgrades).toBeNull();
    expect(changes.map((c) => [c.digest, c.actions.map((a) => a.kind)])).toEqual([
      ['later', ['coin-settings']],
      ['execute', ['interest-curve']],
    ]);
  });

  it('treats any wish or schedule call as a proposal and other unknown calls as other', () => {
    expect(kindOfFunction('asset_interest::wish_update_interest_model')).toBeNull();
    expect(kindOfFunction('vaults_gov::schedule_update_oracle')).toBeNull();
    expect(kindOfFunction('asset_interest::fulfill_update_interest_model_wish')).toBe('interest-curve');
    expect(kindOfFunction('some_admin::set_thing')).toBe('other');
  });
});

describe('signer setup of an owned admin cap', () => {
  const CAP = `${APP}::admin::AdminCap`;
  function owned(owner: string, transactions: ChainTransaction[]): AdminHistory {
    return {
      ...history(),
      holdersOfType: async (type) => (type === CAP ? [{ address: '0x55', type, json: {}, owner }] : []),
      transactionsTouching: async () => transactions,
    };
  }

  it('reads it only from a transaction the holder sent', async () => {
    const transactions = [tx('transfer', '0x01', 1, []), tx('own', '0x02', 5, [])];
    const { control } = await readControl(owned('0x02', transactions), { package: APP, caps: ['admin::AdminCap'] }, NOW);
    expect(control.settings.map((s) => [s.address, s.digest, s.kind])).toEqual([['0x02', 'own', 'single']]);
  });

  it('says unknown for a holder who has not signed since the cap reached them', async () => {
    const { control } = await readControl(owned('0x02', [tx('transfer', '0x01', 1, [])]), { package: APP, caps: ['admin::AdminCap'] }, NOW);
    expect(control.settings.map((s) => [s.address, s.digest, s.kind])).toEqual([['0x02', 'transfer', 'unknown']]);
  });
});

import { describe, expect, it } from 'vitest';
import type { ChainTransaction } from '../src/chain/admin-history.ts';
import { CHANGE_KINDS } from '../src/profiles/change-kinds.ts';
import { changeOfTransaction, kindOfFunction } from '../src/profiles/changes.ts';
import { signersOf } from '../src/profiles/control.ts';

const SUILEND = '0xf95b06141ed4a174f239417323bde3f209b972f5930d8521ea38a52aff3a6ddf';
const SPRING_SUI = '0x83556891f4a0f233ce7b05cfe7f957d4020492a34f5405b2cb9377d060bef4bf::spring_sui::SPRING_SUI';

function tx(signature: string | null): ChainTransaction {
  return { digest: 'D', atMs: 1, ok: true, signature, json: null };
}

function call(module: string, fn: string, typeArguments: string[] = [], args: unknown[] = []) {
  return { moveCall: { package: '0x1', module, function: fn, typeArguments, arguments: args } };
}

function ptb(commands: unknown[], inputs: unknown[] = []) {
  return { kind: { programmableTransaction: { inputs, commands } } };
}

describe('signersOf', () => {
  it('reads a single key', () => {
    const signature = Buffer.concat([Buffer.from([0]), Buffer.alloc(96)]).toString('base64');
    expect(signersOf('0xa', tx(signature))).toMatchObject({ kind: 'single', threshold: 1, keys: 1 });
  });

  it('reads k of n from a multisig', () => {
    const parts = [Buffer.from([3, 2])];
    parts.push(Buffer.from([0]), Buffer.alloc(64), Buffer.from([0]), Buffer.alloc(64)); // two ed25519 signatures
    parts.push(Buffer.from([0b101, 0])); // bitmap
    parts.push(Buffer.from([5]));
    for (let i = 0; i < 5; i++) parts.push(Buffer.from([0]), Buffer.alloc(32, i + 1), Buffer.from([1]));
    parts.push(Buffer.from([3, 0])); // threshold
    expect(signersOf('0xa', tx(Buffer.concat(parts).toString('base64')))).toMatchObject({ kind: 'multisig', threshold: 3, keys: 5 });
  });

  it('skips zkLogin and passkey entries, whose bytes have a length prefix', () => {
    const parts = [Buffer.from([3, 1])];
    parts.push(Buffer.from([3, 5]), Buffer.alloc(5, 9)); // a zkLogin signature of 5 bytes
    parts.push(Buffer.from([0b1, 0])); // bitmap
    parts.push(Buffer.from([3]));
    parts.push(Buffer.from([3, 4]), Buffer.alloc(4, 7), Buffer.from([1])); // zkLogin key of 4 bytes
    parts.push(Buffer.from([4]), Buffer.alloc(33, 2), Buffer.from([1])); // passkey key
    parts.push(Buffer.from([0]), Buffer.alloc(32, 3), Buffer.from([1])); // ed25519 key
    parts.push(Buffer.from([2, 0])); // threshold
    expect(signersOf('0xa', tx(Buffer.concat(parts).toString('base64')))).toMatchObject({ kind: 'multisig', threshold: 2, keys: 3 });
  });

  it('does not guess on a cut multisig or a missing signature', () => {
    expect(signersOf('0xa', tx(Buffer.from([3, 1, 0]).toString('base64'))).kind).toBe('unknown');
    expect(signersOf('0xa', tx(null)).kind).toBe('unknown');
  });
});

describe('changeOfTransaction', () => {
  const naming = { ownPackages: new Set([SUILEND]) };

  it('names the reward coin and drops the market marker', () => {
    const change = changeOfTransaction(
      'D',
      1,
      true,
      ptb([{ splitCoins: {} }, call('lending_market', 'add_pool_reward', [`${SUILEND}::suilend::MAIN_POOL`, SPRING_SUI])]),
      naming,
    );
    expect(change.actions).toEqual([{ kind: 'bonus-added', coins: [SPRING_SUI] }]);
    expect(change.functions).toBeUndefined();
  });

  it("gives a config write's coin to the settings it changed and drops helpers", () => {
    const change = changeOfTransaction(
      'D',
      1,
      true,
      ptb([
        call('lending_market', 'reserve_config_builder'),
        call('reserve_config', 'set_open_ltv_pct'),
        call('reserve_config', 'set_close_ltv_pct'),
        call('reserve_config', 'build'),
        call('lending_market', 'update_reserve_config', [`${SUILEND}::suilend::MAIN_POOL`, SPRING_SUI]),
      ]),
      naming,
    );
    expect(change.actions).toEqual([
      { kind: 'borrow-power', coins: [SPRING_SUI] },
      { kind: 'liquidation-line', coins: [SPRING_SUI] },
    ]);
  });

  it('turns a NAVI asset number into its coin', () => {
    const change = changeOfTransaction(
      'D',
      1,
      true,
      ptb([call('storage', 'set_supply_cap', [], [{ kind: 'INPUT', input: 0 }, { kind: 'INPUT', input: 1 }])], [
        { kind: 'SHARED', objectId: '0x5' },
        { kind: 'PURE', pure: Buffer.from([7]).toString('base64') },
      ]),
      { ownPackages: new Set(), assetCoinType: (asset) => (asset === 7 ? '0x2::sui::SUI' : undefined) },
    );
    expect(change.actions).toEqual([{ kind: 'deposit-limit', coins: ['0x0000000000000000000000000000000000000000000000000000000000000002::sui::SUI'] }]);
  });

  it('does not call a recall that may come back short a loss: only NAVI’s vaults book one by name', () => {
    expect(kindOfFunction('vault_emergency::complete_admin_recall_to_idle_with_loss')).toBe('recall-short');
    expect(kindOfFunction('navi_vault::set_loss')).toBe('loss-recorded');
  });

  it('keeps an unknown function visible', () => {
    const change = changeOfTransaction('D', 1, true, ptb([call('storage', 'brand_new_switch')]), naming);
    expect(change.actions).toEqual([{ kind: 'other', coins: [] }]);
    expect(change.functions).toEqual(['storage::brand_new_switch']);
  });

  it('describes every kind a function maps to', () => {
    for (const name of ['storage::set_ltv', 'app::take_revenue', 'lending_market::forgive', 'nothing::here']) {
      const kind = kindOfFunction(name);
      expect(kind === null || kind in CHANGE_KINDS).toBe(true);
    }
  });
});

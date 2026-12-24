import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { TypeIndex } from '../src/chain/history.ts';
import { HAEDAL_VAULT_PACKAGE, haedalVault, haedalVaultCoins, haedalVaultRate, haedalVaultTokens } from '../src/tokens/haedal-vault.ts';
import { rateOf } from '../src/tokens/rates.ts';

/** The USDC pool at checkpoint 354404516, just before a deposit on 2026-12-10 at 11:01 UTC. */
function fixture(): { objectId: string; type: string; json: any } {
  return JSON.parse(readFileSync(new URL('./fixtures/haedal-vault-usdc.json', import.meta.url), 'utf8'));
}

describe('Haedal Lending Vault pools', () => {
  it('prices a share as the deposit that followed was minted: assets over shares and unclaimed fee shares', () => {
    const { json } = fixture();
    const state = haedalVaultRate(json);
    // Current, NAVI, Suilend, the idle buffer and a unit left in AlphaLend; equal to the stored total.
    expect(state.base).toBe(1_931_704_621_529n);
    expect(state.base).toBe(BigInt(json.last_total_assets));
    expect(state.tokens).toBe(1_894_894_052_886n + 4_089_629_352n);
    // Deposited: 1.079558 USDC minted 1.061271 shares.
    expect((1_079_558n * state.tokens) / state.base).toBe(1_061_271n);
    // Without the fee shares a deposit would have been given 0.2% fewer.
    expect((1_079_558n * BigInt(json.share_treasury.total_supply.value)) / state.base).toBe(1_058_985n);
    expect(rateOf(state)).toBeCloseTo(1.017231, 6);
  });

  it('dates the share price by the oldest sync of a funded allocation, not the newest', () => {
    const { objectId, json } = fixture();
    // The idle buffer synced at 1796900201021, every app (AlphaLend holds 1 unit) at 1796898611558.
    expect(haedalVault(objectId, { deposit: 'USDC', share: 'LP' }, json, 6).priceUpdatedAtMs).toBe(1_796_898_611_558);
    // An app holding nothing does not date the price, however old its sync.
    const empty = structuredClone(json);
    const alphalend = empty.allocations.contents.find((entry: any) => entry.key === 5).value;
    alphalend.current_balance = '0';
    alphalend.last_sync_ms = '1000';
    expect(haedalVault(objectId, { deposit: 'USDC', share: 'LP' }, empty, 6).priceUpdatedAtMs).toBe(1_796_898_611_558);
    // Nor do idle coins, whose sync time Haedal leaves at 0 (the USDC pool on 2026-12-12): the price was "never" moved.
    const idle = structuredClone(json);
    idle.allocations.contents.find((entry: any) => entry.key === 255).value.last_sync_ms = '0';
    expect(haedalVault(objectId, { deposit: 'USDC', share: 'LP' }, idle, 6).priceUpdatedAtMs).toBe(1_796_898_611_558);
  });

  it('names the deposit and share coins from the pool type', () => {
    expect(haedalVaultCoins(fixture().type)).toEqual({
      deposit: '0xdba34672e30cb065b1f93e3ab55318768fd6fef66c15942c9f7cb846e2f900e7::usdc::USDC',
      share: '0x582b755899267f8de4815ccca368fb424f228a946687a9491e7d8f724ab9f300::USDCVaultLPT::USDCVAULTLPT',
    });
    expect(() => haedalVaultCoins('0x2::coin::Coin<0x2::sui::SUI>')).toThrow(/not a Haedal vault pool/);
  });

  it('finds the pools by type and tracks them over a month', async () => {
    const pool = fixture();
    const index: TypeIndex = {
      async objectsOfType(type) {
        expect(type).toBe(`${HAEDAL_VAULT_PACKAGE}::vault_pool::VaultPool`);
        return [{ address: pool.objectId, type: pool.type, json: pool.json }];
      },
    };
    const problems: string[] = [];
    const [token] = await haedalVaultTokens(index, 0, problems);
    expect(token).toMatchObject({ stateIds: [pool.objectId], windowEpochs: 30 });
    expect(token!.formula([pool.json], 0)).toEqual(haedalVaultRate(pool.json));
    expect(problems).toEqual([]);
  });
});

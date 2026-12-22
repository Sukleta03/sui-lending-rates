import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { naviVault, naviVaultCoin, naviVaultRate } from '../src/tokens/navi-vault.ts';

/** NAVI's larger USDC vault, read on 2026-12-10. */
const fixture = JSON.parse(readFileSync(new URL('./fixtures/navi-vault-usdc.json', import.meta.url), 'utf8')) as { address: string; type: string; json: unknown };
const USDC = '0xdba34672e30cb065b1f93e3ab55318768fd6fef66c15942c9f7cb846e2f900e7::usdc::USDC';

describe('NAVI vaults', () => {
  it('prices a share as convert_to_assets does: market balances and idle over shares, both plus 10^6', () => {
    const state = naviVaultRate(fixture.json);
    // 8 markets' cached balances sum to 2,411,821,962,099; shares 2,356,475,645,780.
    expect(state.base).toBe(2_411_821_962_099n + 1_000_000n);
    expect(state.tokens).toBe(2_356_475_645_780n + 1_000_000n);
    expect(Number(state.base) / Number(state.tokens)).toBeCloseTo(1.023487, 6);
  });

  it('takes the deposit coin from the type', () => {
    expect(naviVaultCoin(fixture.type)).toBe(USDC);
    expect(() => naviVaultCoin('0x1::other::Vault<0x2::sui::SUI>')).toThrow('not a NAVI vault type');
  });

  it("shows each NAVI Prime market apart, by its storage, from NAVI's main market and what leaving costs", () => {
    const vault = naviVault(fixture.address, { deposit: USDC, share: fixture.address }, fixture.json, 6);
    expect(vault).toMatchObject({ provider: 'navi', name: 'NAVI vault 0x5435…ae4c', shareCoinType: fixture.address, performanceFee: 0.05, paused: false, queue: null });
    expect(vault.assets).toBeCloseTo(2_411_821.962099, 6);
    expect(vault.depositRoom).toBeCloseTo(25_000_000 - 2_411_821.962099, 6);
    // The site names each Prime market by its collateral, so the vault's name can say where its money is.
    expect(vault.allocations?.map((a) => [a.app.slice(0, 17), Math.round(a.coins)])).toEqual([
      ['navi-prime:0xd088', 2_002_217],
      ['navi-prime:0x199c', 229_035],
      ['navi-prime:0x79db', 150_039],
      ['navi-prime:0xdf18', 29_030],
      ['navi-prime:0x2056', 1_501],
      ['navi', 0],
      ['navi-prime:0xc2b6', 0],
      ['navi-prime:0x51c5', 0],
    ]);
    expect(vault.allocations?.every((a) => a.target === 0)).toBe(true);
    // Its default market (in NAVI's main market) holds 3.5 cents: the rest pays the 2% penalty.
    expect(vault.exit).toEqual({ freeCoins: 0, freeMarket: { app: 'navi', coins: 0.035468 }, fee: 0.02 });
  });

  it('dates the share price by the oldest sync of a market holding money, not the newest', () => {
    const json = structuredClone(fixture.json) as any;
    const markets = json.markets.contents.map((entry: any) => entry.value);
    // One funded market synced an hour earlier; an empty one long ago, which does not count.
    markets.find((market: any) => market.current_balance === '29029805483').last_sync_at = String(1_796_913_170_744 - 3_600_000);
    markets.find((market: any) => market.current_balance === '0').last_sync_at = '1000';
    expect(naviVault(fixture.address, { deposit: USDC, share: fixture.address }, json, 6).priceUpdatedAtMs).toBe(1_796_913_170_744 - 3_600_000);
    expect(naviVault(fixture.address, { deposit: USDC, share: fixture.address }, fixture.json, 6).priceUpdatedAtMs).toBe(1_796_913_170_744);
  });
});

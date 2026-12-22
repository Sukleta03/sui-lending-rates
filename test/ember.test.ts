import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { TypeIndex } from '../src/chain/history.ts';
import { emberCoins, emberRate, emberTokens, emberWithdrawalFee, emberWithdrawalFeeId, EMBER_VAULT_PACKAGE } from '../src/tokens/ember.ts';
import { postedSpan, rateOf, stakingApr } from '../src/tokens/rates.ts';

/** Ember Earn, Ember SUI and Apollo ACRED as read from mainnet on 2026-12-10 at about 12:30 UTC. */
type Vault = { objectId: string; type: string; json: any };
function fixture(): { earn: Vault; sui: Vault; acred: Vault } {
  return JSON.parse(readFileSync(new URL('./fixtures/ember-vaults.json', import.meta.url), 'utf8'));
}

const DAY = 24 * 60 * 60 * 1000;

describe('Ember vault rates', () => {
  it('prices a receipt at the inverse of the posted rate, as deposits and withdrawals use it', () => {
    const { sui } = fixture();
    const value = BigInt(sui.json.rate.value);
    // VaultDepositEvent, 2026-12-10 12:14 UTC: 150 SUI minted 141.286587 eSUI.
    expect((150_000_000n * value) / 1_000_000_000n).toBe(141_286_587n);
    // RequestProcessedEvent, 10:04 UTC: 141.286587 eSUI paid 149.999999 SUI.
    expect((141_286_587n * 1_000_000_000n) / value).toBe(149_999_999n);
    expect(rateOf(emberRate(sui.json), { min: 0.01, max: 100_000 })).toBeCloseTo(1.061672, 6);
  });

  it('reads a vault whose share started at a thousand deposit coins', () => {
    const { acred } = fixture();
    expect(rateOf(emberRate(acred.json), { min: 0.01, max: 100_000 })).toBeCloseTo(1107.000449, 5);
    // The bounds of staking tokens would refuse it.
    expect(() => rateOf(emberRate(acred.json))).toThrow(/outside 1..2/);
  });

  it('measures a month of posted rates with wider bounds than staking', () => {
    const { earn } = fixture();
    const end = emberRate(earn.json);
    const start = { ...end, tokens: (end.tokens * 10_080n) / 10_000n };
    const bounds = { rate: { min: 0.01, max: 100_000 }, apr: { min: -0.5, max: 1 } };
    const point = (epoch: number, atMs: number, state: typeof end) => ({ epoch, checkpoint: epoch, atMs, state });
    const apr = stakingApr(point(1306, 0, start), point(1336, 30 * DAY, end), bounds);
    expect(apr).toBeCloseTo(0.008 * (365 / 30), 4);
    expect(() => stakingApr(point(1306, 0, start), point(1336, 30 * DAY, end))).not.toThrow();
  });

  it('measures a posted rate from post to post, and lets the time run on when the posts stop', () => {
    const { earn } = fixture();
    expect(emberRate(earn.json).updatedAtMs).toBe(Number(earn.json.rate.last_updated_at));
    const read = (atDay: number, postedDay: number) => ({ atMs: atDay * DAY, postedAtMs: postedDay * DAY });
    // Read on day 30 and day 60, posted 1 and 3 days before: 28 days of growth.
    expect(postedSpan(read(30, 29), read(60, 57))).toEqual({ fromMs: 29 * DAY, toMs: 57 * DAY });
    // One post in the month counts from the post before it; after 8 days of silence the time runs on.
    expect(postedSpan(read(30, 20), read(60, 40))).toEqual({ fromMs: 20 * DAY, toMs: 52 * DAY });
    expect(postedSpan(read(30, 20), read(60, 20))).toEqual({ fromMs: 20 * DAY, toMs: 52 * DAY });
    // First posted within the window: the growth has no known start. Never posted: no growth over the window.
    expect(postedSpan(read(30, 0), read(60, 57))).toBeNull();
    expect(postedSpan(read(30, 0), read(60, 0))).toEqual({ fromMs: 30 * DAY, toMs: 60 * DAY });
  });

  it('names the deposit and receipt coins from the vault type', () => {
    const { earn } = fixture();
    expect(emberCoins(earn.type)).toEqual({
      deposit: '0xdba34672e30cb065b1f93e3ab55318768fd6fef66c15942c9f7cb846e2f900e7::usdc::USDC',
      receipt: '0x34469c8accdd673df02600265cbbad3688577f0e716866e257f88d448d463492::eearn::EEARN',
    });
    expect(() => emberCoins('0x2::coin::Coin<0x2::sui::SUI>')).toThrow(/not an Ember vault/);
  });
});

describe('finding Ember vaults by type', () => {
  it('tracks every vault, keeps the finding for an hour and falls back to it when the index fails', async () => {
    const { earn, sui } = fixture();
    let calls = 0;
    let failing = false;
    const index: TypeIndex = {
      async objectsOfType(type) {
        calls++;
        expect(type).toBe(`${EMBER_VAULT_PACKAGE}::vault::Vault`);
        if (failing) throw new Error('HTTP 429');
        return [earn, sui].map((vault) => ({ address: vault.objectId, type: vault.type, json: vault.json }));
      },
    };
    const problems: string[] = [];
    const T = 1_000_000_000_000;
    const tokens = await emberTokens(index, T, problems);
    expect(tokens.map((token) => [token.coinType.split('::').pop(), token.baseCoinType.split('::').pop(), token.stateIds])).toEqual([
      ['EEARN', 'USDC', [earn.objectId]],
      ['ESUI', 'SUI', [sui.objectId]],
    ]);
    expect(tokens[0]!.windowEpochs).toBe(30);
    expect(await emberTokens(index, T + 59 * 60_000, problems)).toBe(tokens);
    expect(calls).toBe(1);
    failing = true;
    expect(await emberTokens(index, T + 61 * 60_000, problems)).toBe(tokens);
    expect(problems).toEqual(['ember vaults not found by type, last finding used: HTTP 429']);
  });
});

describe("Ember's withdrawal fee", () => {
  // The field of Ember Earn, read on chain on 2026-12-12 (the time-based fee changed for the test below).
  const field = (permanent: string, early = '0') => ({
    id: '0x07b76d6294d3b849719fcf2e315a369eea2ea6b7d00a924123447caf05f51fc0',
    name: 'd2l0aGRyYXdhbF9mZWU=',
    value: { permanent_fee_percentage: permanent, time_based_fee_percentage: early, time_based_fee_threshold: '0', fee_exempt: [] },
  });

  it('finds the field by its name under the vault', () => {
    expect(emberWithdrawalFeeId('0x0779d2a4e1a6d3412982404cfe5567aac8cea229f17622c7b72d198b22a22e37')).toBe(
      '0x07b76d6294d3b849719fcf2e315a369eea2ea6b7d00a924123447caf05f51fc0',
    );
  });

  it('reads the fee in billionths, and reports a fee for leaving early that it does not show', () => {
    const problems: string[] = [];
    expect(emberWithdrawalFee(field('500000'), problems, 'vault Earn')).toBe(0.0005);
    expect(emberWithdrawalFee(field('0'), problems, 'vault Earn')).toBe(0);
    expect(problems).toEqual([]);
    emberWithdrawalFee(field('0', '2000000'), problems, 'vault Earn');
    expect(problems).toEqual(['vault Earn: a 0.2% fee for leaving soon after a deposit, not shown']);
    expect(() => emberWithdrawalFee(field('1000000000'), [], 'vault Earn')).toThrow('is not a fee');
  });
});

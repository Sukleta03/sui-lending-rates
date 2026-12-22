import { describe, expect, it } from 'vitest';
import { pageOfGoneLoop } from '../site/src/core/data/strategy.ts';
import { goneLoopTarget, loopSlugOf } from '../site/src/core/views/loop/address.ts';
import type { SiteLeg } from '../src/site/types.ts';

const leg = (protocol: string, symbol: string, kind: SiteLeg['kind']) => ({ protocol, symbol, kind }) as SiteLeg;
const RATES = {
  legs: [
    leg('navi', 'USDC', 'stablecoin'),
    leg('navi', 'USDT', 'stablecoin'),
    leg('navi-prime-11', 'eEARN', 'yield-dollar'),
    leg('navi', 'vSUI', 'staked-sui'),
    leg('suilend', 'WAL', 'other' as SiteLeg['kind']),
    leg('suilend', 'wBTC', 'bitcoin'),
  ],
};

describe('the family of a gone loop', () => {
  it('follows the first coin of its address, whatever kind of loop it was', () => {
    expect(pageOfGoneLoop('navi-usdc-navi-usdt', RATES)).toBe('/loops/stable');
    expect(pageOfGoneLoop('relay-navi-vsui-navi-usdc-navi-vsui', RATES)).toBe('/loops/sui');
    expect(pageOfGoneLoop('cross-loop-navi-prime-11-eearn-navi-prime-11-usdc-navi-usdc-navi-usdt', RATES)).toBe('/loops/stable');
    expect(pageOfGoneLoop('relay-suilend-wal-navi-usdc-suilend-wal', RATES)).toBe('/loops/wal');
  });

  it('matches a coin whose symbol carries its address digits, and prefers the longest protocol', () => {
    expect(pageOfGoneLoop('suilend-wbtc-1a2b-navi-usdc', RATES)).toBe('/loops/btc');
    const both = { legs: [leg('navi', 'PRIME', 'bitcoin'), ...RATES.legs] };
    expect(pageOfGoneLoop('navi-prime-11-eearn-navi-usdc', both)).toBe('/loops/stable');
  });

  it('takes the next coin the rates list when the first is gone, and names no page when none is', () => {
    expect(pageOfGoneLoop('scallop-usdc-navi-usdt', RATES)).toBe('/loops/stable');
    expect(pageOfGoneLoop('relay-', RATES)).toBeNull();
    expect(pageOfGoneLoop('navi-usdc-navi-usdt', { legs: [] })).toBeNull();
  });
});

describe('the fallback loop page', () => {
  it('reads the slug of a loop address only', () => {
    expect(loopSlugOf('/loop/navi-usdc-navi-usdt')).toBe('navi-usdc-navi-usdt');
    expect(loopSlugOf('/loop/navi-usdc-navi-usdt/')).toBe('navi-usdc-navi-usdt');
    expect(loopSlugOf('/loop/navi-usdc-navi-usdt.html')).toBe('navi-usdc-navi-usdt');
    expect(loopSlugOf('/loop')).toBeUndefined();
    expect(loopSlugOf('/loops/stable')).toBeUndefined();
  });

  it('sends a loop the fresh rates do not have to its family, which says so, and keeps one they have', () => {
    expect(goneLoopTarget('', '/loop/navi-usdc-navi-usdt', RATES)).toBe('/loops/stable?gone=1');
    expect(goneLoopTarget('', '/loop/no-such-thing', RATES)).toBeNull();
    expect(goneLoopTarget('loop:navi.USDC:navi.USDT', '/loop/navi-usdc-navi-usdt', RATES)).toBeNull();
  });

  it('waits while the fresh rates have not arrived, and leaves other addresses alone', () => {
    expect(goneLoopTarget(null, '/loop/navi-usdc-navi-usdt', RATES)).toBeNull();
    expect(goneLoopTarget('', '/loop', RATES)).toBeNull();
  });
});

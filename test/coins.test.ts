import { describe, expect, it } from 'vitest';
import { CoinDirectory, type CoinMetadataSource } from '../src/chain/coins.ts';

const SUI = '0x2::sui::SUI';
const MEME = '0xbb::meme::MEME';

/** A fake node: knows SUI, has no metadata for other coins, counts requests. */
function fakeSource(overrides: Record<string, () => unknown> = {}) {
  const calls: string[] = [];
  const source = {
    async getCoinMetadata({ coinType }: { coinType: string }) {
      calls.push(coinType);
      const override = overrides[coinType];
      if (override) return { coinMetadata: override() };
      if (coinType === SUI) {
        return { coinMetadata: { id: '0x1', decimals: 9, name: 'Sui', symbol: 'SUI', description: '', iconUrl: '' } };
      }
      return { coinMetadata: null };
    },
  } as unknown as CoinMetadataSource;
  return { source, calls };
}

describe('CoinDirectory', () => {
  it('returns symbol and name from metadata, with an empty icon as null', async () => {
    const { source } = fakeSource();
    const coins = await new CoinDirectory(source).resolve([SUI]);
    expect(coins[SUI]).toEqual({ symbol: 'SUI', name: 'Sui', decimals: 9, iconUrl: null });
  });

  it('names a coin without metadata after its type', async () => {
    const { source } = fakeSource();
    const coins = await new CoinDirectory(source).resolve([MEME]);
    expect(coins[MEME]).toEqual({ symbol: 'MEME', name: 'MEME', decimals: null, iconUrl: null });
  });

  it('asks the node once per coin, across calls and duplicates', async () => {
    const { source, calls } = fakeSource();
    const directory = new CoinDirectory(source);
    await directory.resolve([SUI, SUI, MEME]);
    await directory.resolve([SUI, MEME]);
    expect(calls.sort()).toEqual([MEME, SUI].sort());
  });

  it('falls back on a failed lookup and retries it next time', async () => {
    let fail = true;
    const { source, calls } = fakeSource({
      [SUI]: () => {
        if (fail) throw new Error('node unavailable');
        return { id: '0x1', decimals: 9, name: 'Sui', symbol: 'SUI', description: '', iconUrl: 'https://x/sui.png' };
      },
    });
    const directory = new CoinDirectory(source);

    expect((await directory.resolve([SUI]))[SUI]).toEqual({ symbol: 'SUI', name: 'SUI', decimals: null, iconUrl: null, unresolved: true });
    fail = false;
    expect((await directory.resolve([SUI]))[SUI]).toEqual({ symbol: 'SUI', name: 'Sui', decimals: 9, iconUrl: 'https://x/sui.png' });
    expect(calls).toHaveLength(2);
  });

  it('reports decimals only for coins that have metadata', async () => {
    const { source } = fakeSource();
    const decimals = await new CoinDirectory(source).decimals([SUI, MEME]);
    expect([...decimals]).toEqual([[SUI, 9]]);
  });

  it('resolves many coins with bounded concurrency', async () => {
    let running = 0;
    let peak = 0;
    const source = {
      async getCoinMetadata() {
        running++;
        peak = Math.max(peak, running);
        await new Promise((resolve) => setTimeout(resolve, 2));
        running--;
        return { coinMetadata: null };
      },
    } as unknown as CoinMetadataSource;
    const types = Array.from({ length: 20 }, (_, i) => `0x${i + 1}::c::C`);
    const coins = await new CoinDirectory(source, 4).resolve(types);
    expect(Object.keys(coins)).toHaveLength(20);
    expect(peak).toBeLessThanOrEqual(4);
  });
});

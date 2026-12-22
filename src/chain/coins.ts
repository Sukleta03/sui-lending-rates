import type { CoinInfo } from '../model.ts';
import type { SuiGrpcClient } from './client.ts';
import { coinTypeTail } from './coin-type.ts';

/** The part of the node client the directory needs. */
export type CoinMetadataSource = Pick<SuiGrpcClient, 'getCoinMetadata'>;

/**
 * Display names of coins, read from on-chain coin metadata and kept for the life of the process.
 * Metadata practically never changes, so each coin costs one node request per process start.
 */
export class CoinDirectory {
  readonly #source: CoinMetadataSource;
  readonly #concurrency: number;
  readonly #known = new Map<string, CoinInfo>();

  constructor(source: CoinMetadataSource, concurrency = 8) {
    this.#source = source;
    this.#concurrency = concurrency;
  }

  /**
   * Info for every given coin type. A coin without metadata gets a name derived from its type.
   * A coin whose lookup failed also does, but is asked again next time.
   */
  async resolve(coinTypes: Iterable<string>): Promise<Record<string, CoinInfo>> {
    const wanted = [...new Set(coinTypes)];
    const missing = wanted.filter((coinType) => !this.#known.has(coinType));
    const failed = new Set<string>();

    let next = 0;
    const worker = async (): Promise<void> => {
      while (next < missing.length) {
        const coinType = missing[next++]!;
        try {
          this.#known.set(coinType, await this.#lookup(coinType));
        } catch {
          failed.add(coinType);
        }
      }
    };
    await Promise.all(Array.from({ length: Math.min(this.#concurrency, missing.length) }, worker));

    const result: Record<string, CoinInfo> = {};
    for (const coinType of wanted) {
      result[coinType] = this.#known.get(coinType) ?? { ...fallbackInfo(coinType), unresolved: true };
    }
    return result;
  }

  /** Decimals of the given coins; coins without metadata are left out. */
  async decimals(coinTypes: string[]): Promise<Map<string, number>> {
    const known = new Map<string, number>();
    for (const [coinType, info] of Object.entries(await this.resolve(coinTypes))) {
      if (info.decimals !== null) known.set(coinType, info.decimals);
    }
    return known;
  }

  async #lookup(coinType: string): Promise<CoinInfo> {
    const { coinMetadata } = await this.#source.getCoinMetadata({ coinType });
    if (coinMetadata == null || coinMetadata.symbol.trim() === '') return fallbackInfo(coinType);
    return {
      symbol: coinMetadata.symbol.trim(),
      name: coinMetadata.name.trim() || coinMetadata.symbol.trim(),
      decimals: coinMetadata.decimals,
      iconUrl: coinMetadata.iconUrl?.trim() || null,
    };
  }
}

function fallbackInfo(coinType: string): CoinInfo {
  const tail = coinTypeTail(coinType);
  return { symbol: tail, name: tail, decimals: null, iconUrl: null };
}

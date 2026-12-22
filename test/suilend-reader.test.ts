import { describe, expect, it } from 'vitest';
import type { SuiGrpcClient } from '../src/chain/client.ts';
import { readSuilend } from '../src/protocols/suilend/reader.ts';

/** A registry listing `count` markets whose objects hold no reserves the parser accepts. */
function registryClient(count: number, requests: number[]): SuiGrpcClient {
  const type = 'f95b06141ed4a174f239417323bde3f209b972f5930d8521ea38a52aff3a6ddf::suilend::POOL';
  const name = Uint8Array.from([type.length, ...Buffer.from(type, 'ascii')]);
  const dynamicFields = Array.from({ length: count }, (_, i) => ({
    name: { bcs: name },
    value: { bcs: Uint8Array.from({ length: 32 }, (_, byte) => (byte === 31 ? i + 1 : 0)) },
  }));
  return {
    getObject: async () => ({ object: { json: { lending_markets: { id: '0x7ab1e' } } } }),
    listDynamicFields: async () => ({ dynamicFields, hasNextPage: false, cursor: null }),
    getObjects: async ({ objectIds }: { objectIds: string[] }) => {
      requests.push(objectIds.length);
      return { objects: objectIds.map(() => ({ json: {} })) };
    },
  } as unknown as SuiGrpcClient;
}

describe('readSuilend', () => {
  it('reads market objects in bounded batches and reports each bad market', async () => {
    const requests: number[] = [];
    const read = await readSuilend(registryClient(60, requests), 1_800_000_000_000);
    expect(requests).toEqual([50, 10]);
    expect(read.problems).toHaveLength(60);
    expect(read.reserves).toEqual([]);
  });
});

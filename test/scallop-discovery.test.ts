import { describe, expect, it } from 'vitest';
import type { TypeIndex } from '../src/chain/history.ts';
import { discoverScallop } from '../src/protocols/scallop/discovery.ts';

describe('discoverScallop', () => {
  it('reports the problems of a kept finding on every pass, not only the one that found it', async () => {
    let queries = 0;
    // One spool and no rewards pool for it.
    const index: TypeIndex = {
      async objectsOfType(type) {
        queries++;
        return type.endsWith('::spool::Spool') ? [{ address: '0x5b001', type, json: {} }] : [];
      },
    };
    const first = await discoverScallop(index, 1_800_000_000_000);
    const second = await discoverScallop(index, 1_800_000_060_000);
    expect(first.problems).toEqual(['scallop spool 0x5b001: no rewards pool found for it']);
    expect(second.problems).toEqual(first.problems);
    expect(second.discovery).toBe(first.discovery);
    // The second pass was served from the kept finding.
    expect(queries).toBe(3);
  });
});

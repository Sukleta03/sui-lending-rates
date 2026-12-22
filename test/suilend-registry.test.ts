import { describe, expect, it } from 'vitest';
import { parseRegistryEntry } from '../src/protocols/suilend/registry.ts';

describe('parseRegistryEntry', () => {
  it('decodes the market type name and object id', () => {
    const type = 'f95b06141ed4a174f239417323bde3f209b972f5930d8521ea38a52aff3a6ddf::suilend::MAIN_POOL';
    // BCS string: one length byte (the type is shorter than 128 bytes), then the text.
    const name = Uint8Array.from([type.length, ...Buffer.from(type, 'ascii')]);
    const id = Uint8Array.from({ length: 32 }, (_, i) => i + 1);

    expect(parseRegistryEntry(name, id)).toEqual({
      id: '0x0102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f20',
      label: 'MAIN_POOL',
    });
  });
});

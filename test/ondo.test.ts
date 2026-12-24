import { describe, expect, it } from 'vitest';
import { ondoPrices } from '../src/tokens/ondo.ts';

const word = (dollars: number) => `0x${BigInt(Math.round(dollars * 1e18)).toString(16).padStart(64, '0')}`;
type Call = { id: number; params: [{ data: string }, string] };

/** A node that answers each call with `answer` of the second asked for, in reverse order. */
const node = (answer: (second: number) => string | undefined, asked: string[] = []) => async (url: string, init: RequestInit) => {
  asked.push(new URL(url).host);
  const calls = JSON.parse(String(init.body)) as Call[];
  return new Response(JSON.stringify(calls.map(({ id, params }) => ({ id, result: answer(Number(`0x${params[0].data.slice(10)}`)) })).reverse()));
};

describe("Ondo's price of USDY", () => {
  it('is read for each moment asked, in their order', async () => {
    const prices = await ondoPrices([1_000_000, 2_000_999], node((second) => word(1 + second / 1e6)));
    expect(prices).toEqual([1.001, 1.002]);
    expect(await ondoPrices([], node(() => undefined))).toEqual([]);
  });

  it('comes from the next node when one fails or answers nonsense, and fails when all do', async () => {
    const asked: string[] = [];
    const flaky = async (url: string, init: RequestInit) => (asked.length === 0 ? (asked.push('down'), new Response('', { status: 429 })) : node(() => word(1.15), asked)(url, init));
    expect(await ondoPrices([1], flaky)).toEqual([1.15]);
    expect(asked).toHaveLength(2);
    await expect(ondoPrices([1], node(() => '0x'))).rejects.toThrow(/^Ondo's price not read: .*no price for 1970/);
    await expect(ondoPrices([1], node(() => word(1157)))).rejects.toThrow('no price for');
  });
});

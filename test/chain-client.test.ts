import { describe, expect, it } from 'vitest';
import { cappedFetch } from '../src/chain/client.ts';

describe('the node request cap', () => {
  it('never runs more requests at once than the cap, and runs every one', async () => {
    let running = 0;
    let peak = 0;
    const inner = (async () => {
      running++;
      peak = Math.max(peak, running);
      await new Promise((resolve) => setTimeout(resolve, 5));
      running--;
      return new Response('ok');
    }) as typeof fetch;
    const capped = cappedFetch(3, inner);
    const answers = await Promise.all(Array.from({ length: 20 }, () => capped('http://node/x')));
    expect(answers).toHaveLength(20);
    expect(peak).toBe(3);
    expect(running).toBe(0);
  });

  it('fails a request that does not answer in time and frees its slot', async () => {
    let calls = 0;
    const inner = ((_input: unknown, init?: RequestInit) => {
      calls++;
      if (calls > 1) return Promise.resolve(new Response('ok'));
      return new Promise<Response>((_resolve, reject) => init?.signal?.addEventListener('abort', () => reject(init.signal?.reason)));
    }) as typeof fetch;
    const capped = cappedFetch(1, inner, 30);
    await expect(capped('http://node/x')).rejects.toThrow();
    await expect(capped('http://node/x')).resolves.toBeInstanceOf(Response);
  });

  it('frees the slot of a request that fails', async () => {
    let calls = 0;
    const inner = (async () => {
      calls++;
      if (calls === 1) throw new Error('down');
      return new Response('ok');
    }) as typeof fetch;
    const capped = cappedFetch(1, inner);
    await expect(capped('http://node/x')).rejects.toThrow('down');
    await expect(capped('http://node/x')).resolves.toBeInstanceOf(Response);
  });
});

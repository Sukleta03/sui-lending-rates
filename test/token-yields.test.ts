import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { AbsentObjectError, type ChainHistory, GraphqlHistory } from '../src/chain/history.ts';
import {
  aftermathRate,
  alphaFiRate,
  checkEdgeSteps,
  checkFresh,
  measureYields,
  naviPriceRate,
  r25Rate,
  rateOf,
  type RatePoint,
  stakingApr,
  VOLO_BURNED_CERT,
  voloRate,
  YieldCache,
} from '../src/tokens/rates.ts';

// Ondo's prices come from Ethereum: no test asks it.
const ondoPrices = vi.hoisted(() => vi.fn(async (atMs: readonly number[]) => atMs.map(() => 1.15)));
vi.mock('../src/tokens/ondo.ts', () => ({ ondoPrices }));

/** Real states captured from mainnet on 2026-12-08/09; see each test for the checkpoint. */
function fixture(): Record<string, any> {
  return JSON.parse(readFileSync(new URL('./fixtures/staking-tokens.json', import.meta.url), 'utf8'));
}
/** rcUSDp and USDY states at the ends of epochs 1306 and 1336 (checkpoints 343530641, 354240352). */
function dollars(): Record<string, any> {
  return JSON.parse(readFileSync(new URL('./fixtures/dollar-tokens.json', import.meta.url), 'utf8'));
}
function more(): Record<string, any> {
  return JSON.parse(readFileSync(new URL('./fixtures/staking-tokens-more.json', import.meta.url), 'utf8'));
}

const DAY = 24 * 60 * 60 * 1000;

describe('exchange rates of vSUI, stSUI and afSUI', () => {
  it('computes the vSUI rate net of reward fees and of the burned vSUI', () => {
    // Checkpoint 353888990, the one of Volo's epoch-change transaction of epoch 1336.
    const { voloPool, voloMetadata } = more();
    const parts = voloRate(voloPool.json, voloMetadata.json);
    expect(parts).toEqual({
      base: 21_511_371_091_296_655n - 42_464_954_844_904n,
      tokens: 20_208_947_294_243_916n - VOLO_BURNED_CERT,
      refreshEpoch: 1336,
    });
    // A stake of 4,604.757411827 SUI later that epoch minted 4,300.719914228 vSUI: the same rate.
    expect(rateOf(parts)).toBeCloseTo(4_604_757_411_827 / 4_300_719_914_228, 11);
    // Without the burned amount the rate would be 0.8% lower, below the market price.
    expect(rateOf({ ...parts, tokens: parts.tokens + VOLO_BURNED_CERT })).toBeCloseTo(1.0623, 4);
  });

  it('computes the stSUI rate without tokens lent to a flash stake', () => {
    const { alphafi } = more();
    expect(rateOf(alphaFiRate(alphafi.json))).toBeCloseTo(1.041732344605, 11);
    const json = { ...alphafi.json, flash_stake_lst: '93907594268042' };
    expect(alphaFiRate(json).tokens).toBe(500_000_000_000_000n);
    expect(alphaFiRate(json).refreshEpoch).toBe(1335);
  });

  it('computes the afSUI rate exactly as the vault reported it at its epoch change', () => {
    // Checkpoint 353881984: Aftermath's EpochWasChangedEvent of epoch 1336 reported these totals.
    const { aftermathState, aftermathSafe } = more();
    const parts = aftermathRate(aftermathState.json, aftermathSafe.json);
    expect(parts).toEqual({ base: 1_810_929_461_801_680n, tokens: 1_679_975_933_727_030n, refreshEpoch: 1336 });
    // A stake of 1.640307608 SUI that day minted 1.521692237 afSUI (rounded to the last unit).
    expect(rateOf(parts)).toBeCloseTo(1_640_307_608 / 1_521_692_237, 8);
  });

  it('names the path of a missing field', () => {
    const { voloPool, voloMetadata, aftermathState, aftermathSafe } = more();
    delete voloPool.json.validator_pool.last_refresh_epoch;
    delete aftermathSafe.json.obj;
    expect(() => voloRate(voloPool.json, voloMetadata.json)).toThrow(/volo\.validator_pool\.last_refresh_epoch/);
    expect(() => aftermathRate(aftermathState.json, aftermathSafe.json)).toThrow(/aftermath\.safe\.obj/);
  });
});

describe('dollar tokens that earn by design', () => {
  const { ends, start, end } = dollars();
  const at = (state: any, epoch: any) => ({ ...epoch, state });

  it('computes the rcUSDp rate as staked rcUSD over the rcUSDp supply', () => {
    const parts = r25Rate(end.r25Inner.json, end.r25Cap.json);
    expect(parts).toEqual({ base: 8_219_719_879_799n, tokens: 7_546_108_945_232n, refreshEpoch: null });
    // An unstake of 100,000 rcUSDp on 2026-12-08 paid 108,902.419616 rcUSD; one daily interest
    // report of about 0.022% came after it, before this state.
    expect(rateOf(parts) / 1.08902419616).toBeCloseTo(1.00022, 4);
  });

  it('measures rcUSDp at about 8% a year over 30 epochs, as R25 reports it', () => {
    const apr = stakingApr(at(r25Rate(start.r25Inner.json, start.r25Cap.json), ends[0]), at(r25Rate(end.r25Inner.json, end.r25Cap.json), ends[1]));
    expect(apr).toBeCloseTo(0.0803, 3);
  });

  it('refuses a USDY price older than a day at the moment it is read for', () => {
    const state = naviPriceRate(end.usdyPrice.json);
    expect(state.updatedAtMs).toBe(1_796_855_905_287);
    const day = { maxAgeMs: DAY };
    // The price was 1.4 h old at the end of epoch 1336.
    expect(checkFresh(day, state, ends[1].atMs)).toBe(state);
    expect(() => checkFresh(day, state, state.updatedAtMs! + DAY + 3_600_000)).toThrow(/last updated 25.0 h before .*, more than 24 h/);
    // A token without a limit is not judged; one with a limit must say when it was updated.
    expect(checkFresh({}, state, Number.MAX_SAFE_INTEGER)).toBe(state);
    const { updatedAtMs: _, ...undated } = state;
    expect(() => checkFresh(day, undated, 0)).toThrow(/does not say when/);
  });

  it('measures USDY by the growth of its price in NAVI', () => {
    expect(rateOf(naviPriceRate(end.usdyPrice.json))).toBe(1.15577);
    const apr = stakingApr(at(naviPriceRate(start.usdyPrice.json), ends[0]), at(naviPriceRate(end.usdyPrice.json), ends[1]));
    expect(apr).toBeCloseTo(((1.15577 / 1.151896 - 1) * (365 * DAY)) / (ends[1].atMs - ends[0].atMs), 12);
    expect(apr).toBeCloseTo(0.0409, 3);
  });
});

describe('staking yield between two epoch ends', () => {
  const T0 = Date.UTC(2026, 11, 2, 0, 5, 46);
  const point = (epoch: number, atMs: number, base: bigint, refreshEpoch: number | null = epoch): RatePoint => ({
    epoch,
    checkpoint: epoch * 1000,
    atMs,
    state: { base, tokens: 1_000_000_000_000n, refreshEpoch },
  });

  it('scales the growth of the rate over the window to a year', () => {
    const apr = stakingApr(point(1328, T0, 1_030_000_000_000n), point(1335, T0 + 7 * DAY, 1_030_700_000_000n));
    expect(apr).toBeCloseTo(((1.0307 / 1.03 - 1) * 365) / 7, 12);
  });

  it('refuses a state that did not take in the rewards of its own epoch', () => {
    expect(() => stakingApr(point(1328, T0, 1_030_000_000_000n, 1327), point(1335, T0 + 7 * DAY, 1_030_700_000_000n))).toThrow(
      /end of epoch 1328 last took in rewards in epoch 1327/,
    );
  });

  it('accepts a state that does not record its refresh', () => {
    expect(stakingApr(point(1328, T0, 1_030_000_000_000n, null), point(1335, T0 + 7 * DAY, 1_030_000_000_000n, null))).toBe(0);
  });

  it('refuses a yield outside what staking pays', () => {
    expect(() => stakingApr(point(1328, T0, 1_030_000_000_000n), point(1335, T0 + 7 * DAY, 1_040_000_000_000n))).toThrow(
      /yield 50\.\d+% over epochs 1328\.\.1335 is outside -1%\.\.15%/,
    );
    expect(() => stakingApr(point(1328, T0, 1_030_000_000_000n), point(1335, T0 + 7 * DAY, 1_029_000_000_000n))).toThrow(/is outside/);
    expect(() => stakingApr(point(1328, T0, 1_030_000_000_000n), point(1335, T0, 1_030_000_000_000n))).toThrow(/is empty/);
  });
});

describe('measuring the yields of every tracked token', () => {
  const SSUI_STATE = '0x15eda7330c8f99c30e430b4d82fd7ab2af3ead4ae17046fcb224aa9bad394f6b';
  const ISUI_STATE = '0x4c19387aae1ce9baec9f53d7e7a1dcae348a2fd5614785a7047b0b8cbc5494d7';
  const SSUI = '0x83556891f4a0f233ce7b05cfe7f957d4020492a34f5405b2cb9377d060bef4bf::spring_sui::SPRING_SUI';
  const ISUI = '0x285b49635f4ed253967a2a4a5f0c5aea2cbd9dd0fc427b4086f3fad7ccef2c29::i_sui::I_SUI';
  const USDY = '0x960b531667636f39e85867775f52f6b1f220a058c4de786905bdf761e06a56bb::usdy::USDY';
  const T0 = Date.UTC(2026, 11, 2, 0, 5, 46);
  // Checkpoints of the epoch ends: START + (epoch - 1305), the last one (1335) END. Staking tokens
  // measure the last 7 epochs (from START + 23), the dollar tokens 30; the 7 before 1305 are read
  // for windows moved back past a skipped update.
  const START = 351_370_387;
  const WEEK_START = START + 23;
  const END = 353_881_969;
  const epochOf = (checkpoint: number) => (checkpoint === END ? 1335 : 1305 + (checkpoint - START));

  /** The captured state of each object, marked as refreshed in the epoch its checkpoint ends. */
  function stateOf(objectId: string, epoch: number): unknown {
    const f = fixture();
    const m = more();
    const price = { value: '1246192464', update_time: Math.floor((T0 + (epoch - 1328) * DAY) / 1000) };
    const byId: Record<string, unknown> = {
      // Current's price of sUSN, set at each epoch end.
      '0x20cbadfde2d104f905e94aaeec49c07683b819ad7ee0c5513a9411f6aa9f36c3': { name: 'a::susn::SUSN', value: { spot: price, ema: price } },
      '0x47b224762220393057ebf4f70501b6e657c3e56684737568439a04f80849b2ca': f.haedal,
      [m.voloPool.objectId]: m.voloPool.json,
      [m.voloMetadata.objectId]: m.voloMetadata.json,
      [m.alphafi.objectId]: m.alphafi.json,
      [m.aftermathState.objectId]: m.aftermathState.json,
      [m.aftermathSafe.objectId]: m.aftermathSafe.json,
      ...Object.fromEntries(Object.values(dollars().end).map((state: any) => [state.objectId, state.json])),
    };
    const json = structuredClone(byId[objectId] ?? f.spring) as any;
    const mark = (value: any) => {
      if (value === null || typeof value !== 'object') return;
      for (const key of Object.keys(value)) {
        if (key === 'last_refresh_epoch' || key === 'active_epoch') value[key] = String(epoch);
        else mark(value[key]);
      }
    };
    mark(json);
    return json;
  }

  const ASKED = Array.from({ length: 38 }, (_, i) => 1298 + i);

  function fakeHistory({ neverRefreshed = false, iSuiFrom = 0, earlierFails = false } = {}): ChainHistory & { calls: string[] } {
    const calls: string[] = [];
    return {
      calls,
      async epochEnds(epochs) {
        calls.push(`epochs ${epochs.join(',')}`);
        expect(epochs).toEqual(ASKED);
        return epochs.map((epoch) => ({ epoch, checkpoint: epoch === 1335 ? END : START + (epoch - 1305), atMs: T0 + (epoch - 1328) * DAY }));
      },
      async objectsAt(keys) {
        calls.push(`objects ${keys.length}`);
        if (earlierFails && calls.length === 3) throw new Error('service unavailable');
        return keys.map(({ objectId, checkpoint }) => {
          if (objectId === ISUI_STATE && epochOf(checkpoint) < iSuiFrom) return new AbsentObjectError(`object ${objectId} did not exist yet`);
          const json = stateOf(objectId, epochOf(checkpoint)) as any;
          // sSUI grew by 0.1% over the week; iSUI was not refreshed in the first epoch.
          if (objectId === SSUI_STATE && checkpoint === WEEK_START) {
            json.storage.total_sui_supply = String((BigInt(json.storage.total_sui_supply) * 1000n) / 1001n);
          }
          if (objectId === ISUI_STATE && (checkpoint === WEEK_START || neverRefreshed)) json.storage.last_refresh_epoch = '1300';
          return json;
        });
      },
    };
  }

  it('reads the epoch ends, the window ends and the earlier windows a token needs, and measures each token', async () => {
    const history = fakeHistory();
    const { yields, problems } = await measureYields(history, 1336);
    expect(history.calls).toEqual([`epochs ${ASKED.join(',')}`, expect.stringMatching(/^objects \d+$/), expect.stringMatching(/^objects \d+$/)]);
    expect(yields.get(SSUI)!.apr).toBeCloseTo(((1.001 - 1) * 365) / 7, 4);
    expect(yields.get(SSUI)).toMatchObject({ aprFromMs: T0, aprToMs: T0 + 7 * DAY });
    // The others did not move in this made-up week.
    const others = [...yields].filter(([coinType]) => coinType !== SSUI);
    expect(others.length).toBeGreaterThanOrEqual(5);
    expect(yields.get(USDY)).toMatchObject({ apr: 0, aprFromMs: T0 - 23 * DAY, aprToMs: T0 + 7 * DAY });
    for (const [, measured] of others) expect(measured.apr).toBe(0);
    // iSUI's window starts on a state that missed its epoch's rewards: the window one epoch earlier is sound.
    expect(yields.get(ISUI)).toMatchObject({ apr: 0, aprFromMs: T0 - DAY, aprToMs: T0 + 6 * DAY });
    expect(problems).toEqual([]);
  });

  it('reports a token whose windows are unsound as far back as it may look', async () => {
    const { yields, problems } = await measureYields(fakeHistory({ neverRefreshed: true }), 1336);
    expect(yields.has(ISUI)).toBe(false);
    expect(problems).toEqual([
      `token yield ${ISUI}: the state at the end of epoch 1328 last took in rewards in epoch 1300; no window up to 7 epochs earlier was sound either`,
    ]);
  });

  it('names the real reason when an earlier window fails for another one', async () => {
    const { yields, problems } = await measureYields(fakeHistory({ neverRefreshed: true, iSuiFrom: 1326 }), 1336);
    expect(yields.has(ISUI)).toBe(false);
    expect(problems).toEqual([
      `token yield ${ISUI}: the state at the end of epoch 1328 last took in rewards in epoch 1300; the window 3 epochs earlier failed: object ${ISUI_STATE} did not exist yet`,
    ]);
  });

  it('keeps the other yields and says so when the earlier windows cannot be read', async () => {
    const { yields, problems } = await measureYields(fakeHistory({ earlierFails: true }), 1336);
    expect(yields.has(ISUI)).toBe(false);
    expect(yields.get(SSUI)!.apr).toBeGreaterThan(0);
    expect(problems).toEqual([
      `token yield ${ISUI}: the state at the end of epoch 1328 last took in rewards in epoch 1300; the earlier windows could not be read: service unavailable`,
    ]);
  });

  it("measures USDY by its issuer's prices, and by the market's when they cannot be read", async () => {
    ondoPrices.mockResolvedValueOnce([1.15, 1.15 * (1 + 0.0376 * (30 / 365))]);
    expect((await measureYields(fakeHistory(), 1336)).yields.get(USDY)!.apr).toBeCloseTo(0.0376, 4);
    expect(ondoPrices).toHaveBeenLastCalledWith([T0 - 23 * DAY, T0 + 7 * DAY]);
    ondoPrices.mockRejectedValueOnce(new Error('unreachable'));
    const { yields, problems } = await measureYields(fakeHistory(), 1336);
    expect(yields.get(USDY)).toMatchObject({ apr: 0, aprFromMs: T0 - 23 * DAY });
    expect(problems).toEqual([`token yield ${USDY}: unreachable; measured from the market price until the next epoch`]);
  });

  it('measures once per epoch and retries a measurement that failed', async () => {
    let failing = true;
    const history = fakeHistory();
    const flaky: ChainHistory = {
      epochEnds: (epochs) => (failing ? Promise.reject(new Error('unreachable')) : history.epochEnds(epochs)),
      objectsAt: (keys) => history.objectsAt(keys),
    };
    const cache = new YieldCache(flaky);
    await expect(cache.get(1336)).rejects.toThrow('unreachable');
    failing = false;
    const first = await cache.get(1336);
    expect(await cache.get(1336)).toBe(first);
    expect(history.calls).toHaveLength(3);
  });
});

describe('the edge steps of a token that does not record its refresh', () => {
  const epochs = [1328, 1329, 1330, 1331, 1332, 1333, 1334, 1335];
  const ratesOf = (steps: number[]) => steps.reduce((rates, step) => [...rates, rates[rates.length - 1]! + step], [1.08]);

  it('accepts a window whose edges took in one step each, uneven inside', () => {
    expect(() => checkEdgeSteps(ratesOf([1, 1.2, 0, 2, 0.9, 1.1, 1.3].map((step) => step * 3e-5)), epochs)).not.toThrow();
    // Haedal on chain, epochs 1329 to 1336: four skipped updates caught up inside the window.
    expect(() => checkEdgeSteps(ratesOf([1, 0.01, 0, 0, 0, 5.49, 1].map((step) => step * 3e-5)), epochs)).not.toThrow();
    // A token that did not grow is left to the yield's range check.
    expect(() => checkEdgeSteps(ratesOf([0, 0, 0, 0, 0, 0, 0]), epochs)).not.toThrow();
  });

  it('refuses a window short of its last step or holding an extra first one', () => {
    expect(() => checkEdgeSteps(ratesOf([1, 1, 1, 1, 1, 1, 0].map((step) => step * 3e-5)), epochs)).toThrow(
      "the rate step into epoch 1335 is 0.00 times the window's mean step",
    );
    expect(() => checkEdgeSteps(ratesOf([2, 1, 1, 1, 1, 1, 1].map((step) => step * 3e-5)), epochs)).toThrow(/into epoch 1329 is 1.75 times/);
    // Starting inside a run of skips: the window holds their catch-up as well.
    expect(() => checkEdgeSteps(ratesOf([0, 0, 3, 1, 1, 1, 1].map((step) => step * 3e-5)), epochs)).toThrow(/into epoch 1329 is 0.00 times/);
  });
});

describe('past chain state over GraphQL', () => {
  const respond = (body: unknown, status = 200) =>
    Promise.resolve(new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } }));

  it('finds the last checkpoint of each epoch', async () => {
    const requests: any[] = [];
    const history = new GraphqlHistory('https://example.invalid/graphql', (url, init) => {
      requests.push({ url, body: JSON.parse(String(init.body)) });
      return respond({
        data: {
          e0: { endTimestamp: '2026-12-02T00:05:45.937Z', checkpoints: { nodes: [{ sequenceNumber: 351370410, timestamp: '2026-12-02T00:05:45.937Z' }] } },
          e1: { endTimestamp: '2026-12-09T00:05:46.150Z', checkpoints: { nodes: [{ sequenceNumber: 353881969, timestamp: '2026-12-09T00:05:46.150Z' }] } },
        },
      });
    });
    expect(await history.epochEnds([1328, 1335])).toEqual([
      { epoch: 1328, checkpoint: 351370410, atMs: Date.parse('2026-12-02T00:05:45.937Z') },
      { epoch: 1335, checkpoint: 353881969, atMs: Date.parse('2026-12-09T00:05:46.150Z') },
    ]);
    expect(requests).toHaveLength(1);
    expect(requests[0].url).toBe('https://example.invalid/graphql');
    expect(requests[0].body.query).toContain('epoch(epochId: 1328)');
    expect(requests[0].body.query).toContain('epoch(epochId: 1335)');
  });

  it('refuses an epoch that has not ended', async () => {
    const history = new GraphqlHistory('https://example.invalid/graphql', () =>
      respond({ data: { e0: { endTimestamp: null, checkpoints: { nodes: [{ sequenceNumber: 1, timestamp: '2026-12-09T00:05:46.150Z' }] } } } }),
    );
    await expect(history.epochEnds([1336])).rejects.toThrow('epoch 1336 has not ended');
  });

  it('reads objects at checkpoints and marks the missing ones', async () => {
    let variables: any;
    const history = new GraphqlHistory('https://example.invalid/graphql', (_url, init) => {
      variables = JSON.parse(String(init.body)).variables;
      return respond({ data: { multiGetObjects: [{ address: '0xa', asMoveObject: { contents: { json: { x: '1' } } } }, null] } });
    });
    const states = await history.objectsAt([
      { objectId: '0xa', checkpoint: 10 },
      { objectId: '0xb', checkpoint: 10 },
    ]);
    expect(variables).toEqual({ keys: [{ address: '0xa', atCheckpoint: 10 }, { address: '0xb', atCheckpoint: 10 }] });
    expect(states[0]).toEqual({ x: '1' });
    expect(states[1]).toBeInstanceOf(Error);
  });

  it('gives each epoch its own end or error, so one not yet ended does not cost the rest', async () => {
    const history = new GraphqlHistory('https://example.invalid/graphql', () =>
      respond({
        data: {
          e0: { endTimestamp: '2026-12-09T00:05:46.150Z', checkpoints: { nodes: [{ sequenceNumber: 353881969, timestamp: '2026-12-09T00:05:46.150Z' }] } },
          e1: { endTimestamp: null, checkpoints: { nodes: [] } },
          e2: null,
        },
      }),
    );
    const ends = await history.epochEndsEach([1335, 1336, 1337]);
    expect(ends[0]).toEqual({ epoch: 1335, checkpoint: 353881969, atMs: Date.parse('2026-12-09T00:05:46.150Z') });
    expect(ends[1]).toEqual(new Error('epoch 1336 has not ended'));
    expect(ends[2]).toEqual(new Error('epoch 1337: the service does not know it'));
  });

  it('refuses an answer with more or fewer objects than keys asked', async () => {
    const short = new GraphqlHistory('https://example.invalid/graphql', () =>
      respond({ data: { multiGetObjects: [{ address: '0xa', asMoveObject: { contents: { json: { x: '1' } } } }] } }),
    );
    await expect(
      short.objectsAt([
        { objectId: '0xa', checkpoint: 10 },
        { objectId: '0xb', checkpoint: 10 },
      ]),
    ).rejects.toThrow('multiGetObjects: 1 answers for 2 keys');
  });

  it('asks again after a dropped connection, a timeout or a cut-off body, and gives up after the last wait', async () => {
    const good = { data: { multiGetObjects: [{ asMoveObject: { contents: { json: { x: '1' } } } }] } };
    const failures = [
      () => Promise.reject(new TypeError('fetch failed')),
      () => Promise.reject(new DOMException('The operation was aborted due to timeout', 'TimeoutError')),
      () => Promise.resolve(new Response('<html>bad gateway', { status: 200 })),
    ];
    let calls = 0;
    const flaky = new GraphqlHistory('https://example.invalid/graphql', () => failures[calls++]?.() ?? respond(good), [0, 0, 0]);
    expect(await flaky.objectsAt([{ objectId: '0xa', checkpoint: 1 }])).toEqual([{ x: '1' }]);
    expect(calls).toBe(4);

    const down = new GraphqlHistory('https://example.invalid/graphql', () => Promise.reject(new TypeError('fetch failed')), [0]);
    await expect(down.objectsAt([{ objectId: '0xa', checkpoint: 1 }])).rejects.toThrow('fetch failed');
  });

  it('reports service errors', async () => {
    const failing = new GraphqlHistory('https://example.invalid/graphql', () => respond({ errors: [{ message: 'too complex' }] }));
    await expect(failing.objectsAt([{ objectId: '0xa', checkpoint: 1 }])).rejects.toThrow(/too complex/);
    const down = new GraphqlHistory('https://example.invalid/graphql', () => respond({}, 503), []);
    await expect(down.epochEnds([1])).rejects.toThrow(/HTTP 503/);
  });

  it('waits and asks again when the service turns a request away', async () => {
    let calls = 0;
    const busy = new GraphqlHistory(
      'https://example.invalid/graphql',
      () => {
        calls++;
        return calls === 1 ? respond({}, 429) : respond({ data: { multiGetObjects: [{ asMoveObject: { contents: { json: { x: '1' } } } }] } });
      },
      [0],
    );
    expect(await busy.objectsAt([{ objectId: '0xa', checkpoint: 1 }])).toEqual([{ x: '1' }]);
    expect(calls).toBe(2);
  });
});

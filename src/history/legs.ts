import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import type { SuiGrpcClient } from '../chain/client.ts';
import type { CoinDirectory } from '../chain/coins.ts';
import { describeError } from '../chain/errors.ts';
import { readJsonIfThere, writeFileAtomic } from '../files.ts';
import type { EpochEnd, GraphqlHistory } from '../chain/history.ts';
import { pastClient, type FieldListings, type PastObjects } from '../chain/past.ts';
import { readChainTip } from '../chain/position.ts';
import { DAY_MS, MS_PER_YEAR } from '../math/time.ts';
import { PROTOCOL_IDS, type Snapshot, type TokenRate } from '../model.ts';
import { PROTOCOLS } from '../protocols/index.ts';
import { toSiteRates } from '../site/export.ts';
import { dataLicense } from '../site/license.ts';
import type { SiteHistory, SiteHistoryDay, SiteRates } from '../site/types.ts';
import { APR_WINDOW_EPOCHS, checkFresh, issuerPriced, postedSpan, rateOf, readTokenRates, yieldWindowEpochs, type TrackedToken, type YieldCache } from '../tokens/rates.ts';
import { findVaultTokens, type VaultIndex } from '../tokens/vault-providers.ts';

/**
 * The rates of every leg once a day, for the history of strategies. Each day is the state at the
 * end of an epoch, read through the same protocol readers and site export as the live rates, so
 * the past is worked out exactly as today is. Rewards are what each program paid that day.
 */

/** Days kept. */
export const HISTORY_DAYS = 180;
/** Tries per protocol and day: the public service sometimes fails a request. */
const TRIES = 3;

/** Supply, supply reward, borrow and borrow reward APR of a leg on one day. */
type LegRates = [number, number, number, number];

/** What one day held: each leg's rates and each staking token's exchange rate. */
export interface DayRead {
  end: EpochEnd;
  legs: Map<string, LegRates>;
  tokenRates: Map<string, number>;
  /** Yield windows in epochs of the tokens in `tokenRates` found by type (vault shares), whose window only they know. */
  tokenWindows?: Map<string, number>;
  /** Share price of each vault read that day, by vault id; 0 when it had none (see `readVaultRates`). */
  vaultRates?: Map<string, number>;
  /** When each vault's price of that day was posted, for vaults whose operator posts it; 0 when it never was. */
  vaultTimes?: Map<string, number>;
  problems: string[];
}

/** What the vaults alone said on one day. */
interface VaultDay {
  rates: Map<string, number>;
  times: Map<string, number>;
}

/** Token yields are measured from the days themselves, not per day. */
const NO_YIELDS: Pick<YieldCache, 'get'> = { get: async () => ({ yields: new Map(), problems: [] }) };

function legKey(protocol: string, coinType: string): string {
  return `${protocol}|${coinType}`;
}

/** Every leg's rates at the end of one epoch. */
export async function readDay(
  live: SuiGrpcClient,
  coins: CoinDirectory,
  past: GraphqlHistory,
  end: EpochEnd,
  listings: FieldListings,
  shownVaults: readonly string[] = [],
): Promise<DayRead> {
  const client = pastClient(live, past, end.checkpoint, listings);
  const snapshot: Snapshot = {
    takenAtMs: end.atMs,
    reserves: [],
    coins: {},
    tokenRates: [],
    markets: [],
    pairModes: [],
    chain: null,
    problems: [],
  };
  const reads = await Promise.all(
    PROTOCOL_IDS.map(async (protocol) => {
      for (let attempt = 1; ; attempt++) {
        try {
          const read = await PROTOCOLS[protocol].read(client, end.atMs, (types) => coins.decimals(types), past);
          // A part the reader could not reach (a reward table, a pool) would be stored as paying 0.
          // Objects that did not exist yet on that day are reported too, and are not a reason.
          const failed = read.problems.filter(isTransient);
          if (failed.length > 0) throw new Error(failed.join('; '));
          return read;
        } catch (error) {
          if (attempt >= TRIES) {
            snapshot.problems.push(`${protocol} at epoch ${end.epoch}: ${describeError(error)}`);
            return null;
          }
        }
      }
    }),
  );
  // A day missing a protocol would show its legs as not listed: it is left for the next update.
  if (reads.includes(null)) throw new Error(snapshot.problems.join('; '));
  for (const read of reads) {
    snapshot.reserves.push(...read!.reserves);
    snapshot.pairModes.push(...(read!.pairModes ?? []));
  }
  // Vault shares count too where a market lists them (Ember's eEARN, PPLUS). They are found with
  // today's time, so one finding serves every past day.
  const findProblems: string[] = [];
  const found = await findVaultTokens(past, Date.now(), findProblems);
  const tokens = await readTokenRates(client, NO_YIELDS, { vaultTokens: found, nowMs: end.atMs });
  const tokenProblems = [...findProblems, ...tokens.problems];
  if (tokenProblems.some(isTransient)) throw new Error(tokenProblems.join('; '));
  snapshot.tokenRates = tokens.rates;
  snapshot.coins = await coins.resolve(snapshot.reserves.map((reserve) => reserve.coinType));

  const legs = new Map<string, LegRates>();
  const listed = new Set<string>();
  for (const leg of toSiteRates(snapshot).legs) {
    legs.set(legKey(leg.protocol, leg.coinType), [leg.supplyApr, leg.supplyRewardApr, leg.borrowApr, leg.borrowRewardApr]);
    listed.add(leg.coinType);
  }
  return { end, legs, ...dayTokens(tokens.rates, found, listed, shownVaults), problems: snapshot.problems };
}

/**
 * A day's token rates: every token of the code's list, and the vault shares found by type that
 * a market lists that day (`listed`) or whose vault the site shows (`shownVaults`), with their
 * yield windows. A shown vault's share is kept on days no market lists it, so a market that
 * lists it later has the window before its first day. Other shares would only grow the file.
 */
export function dayTokens(
  rates: ReadonlyArray<Pick<TokenRate, 'coinType' | 'rate'>>,
  found: ReadonlyArray<Pick<TrackedToken, 'coinType' | 'windowEpochs' | 'stateIds'>>,
  listed: ReadonlySet<string>,
  shownVaults: readonly string[] = [],
): { tokenRates: Map<string, number>; tokenWindows: Map<string, number> } {
  const windows = new Map(found.map((token) => [token.coinType, token.windowEpochs ?? APR_WINDOW_EPOCHS]));
  const shown = new Set(found.filter((token) => isVaultOf(token, shownVaults)).map((token) => token.coinType));
  const kept = rates.filter((token) => !windows.has(token.coinType) || listed.has(token.coinType) || shown.has(token.coinType));
  return {
    tokenRates: new Map(kept.map((token) => [token.coinType, token.rate])),
    tokenWindows: new Map(kept.flatMap((token) => (windows.has(token.coinType) ? [[token.coinType, windows.get(token.coinType)!] as const] : []))),
  };
}

/** A problem a later try may not have: the service turned the request away, timed out or failed. */
export function isTransient(problem: string): boolean {
  return /HTTP \d|timed? ?out|aborted|fetch failed|ECONN|socket|network/i.test(problem);
}

/**
 * The history file as written, or `null` when there is none. One that cannot be read throws: an
 * update must not replace its days with the one or two it reads itself.
 */
export function readHistoryFile(path: string): SiteHistory | null {
  const history = readJsonIfThere(path) as SiteHistory | null | undefined;
  if (history === undefined) return null;
  if (!Array.isArray(history?.days)) throw new Error(`${path}: not a history file`);
  return history;
}

/**
 * Brings the history file at `path` up to the last completed epoch: reads the days of the last
 * `HISTORY_DAYS` epochs it lacks (of the last `recentDays` only, when given), newest first, at
 * most `maxNewDays` of them, and drops older days. A day on which a protocol or the staking tokens could not be read, or whose epoch end the
 * service does not have yet, is left for the next update and reported. Days another writer added
 * to the file meanwhile are kept. The vaults the site shows (`rates.json` next to the file) get
 * their share price on each day; a kept day without one has the vaults alone read again, and
 * counts towards `maxNewDays` like a new day.
 */
export async function updateHistory(
  path: string,
  live: SuiGrpcClient,
  coins: CoinDirectory,
  past: GraphqlHistory,
  options: { maxNewDays?: number; recentDays?: number; concurrency?: number; log?: (line: string) => void } = {},
): Promise<{ history: SiteHistory; added: number; problems: string[] }> {
  const before = readHistoryFile(path);
  const { epoch } = await readChainTip(live);
  const wanted: number[] = [];
  for (let e = epoch - HISTORY_DAYS; e < epoch; e++) wanted.push(e);
  const kept = new Set(before?.days.map((day) => day.epoch) ?? []);
  const { vaultIds, postedIds, counted } = siteFacts(join(dirname(path), 'rates.json'));
  // A kept day without the share price of a vault shown now: read for the vaults alone, a few
  // objects instead of every protocol.
  const lacking = new Set(before === null ? [] : daysLackingVaults(before, vaultIds, postedIds));
  // `recentDays`: only the latest days are read; older gaps are left to a full update.
  const recent = epoch - (options.recentDays ?? HISTORY_DAYS);
  const missing = wanted
    .filter((e) => (!kept.has(e) || lacking.has(e)) && e >= recent)
    .reverse()
    .slice(0, options.maxNewDays ?? Infinity);

  const problems: string[] = [];
  const read: DayRead[] = [];
  const vaultFill = new Map<number, VaultDay>();
  // Shares of the vaults shown, as found this run: their rates on days already written come from the share prices.
  let shares: TrackedToken[] = [];
  if (missing.length > 0) {
    // The node may be at an epoch the service has not caught up with: that epoch waits for the
    // next update, the others are read now.
    const ends: EpochEnd[] = [];
    for (const end of await past.epochEndsEach(missing)) {
      if (end instanceof Error) problems.push(`history ${describeError(end)}`);
      else ends.push(end);
    }
    const newEnds = ends.filter((end) => !kept.has(end.epoch));
    const listings: FieldListings = new Map();
    let next = 0;
    const work = async () => {
      while (next < newEnds.length) {
        const end = newEnds[next++]!;
        try {
          const day = await readDay(live, coins, past, end, listings, vaultIds);
          read.push(day);
          problems.push(...day.problems);
          options.log?.(`epoch ${end.epoch} (${new Date(end.atMs).toISOString().slice(0, 10)}): ${day.legs.size} legs`);
        } catch (error) {
          problems.push(`history epoch ${end.epoch}: ${describeError(error)}`);
        }
      }
    };
    await Promise.all(Array.from({ length: options.concurrency ?? 1 }, work));

    // Share prices of the days just read and of the kept days that lack them. A failed read
    // leaves them without, for the next update.
    const vaultEnds = [...read.map((day) => day.end), ...ends.filter((end) => kept.has(end.epoch))];
    if (vaultIds.length > 0 && vaultEnds.length > 0) {
      try {
        const tokens = await vaultTokens(past, vaultIds, problems);
        shares = tokens;
        const prices = tokens.length === 0 ? new Map<number, VaultDay>() : await readVaultRates(past, tokens, vaultEnds);
        for (const day of read) {
          const vaults = prices.get(day.end.epoch);
          if (vaults !== undefined) [day.vaultRates, day.vaultTimes] = [vaults.rates, vaults.times];
        }
        for (const [e, vaults] of prices) if (kept.has(e)) vaultFill.set(e, vaults);
        options.log?.(`vault share prices: ${tokens.length} vaults on ${prices.size} days`);
      } catch (error) {
        problems.push(`history vault share prices: ${describeError(error)}`);
      }
    }
  }

  // Read again: another writer (the collector, `npm run history`) may have added days meanwhile,
  // which writing this run's copy alone would lose.
  // That writer may have seen a later epoch: the window then ends at its last day, not at this
  // run's tip, so that day stays.
  const latest = readHistoryFile(path);
  const tip = Math.max(epoch, ...(latest?.days.map((day) => day.epoch + 1) ?? []));
  const window = new Set<number>();
  for (let e = tip - HISTORY_DAYS; e < tip; e++) window.add(e);
  const written = read.length > 0 || vaultFill.size > 0;
  let issued: Map<string, Map<number, number>> = new Map();
  if (written) {
    try {
      issued = await issuedRates([...(before?.days ?? []), ...(latest?.days ?? []), ...read.map((day) => day.end)]);
    } catch (error) {
      // Days with the market's price beside days with the issuer's would put the growth off by a
      // point: nothing is written, and the next update reads these days again.
      problems.push(`history not written: ${describeError(error)}`);
      return { history: latest ?? before ?? assembleHistory(null, [], window, Date.now()), added: 0, problems };
    }
  }
  const history = assembleHistory([before, latest], read, window, Date.now(), vaultFill, counted, shares, issued);
  // Nothing new, no day dropped and the licence as it should be: the file stays as it is.
  const unchanged = !written && latest !== null && history.days.length === latest.days.length;
  if (unchanged && JSON.stringify(latest.license) === JSON.stringify(dataLicense())) return { history: latest, added: 0, problems };
  return { history: writeHistoryFile(path, history), added: read.length, problems };
}

/**
 * By token, its issuer's price on each of `days` by epoch, for the tokens measured by it (USDY). Read
 * whole on every write: a file from before the issuer's prices were read is put right by it.
 */
async function issuedRates(days: ReadonlyArray<{ epoch: number; atMs: number }>): Promise<Map<string, Map<number, number>>> {
  const ends = [...new Map(days.map((day) => [day.epoch, day.atMs]))];
  const rates = new Map<string, Map<number, number>>();
  for (const { coinType, issuerPrices } of issuerPriced()) {
    const prices = await issuerPrices(ends.map(([, atMs]) => atMs));
    rates.set(coinType, new Map(ends.map(([epoch], i) => [epoch, Number(prices[i]!.toPrecision(8))])));
  }
  return rates;
}

/**
 * Writes the history file whole, with the licence of its figures at the top. Returns what was
 * written.
 */
export function writeHistoryFile(path: string, history: SiteHistory, siteUrl?: string): SiteHistory {
  const { license: _previous, ...rest } = history;
  const written: SiteHistory = { license: dataLicense(siteUrl), ...rest };
  writeFileAtomic(path, `${JSON.stringify(written)}\n`);
  return written;
}

/**
 * From the site's rates file: the ids of the vaults with a share price it shows, those of them whose operator posts
 * the price (Ember), and the coins whose legs count a token's growth (staking tokens, dollar tokens that earn by price). Nothing without a readable file.
 */
function siteFacts(ratesPath: string): { vaultIds: string[]; postedIds: string[]; counted: Set<string> } {
  try {
    const rates = JSON.parse(readFileSync(ratesPath, 'utf8')) as Partial<SiteRates>;
    // A vault that pays interest has no share price to read (Current).
    const vaults = (Array.isArray(rates.vaults) ? rates.vaults : []).filter((vault) => vault.interest === undefined);
    return {
      vaultIds: vaults.map((vault) => vault.id),
      postedIds: vaults.filter((vault) => vault.provider === 'ember').map((vault) => vault.id),
      counted: new Set((Array.isArray(rates.legs) ? rates.legs : []).filter((leg) => leg.kind === 'staked-sui' || leg.kind === 'yield-dollar').map((leg) => leg.coinType)),
    };
  } catch {
    return { vaultIds: [], postedIds: [], counted: new Set() };
  }
}

/**
 * Epochs of the days in `history` without a share price, or its absence, for one of `vaultIds`, or
 * without the time it was posted for one of `postedIds`.
 */
export function daysLackingVaults(history: SiteHistory, vaultIds: readonly string[], postedIds: readonly string[] = []): number[] {
  const lacks = (rows: Record<string, Array<number | null>> | undefined, ids: readonly string[], i: number) => ids.some((id) => rows?.[id]?.[i] == null);
  return history.days.filter((_, i) => lacks(history.vaultRates, vaultIds, i) || lacks(history.vaultTimes, postedIds, i)).map((day) => day.epoch);
}

/** The tracked tokens of the vaults `ids`, found as the collector finds them. */
async function vaultTokens(index: VaultIndex, ids: readonly string[], problems: string[]): Promise<TrackedToken[]> {
  const found = await findVaultTokens(index, Date.now(), problems);
  const tokens = found.filter((token) => isVaultOf(token, ids));
  for (const id of ids) if (!tokens.some((token) => token.stateIds[0] === id)) problems.push(`history vault ${id}: not found`);
  return tokens;
}

/** Whether `token` is the share of one of the vaults `ids`: the first of a share's states is its vault. */
function isVaultOf(token: Pick<TrackedToken, 'stateIds'>, ids: readonly string[]): boolean {
  return ids.includes(token.stateIds[0]!);
}

/**
 * Each vault's share price (deposit coins per share, 8 significant digits) at each of `ends`,
 * by epoch and vault id: 0 where it had no sane price that day (the vault did not exist yet, or
 * its state gave none), so the day is not read again. For a posted price also when it was posted,
 * 0 likewise. A request that fails throws.
 */
export async function readVaultRates(past: PastObjects, tokens: TrackedToken[], ends: EpochEnd[]): Promise<Map<number, VaultDay>> {
  const objects = await past.typedObjectsAt(ends.flatMap((end) => tokens.flatMap((token) => token.stateIds.map((objectId) => ({ objectId, checkpoint: end.checkpoint })))));
  let offset = 0;
  const prices = new Map<number, VaultDay>();
  for (const end of ends) {
    const rates = new Map<string, number>();
    const times = new Map<string, number>();
    for (const token of tokens) {
      const vaultId = token.stateIds[0]!;
      if (token.posted) times.set(vaultId, 0);
      const states = objects.slice(offset, offset + token.stateIds.length);
      offset += token.stateIds.length;
      if (states.length !== token.stateIds.length) throw new Error(`vault ${vaultId}: not read`);
      // Absent (not created yet) is a fact about the day; a refused request is not.
      const refused = states.find((state) => state instanceof Error && isTransient(describeError(state)));
      if (refused !== undefined) throw refused;
      rates.set(vaultId, 0);
      try {
        const jsons = states.map((state) => {
          if (state instanceof Error) throw state;
          return state.json;
        });
        const state = checkFresh(token, token.formula(jsons, end.atMs), end.atMs);
        const rate = Number(rateOf(state, token.bounds?.rate).toPrecision(8));
        if (token.posted) times.set(vaultId, state.updatedAtMs ?? 0);
        rates.set(vaultId, rate);
      } catch {
        // No sane price that day: the 0 stands.
      }
    }
    prices.set(end.epoch, { rates, times });
  }
  return prices;
}

/**
 * The days of the files in `before` (a later file's day replaces an earlier one's) and the days
 * just read, those of `epochs` only, oldest first, with each staking token's yield worked out
 * from its exchange rates. `vaultFill` adds share prices read later to days of the files. A leg
 * of a coin in `counted` (one whose growth the site counts today) has no row on a day its token's
 * yield is unknown, never a growth of 0. Each of `shares` (vault shares, by their vault's id) gets
 * its rate from its vault's share price on a day that lacks it, so days written before the share
 * was kept on every day still give a later day the start of its yield window. The growth of a
 * share whose price is posted runs from post to post, as the live yield does (`postedSpan`).
 * `issued`: rates by token and epoch that replace those of the days (`issuedRates`).
 */
export function assembleHistory(
  before: SiteHistory | null | ReadonlyArray<SiteHistory | null>,
  read: DayRead[],
  epochs: ReadonlySet<number>,
  nowMs: number,
  vaultFill: ReadonlyMap<number, { rates: ReadonlyMap<string, number>; times?: ReadonlyMap<string, number> }> = new Map(),
  counted: ReadonlySet<string> = new Set(),
  shares: ReadonlyArray<Pick<TrackedToken, 'coinType' | 'windowEpochs' | 'stateIds' | 'posted'>> = [],
  issued: ReadonlyMap<string, ReadonlyMap<number, number>> = new Map(),
): SiteHistory {
  // Windows of tokens found by type, as the files and the days read recorded them.
  const windows = new Map<string, number>();
  /** The vault of each share whose price is posted, as the files recorded it and as found now. */
  const postedVault = new Map<string, string>();
  type Day = {
    epoch: number;
    atMs: number;
    legs: Map<string, LegRates>;
    tokenRates: Map<string, number>;
    vaultRates: Map<string, number>;
    vaultTimes: Map<string, number>;
  };
  const days = new Map<number, Day>();
  for (const file of (Array.isArray(before) ? before : [before]) as ReadonlyArray<SiteHistory | null>) {
    if (file === null) continue;
    for (const [coinType, window] of Object.entries(file.tokenWindows ?? {})) windows.set(coinType, window);
    for (const [coinType, vaultId] of Object.entries(file.postedShares ?? {})) postedVault.set(coinType, vaultId);
    file.days.forEach((day, i) => {
      const legs = new Map<string, LegRates>();
      for (const [key, rows] of Object.entries(file.legs)) {
        const row = rows[i];
        if (row != null) legs.set(key, [row[0], row[1], row[2], row[3]]);
      }
      const tokenRates = new Map<string, number>();
      for (const [coinType, rates] of Object.entries(file.tokenRates ?? {})) {
        const rate = rates[i];
        if (rate != null) tokenRates.set(coinType, rate);
      }
      const vaultRates = new Map<string, number>();
      for (const [id, rates] of Object.entries(file.vaultRates ?? {})) {
        const rate = rates[i];
        if (rate != null) vaultRates.set(id, rate);
      }
      const vaultTimes = new Map<string, number>();
      for (const [id, times] of Object.entries(file.vaultTimes ?? {})) {
        const time = times[i];
        if (time != null) vaultTimes.set(id, time);
      }
      days.set(day.epoch, { epoch: day.epoch, atMs: day.atMs, legs, tokenRates, vaultRates, vaultTimes });
    });
  }
  for (const day of read) {
    for (const [coinType, window] of day.tokenWindows ?? []) windows.set(coinType, window);
    days.set(day.end.epoch, {
      epoch: day.end.epoch,
      atMs: day.end.atMs,
      legs: day.legs,
      tokenRates: day.tokenRates,
      vaultRates: new Map(day.vaultRates),
      vaultTimes: new Map(day.vaultTimes),
    });
  }
  for (const [epoch, { rates, times }] of vaultFill) {
    const day = days.get(epoch);
    if (day === undefined) continue;
    for (const [id, rate] of rates) day.vaultRates.set(id, rate);
    for (const [id, time] of times ?? []) day.vaultTimes.set(id, time);
  }
  for (const share of shares) {
    if (share.posted) postedVault.set(share.coinType, share.stateIds[0]!);
    windows.set(share.coinType, share.windowEpochs ?? APR_WINDOW_EPOCHS);
    for (const day of days.values()) {
      // 0: the vault had no price that day.
      const rate = day.vaultRates.get(share.stateIds[0]!);
      if (rate !== undefined && rate > 0 && !day.tokenRates.has(share.coinType)) day.tokenRates.set(share.coinType, rate);
    }
  }
  for (const [coinType, rates] of issued) {
    for (const day of days.values()) {
      const rate = rates.get(day.epoch);
      if (rate !== undefined) day.tokenRates.set(coinType, rate);
    }
  }
  const ordered = [...days.values()].filter((day) => epochs.has(day.epoch)).sort((a, b) => a.epoch - b.epoch);

  const tokenTypes = new Set(ordered.flatMap((day) => [...day.tokenRates.keys()]));
  const tokenApr = (coinType: string, i: number): number | null => {
    const day = ordered[i]!;
    const rate = day.tokenRates.get(coinType);
    if (rate === undefined) return null;
    // The latest earlier day at least the token's yield window back (`yieldWindowEpochs`, or the
    // one recorded for a vault share). Without one the yield is unknown, as on the first day: a
    // shorter window would annualise a day or two of oracle noise.
    const windowEpochs = windows.get(coinType) ?? yieldWindowEpochs(coinType);
    let start: Day | undefined;
    for (let j = i - 1; j >= 0; j--) {
      const candidate = ordered[j]!;
      if (!candidate.tokenRates.has(coinType)) continue;
      if (day.atMs - candidate.atMs >= windowEpochs * DAY_MS - DAY_MS / 2) {
        start = candidate;
        break;
      }
    }
    if (start === undefined) return null;
    const vault = postedVault.get(coinType);
    const posted = vault === undefined ? [] : [start.vaultTimes.get(vault), day.vaultTimes.get(vault)];
    let span: ReturnType<typeof postedSpan> = { fromMs: start.atMs, toMs: day.atMs };
    // Days whose post times are not read yet are measured by the days themselves until they are.
    if (posted[0] !== undefined && posted[1] !== undefined) {
      span = postedSpan({ atMs: start.atMs, postedAtMs: posted[0] }, { atMs: day.atMs, postedAtMs: posted[1] });
    }
    if (span === null) return null;
    return (rate / start.tokenRates.get(coinType)! - 1) * (MS_PER_YEAR / (span.toMs - span.fromMs));
  };

  const legKeys = new Set(ordered.flatMap((day) => [...day.legs.keys()]));
  const legs: SiteHistory['legs'] = {};
  for (const key of legKeys) {
    const coinType = key.slice(key.indexOf('|') + 1);
    legs[key] = ordered.map((day, i): SiteHistoryDay | null => {
      const row = day.legs.get(key);
      if (row === undefined) return null;
      const growth = tokenTypes.has(coinType) || counted.has(coinType) ? tokenApr(coinType, i) : 0;
      // A staking token whose growth is unknown that day would look like it earns nothing.
      if (growth === null) return null;
      return [round(row[0]), round(row[1]), round(row[2]), round(row[3]), round(growth)];
    });
  }
  const tokenRates: SiteHistory['tokenRates'] = {};
  for (const coinType of tokenTypes) tokenRates[coinType] = ordered.map((day) => day.tokenRates.get(coinType) ?? null);
  // A vault no longer shown keeps its days until they leave the window.
  const byVault = (rowOf: (day: Day) => Map<string, number>): Record<string, Array<number | null>> => {
    const rows: Record<string, Array<number | null>> = {};
    for (const id of new Set(ordered.flatMap((day) => [...rowOf(day).keys()]))) rows[id] = ordered.map((day) => rowOf(day).get(id) ?? null);
    return rows;
  };
  const vaultRates = byVault((day) => day.vaultRates);
  const vaultTimes = byVault((day) => day.vaultTimes);
  const tokenWindows: NonNullable<SiteHistory['tokenWindows']> = {};
  for (const [coinType, window] of windows) if (tokenTypes.has(coinType)) tokenWindows[coinType] = window;
  const postedShares = Object.fromEntries([...postedVault].filter(([coinType]) => tokenTypes.has(coinType)));
  return { updatedAtMs: nowMs, days: ordered.map((day) => ({ epoch: day.epoch, atMs: day.atMs })), legs, tokenRates, tokenWindows, vaultRates, vaultTimes, postedShares };
}

/** Rates to a millionth: well below what a chart shows, and a third of the file. */
function round(value: number): number {
  return Math.round(value * 1e6) / 1e6;
}

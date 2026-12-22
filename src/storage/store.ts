import { gzipSync } from 'node:zlib';
import type { MarketSnapshot, PairMode, RateModel, ReserveSnapshot, RewardStream, Snapshot, TokenRate } from '../model.ts';
import type { Db } from './db.ts';

export interface PassInfo {
  takenAt: Date;
  durationMs: number;
  /** JSON of every object the pass read, by object id. When given, it is archived. */
  rawObjects?: ReadonlyMap<string, unknown>;
}

export interface SaveResult {
  /** False when a pass with this timestamp is already stored; nothing was written. */
  stored: boolean;
  samples: number;
  rewards: number;
  markets: number;
  newReserves: number;
  rateModelChanges: number;
  tokenRateChanges: number;
  pairModeChanges: number;
  /** Objects written to the raw archive; zero when the pass was not archived. */
  archivedObjects: number;
  /** Problems of the pass as stored: the snapshot's own plus reserves the store had to drop. */
  problems: string[];
}

/**
 * Writes collector passes. One pass is one transaction: either every row of it is stored or
 * none is. Reserve ids and the last stored value of everything kept as a change log are
 * remembered between passes so a pass costs a handful of statements.
 */
export class SnapshotStore {
  readonly #db: Db;
  #reserveIds: Map<string, number> | null = null;
  #rateModels: Map<number, string> | null = null;
  #tokenRates: Map<string, number> | null = null;
  #pairModes: Map<string, string> | null = null;

  constructor(db: Db) {
    this.#db = db;
  }

  async save(snapshot: Snapshot, pass: PassInfo): Promise<SaveResult> {
    const takenAt = pass.takenAt.toISOString();
    const problems = [...snapshot.problems];
    const reserves = storable(snapshot.reserves, problems);
    const nothing = { samples: 0, rewards: 0, markets: 0, newReserves: 0, rateModelChanges: 0, tokenRateChanges: 0, pairModeChanges: 0, archivedObjects: 0 };

    try {
      return await this.#db.transaction(async (tx) => {
        const claimed = await tx.query(
          `INSERT INTO collector_pass
             (taken_at, reserve_count, duration_ms, problems, epoch, checkpoint_start, checkpoint_end)
           VALUES ($1, $2, $3, $4::jsonb, $5, $6, $7)
           ON CONFLICT (taken_at) DO NOTHING
           RETURNING taken_at`,
          [
            takenAt,
            reserves.length,
            Math.round(pass.durationMs),
            JSON.stringify(problems),
            snapshot.chain?.epoch ?? null,
            snapshot.chain?.checkpointStart ?? null,
            snapshot.chain?.checkpointEnd ?? null,
          ],
        );
        if (claimed.rows.length === 0) return { stored: false, ...nothing, problems };

        await this.#saveCoins(tx, snapshot, takenAt);
        const { ids, created } = await this.#resolveReserves(tx, reserves, takenAt);
        const rateModelChanges = await this.#saveRateModels(tx, reserves, ids, takenAt);
        const tokenRateChanges = await this.#saveTokenRates(tx, snapshot.tokenRates, takenAt);
        const pairModeChanges = await this.#savePairModes(tx, snapshot.pairModes, takenAt);

        const samples = reserves.map((reserve) => sampleRow(reserve, ids.get(reserveKey(reserve))!, takenAt));
        await insertRows(tx, 'reserve_sample', samples);
        const rewards = reserves.flatMap((reserve) => rewardRows(reserve, ids.get(reserveKey(reserve))!, takenAt));
        await insertRows(tx, 'reward_sample', rewards);
        const markets = marketRows(snapshot.markets, takenAt);
        await insertRows(tx, 'market_sample', markets);
        const archivedObjects = pass.rawObjects === undefined ? 0 : await saveRawArchive(tx, pass.rawObjects, takenAt);

        return {
          stored: true,
          samples: samples.length,
          rewards: rewards.length,
          markets: markets.length,
          newReserves: created,
          rateModelChanges,
          tokenRateChanges,
          pairModeChanges,
          archivedObjects,
          problems,
        };
      });
    } catch (error) {
      // The transaction rolled back; what was remembered during it may not be in the database.
      this.#reserveIds = null;
      this.#rateModels = null;
      this.#tokenRates = null;
      this.#pairModes = null;
      throw error;
    }
  }

  async #saveCoins(tx: Db, snapshot: Snapshot, takenAt: string): Promise<void> {
    // A coin whose lookup failed this pass keeps what is stored.
    const coins = Object.entries(snapshot.coins)
      .filter(([, info]) => info.unresolved !== true)
      .map(([coinType, info]) => ({
        coin_type: coinType,
        symbol: info.symbol,
        name: info.name,
        decimals: info.decimals,
        icon_url: info.iconUrl,
        updated_at: takenAt,
      }));
    if (coins.length === 0) return;
    // Rewritten only when something a person sees has changed.
    await tx.query(
      `INSERT INTO coin
       SELECT * FROM jsonb_populate_recordset(NULL::coin, $1::jsonb)
       ON CONFLICT (coin_type) DO UPDATE
         SET symbol = EXCLUDED.symbol, name = EXCLUDED.name, decimals = EXCLUDED.decimals,
             icon_url = EXCLUDED.icon_url, updated_at = EXCLUDED.updated_at
         WHERE (coin.symbol, coin.name, coin.decimals, coin.icon_url)
               IS DISTINCT FROM (EXCLUDED.symbol, EXCLUDED.name, EXCLUDED.decimals, EXCLUDED.icon_url)`,
      [JSON.stringify(coins)],
    );
  }

  async #resolveReserves(
    tx: Db,
    reserves: ReserveSnapshot[],
    takenAt: string,
  ): Promise<{ ids: Map<string, number>; created: number }> {
    type Row = { reserve_id: number; protocol: string; market_id: string; coin_type: string };
    const keyOf = (row: Row) => `${row.protocol}|${row.market_id}|${row.coin_type}`;

    if (this.#reserveIds === null) {
      const { rows } = await tx.query<Row>('SELECT reserve_id, protocol, market_id, coin_type FROM reserve');
      this.#reserveIds = new Map(rows.map((row) => [keyOf(row), row.reserve_id]));
    }
    const ids = this.#reserveIds;
    const unknown = reserves.filter((reserve) => !ids.has(reserveKey(reserve)));
    if (unknown.length > 0) {
      const { rows } = await tx.query<Row>(
        `INSERT INTO reserve (protocol, market_id, coin_type, market_label, first_seen_at)
         SELECT protocol, market_id, coin_type, market_label, first_seen_at
         FROM jsonb_populate_recordset(NULL::reserve, $1::jsonb)
         RETURNING reserve_id, protocol, market_id, coin_type`,
        [
          JSON.stringify(
            unknown.map((reserve) => ({
              protocol: reserve.protocol,
              market_id: reserve.marketId,
              coin_type: reserve.coinType,
              market_label: reserve.marketLabel,
              first_seen_at: takenAt,
            })),
          ),
        ],
      );
      for (const row of rows) ids.set(keyOf(row), row.reserve_id);
    }
    return { ids, created: unknown.length };
  }

  async #saveRateModels(
    tx: Db,
    reserves: ReserveSnapshot[],
    ids: Map<string, number>,
    takenAt: string,
  ): Promise<number> {
    if (this.#rateModels === null) {
      const { rows } = await tx.query<{ reserve_id: number; model: RateModel }>(
        `SELECT DISTINCT ON (reserve_id) reserve_id, model
         FROM reserve_rate_model
         ORDER BY reserve_id, valid_from DESC`,
      );
      this.#rateModels = new Map(rows.map((row) => [row.reserve_id, modelFingerprint(row.model)]));
    }
    const last = this.#rateModels;
    const changed = reserves
      .map((reserve) => ({ reserveId: ids.get(reserveKey(reserve))!, model: reserve.rateModel }))
      .filter(({ reserveId, model }) => last.get(reserveId) !== modelFingerprint(model));

    await insertRows(
      tx,
      'reserve_rate_model',
      changed.map(({ reserveId, model }) => ({ reserve_id: reserveId, valid_from: takenAt, model })),
    );
    for (const { reserveId, model } of changed) last.set(reserveId, modelFingerprint(model));
    return changed.length;
  }

  async #saveTokenRates(tx: Db, tokenRates: TokenRate[], takenAt: string): Promise<number> {
    if (this.#tokenRates === null) {
      const { rows } = await tx.query<{ coin_type: string; rate: number }>(
        `SELECT DISTINCT ON (coin_type) coin_type, rate
         FROM token_rate
         ORDER BY coin_type, valid_from DESC`,
      );
      this.#tokenRates = new Map(rows.map((row) => [row.coin_type, row.rate]));
    }
    const last = this.#tokenRates;
    const changed = tokenRates.filter((token) => Number.isFinite(token.rate) && last.get(token.coinType) !== token.rate);

    await insertRows(
      tx,
      'token_rate',
      changed.map((token) => ({
        coin_type: token.coinType,
        valid_from: takenAt,
        base_coin_type: token.baseCoinType,
        rate: token.rate,
      })),
    );
    for (const token of changed) last.set(token.coinType, token.rate);
    return changed.length;
  }

  /**
   * Pair modes are kept as a change log. A mode that disappears from the chain leaves its last
   * row in place; protocols switch a mode off with its `active` flag, which is recorded.
   */
  async #savePairModes(tx: Db, pairModes: PairMode[], takenAt: string): Promise<number> {
    type Row = PairModeRow & { valid_from: unknown };
    if (this.#pairModes === null) {
      const { rows } = await tx.query<Row>(
        `SELECT DISTINCT ON (protocol, market_id, mode_id, collateral_coin_type, debt_coin_type) *
         FROM pair_mode
         ORDER BY protocol, market_id, mode_id, collateral_coin_type, debt_coin_type, valid_from DESC`,
      );
      this.#pairModes = new Map(rows.map((row) => [pairModeKey(row), pairModeFingerprint(row)]));
    }
    const last = this.#pairModes;
    const changed = new Map<string, PairModeRow & { valid_from: string }>();
    for (const mode of pairModes) {
      const row = { ...pairModeRow(mode), valid_from: takenAt };
      const terms = [row.open_ltv, row.liquidation_threshold, row.liquidation_bonus];
      if (!terms.every(Number.isFinite)) continue;
      if (last.get(pairModeKey(row)) !== pairModeFingerprint(row)) changed.set(pairModeKey(row), row);
    }

    await insertRows(tx, 'pair_mode', [...changed.values()]);
    for (const [key, row] of changed) last.set(key, pairModeFingerprint(row));
    return changed.size;
  }
}

/** Bulk insert: the rows travel as one JSON parameter and are matched to columns by name. */
async function insertRows(tx: Db, table: string, rows: ReadonlyArray<object>): Promise<void> {
  if (rows.length === 0) return;
  await tx.query(`INSERT INTO ${table} SELECT * FROM jsonb_populate_recordset(NULL::${table}, $1::jsonb)`, [
    JSON.stringify(rows),
  ]);
}

async function saveRawArchive(tx: Db, rawObjects: ReadonlyMap<string, unknown>, takenAt: string): Promise<number> {
  const json = JSON.stringify(Object.fromEntries(rawObjects));
  await tx.query(`INSERT INTO raw_archive (taken_at, object_count, json_bytes, payload) VALUES ($1, $2, $3, $4)`, [
    takenAt,
    rawObjects.size,
    Buffer.byteLength(json),
    gzipSync(json),
  ]);
  return rawObjects.size;
}

function reserveKey(reserve: ReserveSnapshot): string {
  return `${reserve.protocol}|${reserve.marketId}|${reserve.coinType}`;
}

/** A curve as text that does not depend on how JSON orders or spaces its fields. */
function modelFingerprint(model: RateModel): string {
  const points = model.points.map((point) => `${point.utilization}:${point.borrowApr}`).join(',');
  return `${model.reserveFactor}|${points}`;
}

interface PairModeRow {
  protocol: string;
  market_id: string;
  mode_id: string;
  collateral_coin_type: string;
  debt_coin_type: string;
  open_ltv: number;
  liquidation_threshold: number;
  liquidation_bonus: number;
  active: boolean;
}

function pairModeRow(mode: PairMode): PairModeRow {
  return {
    protocol: mode.protocol,
    market_id: mode.marketId,
    mode_id: mode.modeId,
    collateral_coin_type: mode.collateralCoinType,
    debt_coin_type: mode.debtCoinType,
    open_ltv: mode.openLtv,
    liquidation_threshold: mode.liquidationThreshold,
    liquidation_bonus: mode.liquidationBonus,
    active: mode.active,
  };
}

function pairModeKey(row: PairModeRow): string {
  return [row.protocol, row.market_id, row.mode_id, row.collateral_coin_type, row.debt_coin_type].join('|');
}

function pairModeFingerprint(row: PairModeRow): string {
  return [row.open_ltv, row.liquidation_threshold, row.liquidation_bonus, row.active].join('|');
}

/** Numbers every sample must have. */
const REQUIRED_NUMBERS = [
  'priceUsd',
  'borrowed',
  'available',
  'supplied',
  'utilization',
  'borrowApr',
  'supplyApr',
  'borrowIndex',
  'supplyIndex',
  'supplyRewardApr',
  'borrowRewardApr',
  'borrowCapacity',
  'openLtv',
  'liquidationThreshold',
  'liquidationBonus',
  'liquidationPenalty',
  'borrowWeight',
  'borrowFee',
] as const satisfies ReadonlyArray<keyof ReserveSnapshot>;

/**
 * The reserves that can be written: one per (protocol, market, coin), every required number
 * finite. A dropped reserve is added to `problems`; it must not cost the whole pass.
 */
function storable(reserves: ReserveSnapshot[], problems: string[]): ReserveSnapshot[] {
  const seen = new Set<string>();
  return reserves.filter((reserve) => {
    const label = `${reserve.protocol} ${reserve.marketLabel} ${reserve.coinType}`;
    const broken = REQUIRED_NUMBERS.find((field) => !Number.isFinite(reserve[field]));
    if (broken !== undefined) {
      problems.push(`${label}: ${broken} is not a finite number, reserve not stored`);
      return false;
    }
    if (seen.has(reserveKey(reserve))) {
      problems.push(`${label}: listed twice in one pass, second copy not stored`);
      return false;
    }
    seen.add(reserveKey(reserve));
    return true;
  });
}

function sampleRow(reserve: ReserveSnapshot, reserveId: number, takenAt: string): Record<string, unknown> {
  return {
    taken_at: takenAt,
    reserve_id: reserveId,
    price_usd: reserve.priceUsd,
    price_trusted: reserve.priceTrusted,
    price_updated_at: timestamp(reserve.priceUpdatedAtMs),
    price_smoothed_usd: optional(reserve.priceSmoothedUsd),
    borrowed: reserve.borrowed,
    available: reserve.available,
    supplied: reserve.supplied,
    utilization: reserve.utilization,
    borrow_apr: reserve.borrowApr,
    supply_apr: reserve.supplyApr,
    borrow_index: reserve.borrowIndex,
    supply_index: reserve.supplyIndex,
    supply_reward_apr: reserve.supplyRewardApr,
    borrow_reward_apr: reserve.borrowRewardApr,
    deposit_capacity: optional(reserve.depositCapacity),
    borrow_capacity: reserve.borrowCapacity,
    supply_cap: optional(reserve.supplyCap),
    borrow_cap: optional(reserve.borrowCap),
    supply_cap_usd: optional(reserve.supplyCapUsd),
    borrow_cap_usd: optional(reserve.borrowCapUsd),
    outflow_limit: optional(reserve.outflowLimit),
    outflow_used: optional(reserve.outflowUsed),
    outflow_window_s: count(reserve.outflowWindowSeconds),
    open_ltv: reserve.openLtv,
    liquidation_threshold: reserve.liquidationThreshold,
    liquidation_bonus: reserve.liquidationBonus,
    liquidation_penalty: reserve.liquidationPenalty,
    collateral_deposited: optional(reserve.collateralDeposited),
    collateral_cap: optional(reserve.collateralCap),
    borrow_weight: reserve.borrowWeight,
    borrow_fee: reserve.borrowFee,
    flash_loan_fee: optional(reserve.flashLoanFee),
    protocol_fees: optional(reserve.protocolFees),
    supplier_count: count(reserve.supplierCount),
    borrower_count: count(reserve.borrowerCount),
    isolated: reserve.isolated,
    collateral_earns_interest: reserve.collateralEarnsInterest,
    state_updated_at: timestamp(reserve.stateUpdatedAtMs),
  };
}

function rewardRows(reserve: ReserveSnapshot, reserveId: number, takenAt: string): Array<Record<string, unknown>> {
  const rows = (side: 'supply' | 'borrow', streams: RewardStream[]) =>
    streams.map((stream, ordinal) => ({
      taken_at: takenAt,
      reserve_id: reserveId,
      side,
      ordinal,
      coin_type: stream.coinType,
      apr: optional(stream.apr),
      starts_at: stream.startsAtMs === null ? null : timestamp(stream.startsAtMs),
      ends_at: stream.endsAtMs === null ? null : timestamp(stream.endsAtMs),
      emission_raw_per_year: optional(stream.emissionRawPerYear),
      budget_raw: optional(stream.budgetRaw),
    }));
  return [...rows('supply', reserve.supplyRewards), ...rows('borrow', reserve.borrowRewards)];
}

/** One row per market; a market listed twice in a pass keeps its first entry. */
function marketRows(markets: MarketSnapshot[], takenAt: string): Array<Record<string, unknown>> {
  const rows = new Map<string, Record<string, unknown>>();
  for (const market of markets) {
    const key = `${market.protocol}|${market.marketId}`;
    if (rows.has(key)) continue;
    rows.set(key, {
      taken_at: takenAt,
      protocol: market.protocol,
      market_id: market.marketId,
      market_label: market.marketLabel,
      account_count: count(market.accountCount),
      outflow_limit_usd: optional(market.outflowLimitUsd),
      outflow_used_usd: optional(market.outflowUsedUsd),
      outflow_window_s: count(market.outflowWindowSeconds),
      bad_debt_usd: optional(market.badDebtUsd),
    });
  }
  return [...rows.values()];
}

/** A number that may be absent: anything not finite is stored as NULL. */
function optional(value: number | null): number | null {
  return value !== null && Number.isFinite(value) ? value : null;
}

/** A whole number that fits a 32-bit integer column, or NULL. */
function count(value: number | null): number | null {
  return value !== null && Number.isInteger(value) && Math.abs(value) <= 2_147_483_647 ? value : null;
}

/** ISO time for a ms timestamp. Zero or a value no date can hold means "not known" and is stored as NULL. */
function timestamp(ms: number): string | null {
  if (!Number.isFinite(ms) || ms <= 0) return null;
  const date = new Date(ms);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

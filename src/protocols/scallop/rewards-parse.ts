import { bcs } from '@mysten/sui/bcs';
import { deriveDynamicFieldID } from '@mysten/sui/utils';
import { describeError } from '../../chain/errors.ts';
import { asArray, asBigInt, asBoolean, asObject, asSafeInt, asString } from '../../chain/json.ts';
import type { ScallopIncentivePointRaw, ScallopIncentivePoolRaw, ScallopRewardsRaw, ScallopSpoolRaw } from './rewards.ts';

/** Parsers for the JSON of Scallop's two reward programs, and the ids of their table entries. */

/** JSON of the objects the reward programs are read from. */
export interface ScallopRewardsJson {
  /** The `IncentiveConfig` object. */
  incentiveConfig: unknown;
  /** Entries `{ id, name, value: IncentivePool }` of the incentive pools table. */
  incentivePoolEntries: unknown[];
  /** Entries `{ id, name, value: IncentivePoolPoint }` of the pools' own point tables. */
  incentivePointEntries: unknown[];
  /** Each spool with its rewards pool, whose Move type names the reward coin. */
  spools: Array<{ spool: unknown; rewardsPool: unknown; rewardsPoolType: string }>;
}

const TYPE_NAME = bcs.struct('TypeName', { name: bcs.string() });

/** Id of the entry keyed by `typeName` (as stored, no `0x`) in a `Table<TypeName, _>`. */
export function scallopTypeNameFieldId(tableId: string, typeName: string): string {
  return deriveDynamicFieldID(tableId, '0x1::type_name::TypeName', TYPE_NAME.serialize({ name: typeName }).toBytes());
}

/** The incentive pools table and the debt coins it holds, from the `IncentivePools` object. */
export function scallopIncentivePoolsIndex(poolsJson: unknown): { tableId: string; coinTypes: string[] } {
  const pools = asObject(poolsJson, 'incentive_pools');
  const table = asObject(pools.pools, 'incentive_pools.pools');
  const types = asObject(pools.pool_types, 'incentive_pools.pool_types');
  return {
    tableId: asString(table.id, 'incentive_pools.pools.id'),
    coinTypes: asArray(types.contents, 'incentive_pools.pool_types.contents').map((type, i) =>
      asString(type, `incentive_pools.pool_types.contents[${i}]`),
    ),
  };
}

/** Ids of the point entries a pool entry refers to: one per reward coin it lists. */
export function scallopIncentivePointFieldIds(poolEntryJson: unknown): string[] {
  const pool = asObject(asObject(poolEntryJson, 'incentive_pool').value, 'incentive_pool.value');
  const tableId = asString(asObject(pool.points, 'incentive_pool.value.points').id, 'incentive_pool.value.points.id');
  return asArray(pool.points_list, 'incentive_pool.value.points_list').map((type, i) =>
    scallopTypeNameFieldId(tableId, asString(type, `incentive_pool.value.points_list[${i}]`)),
  );
}

/** Raw program state from its JSON. An unreadable spool or pool is reported and skipped. */
export function assembleScallopRewards(json: ScallopRewardsJson): { rewards: ScallopRewardsRaw; problems: string[] } {
  const problems: string[] = [];
  const attempt = <T>(what: string, parse: () => T): T | null => {
    try {
      return parse();
    } catch (error) {
      problems.push(`scallop ${what}: ${describeError(error)}`);
      return null;
    }
  };

  const config = attempt('borrow incentive config', () => asObject(json.incentiveConfig, 'incentive_config'));
  const borrowIncentiveEnabled =
    config !== null && (attempt('borrow incentive config', () => asBoolean(config.enabled, 'incentive_config.enabled')) ?? false);

  const pointsById = new Map<string, unknown>();
  for (const entry of json.incentivePointEntries) {
    const id = attempt('incentive point', () => asString(asObject(entry, 'incentive_point').id, 'incentive_point.id'));
    if (id !== null) pointsById.set(id, entry);
  }

  const incentivePools: ScallopIncentivePoolRaw[] = [];
  for (const entry of json.incentivePoolEntries) {
    const pool = attempt('incentive pool', () => {
      const value = asObject(asObject(entry, 'incentive_pool').value, 'incentive_pool.value');
      const points = scallopIncentivePointFieldIds(entry).map((id) => {
        const point = pointsById.get(id);
        if (point === undefined) throw new Error(`incentive point ${id} was not read`);
        return parseIncentivePoint(point);
      });
      return {
        coinType: asString(value.pool_type, 'incentive_pool.value.pool_type'),
        stakes: asBigInt(value.stakes, 'incentive_pool.value.stakes'),
        minStakes: asBigInt(value.min_stakes, 'incentive_pool.value.min_stakes'),
        points,
      };
    });
    if (pool !== null) incentivePools.push(pool);
  }

  const spools: ScallopSpoolRaw[] = [];
  for (const pair of json.spools) {
    const spool = attempt('spool', () => parseSpool(pair.spool, pair.rewardsPool, pair.rewardsPoolType));
    if (spool !== null) spools.push(spool);
  }
  return { rewards: { spools, borrowIncentiveEnabled, incentivePools }, problems };
}

export function parseIncentivePoint(entryJson: unknown): ScallopIncentivePointRaw {
  const entry = asObject(entryJson, 'incentive_point');
  const point = asObject(entry.value, 'incentive_point.value');
  const field = (name: string) => point[name];
  const path = (name: string) => `incentive_point.value.${name}`;
  return {
    rewardCoinType: asString(entry.name, 'incentive_point.name'),
    pointsPerPeriod: asBigInt(field('distributed_point_per_period'), path('distributed_point_per_period')),
    periodSecs: asSafeInt(field('point_distribution_time'), path('point_distribution_time')),
    remainingPoints: asBigInt(field('points'), path('points')),
    distributedPoints: asBigInt(field('distributed_point'), path('distributed_point')),
    baseWeight: asBigInt(field('base_weight'), path('base_weight')),
    weightedAmount: asBigInt(field('weighted_amount'), path('weighted_amount')),
    lastUpdateSecs: asSafeInt(field('last_update'), path('last_update')),
    createdAtSecs: asSafeInt(field('created_at'), path('created_at')),
  };
}

export function parseSpool(spoolJson: unknown, rewardsPoolJson: unknown, rewardsPoolType: string): ScallopSpoolRaw {
  const spool = asObject(spoolJson, 'spool');
  const spoolId = asString(spool.id, 'spool.id');
  const pool = asObject(rewardsPoolJson, 'rewards_pool');
  if (asString(pool.spool_id, 'rewards_pool.spool_id') !== spoolId) {
    throw new Error(`rewards pool ${String(pool.id)} belongs to spool ${String(pool.spool_id)}, not ${spoolId}`);
  }
  const stakeType = asString(spool.stake_type, 'spool.stake_type');
  const staked = /::reserve::MarketCoin<(.+)>$/.exec(stakeType);
  if (staked === null) throw new Error(`spool ${spoolId} stakes ${stakeType}, not a market coin`);
  const reward = /::rewards_pool::RewardsPool<(.+)>$/.exec(rewardsPoolType);
  if (reward === null) throw new Error(`rewards pool of spool ${spoolId} has type ${rewardsPoolType}`);
  return {
    spoolId,
    coinType: staked[1]!,
    rewardCoinType: reward[1]!,
    pointsPerPeriod: asBigInt(spool.distributed_point_per_period, 'spool.distributed_point_per_period'),
    periodSecs: asSafeInt(spool.point_distribution_time, 'spool.point_distribution_time'),
    distributedPoints: asBigInt(spool.distributed_point, 'spool.distributed_point'),
    maxPoints: asBigInt(spool.max_distributed_point, 'spool.max_distributed_point'),
    stakes: asBigInt(spool.stakes, 'spool.stakes'),
    lastUpdateSecs: asSafeInt(spool.last_update, 'spool.last_update'),
    createdAtSecs: asSafeInt(spool.created_at, 'spool.created_at'),
    exchangeRateNumerator: asBigInt(pool.exchange_rate_numerator, 'rewards_pool.exchange_rate_numerator'),
    exchangeRateDenominator: asBigInt(pool.exchange_rate_denominator, 'rewards_pool.exchange_rate_denominator'),
  };
}

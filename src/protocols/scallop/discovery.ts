import { canonicalCoinType, typeArguments } from '../../chain/coin-type.ts';
import { describeError } from '../../chain/errors.ts';
import type { TypeIndex } from '../../chain/history.ts';
import { asObject, asString } from '../../chain/json.ts';
import { keptForAnHour } from '../../chain/kept.ts';
import { SCALLOP_SCOIN_PACKAGE, SCALLOP_SPOOL_PACKAGE } from './constants.ts';
import type { ScallopRewardsLayout } from './rewards.ts';

/** What Scallop's reward programs are found to be, by object type rather than by a kept list. */
export interface ScallopDiscovery {
  spools: ScallopRewardsLayout['spools'];
  /** sCoin to the coin it is a deposit of, both canonical. */
  sCoinUnderlying: Map<string, string>;
}

/** The problems are kept with the finding so every pass reports them, not only the one that found it. */
const keptDiscovery = keptForAnHour<{ discovery: ScallopDiscovery; problems: string[] }>();

/**
 * Every spool with its rewards pool, and every sCoin with its coin. Found by type through the
 * index, kept for an hour. When the index fails the last finding is used and the failure is
 * reported; with no finding yet the result is `null` and Scallop's rewards are left out.
 */
export async function discoverScallop(
  index: TypeIndex,
  nowMs: number,
): Promise<{ discovery: ScallopDiscovery | null; problems: string[] }> {
  const found = await keptDiscovery(nowMs, async () => {
    const [spools, pools, treasuries] = await Promise.all([
      index.objectsOfType(`${SCALLOP_SPOOL_PACKAGE}::spool::Spool`),
      index.objectsOfType(`${SCALLOP_SPOOL_PACKAGE}::rewards_pool::RewardsPool`),
      index.objectsOfType(`${SCALLOP_SCOIN_PACKAGE}::s_coin_converter::SCoinTreasury`),
    ]);
    return assembleDiscovery(spools, pools, treasuries);
  });
  if (!found.failed) return { discovery: found.value.discovery, problems: [...found.value.problems] };
  const last = found.value;
  return {
    discovery: last?.discovery ?? null,
    problems: [`scallop programs not found by type${last === undefined ? ', rewards left out' : ', last finding used'}: ${describeError(found.error)}`],
  };
}

/** Pairs spools with their rewards pools and reads each sCoin's coin from its treasury's type. */
export function assembleDiscovery(
  spools: Array<{ address: string }>,
  pools: Array<{ address: string; type: string; json: unknown }>,
  treasuries: Array<{ type: string }>,
): { discovery: ScallopDiscovery; problems: string[] } {
  const problems: string[] = [];
  const poolBySpool = new Map<string, { address: string; type: string }>();
  for (const pool of pools) {
    try {
      const spoolId = asString(asObject(pool.json, 'rewards_pool').spool_id, 'rewards_pool.spool_id');
      poolBySpool.set(spoolId, pool);
    } catch (error) {
      problems.push(`scallop rewards pool ${pool.address}: ${describeError(error)}`);
    }
  }
  const paired: ScallopDiscovery['spools'] = [];
  for (const { address } of spools) {
    const pool = poolBySpool.get(address);
    if (pool === undefined) problems.push(`scallop spool ${address}: no rewards pool found for it`);
    else paired.push({ spoolId: address, rewardsPoolId: pool.address, rewardsPoolType: pool.type });
  }
  const sCoinUnderlying = new Map<string, string>();
  for (const { type } of treasuries) {
    const args = typeArguments(type);
    if (args.length !== 2) problems.push(`scallop sCoin treasury of type ${type}: expected two type arguments`);
    else sCoinUnderlying.set(canonicalCoinType(args[0]!), canonicalCoinType(args[1]!));
  }
  return { discovery: { spools: paired, sCoinUnderlying }, problems };
}

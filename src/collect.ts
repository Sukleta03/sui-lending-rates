import type { SuiGrpcClient } from './chain/client.ts';
import type { CoinDirectory } from './chain/coins.ts';
import { GraphqlHistory } from './chain/history.ts';
import { readChainTip } from './chain/position.ts';
import { recordingClient } from './chain/recording.ts';
import { PROTOCOL_IDS, type RewardHistorySource, type Snapshot, USD } from './model.ts';
import { PROTOCOLS } from './protocols/index.ts';
import { countRewards, countRewardsUnread } from './rewards/counted.ts';
import { attachMerklRewards, MerklSource } from './rewards/merkl.ts';
import { describeError } from './chain/errors.ts';
import { readShareWays } from './swaps/ember.ts';
import { readTokenRates } from './tokens/rates.ts';
import { findVaultTokens } from './tokens/vault-providers.ts';
import { readVaults } from './vaults.ts';

export interface CollectOptions {
  /** When given, the JSON of every object the pass reads is put here by object id. */
  rawObjects?: Map<string, unknown>;
}

/** Past chain state and objects by type. */
const history = new GraphqlHistory();
/** Rewards paid through Merkl; kept between passes, as is what it last read. */
const merkl = new MerklSource();

/** One pass over every supported protocol. A protocol that fails is reported, not fatal. */
export async function collectSnapshot(
  client: SuiGrpcClient,
  coins: CoinDirectory,
  options: CollectOptions = {},
): Promise<Snapshot> {
  const takenAtMs = Date.now();
  const snapshot: Snapshot = {
    takenAtMs,
    reserves: [],
    coins: {},
    tokenRates: [],
    markets: [],
    pairModes: [],
    chain: null,
    problems: [],
  };
  const reading = options.rawObjects === undefined ? client : recordingClient(client, options.rawObjects);
  const problemOf = (what: string, error: unknown) => `${what}: ${describeError(error)}`;

  const tipBefore = await readChainTip(client).catch((error: unknown) => {
    snapshot.problems.push(problemOf('chain position', error));
    return null;
  });

  // Vaults are found by type once, for both their yields and what they hold.
  const findProblems: string[] = [];
  const finding = findVaultTokens(history, takenAtMs, findProblems);
  const [reads, tokenRates, vaults, merklRead] = await Promise.all([
    Promise.allSettled(
      PROTOCOL_IDS.map((id) => PROTOCOLS[id].read(reading, takenAtMs, (types) => coins.decimals(types), history)),
    ),
    finding
      .then((vaultTokens) => readTokenRates(reading, undefined, { vaultTokens, nowMs: takenAtMs }))
      .catch((error: unknown) => ({ rates: [], problems: [problemOf('token rates', error)] })),
    finding
      .then((found) => readVaults(reading, found, (types) => coins.decimals(types), takenAtMs))
      .catch((error: unknown) => ({ vaults: [], problems: [problemOf('vaults', error)] })),
    merkl.read(takenAtMs),
  ]);
  const rewardSources: RewardHistorySource[] = [];
  PROTOCOL_IDS.forEach((protocol, i) => {
    const read = reads[i]!;
    if (read.status === 'fulfilled') {
      snapshot.reserves.push(...read.value.reserves);
      if (read.value.rewardHistory !== undefined) rewardSources.push(read.value.rewardHistory);
      snapshot.markets.push(...(read.value.markets ?? []));
      snapshot.pairModes.push(...(read.value.pairModes ?? []));
      snapshot.problems.push(...read.value.problems);
    } else {
      snapshot.problems.push(problemOf(protocol, read.reason));
    }
  });
  const sourceProblems = await Promise.all(reads.map(async (read) => (read.status === 'fulfilled' ? ((await read.value.priceSources?.()) ?? []) : [])));
  snapshot.problems.push(...sourceProblems.flat());
  attachMerklRewards(snapshot.reserves, merklRead.rewards, takenAtMs);
  snapshot.problems.push(...merklRead.problems);
  snapshot.tokenRates = tokenRates.rates;
  snapshot.problems.push(...findProblems, ...tokenRates.problems);
  snapshot.vaults = vaults.vaults;
  snapshot.problems.push(...vaults.problems);
  // `readShareWays` reports what it cannot read instead of failing the pass.
  const listed = new Set(snapshot.reserves.map((reserve) => reserve.coinType));
  const shareWays = await readShareWays(reading, vaults.vaults, listed, (types) => coins.decimals(types), takenAtMs);
  snapshot.shareWays = shareWays.ways;
  snapshot.problems.push(...shareWays.problems);

  if (tipBefore !== null) {
    const tipAfter = await readChainTip(client).catch(() => tipBefore);
    snapshot.chain = {
      epoch: tipAfter.epoch,
      checkpointStart: tipBefore.checkpoint,
      checkpointEnd: Math.max(tipBefore.checkpoint, tipAfter.checkpoint),
    };
  }

  // How much of each reward program counts, from the history of its line.
  if (snapshot.chain === null) {
    snapshot.problems.push('reward history: chain position unknown, last counted shares kept');
    countRewardsUnread(snapshot.reserves, takenAtMs);
  } else {
    snapshot.problems.push(...(await countRewards(snapshot.reserves, rewardSources, history, snapshot.chain.epoch, takenAtMs)));
  }

  const coinTypes = [
    ...snapshot.reserves.flatMap((reserve) => [
      reserve.coinType,
      ...reserve.supplyRewards.map((reward) => reward.coinType),
      ...reserve.borrowRewards.map((reward) => reward.coinType),
    ]),
    // USDY is priced in dollars, which are not a coin.
    ...snapshot.tokenRates.flatMap((token) => [token.coinType, ...(token.baseCoinType === USD ? [] : [token.baseCoinType])]),
    ...snapshot.pairModes.flatMap((mode) => [mode.collateralCoinType, mode.debtCoinType]),
    ...(snapshot.vaults ?? []).flatMap((vault) => [vault.depositCoinType, vault.shareCoinType]),
  ];
  // NAVI and Bucket vault shares are not coins: the vault's id stands for their type and has no metadata.
  snapshot.coins = await coins.resolve(coinTypes.filter((coinType) => coinType.includes('::')));
  return snapshot;
}

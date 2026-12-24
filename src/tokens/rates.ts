import type { SuiGrpcClient } from '../chain/client.ts';
import { canonicalCoinType } from '../chain/coin-type.ts';
import { describeError } from '../chain/errors.ts';
import { asBigInt, asObject, asSafeInt } from '../chain/json.ts';
import { readJsonObjects } from '../chain/objects.ts';
import { readChainTip } from '../chain/position.ts';
import { DAY_MS, MS_PER_YEAR } from '../math/time.ts';
import { type TokenRate, USD } from '../model.ts';
import { parseCurrentPriceField } from '../protocols/current/parse.ts';
import { CURRENT_PRICE_DECIMALS } from '../protocols/current/constants.ts';
import { ondoPrices } from './ondo.ts';
import { type ChainHistory, type EpochEnd, GraphqlHistory } from '../chain/history.ts';

const SUI = canonicalCoinType('0x2::sui::SUI');
const RCUSD = canonicalCoinType('0x4dea4916aa61f522aca69c4e7265b8e3bdd65d3947f4fb9aaa6d87e0dfac35fd::rcusd::RCUSD');

/** What a token's state says: base coins backing it, tokens in circulation, and when it last took in rewards. */
export interface RateState {
  base: bigint;
  tokens: bigint;
  /**
   * Epoch in which the state last took in staking rewards, where the state records it. Staking
   * tokens take in the rewards of an epoch lazily, on their first use in the next one.
   */
  refreshEpoch: number | null;
  /** When the value behind the rate was last set, ms since 1970, for a rate read from a price. */
  updatedAtMs?: number;
}

export interface TrackedToken {
  coinType: string;
  /** The coin the token is redeemable for. */
  baseCoinType: string;
  /** Objects that hold the token's backing and supply, in the order `formula` takes them; of a vault's share, the vault comes first. */
  stateIds: string[];
  /** `atMs`: the moment the states are of, for a price kept outside them (Volo SUI Prime). */
  formula: (states: unknown[], atMs: number) => RateState;
  /**
   * `false` for a token whose state does not record the epoch of its last reward update: it is
   * read at every epoch end of the window, and its edge steps are checked (`checkEdgeSteps`).
   */
  recordsRefresh?: false;
  /**
   * Epochs the yield is measured over, when not `APR_WINDOW_EPOCHS`: a rate set by an operator or
   * an oracle moves in steps or with noise, which a week would magnify.
   */
  windowEpochs?: number;
  /** Sane ranges of the rate and of its yearly growth, when not those of staking tokens. */
  bounds?: Bounds;
  /**
   * Oldest the state's `updatedAtMs` may be at the moment it is read for: a price nobody updates
   * any more would show as a rate that stopped growing.
   */
  maxAgeMs?: number;
  /** The rate is posted by an operator every few days (Ember): its growth is measured by `postedSpan`. */
  posted?: true;
  /**
   * The issuer's own prices of the token at past moments (ms since 1970), where the state holds a
   * market price: the growth is measured from these, and from the state only when they cannot be read.
   */
  issuerPrices?: (atMs: readonly number[]) => Promise<number[]>;
}

/** A posted rate that has not moved for longer than this counts the silence as days without growth. */
const POSTED_QUIET_MS = 8 * DAY_MS;

/**
 * The time a posted rate took to grow from the value in force at `from` to the one at `to`: from
 * post to post, not between the moments they were read. A price posted on Tuesdays and Fridays
 * holds up to four days less growth than the window it is read over, which would understate the
 * yield. After `POSTED_QUIET_MS` without a post the time runs on, so a vault that stopped posting
 * does not keep its last yield. `null` when the first post came after `from`: how long the growth
 * took is not known.
 */
export function postedSpan(from: { atMs: number; postedAtMs: number }, to: { atMs: number; postedAtMs: number }): { fromMs: number; toMs: number } | null {
  if (to.postedAtMs === 0) return { fromMs: from.atMs, toMs: to.atMs };
  if (from.postedAtMs === 0) return null;
  return { fromMs: from.postedAtMs, toMs: Math.max(to.postedAtMs, to.atMs - POSTED_QUIET_MS) };
}

/** Throws when a state that records its last update is older than its token allows at `atMs`. */
export function checkFresh(token: Pick<TrackedToken, 'maxAgeMs'>, state: RateState, atMs: number): RateState {
  if (token.maxAgeMs === undefined) return state;
  if (state.updatedAtMs === undefined) throw new Error('the state does not say when it was last updated');
  const ageMs = atMs - state.updatedAtMs;
  if (ageMs > token.maxAgeMs) {
    throw new Error(`the value was last updated ${(ageMs / 3_600_000).toFixed(1)} h before ${new Date(atMs).toISOString()}, more than ${token.maxAgeMs / 3_600_000} h`);
  }
  return state;
}

interface Range {
  min: number;
  max: number;
}

interface Bounds {
  rate: Range;
  apr: Range;
}

/**
 * Liquid staking state of the Spring standard (`liquid_staking::LiquidStakingInfo<T>`): the SUI
 * backing the token, less fees not yet taken out, over the token supply.
 */
export function springRate(stateJson: unknown): RateState {
  const info = asObject(stateJson, 'spring');
  const storage = asObject(info.storage, 'spring.storage');
  const cap = asObject(info.lst_treasury_cap, 'spring.lst_treasury_cap');
  const supply = asObject(cap.total_supply, 'spring.lst_treasury_cap.total_supply');
  return {
    base:
      asBigInt(storage.total_sui_supply, 'spring.storage.total_sui_supply') -
      asBigInt(info.accrued_spread_fees, 'spring.accrued_spread_fees'),
    tokens: asBigInt(supply.value, 'spring.lst_treasury_cap.total_supply.value'),
    refreshEpoch: asSafeInt(storage.last_refresh_epoch, 'spring.storage.last_refresh_epoch'),
  };
}

/**
 * AlphaFi's fork of the Spring standard (stSUI): as Spring, except that tokens minted for a
 * flash stake and not yet returned do not count as supply.
 */
export function alphaFiRate(stateJson: unknown): RateState {
  const state = springRate(stateJson);
  const info = asObject(stateJson, 'alphafi');
  return { ...state, tokens: state.tokens - asBigInt(info.flash_stake_lst, 'alphafi.flash_stake_lst') };
}

/**
 * Haedal's `staking::Staking`: everything ever staked plus rewards, less what was unstaked and
 * the protocol's fees (collected and not yet collected), over the haSUI supply. The state does
 * not record the epoch of its last reward update.
 */
export function haedalRate(stateJson: unknown): RateState {
  const staking = asObject(stateJson, 'haedal');
  const field = (name: string) => asBigInt(staking[name], `haedal.${name}`);
  return {
    base:
      field('total_staked') +
      field('total_rewards') -
      field('total_unstaked') -
      field('total_protocol_fees') -
      field('uncollected_protocol_fees'),
    tokens: field('stsui_supply'),
    refreshEpoch: null,
  };
}

/** The objects behind vSUI's rate, in the order `voloRate` takes them: Volo's stake pool and the coin's metadata. */
export const VOLO_STATE_IDS = [
  '0x2d914e23d82fedef1b5f56a32d5c64bdcc3087ccfea2b4d6ea51a71f587840e5',
  '0x680cd26af32b2bde8d3361e804c53ec1d1cfe24c7f039eb7f549e8dfde389a60',
];

/**
 * vSUI supply that `cert::get_total_supply_value` leaves out: a constant in the deployed
 * bytecode (package 0x68d22cf8…, version 2), although Volo's public source has 0 there.
 */
export const VOLO_BURNED_CERT = 157_564_800_000_000n;

/**
 * Volo's `stake_pool::StakePool` and `cert::Metadata<CERT>` (vSUI): the pool's SUI less reward
 * fees not yet taken out, over the vSUI supply less the burned amount.
 */
export function voloRate(poolJson: unknown, metadataJson: unknown): RateState {
  const pool = asObject(poolJson, 'volo');
  const validators = asObject(pool.validator_pool, 'volo.validator_pool');
  const metadata = asObject(metadataJson, 'volo.metadata');
  const supply = asObject(metadata.total_supply, 'volo.metadata.total_supply');
  return {
    base:
      asBigInt(validators.total_sui_supply, 'volo.validator_pool.total_sui_supply') -
      asBigInt(pool.accrued_reward_fees, 'volo.accrued_reward_fees'),
    tokens: asBigInt(supply.value, 'volo.metadata.total_supply.value') - VOLO_BURNED_CERT,
    refreshEpoch: asSafeInt(validators.last_refresh_epoch, 'volo.validator_pool.last_refresh_epoch'),
  };
}

/**
 * Aftermath's `staked_sui_vault_state::StakedSuiVaultStateV1` and its `Safe<TreasuryCap<AFSUI>>`
 * (afSUI): the vault's SUI over the afSUI supply.
 */
export function aftermathRate(vaultJson: unknown, safeJson: unknown): RateState {
  const vault = asObject(vaultJson, 'aftermath');
  const cap = asObject(asObject(safeJson, 'aftermath.safe').obj, 'aftermath.safe.obj');
  const supply = asObject(cap.total_supply, 'aftermath.safe.obj.total_supply');
  return {
    base: asBigInt(vault.total_sui_amount, 'aftermath.total_sui_amount'),
    tokens: asBigInt(supply.value, 'aftermath.safe.obj.total_supply.value'),
    refreshEpoch: asSafeInt(vault.active_epoch, 'aftermath.active_epoch'),
  };
}

/**
 * R25's `staking::PoolInner` (a field of the pool's versioned object) and the rcUSDp
 * `TreasuryCap`: rcUSD staked, interest included, over the rcUSDp supply. The interest is added
 * once a day by an oracle report of R25's, not computed on the chain.
 */
export function r25Rate(innerFieldJson: unknown, capJson: unknown): RateState {
  const inner = asObject(asObject(innerFieldJson, 'r25').value, 'r25.value');
  const supply = asObject(asObject(capJson, 'r25.cap').total_supply, 'r25.cap.total_supply');
  return {
    base: asBigInt(inner.staked, 'r25.value.staked'),
    tokens: asBigInt(supply.value, 'r25.cap.total_supply.value'),
    refreshEpoch: null,
  };
}

/**
 * A price entry of NAVI's oracle table (`{ value, decimal, timestamp }`): dollars per token. Used
 * for USDY, whose yield is the growth of its price; NAVI's keepers keep it fresh, the Pyth object
 * on Sui is not.
 */
export function naviPriceRate(fieldJson: unknown): RateState {
  const price = asObject(asObject(fieldJson, 'price').value, 'price.value');
  return {
    base: asBigInt(price.value, 'price.value.value'),
    tokens: 10n ** BigInt(asSafeInt(price.decimal, 'price.value.decimal')),
    refreshEpoch: null,
    updatedAtMs: asSafeInt(price.timestamp, 'price.value.timestamp'),
  };
}

/**
 * A price entry of Current's oracle, in dollars: kept as of the last transaction that used the
 * market. For sUSN, whose Stork feed grows with the token's own rate (7.2% to 7.4% a year over
 * every window of two weeks and more from October to December 2026).
 */
export function currentPriceRate(fieldJson: unknown): RateState {
  const price = parseCurrentPriceField(fieldJson);
  return { base: price.spot, tokens: 10n ** BigInt(CURRENT_PRICE_DECIMALS), refreshEpoch: null, updatedAtMs: price.spotUpdatedS * 1000 };
}

const single = (formula: (json: unknown) => RateState) => (states: unknown[]) => formula(states[0]);

/** A token of the Spring standard: one state object, the common formula. */
const spring = (coinType: string, stateId: string): TrackedToken => ({
  coinType: canonicalCoinType(coinType),
  baseCoinType: SUI,
  stateIds: [stateId],
  formula: single(springRate),
});

/**
 * Tokens whose price in their base coin grows on its own. Each formula was checked against the
 * deployed bytecode and against the token's market price or the protocol's own mint events
 * (see docs/tokens-and-vaults.md). A token is added here only after such a check.
 */
const TRACKED: TrackedToken[] = [
  spring(
    '0x83556891f4a0f233ce7b05cfe7f957d4020492a34f5405b2cb9377d060bef4bf::spring_sui::SPRING_SUI',
    '0x15eda7330c8f99c30e430b4d82fd7ab2af3ead4ae17046fcb224aa9bad394f6b',
  ),
  {
    coinType: canonicalCoinType('0xbde4ba4c2e274a60ce15c1cfff9e5c42e41654ac8b6d906a57efa4bd3c29f47d::hasui::HASUI'),
    baseCoinType: SUI,
    stateIds: ['0x47b224762220393057ebf4f70501b6e657c3e56684737568439a04f80849b2ca'],
    formula: single(haedalRate),
    // `rewards_last_updated_epoch` exists but stopped at epoch 286.
    recordsRefresh: false,
  },
  {
    coinType: canonicalCoinType('0x549e8b69270defbfafd4f94e17ec44cdbdd99820b33bda2278dea3b9a32d3f55::cert::CERT'),
    baseCoinType: SUI,
    stateIds: VOLO_STATE_IDS,
    formula: ([pool, metadata]) => voloRate(pool, metadata),
  },
  {
    coinType: canonicalCoinType('0xd1b72982e40348d069bb1ff701e634c117bb5f741f44dff91e472d3b01461e55::stsui::STSUI'),
    baseCoinType: SUI,
    stateIds: ['0x1adb343ab351458e151bc392fbf1558b3332467f23bda45ae67cd355a57fd5f5'],
    formula: single(alphaFiRate),
  },
  {
    coinType: canonicalCoinType('0xf325ce1300e8dac124071d3152c5c5ee6174914f8bc2161e88329cf579246efc::afsui::AFSUI'),
    baseCoinType: SUI,
    stateIds: [
      '0x55486449e41d89cfbdb20e005c1c5c1007858ad5b4d5d7c047d2b3b592fe8791',
      '0xeb685899830dd5837b47007809c76d91a098d52aabbf61e8ac467c59e5cc4610',
    ],
    formula: ([vault, safe]) => aftermathRate(vault, safe),
  },
  // Smaller tokens of the Spring standard listed by Suilend or Scallop and refreshed every epoch.
  spring(
    '0x285b49635f4ed253967a2a4a5f0c5aea2cbd9dd0fc427b4086f3fad7ccef2c29::i_sui::I_SUI',
    '0x4c19387aae1ce9baec9f53d7e7a1dcae348a2fd5614785a7047b0b8cbc5494d7',
  ),
  spring(
    '0x41ff228bfd566f0c707173ee6413962a77e3929588d010250e4e76f0d1cc0ad4::ksui::KSUI',
    '0x03583e2c4d5a66299369214012564d72c4a141afeefce50c349cd56b5f8a6955',
  ),
  spring(
    '0x922d15d7f55c13fd790f6e54397470ec592caa2b508df292a2e8553f3d3b274f::msui::MSUI',
    '0x985dd33bc2a8b5390f2c30a18d32e9a63a993a5b52750c6fe2e6ac8baeb69f48',
  ),
  spring(
    '0x95f9ff87d8e0640cb3369bb470761b9ec46eb0ff3cc1eed417df4fa24c853f42::oshi_sui::OSHI_SUI',
    '0x76926462afbb50e27f041ff3694996f87e3f6c7951340f579be7e190b9e016b4',
  ),
  spring(
    '0xaded77ced91afca17e03306d24962f782a51c7395eaf0e7bc1e08ac0dca0fd52::fl_sui::FL_SUI',
    '0x51f6687d7c7da1a216b790181fcc79bad0251f6fe754b59f4ec9b809d7bb1a45',
  ),
  spring(
    '0xda008a552a2d6a9566fa6204255d55ab32ce00f23e307145dec2644cf83336b2::sca_sui::SCA_SUI',
    '0x259ea1d466d04323b806593fce4ec47c29f8e53d0a0802903e98c0f9829edf0f',
  ),
  // Dollar tokens that earn by design.
  {
    coinType: canonicalCoinType('0x4dea4916aa61f522aca69c4e7265b8e3bdd65d3947f4fb9aaa6d87e0dfac35fd::rcusdp::RCUSDP'),
    baseCoinType: RCUSD,
    // The pool's `PoolInner` (field 1 of its versioned object) and the rcUSDp TreasuryCap.
    stateIds: ['0x5d3afa689a90c05e2c7e3ef637ea7d2b085f9756fd1ce9fc8e53a4ec6d8c755a', '0x9cbb3ba020a3d7619f98e64a876df7a42065698f5875224896ea6c3c94ff7a4f'],
    formula: ([inner, cap]) => r25Rate(inner, cap),
    windowEpochs: 30,
  },
  {
    coinType: canonicalCoinType('0x960b531667636f39e85867775f52f6b1f220a058c4de786905bdf761e06a56bb::usdy::USDY'),
    baseCoinType: USD,
    // NAVI's price of USDY (oracle id 12 of its price table).
    stateIds: ['0xb845afea1967f829cd480147f475d9e965fb751ceaf2ae32eb9eeaf744a07e7b'],
    formula: single(naviPriceRate),
    windowEpochs: 30,
    // NAVI's keepers update it every few minutes.
    maxAgeMs: DAY_MS,
    issuerPrices: (atMs) => ondoPrices(atMs),
  },
  {
    // Noon's staked USN. Its price in Current's oracle table, the only one on Sui.
    coinType: canonicalCoinType('0x0a672389b7b73df60d40666ac9545433d59d3128086b9e3a425a66bbffdf4dc5::susn::SUSN'),
    baseCoinType: USD,
    stateIds: ['0x20cbadfde2d104f905e94aaeec49c07683b819ad7ee0c5513a9411f6aa9f36c3'],
    formula: single(currentPriceRate),
    windowEpochs: 30,
    // Set when somebody uses the market, every day or few: measured from one setting to another.
    posted: true,
  },
];

/** Epochs a token's yield is measured over, by coin type: the history uses the same windows. */
export function yieldWindowEpochs(coinType: string): number {
  return TRACKED.find((token) => token.coinType === coinType)?.windowEpochs ?? APR_WINDOW_EPOCHS;
}

/** The tokens whose growth is measured from their issuer's prices: the history takes the same prices for its days. */
export function issuerPriced(): Array<{ coinType: string; issuerPrices: NonNullable<TrackedToken['issuerPrices']> }> {
  return TRACKED.flatMap(({ coinType, issuerPrices }) => (issuerPrices === undefined ? [] : [{ coinType, issuerPrices }]));
}

/** A staking token is worth at least its base coin, and nothing here has come near doubling. */
const PLAUSIBLE = { min: 1, max: 2 };

/** Base coins per token, or an error when the state does not describe a sane rate. */
export function rateOf({ base, tokens }: { base: bigint; tokens: bigint }, plausible: Range = PLAUSIBLE): number {
  if (tokens <= 0n || base <= 0n) throw new Error(`backing ${base} over supply ${tokens} is not a rate`);
  // Both are amounts in the same units; scale before dividing to keep 12 digits.
  const rate = Number((base * 1_000_000_000_000n) / tokens) / 1e12;
  if (rate < plausible.min || rate > plausible.max) {
    throw new Error(`rate ${rate} is outside ${plausible.min}..${plausible.max}`);
  }
  return rate;
}

/** Epochs between the two ends of the yield window. Epochs last about a day. */
export const APR_WINDOW_EPOCHS = 7;
/** Staking on Sui pays a few percent a year; a yield outside this range is a misreading. */
const PLAUSIBLE_APR = { min: -0.01, max: 0.15 };

/** A token's state as of the end of an epoch. */
export interface RatePoint extends EpochEnd {
  state: RateState;
}

/**
 * Yearly growth of the rate from `start` to `end`, as a fraction, not compounded.
 *
 * Both points are taken at the last checkpoint of an epoch, so each holds the rewards the token
 * took in during that epoch and nothing of the next: the window holds exactly as many reward
 * steps as epochs. Where the state records its last refresh, a point whose state was not
 * refreshed in its own epoch is refused, since the window would then hold one step more or less
 * than it spans (an error of about 1/7 of the yield).
 */
export function stakingApr(start: RatePoint, end: RatePoint, bounds: Bounds = { rate: PLAUSIBLE, apr: PLAUSIBLE_APR }): number {
  for (const point of [start, end]) {
    const refreshed = point.state.refreshEpoch;
    if (refreshed !== null && refreshed !== point.epoch) {
      throw new WindowEdgeError(`the state at the end of epoch ${point.epoch} last took in rewards in epoch ${refreshed}`);
    }
  }
  const elapsedMs = end.atMs - start.atMs;
  if (!(elapsedMs > 0)) throw new Error(`the window from ${start.atMs} to ${end.atMs} is empty`);
  const apr = ((rateOf(end.state, bounds.rate) / rateOf(start.state, bounds.rate) - 1) * MS_PER_YEAR) / elapsedMs;
  if (!(apr >= bounds.apr.min && apr <= bounds.apr.max)) {
    throw new Error(
      `yield ${(apr * 100).toFixed(3)}% over epochs ${start.epoch}..${end.epoch} is outside ` +
        `${bounds.apr.min * 100}%..${bounds.apr.max * 100}%`,
    );
  }
  return apr;
}

type Yield = Pick<TokenRate, 'apr' | 'aprFromMs' | 'aprToMs'>;
const NO_YIELD: Yield = { apr: null, aprFromMs: null, aprToMs: null };

export interface YieldMeasurement {
  /** By coin type; a token missing here has no yield. */
  yields: Map<string, Yield>;
  problems: string[];
}

/**
 * A window whose edge falls on a skipped or late reward update: the same window ended an epoch or
 * more earlier may be sound.
 */
class WindowEdgeError extends Error {}

/**
 * How many epochs a window may be moved back when its edge falls on a skipped or late reward
 * update (haSUI skipped four in a row; kSUI is sometimes refreshed an epoch late). Without it the
 * token has no yield at all until the bad epoch leaves the window, and its loops show too little.
 */
const MAX_WINDOW_SHIFT = 7;

/** Largest departure of a window's first or last reward step from its mean step, as a ratio. */
const EDGE_STEP_RANGE = { min: 0.5, max: 1.5 };

/**
 * For a token whose state does not record its last reward update: `rates` at every epoch end of
 * the window. A skipped update at an edge leaves the window a step short (the last step about 0)
 * or a step long (the first step about double), and a window that starts inside a run of skipped
 * updates holds their catch-up too (its first step about 0); an error says so. Skips caught up
 * inside the window do not change its total and are let be (Haedal skipped epochs 1331 to 1334
 * and caught up in 1335), so the edges are judged against the mean step, not the median. A token
 * that did not grow is not judged here.
 */
export function checkEdgeSteps(rates: number[], epochs: number[]): void {
  const steps = rates.slice(1).map((rate, i) => rate - rates[i]!);
  if (steps.length === 0) return;
  const usual = steps.reduce((sum, step) => sum + step, 0) / steps.length;
  if (!(usual > 0)) return;
  for (const [i, step] of [[1, steps[0]!], [steps.length, steps[steps.length - 1]!]] as const) {
    const ratio = step / usual;
    if (!(ratio >= EDGE_STEP_RANGE.min && ratio <= EDGE_STEP_RANGE.max)) {
      throw new WindowEdgeError(
        `the rate step into epoch ${epochs[i]} is ${ratio.toFixed(2)} times the window's mean step: a reward update at the edge of the window was likely skipped`,
      );
    }
  }
}

/**
 * Yields of every tracked token over its window of completed epochs (`APR_WINDOW_EPOCHS` unless it
 * sets its own), ending at the end of epoch `current - 1`. A window whose edge falls on a skipped or
 * late reward update is moved back an epoch at a time, up to `MAX_WINDOW_SHIFT`, and the first
 * sound one is kept (its ends are in `aprFromMs` and `aprToMs`). Two requests when every window is
 * sound: the epoch ends, then the states (at both ends, or at every end for a token that does not
 * record its refresh); a third reads the earlier windows of the tokens that need them.
 */
export async function measureYields(
  history: ChainHistory,
  currentEpoch: number,
  tracked: TrackedToken[] = TRACKED,
): Promise<YieldMeasurement> {
  const longest = Math.max(APR_WINDOW_EPOCHS, ...tracked.map((token) => token.windowEpochs ?? APR_WINDOW_EPOCHS));
  const span = longest + MAX_WINDOW_SHIFT;
  const epochs = Array.from({ length: span + 1 }, (_, i) => currentEpoch - 1 - span + i);
  const ends = await history.epochEnds(epochs);
  if (ends.length !== epochs.length || ends.some((point, i) => point?.epoch !== epochs[i])) {
    throw new Error('the epoch ends of the window were not all returned');
  }
  const last = ends.length - 1;
  /** Indices into `ends` of the points a token's window needs when it ends `shift` epochs early. */
  const pointsOf = (token: TrackedToken, shift: number): number[] => {
    const to = last - shift;
    const from = to - (token.windowEpochs ?? APR_WINDOW_EPOCHS);
    return token.recordsRefresh === false ? Array.from({ length: to - from + 1 }, (_, i) => from + i) : [from, to];
  };

  /** Reads, in one request, each token's states at the points of its windows for `shifts`. */
  const read = async (jobs: Array<{ token: TrackedToken; shifts: number[] }>) => {
    const wanted = jobs.map(({ token, shifts }) => [...new Set(shifts.flatMap((shift) => pointsOf(token, shift)))]);
    const keys = jobs.flatMap(({ token }, job) =>
      wanted[job]!.flatMap((point) => token.stateIds.map((objectId) => ({ objectId, checkpoint: ends[point]!.checkpoint }))),
    );
    const states = keys.length === 0 ? [] : await history.objectsAt(keys);
    let offset = 0;
    return jobs.map(({ token }, job) => {
      const byPoint = new Map<number, unknown[]>();
      for (const point of wanted[job]!) {
        byPoint.set(point, states.slice(offset, offset + token.stateIds.length));
        offset += token.stateIds.length;
      }
      return (point: number) => {
        const jsons = byPoint.get(point)!;
        for (const json of jsons) if (json instanceof Error) throw json;
        return checkFresh(token, token.formula(jsons, ends[point]!.atMs), ends[point]!.atMs);
      };
    });
  };

  const yieldOf = (token: TrackedToken, stateAt: (point: number) => RateState, shift: number): Yield => {
    const points = pointsOf(token, shift);
    if (token.recordsRefresh === false) {
      checkEdgeSteps(
        points.map((point) => rateOf(stateAt(point), token.bounds?.rate)),
        points.map((point) => ends[point]!.epoch),
      );
    }
    const from = points[0]!;
    const to = points[points.length - 1]!;
    const [start, end] = [stateAt(from), stateAt(to)];
    const span = token.posted
      ? postedSpan({ atMs: ends[from]!.atMs, postedAtMs: start.updatedAtMs ?? 0 }, { atMs: ends[to]!.atMs, postedAtMs: end.updatedAtMs ?? 0 })
      : { fromMs: ends[from]!.atMs, toMs: ends[to]!.atMs };
    if (span === null) return NO_YIELD;
    const apr = stakingApr({ ...ends[from]!, atMs: span.fromMs, state: start }, { ...ends[to]!, atMs: span.toMs, state: end }, token.bounds);
    return { apr, aprFromMs: span.fromMs, aprToMs: span.toMs };
  };

  const yields = new Map<string, Yield>();
  const failed = new Map<TrackedToken, string>();
  const retry: TrackedToken[] = [];
  /** An earlier window that failed for a reason other than its edges: that reason is reported. */
  const otherFailure = new Map<TrackedToken, string>();
  const now = await read(tracked.map((token) => ({ token, shifts: [0] })));
  tracked.forEach((token, i) => {
    try {
      yields.set(token.coinType, yieldOf(token, now[i]!, 0));
    } catch (error) {
      failed.set(token, describeError(error));
      if (error instanceof WindowEdgeError) retry.push(token);
    }
  });

  // The earlier windows of the tokens whose window edge fell on a skipped or late update.
  const shifts = Array.from({ length: MAX_WINDOW_SHIFT }, (_, i) => i + 1);
  const earlier = await read(retry.map((token) => ({ token, shifts }))).catch((error: unknown) => (error instanceof Error ? error : new Error(String(error))));
  if (!(earlier instanceof Error)) {
    retry.forEach((token, i) => {
      for (const shift of shifts) {
        try {
          yields.set(token.coinType, yieldOf(token, earlier[i]!, shift));
          failed.delete(token);
          return;
        } catch (error) {
          if (!(error instanceof WindowEdgeError)) {
            otherFailure.set(token, `; the window ${shift} ${shift === 1 ? 'epoch' : 'epochs'} earlier failed: ${describeError(error)}`);
            return;
          }
        }
      }
    });
  }

  const issuerProblems: string[] = [];
  for (const token of tracked) {
    if (token.issuerPrices === undefined) continue;
    const [from, to] = pointsOf(token, 0).map((point) => ends[point]!) as [EpochEnd, EpochEnd];
    try {
      const [start, end] = (await token.issuerPrices([from.atMs, to.atMs])) as [number, number];
      yields.set(token.coinType, { apr: ((end / start - 1) * MS_PER_YEAR) / (to.atMs - from.atMs), aprFromMs: from.atMs, aprToMs: to.atMs });
      failed.delete(token);
    } catch (error) {
      issuerProblems.push(`token yield ${token.coinType}: ${describeError(error)}; measured from the market price until the next epoch`);
    }
  }

  const problems = [...failed].map(([token, message]) => {
    const tried = !retry.includes(token)
      ? ''
      : earlier instanceof Error
        ? `; the earlier windows could not be read: ${describeError(earlier)}`
        : (otherFailure.get(token) ?? `; no window up to ${MAX_WINDOW_SHIFT} epochs earlier was sound either`);
    return `token yield ${token.coinType}: ${message}${tried}`;
  });
  return { yields, problems: [...problems, ...issuerProblems] };
}

/**
 * Yields change only when an epoch ends, so one measurement serves every pass of an epoch. A
 * measurement that failed as a whole is not kept and is tried again on the next pass.
 */
export class YieldCache {
  readonly #history: ChainHistory;
  /** The epoch and the tokens the kept measurement is for: a token found later is measured then. */
  #key: string | null = null;
  #measurement: YieldMeasurement | null = null;

  constructor(history: ChainHistory = new GraphqlHistory()) {
    this.#history = history;
  }

  async get(currentEpoch: number, tracked: TrackedToken[] = TRACKED): Promise<YieldMeasurement> {
    const key = `${currentEpoch} ${tracked.map((token) => token.coinType).join(' ')}`;
    if (this.#key !== key || this.#measurement === null) {
      this.#measurement = await measureYields(this.#history, currentEpoch, tracked);
      this.#key = key;
    }
    return this.#measurement;
  }
}

const defaultYields = new YieldCache();

/**
 * Current exchange rates of every tracked token, with their yields. A token that cannot be read
 * is reported and skipped; a yield that cannot be measured is `null` and reported. The shares in
 * `vaultTokens` (`findVaultTokens`) are tracked too. `nowMs` is the moment the states are read
 * for, which a price's age is judged against.
 */
export async function readTokenRates(
  client: SuiGrpcClient,
  yieldCache: Pick<YieldCache, 'get'> = defaultYields,
  { vaultTokens = [], nowMs = Date.now() }: { vaultTokens?: TrackedToken[]; nowMs?: number } = {},
): Promise<{ rates: TokenRate[]; problems: string[] }> {
  const problems: string[] = [];
  const tracked = [...TRACKED, ...vaultTokens];
  const measuring = readChainTip(client)
    .then(({ epoch }) => yieldCache.get(epoch, tracked))
    .catch((error: unknown): YieldMeasurement => ({ yields: new Map(), problems: [`token yields: ${describeError(error)}`] }));
  const [states, measured] = await Promise.all([
    readJsonObjects(client, tracked.flatMap((token) => token.stateIds)),
    measuring,
  ]);
  const rates: TokenRate[] = [];
  let offset = 0;
  for (const token of tracked) {
    const jsons = states.slice(offset, offset + token.stateIds.length);
    offset += token.stateIds.length;
    try {
      for (const json of jsons) if (json instanceof Error) throw json;
      rates.push({
        coinType: token.coinType,
        baseCoinType: token.baseCoinType,
        rate: rateOf(checkFresh(token, token.formula(jsons, nowMs), nowMs), token.bounds?.rate),
        ...(measured.yields.get(token.coinType) ?? NO_YIELD),
      });
    } catch (error) {
      problems.push(`token rate ${token.coinType}: ${describeError(error)}`);
    }
  }
  problems.push(...measured.problems);
  return { rates, problems };
}

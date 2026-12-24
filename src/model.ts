/**
 * Common shape every protocol reader produces. One row per (protocol, market, coin).
 *
 * Conventions:
 * - rates, LTVs, fees and utilization are fractions (0.05 = 5%);
 * - token amounts are human-scaled (already divided by 10^decimals);
 * - `null` means there is no value: the protocol has no such parameter, or (where a field's
 *   comment says so) it could not be read or computed.
 */

/**
 * Every supported lending protocol, in the order a pass reports them. A list typed by
 * `ProtocolId` (the readers in `src/protocols/index.ts`) must name each one.
 */
export const PROTOCOL_IDS = ['suilend', 'navi', 'scallop', 'current', 'fluid', 'deepbook-margin'] as const;

export type ProtocolId = (typeof PROTOCOL_IDS)[number];

/**
 * Every provider of the vaults the site shows, in the order a pass reads them. A list typed by
 * `VaultProvider` (`src/tokens/vault-providers.ts`) must name each one.
 */
export const VAULT_PROVIDER_IDS = ['ember', 'haedal', 'navi', 'bucket', 'volo'] as const;

export type VaultProvider = (typeof VAULT_PROVIDER_IDS)[number];

/** A vault provider's id as an app of its own; NAVI's vaults are apart from its lending. */
export type VaultAppId = 'ember' | 'haedal' | 'navi-vaults' | 'bucket' | 'volo';

/** Every app the site profiles. A table of apps checked against it must name each one. */
export type AppId = ProtocolId | VaultAppId;

/** Borrow APR as a piecewise-linear function of utilization. */
export interface RateModel {
  /** Curve points, sorted by utilization. Covers 0..1. */
  points: RatePoint[];
  /** Share of borrow interest kept by the protocol (not paid to suppliers). */
  reserveFactor: number;
}

export interface RatePoint {
  utilization: number;
  borrowApr: number;
}

/** How to show a coin to people. */
export interface CoinInfo {
  symbol: string;
  name: string;
  /** Decimals of the coin, `null` when it has no on-chain metadata. */
  decimals: number | null;
  iconUrl: string | null;
  /** `true` when the lookup failed this time: the names are stand-ins, not to be stored. */
  unresolved?: true;
}

/** Everything one collector pass produced. */
export interface Snapshot {
  takenAtMs: number;
  reserves: ReserveSnapshot[];
  /** Display info for every coin type mentioned in `reserves`, including reward coins. */
  coins: Record<string, CoinInfo>;
  /** Exchange rates of tokens that grow against their base coin (staking tokens). */
  tokenRates: TokenRate[];
  /** Facts about whole markets: account counts, market-wide outflow limits, bad debt. */
  markets: MarketSnapshot[];
  /** Collateral and debt pairs that get better terms than the reserves' own. */
  pairModes: PairMode[];
  /** Vaults that put a deposit to work for their share holders (Ember, Haedal Lending Vault, NAVI, Bucket, Volo). */
  vaults?: VaultSnapshot[];
  /** Minting and Ember Atomic for the Ember shares the markets list: the ways in and out no DEX gives. */
  shareWays?: import('./swaps/ember.ts').ShareWay[];
  /** Where the chain was while the pass ran; `null` if the node did not say. */
  chain: ChainPosition | null;
  /** Markets or protocols that could not be read in this pass, in plain words. */
  problems: string[];
}

/**
 * A vault: a pool that puts deposits of one coin to work and issues shares whose price grows
 * with what it earns. Its yield is the growth of the share's rate in `tokenRates`.
 */
export interface VaultSnapshot {
  provider: VaultProvider;
  vaultId: string;
  name: string;
  depositCoinType: string;
  /** The share's coin type; the vault's id where shares are a ledger in the vault, not a coin (NAVI, Bucket, Volo). */
  shareCoinType: string;
  /** Deposit coins the shares are worth, in whole coins. */
  assets: number;
  /** Deposit coins the vault still takes before its cap; `null` when it has none. */
  depositRoom: number | null;
  paused: boolean;
  /**
   * When the share price last changed: posted by the operator (Ember) or set by a weekly round (Volo
   * SUI Prime), the oldest sync of a balance holding money (Haedal, NAVI) or the last interest added
   * (Bucket, Volo's Multiply). `null` when it never was.
   */
  priceUpdatedAtMs: number | null;
  /** Withdrawals waiting for the operator (Ember, Volo): requests and the deposit coins they are worth, `null` where only their number is read. */
  queue: { requests: number; coins: number | null } | null;
  /** Part of the yield the vault keeps as its fee, a fraction; `null` where it is not known. */
  performanceFee: number | null;
  /** Where the deposits are (Haedal, NAVI, Volo): each app's balance and its target share, idle as `idle`. */
  allocations: VaultAllocation[] | null;
  /**
   * What leaving costs: deposit coins that can be withdrawn without a fee (NAVI: the idle balance
   * and what the default market, `freeMarket`, holds, as far as it has money free; Ember and Volo:
   * none, every withdrawal pays it), and the highest fee on the rest, a fraction.
   */
  exit?: { freeCoins: number; freeMarket?: { app: string; coins: number }; fee: number };
}

export interface VaultAllocation {
  /** The app's id on the site where known (`current`, `navi`, …), else its name in the vault, `idle`, or `drawn` for money its manager holds. */
  app: string;
  coins: number;
  /** Target share of the vault's assets, a fraction; 0 where the vault sets none (NAVI). */
  target: number;
}

/** Base of a token priced in US dollars rather than in another coin (USDY). */
export const USD = 'USD';

/**
 * What one token is redeemable for. The token's own yield is the growth of this rate over
 * time; lending markets do not pay it and often price the token like its base coin.
 */
export interface TokenRate {
  coinType: string;
  baseCoinType: string;
  /** Base coins per token. */
  rate: number;
  /**
   * The token's own yearly yield in base-coin terms, as a fraction: growth of `rate` between
   * `aprFromMs` and `aprToMs` scaled to a year, not compounded. `null` when it could not be
   * measured; the pass's problems then say why.
   */
  apr: number | null;
  /** Start of the window `apr` is measured over, ms since 1970: the last checkpoint of an epoch, or for a posted price (Ember) the post in force then. */
  aprFromMs: number | null;
  /** End of that window: the last checkpoint of the latest completed epoch, or the last post before it. */
  aprToMs: number | null;
}

/** Coin decimals by canonical coin type, for readers that need them to scale reward amounts. */
export type CoinDecimals = (coinTypes: string[]) => Promise<Map<string, number>>;

/** What one protocol reader returns. A market that fails to read is reported, not fatal. */
export interface ProtocolRead {
  reserves: ReserveSnapshot[];
  problems: string[];
  markets?: MarketSnapshot[];
  pairModes?: PairMode[];
  rewardHistory?: RewardHistorySource;
  /**
   * Sets `priceSource` on `reserves` and returns problem lines; never throws. Only a live pass
   * asks: history keeps no price sources. A reader that knows them from its own parse sets them there.
   */
  priceSources?: () => Promise<string[]>;
}

/**
 * The chain's position around a pass. A pass is several requests, so its data may come from
 * any checkpoint between the two; with them a missed field can be looked up in an archive.
 */
export interface ChainPosition {
  epoch: number;
  checkpointStart: number;
  checkpointEnd: number;
}

/** Market-wide facts. Every field is `null` where the protocol has no such thing. */
export interface MarketSnapshot {
  protocol: ProtocolId;
  marketId: string;
  marketLabel: string;
  /** Accounts that have ever opened a position in the market. */
  accountCount: number | null;
  /** Most value, in USD, that may leave the market within the window, and how much has. */
  outflowLimitUsd: number | null;
  outflowUsedUsd: number | null;
  outflowWindowSeconds: number | null;
  /** Debt the market has written off as unrecoverable, USD. */
  badDebtUsd: number | null;
}

/**
 * Better terms for one collateral coin against one debt coin (NAVI's e-mode): a position that
 * opts into the mode borrows at these values instead of the reserve's own.
 */
export interface PairMode {
  protocol: ProtocolId;
  marketId: string;
  /** The protocol's id of the mode. */
  modeId: string;
  collateralCoinType: string;
  debtCoinType: string;
  openLtv: number;
  liquidationThreshold: number;
  liquidationBonus: number;
  /** As in `ReserveSnapshot`, at these terms. */
  liquidationPenalty: number;
  active: boolean;
  /** The mode is open to a loop inside the app only, not to a plain loan (Current's leverage app). */
  loopOnly?: true;
  /** Debt coins the mode itself can still lend, where the app limits loans mode by mode (Current). */
  borrowCapacity?: number;
}

/** An incentive program paying extra tokens to suppliers or borrowers of a reserve. */
export interface RewardStream {
  /** Coin the reward is paid in. */
  coinType: string;
  /**
   * Extra yearly return at the current emission rate and prices, as a fraction of the position.
   * `null` when it cannot be computed: the reward coin has no trusted price, or nobody is
   * earning the reward yet.
   */
  apr: number | null;
  /** When the program stops paying, ms since epoch. `null` when it has no end date. */
  endsAtMs: number | null;
  /** When it started, ms since epoch. `null` when the protocol does not record it. */
  startsAtMs: number | null;
  /**
   * Reward coins paid per year at the current rate, in the coin's smallest units. Independent
   * of prices, so the APR can be recomputed later with another valuation of the coin. `null` when
   * the source gives no usable figure (stored as NULL, counted as no emission).
   */
  emissionRawPerYear: number | null;
  /** The program's whole budget in the coin's smallest units; `null` when it has none. */
  budgetRaw: number | null;
  /**
   * The line the program belongs to: same app, market, coin, side and reward coin. A program
   * that replaces an ended one continues its line, so the line's history shows how long rewards
   * of this kind have been paid.
   */
  line: string;
  /**
   * The APR comparisons count: `apr` times `countedShare`. Absent until the history of the line
   * has been read (`src/rewards/counted.ts`); `null` with `apr`.
   */
  countedApr?: number | null;
  /**
   * How much of `apr` is counted, 0 to 1: the larger of the share of the last 30 days the line
   * paid at least today's rate, and the share of the next 30 days the program is funded for.
   */
  countedShare?: number;
  /**
   * Dollars (at the app's price) the program is shared among, where that is not the whole pool:
   * Scallop pays only deposits staked in its spool and debts staked in its incentive pool. A new
   * dollar joining it takes its share from these. Absent: the pool's supply or debt.
   */
  sharedByUsd?: number;
  /**
   * For a program paid off chain (Merkl), whose past the chain cannot show: since when it has
   * paid at its stated rate without a break. Counts as history for `countedShare`.
   */
  paidSinceMs?: number;
}

/**
 * Where the history of a protocol's reward lines is read from: objects whose past states give
 * every line's emission at that time.
 */
export interface RewardHistorySource {
  protocol: ProtocolId;
  objectIds: string[];
  /** Fewer keys per request for large objects (a Suilend market is about 330 KB). */
  keysPerRequest?: number;
  /**
   * Reward coins paid per year by line, raw units, at `atMs` from the objects' states then. An
   * object that did not exist then is missing from `objects`. Throws when a state cannot be
   * read, which drops that day from the history rather than counting it as unpaid.
   */
  emissionsAt(objects: ReadonlyMap<string, unknown>, atMs: number): Map<string, number>;
}

export interface ReserveSnapshot {
  protocol: ProtocolId;
  /** On-chain id of the market or pool this reserve belongs to. */
  marketId: string;
  /** Short name of the market within the protocol, e.g. `MAIN_POOL`. */
  marketLabel: string;
  /** Fully qualified Move coin type in canonical form, `0x<64 hex>::module::NAME`. */
  coinType: string;
  priceUsd: number;
  /**
   * Whether `priceUsd` reflects the market. False for reserves whose price is a placeholder or
   * has not been refreshed for a long time; their dollar values must stay out of totals.
   */
  priceTrusted: boolean;
  /** When the protocol last refreshed this price on-chain, ms since epoch. Old means stale. */
  priceUpdatedAtMs: number;
  /** The protocol's smoothed (moving average) price, where it keeps one beside the spot price. */
  priceSmoothedUsd: number | null;

  /** Tokens lent out. */
  borrowed: number;
  /** Tokens idle in the pool, withdrawable or borrowable right now. */
  available: number;
  /** Tokens owed to suppliers. */
  supplied: number;
  utilization: number;

  borrowApr: number;
  supplyApr: number;
  /** APRs compounded the way the protocol accrues interest. */
  borrowApy: number;
  supplyApy: number;
  rateModel: RateModel;
  /**
   * Growth indexes as of `stateUpdatedAtMs`. The ratio of an index at two moments is exactly
   * how much a debt (or a deposit) grew between them, whatever happened to the rates meanwhile.
   */
  borrowIndex: number;
  supplyIndex: number;

  /** Programs running now. Rewards add to what a supplier earns and offset what a borrower pays. */
  supplyRewards: RewardStream[];
  borrowRewards: RewardStream[];
  /** Sum of the reward APRs that could be computed. */
  supplyRewardApr: number;
  borrowRewardApr: number;

  /** Tokens that can still be deposited before a supply cap is hit. */
  depositCapacity: number | null;
  /** Tokens that can still be borrowed: min of cap headroom and idle liquidity. */
  borrowCapacity: number;
  /** The caps themselves, in tokens and, where the protocol also caps by value, in USD. */
  supplyCap: number | null;
  borrowCap: number | null;
  supplyCapUsd: number | null;
  borrowCapUsd: number | null;
  /**
   * Most tokens that may leave the reserve (withdrawals and loans) within the window, and how
   * many have. `null` where the protocol has no per-reserve limit.
   */
  outflowLimit: number | null;
  outflowUsed: number | null;
  outflowWindowSeconds: number | null;
  /** True while withdrawals are paused, or the whole market is stopped. Absent: open, or not read. */
  withdrawPaused?: true;

  /** Max borrow value per unit of collateral value when opening a position. */
  openLtv: number;
  /** Collateral ratio at which the position becomes liquidatable. */
  liquidationThreshold: number;
  /** Bonus paid to the liquidator on seized collateral. */
  liquidationBonus: number;
  /**
   * Everything a liquidated borrower loses on top of the repaid debt, as a share of it: the
   * liquidator's bonus plus the protocol's cut.
   */
  liquidationPenalty: number;
  /**
   * The most one liquidation takes of a position with this coin as collateral: a share of its
   * debt, or of the collateral's value. Absent: no fixed share, or not read.
   */
  liquidationTakes?: { share: number; of: 'debt' | 'collateral' };
  /**
   * The market feed the protocol prices the coin from, a redemption rate on top of it left out.
   * Comparable only within one protocol. Absent: not read, or the coin's source is not understood.
   */
  priceSource?: string;
  /**
   * Collateral held apart from the lending pool, in tokens, and its cap. `null` where
   * collateral is simply part of the supply.
   */
  collateralDeposited: number | null;
  collateralCap: number | null;
  /**
   * Whether a deposit keeps earning the supply rate while it backs a loan. False where
   * collateral is held apart from the lending pool and earns nothing.
   */
  collateralEarnsInterest: boolean;
  /** Multiplier applied to the debt value in health calculations (1 = none). */
  borrowWeight: number;
  /** One-time fee charged on the borrowed amount. */
  borrowFee: number;
  /** Fee on a flash loan of this coin; `null` when not read or not offered. */
  flashLoanFee: number | null;
  /** Interest the protocol has earned on this reserve and not yet withdrawn, tokens. */
  protocolFees: number | null;
  /** Accounts supplying and borrowing this coin, where the protocol counts them. */
  supplierCount: number | null;
  borrowerCount: number | null;
  /** Isolated assets cannot be combined with other debts. */
  isolated: boolean;

  /** When the protocol last accrued interest on this reserve, ms since epoch. */
  stateUpdatedAtMs: number;
}

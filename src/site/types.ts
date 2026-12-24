import type { ProtocolId, VaultProvider } from '../model.ts';

/**
 * Where a leg or offer is: an app's main market by the app's id, or a side market, which the site
 * treats as an app of its own (its loops stay inside it) named in `SiteRates.markets`: NAVI
 * Prime's isolated markets as `navi-prime-<n>`, other apps' as `<app>-<market>` (`suilend-ember`).
 */
export type SiteProtocol = ProtocolId | `navi-prime-${number}` | `${ProtocolId}-${string}`;

/**
 * What the site reads: one small JSON file. The site imports these types, so the file and
 * the pages cannot drift apart.
 */
export interface SiteRates {
  /** The terms anyone may reuse the file on. Optional: a file may lack it. */
  license?: SiteLicense;
  updatedAtMs: number;
  /** Deposit offers per coin. Largest first, by dollars supplied across the listed offers. */
  coins: SiteCoin[];
  /** Every listed coin in every app, with what lending, borrowing and collateral cost there. */
  legs: SiteLeg[];
  /** Collateral and debt pairs with better borrowing terms than the collateral's own. */
  pairs: SitePair[];
  /** What the swaps the loops need cost, from DEX quotes. Optional: a file may lack it. */
  swaps?: SiteSwap[];
  /** Vaults: pools that put a deposit to work for their share holders. Optional: a file may lack it. */
  vaults?: SiteVault[];
  /** Side markets shown as apps of their own, by their `SiteProtocol`. Optional: a file may lack it. */
  markets?: Record<string, SiteMarket>;
}

/**
 * The terms a data file may be reused on: our own figures under CC BY 4.0, credited as
 * `attribution` says. Written at the top of rates.json and history.json.
 */
export interface SiteLicense {
  /** "CC BY 4.0". */
  name: string;
  /** The licence's text. */
  url: string;
  /** How to credit the figures: "Sui APR Compass (https://…)", or "Sui APR Compass" while the site has no address. */
  attribution: string;
  /** Where the figures come from, in a few words. */
  source: string;
}

/** A side market the site shows as an app of its own. */
export interface SiteMarket {
  /** "NAVI · vSUI/USDC" (the app and the market's pair), "Suilend · Ember" (the app and the market). */
  name: string;
  /** The app it belongs to, whose profile and link it shares. */
  app: ProtocolId;
  /** The coins that back its loans, the largest first. */
  backing?: string[];
}

/**
 * A vault (Ember, Haedal Lending Vault). Its yield is the growth of its share price, after the
 * vault's fees, measured over the last 30 days or so: what it earned, not what it promises. A
 * vault with `interest` has no such price: its yield is the interest its manager sets.
 */
export interface SiteVault {
  /** Who runs it: a provider whose vaults are read as vaults, or Current, whose vaults are markets of its own (`src/site/managed.ts`). */
  provider: VaultProvider | 'current';
  /** The vault's object id (Current: its market's). */
  id: string;
  name: string;
  /** The coin it takes. */
  coinType: string;
  symbol: string;
  /** Yearly growth of the share price between `aprFromMs` and `aprToMs`, not compounded; `null` when not measured. */
  apr: number | null;
  aprFromMs: number | null;
  aprToMs: number | null;
  priceUsd: number;
  assetsUsd: number;
  /** Dollars it still takes before its cap; `null` when it has none. */
  roomUsd: number | null;
  paused: boolean;
  /** When the share price last changed (Ember: posted by the operator; Haedal: balances synced). */
  priceUpdatedAtMs: number | null;
  /** Withdrawals waiting for the operator to pay them (Ember, Volo); `usd` is `null` where only their number is read. */
  queue: { requests: number; usd: number | null } | null;
  /** Part of the earnings the vault keeps, already out of `apr`; `null` where not known. */
  performanceFee: number | null;
  /**
   * Where the deposits are (Haedal, NAVI): an app id, `idle`, or the vault's own name for an app
   * the site does not list. `name` where the place has its own (a NAVI Prime market, "NAVI · eEARN/USDC").
   */
  allocations: Array<{ app: string; share: number; target: number; name?: string }> | null;
  /** What leaving costs (NAVI): dollars that can be withdrawn now without a fee, and the highest fee on the rest. */
  exit: { freeUsd: number; fee: number } | null;
  /** Dollars that can leave now: what the vault keeps idle and what its markets have not lent out (NAVI, Current); `null` when not known. */
  availableUsd: number | null;
  /** What `apr` is made of where it is not measured growth but what the manager pays now (Current): interest it sets and the counted bonus. */
  interest?: { interestApr: number; rewardApr: number; /** The whole bonus paid today, counted or not. */ todayRewardApr: number; /** When the first bonus ends; `null` for none, or no set end. */ rewardsEndAtMs: number | null };
  /** The most dollars all depositors together can take out in a day (Current). Absent: no such limit, or not known. */
  dayLimitUsd?: number;
}

/**
 * What swapping one coin into another costs, from DEX aggregator quotes at a few sizes. The cost
 * is what the quote gives up against the coins' oracle prices, as a fraction of the dollars
 * swapped; a quote better than the oracle counts as 0.
 */
export interface SiteSwap {
  fromCoinType: string;
  toCoinType: string;
  /** `[dollars swapped, cost]`, smallest size first; only sizes a route was found for. */
  costs: [number, number][];
  /** The smallest size quoted that found no route; `null` when every size found one. */
  noRouteUsd: number | null;
  quotedAtMs: number;
  /**
   * Set where the swap is not a DEX's but the vault's own way (an Ember share against its deposit
   * coin): 'mint', the share is minted in the opening transaction; 'atomic', Ember Atomic buys the
   * share for USDC out of a shared reserve. Then `costs` and `noRouteUsd` are that way's, in dollars
   * paid at once. A leg to or from another coin (USDC to USDT) is counted in.
   */
  via?: 'mint' | 'atomic';
  /** With 'atomic': the share of the sale paid at once; the rest comes later. */
  paidAtOnce?: number;
  /** With 'atomic': the smallest sale it takes, in dollars. */
  minUsd?: number;
  /** With 'atomic': dollars the reserve can pay at once for every share it buys, together. */
  reserveUsd?: number;
  /** With `via`: what a DEX gives for the same swap, where it was quoted. */
  dex?: Pick<SiteSwap, 'costs' | 'noRouteUsd'>;
}

/**
 * `yield-dollar` is a dollar token whose price grows by design (USDY, an Ember vault's share in
 * USDC). Loops pair it with stablecoins only where that growth is measured (`tokenApr`): a debt in
 * it grows with its price on top of the borrow rate.
 */
export type SiteCoinKind = 'stablecoin' | 'yield-dollar' | 'sui' | 'staked-sui' | 'bitcoin' | 'ether' | 'token';

export interface SiteCoin {
  coinType: string;
  symbol: string;
  kind: SiteCoinKind;
  /** Price at the largest offer's oracle. */
  priceUsd: number;
  suppliedUsd: number;
  /** Best total rate first. */
  offers: SiteOffer[];
  /** The coin is a vault's share whose price the vault's operator posts (Ember): its growth is the operator's word. */
  priceByOperator?: boolean;
}

export interface SiteOffer {
  protocol: SiteProtocol;
  /** Regular interest, a fraction per year. */
  interestApr: number;
  /** Bonus rewards, a fraction per year. */
  rewardApr: number;
  /**
   * Growth of the coin's own price, a fraction per year, for a dollar token that earns by it
   * (USDY, eEARN): part of `totalApr`, though the app does not pay it. Absent: none.
   */
  tokenApr?: number;
  totalApr: number;
  /** The total with every bonus at today's rate, as the app prints it; absent where that is `totalApr`, or nearly. */
  todayApr?: number;
  /** Dollars that can still be deposited; null when the pool has no cap. */
  roomUsd: number | null;
  suppliedUsd: number;
}

/** One bonus program of a leg. */
export interface SiteReward {
  side: 'supply' | 'borrow';
  /** The coin it pays in. */
  symbol: string;
  /** At today's rate, as if it paid all year; `null` when the reward coin has no price. */
  todayApr: number | null;
  /** The part the numbers count: a program is counted for the share of a month it is backed by. */
  countedApr: number | null;
  /** When it stops paying; `null` when it states no end. */
  endsAtMs: number | null;
  /**
   * Dollars it is shared among, where that is not the whole pool (Scallop: staked deposits or
   * debts only). Absent: the pool's supply or debt.
   */
  sharedByUsd?: number;
}

/** One coin in one app's main market: the building block of a loop. Rates are fractions per year. */
export interface SiteLeg {
  protocol: SiteProtocol;
  coinType: string;
  symbol: string;
  kind: SiteCoinKind;
  priceUsd: number;
  /** What a lender earns: interest and bonus rewards (the counted part, see `rewards`). */
  supplyApr: number;
  supplyRewardApr: number;
  /** False where a deposit stops earning once it backs a loan. */
  collateralEarns: boolean;
  /** What a borrower pays, and the bonus rewards that offset it. */
  borrowApr: number;
  borrowRewardApr: number;
  /** Most that can be borrowed per dollar of this coin as collateral. 0: not accepted as collateral. */
  openLtv: number;
  /** Debt per dollar of collateral at which the position is liquidated. */
  liquidationThreshold: number;
  /** What a liquidated borrower loses on top of the debt repaid, as a share of it. Absent: not read. */
  liquidationPenalty?: number;
  /** The most one liquidation takes of a position with this coin as collateral: a share of its debt, or of the collateral's value (NAVI). Absent: no fixed share, or not read. */
  liquidationTakes?: { share: number; of: 'debt' | 'collateral' };
  /**
   * The market feed the app prices the coin from, a redemption rate on top of it left out: two coins
   * of one app with the same key move together in its books, so a discount of one against the other
   * cannot liquidate. Absent: not read.
   */
  priceSource?: string;
  /** One-time fee on a borrowed amount. */
  borrowFee: number;
  /** Dollars that can still be deposited; null when there is no cap. */
  depositRoomUsd: number | null;
  /** Dollars that can still be borrowed. */
  borrowRoomUsd: number;
  /**
   * Room for collateral where the app holds it apart from lending under a cap of its own
   * (Scallop), in dollars. Absent: collateral is part of the supply and `depositRoomUsd` applies.
   */
  collateralRoomUsd?: number;
  /**
   * Multiplier on a debt in this coin when the app checks how much may be borrowed and when it
   * liquidates (Suilend, Scallop). 1 or absent: none.
   */
  borrowWeight?: number;
  /**
   * Yield of holding the coin itself against its base coin, a fraction per year: a staking token's
   * rising exchange rate. Earned on a deposit and paid on a debt of the coin. 0 or absent: none.
   */
  tokenApr?: number;
  /**
   * What the coin is worth in the market per dollar the app counts it at, where the two differ:
   * apps value staking tokens at about the price of SUI, while each is worth SUI times its
   * exchange rate. Absent: 1. A swap into the coin buys fewer of the app's dollars by this much.
   */
  valueRatio?: number;
  /** `tokenApr` is the growth of a vault share's price, which the vault's operator posts (Ember). */
  priceByOperator?: boolean;
  /** The pool as it is now, so the rates a position of a given size would get can be worked out. */
  pool?: SitePool;
  /** Bonus programs behind `supplyRewardApr` and `borrowRewardApr`; absent when there are none. */
  rewards?: SiteReward[];
}

/**
 * A lending pool's size and interest curve. With them the rates move with the visitor's own
 * deposit and loan: a deposit lowers what lenders earn, a loan raises what borrowers pay, and a
 * bonus program is shared by more money.
 */
export interface SitePool {
  /** Dollars lent to the pool and dollars borrowed from it. */
  suppliedUsd: number;
  borrowedUsd: number;
  /** Borrow APR at each utilization, straight lines between the points; utilization 0..1. */
  curve: Array<[utilization: number, borrowApr: number]>;
  /** Share of the interest borrowers pay that the app keeps. */
  reserveFactor: number;
}

export interface SitePair {
  protocol: SiteProtocol;
  collateralCoinType: string;
  debtCoinType: string;
  openLtv: number;
  liquidationThreshold: number;
  /** As in `SiteLeg`, at these terms. */
  liquidationPenalty?: number;
  /** These terms are for a loop inside the app only; a plain loan gets the collateral's own. */
  loopOnly?: true;
  /** What can still be borrowed at these terms, USD, where the app limits it apart from the coin's `borrowRoomUsd`. */
  borrowRoomUsd?: number;
}

/** One leg on one day: `[supplyApr, supplyRewardApr, borrowApr, borrowRewardApr, tokenApr]`, rates as in `SiteLeg`. */
export type SiteHistoryDay = [number, number, number, number, number];

/**
 * The rates of every leg once a day, read from the chain at the end of each epoch: the history of
 * a strategy is its arithmetic on each day's rates. Written to `site/public/history.json`.
 */
export interface SiteHistory {
  /** The terms anyone may reuse the file on. Optional: a file may lack it. */
  license?: SiteLicense;
  updatedAtMs: number;
  /** The days, oldest first. */
  days: Array<{ epoch: number; atMs: number }>;
  /** By `protocol|coinType`, one entry per day; `null` when the leg was not listed that day. */
  legs: Record<string, Array<SiteHistoryDay | null>>;
  /** Base coins per staking token per day, kept to measure the tokens' yield. */
  tokenRates: Record<string, Array<number | null>>;
  /**
   * Epochs a token's yield is measured over, for tokens found by type (vault shares a market
   * lists, such as eEARN) whose window the code's token list does not know. Optional: a file may lack it.
   */
  tokenWindows?: Record<string, number>;
  /**
   * Share price of each vault the site shows (`SiteVault.id`) per day, in deposit coins: `0` when
   * it had none that day (not created yet), `null` when not read. Optional: a file may lack it.
   */
  vaultRates?: Record<string, Array<number | null>>;
  /**
   * When that price was posted, for vaults whose operator posts it (Ember), ms since 1970: `0` when
   * it never was, `null` when not read. Their yield runs from post to post. Optional: a file may lack it.
   */
  vaultTimes?: Record<string, Array<number | null>>;
  /** The vault (`vaultTimes`) behind each coin of `tokenRates` whose price is posted, by coin. Optional: a file may lack it. */
  postedShares?: Record<string, string>;
}

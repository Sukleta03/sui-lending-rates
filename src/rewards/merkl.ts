import { canonicalCoinType } from '../chain/coin-type.ts';
import { describeError } from '../chain/errors.ts';
import type { ProtocolId, ReserveSnapshot, RewardStream } from '../model.ts';
import { FLUID_MAIN_MARKET_LABEL } from '../protocols/fluid/constants.ts';
import { rewardLine } from './streams.ts';

/**
 * Rewards paid through Merkl: a distributor that pays on top of an app's own rate, by rules kept
 * off chain. On chain a campaign is only a deposit of its budget; its rate, dates and target are
 * in Merkl's public API, read here as a third-party source (like DefiLlama). Fluid pays its
 * USDC lenders this way. Each campaign is matched to a reserve by its kind and coin; one whose
 * kind, target or terms the site does not understand is left out.
 */

const MERKL_API_URL = 'https://api.merkl.xyz/v4';
/** Merkl's number for Sui. */
const SUI_CHAIN_ID = 5;
/** Campaigns are read again after this long. */
export const MERKL_REFRESH_MS = 10 * 60_000;
/** Campaigns read longer ago than this are dropped when a new read fails. */
const MERKL_MAX_AGE_MS = 6 * 60 * 60_000;
const YEAR_DAYS = 365;

/** The campaign kinds the site understands and the reserves they pay. */
const KINDS: Record<string, { protocol: ProtocolId; marketLabel: string; side: 'supply' | 'borrow'; targets: (coinType: string) => boolean }> = {
  // Lenders hold the fToken of the coin: `<package>::lending_state::FToken<coin>`.
  FLUID_SUI_LENDING: {
    protocol: 'fluid',
    marketLabel: FLUID_MAIN_MARKET_LABEL,
    side: 'supply',
    targets: (coinType) => /^0x[0-9a-f]{64}::lending_state::FToken<.+>$/.test(coinType),
  },
};

/** A Merkl reward and the reserve it pays. */
export interface MerklReward {
  protocol: ProtocolId;
  marketLabel: string;
  coinType: string;
  side: 'supply' | 'borrow';
  stream: RewardStream;
}

interface Campaign {
  campaignId?: string;
  type?: string;
  amount?: string;
  startTimestamp?: number;
  endTimestamp?: number;
  apr?: number;
  isPrivate?: boolean;
  hidden?: boolean;
  params?: {
    targetToken?: string;
    underlyingToken?: string;
    whitelist?: string[];
    distributionMethodParameters?: { distributionMethod?: string; distributionSettings?: unknown };
  };
  rewardToken?: { address?: string };
  dailyRewardsBreakdown?: Array<{ token?: { address?: string }; amount?: string }>;
}

/** Methods whose settings state the rate itself; the others split a budget, so equal settings may pay differently. */
const RATE_METHODS = new Set(['NET_APR', 'FIX_APR']);
/** A campaign that starts within this long of another's end continues it. */
const RENEWAL_GAP_S = 60 * 60;

/** What a campaign pays, to whom and in what, as one text; `null` when its settings do not state a rate. */
function rateTerms(campaign: Campaign): string | null {
  const method = campaign.params?.distributionMethodParameters;
  if (method === undefined || !RATE_METHODS.has(method.distributionMethod ?? '')) return null;
  return JSON.stringify([campaign.type, campaign.params?.targetToken, campaign.rewardToken?.address, campaign.params?.whitelist ?? [], method]);
}

/**
 * Since when `campaign` has paid without a break, in seconds: its own start, or that of the
 * campaigns it renews. Merkl's renewals are new campaigns: Fluid's of 19 November to 21 December
 * 2026 was followed by one of 28 hours on the same terms, which alone would look like a one-day
 * promotion.
 */
function payingSince(campaign: Campaign, all: readonly Campaign[]): number {
  let since = campaign.startTimestamp!;
  const terms = rateTerms(campaign);
  if (terms === null) return since;
  const same = all.filter((other) => other !== null && typeof other === 'object' && other.isPrivate !== true && other.hidden !== true && rateTerms(other) === terms);
  for (;;) {
    const before = same.find((other) => other.startTimestamp! < since && other.endTimestamp! >= since - RENEWAL_GAP_S);
    if (before === undefined) return since;
    since = before.startTimestamp!;
  }
}

/**
 * The rewards of the Sui campaigns in Merkl's answer that have not ended by `nowMs`; the ended
 * ones only tell how long a renewed campaign has been paying. Campaigns of kinds the site does not
 * know are skipped silently; known ones it cannot read are reported.
 */
export function merklRewards(campaigns: unknown, problems: string[], nowMs: number): MerklReward[] {
  if (!Array.isArray(campaigns)) throw new Error('merkl: campaigns are not a list');
  const rewards: MerklReward[] = [];
  for (const campaign of campaigns as Campaign[]) {
    if (typeof campaign !== 'object' || campaign === null) {
      problems.push('merkl: a campaign that is not an object, left out');
      continue;
    }
    const kind = KINDS[campaign.type ?? ''];
    if (kind === undefined || campaign.isPrivate === true || campaign.hidden === true) continue;
    if (typeof campaign.endTimestamp === 'number' && campaign.endTimestamp * 1000 <= nowMs) continue;
    const what = `merkl campaign ${campaign.campaignId ?? '?'}`;
    const underlying = campaign.params?.underlyingToken;
    const target = campaign.params?.targetToken;
    const rewardCoin = campaign.rewardToken?.address;
    const apr = typeof campaign.apr === 'number' ? campaign.apr / 100 : NaN;
    if (underlying === undefined || target === undefined || rewardCoin === undefined || !kind.targets(target) || !target.endsWith(`<${underlying}>`)) {
      problems.push(`${what}: target not understood, left out`);
      continue;
    }
    // A whitelist pays only the listed holders, not a new depositor.
    if ((campaign.params?.whitelist ?? []).length > 0) continue;
    if (!(apr >= 0 && apr < 1) || typeof campaign.startTimestamp !== 'number' || typeof campaign.endTimestamp !== 'number') {
      problems.push(`${what}: rate or dates not understood, left out`);
      continue;
    }
    let coinType: string;
    let rewardCoinType: string;
    let daily: number;
    try {
      coinType = canonicalCoinType(underlying);
      rewardCoinType = canonicalCoinType(rewardCoin);
      daily = (campaign.dailyRewardsBreakdown ?? [])
        .filter((part) => part.token?.address !== undefined && canonicalCoinType(part.token.address) === rewardCoinType)
        .reduce((sum, part) => sum + Number(part.amount ?? 0), 0);
    } catch {
      // One odd coin address leaves out its campaign, not every other one.
      problems.push(`${what}: coin types not understood, left out`);
      continue;
    }
    // A campaign that pays a rate but gives no usable daily amount: its emission is unknown, not 0.
    const emission = Number.isFinite(daily) && daily > 0 ? daily * YEAR_DAYS : null;
    if (emission === null && apr > 0) problems.push(`${what}: daily reward amount not understood, its emission is left unknown`);
    rewards.push({
      protocol: kind.protocol,
      marketLabel: kind.marketLabel,
      coinType,
      side: kind.side,
      stream: {
        coinType: rewardCoinType,
        apr,
        startsAtMs: campaign.startTimestamp * 1000,
        endsAtMs: campaign.endTimestamp * 1000,
        emissionRawPerYear: emission,
        budgetRaw: campaign.amount === undefined ? null : Number(campaign.amount),
        // Merkl pays the campaign's rate from its start; the chain holds no record of it.
        paidSinceMs: payingSince(campaign, campaigns as Campaign[]) * 1000,
        line: rewardLine(kind.protocol, kind.marketLabel, coinType, kind.side, 'merkl', rewardCoinType),
      },
    });
  }
  return rewards;
}

/**
 * Adds the rewards live at `nowMs` to the reserves they pay. A reward whose reserve is not in
 * the snapshot is dropped.
 */
export function attachMerklRewards(reserves: ReserveSnapshot[], rewards: MerklReward[], nowMs: number): void {
  for (const reward of rewards) {
    const { startsAtMs, endsAtMs } = reward.stream;
    if ((startsAtMs !== null && startsAtMs > nowMs) || (endsAtMs !== null && endsAtMs <= nowMs)) continue;
    const reserve = reserves.find(
      (candidate) => candidate.protocol === reward.protocol && candidate.marketLabel === reward.marketLabel && candidate.coinType === reward.coinType,
    );
    if (reserve === undefined) continue;
    const streams = reward.side === 'supply' ? reserve.supplyRewards : reserve.borrowRewards;
    streams.push({ ...reward.stream });
    if (reward.side === 'supply') reserve.supplyRewardApr += reward.stream.apr ?? 0;
    else reserve.borrowRewardApr += reward.stream.apr ?? 0;
  }
}

type Fetch = (url: string, init?: RequestInit) => Promise<Response>;

/** Campaigns one read asks for. */
const MERKL_PAGE_ITEMS = 100;

/** Merkl's Sui campaigns of the kinds the site knows, read once per `MERKL_REFRESH_MS`; a failed read keeps the last one for a while. */
export class MerklSource {
  readonly #url: string;
  readonly #fetch: Fetch;
  #kept: { atMs: number; rewards: MerklReward[]; problems: string[] } | null = null;

  constructor(url: string = MERKL_API_URL, fetchImpl: Fetch = fetch) {
    this.#url = url;
    this.#fetch = fetchImpl;
  }

  async read(nowMs: number): Promise<{ rewards: MerklReward[]; problems: string[] }> {
    // A kept read keeps saying what it left out, so a problem does not come and go between reads.
    if (this.#kept !== null && nowMs - this.#kept.atMs < MERKL_REFRESH_MS) return { rewards: this.#kept.rewards, problems: [...this.#kept.problems] };
    const problems: string[] = [];
    try {
      // Ended campaigns too: a renewal's own dates do not say how long the reward has been paid.
      const query = new URLSearchParams({ chainId: String(SUI_CHAIN_ID), type: Object.keys(KINDS).join(','), items: String(MERKL_PAGE_ITEMS) });
      const response = await this.#fetch(`${this.#url}/campaigns?${query}`, { signal: AbortSignal.timeout(20_000) });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const campaigns: unknown = await response.json();
      // One page is read: a full one may have left campaigns out.
      if (Array.isArray(campaigns) && campaigns.length >= MERKL_PAGE_ITEMS) problems.push(`merkl: ${campaigns.length} campaigns, the most one read takes: some may be left out`);
      const rewards = merklRewards(campaigns, problems, nowMs);
      this.#kept = { atMs: nowMs, rewards, problems: [...problems] };
      return { rewards, problems };
    } catch (error) {
      const fresh = this.#kept !== null && nowMs - this.#kept.atMs < MERKL_MAX_AGE_MS;
      const kept = fresh ? this.#kept!.rewards : [];
      problems.push(`merkl rewards not read${kept.length > 0 ? ', last read kept' : ''}: ${describeError(error)}`);
      // What the kept read left out is still left out.
      if (fresh) problems.push(...this.#kept!.problems);
      return { rewards: kept, problems };
    }
  }
}

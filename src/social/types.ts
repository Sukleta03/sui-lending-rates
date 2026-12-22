import type { SiteProfiles } from '../profiles/types.ts';
import type { SiteRates } from '../site/types.ts';

/** What a post may be about. Each kind has a builder in topics.ts. */
export type TopicKind = 'deposits' | 'loops' | 'movers' | 'rating';

export const TOPIC_KINDS: readonly TopicKind[] = ['deposits', 'loops', 'movers', 'rating'];

/**
 * One figure a post may use. `value` is how the post prints it ("15.06%"); `amount` is the
 * figure itself and `unit` how to compare it again before publishing (data may move).
 */
export interface Fact {
  label: string;
  value: string;
  amount: number | null;
  unit: 'percent' | 'usd' | 'times' | 'points' | 'count' | 'text';
}

/** One bar of a post's picture. */
export interface Bar {
  label: string;
  value: number;
  valueText: string;
  /** Drawn in the accent colour: the bar the post is about. */
  accent: boolean;
}

/** The picture under a post: a bar chart. */
export interface Chart {
  title: string;
  subtitle: string;
  bars: Bar[];
  /** The fine print at the bottom, e.g. a rating's "our own opinion" line. */
  note: string;
}

/** A thing worth a post, with every figure it may use. */
export interface Topic {
  kind: TopicKind;
  /** Says which topic of its kind it is ("navi" for one app's rating); rebuilt by it before publishing. */
  key: string;
  /** What the writer is asked to say, in a sentence or two. */
  angle: string;
  facts: Fact[];
  chart: Chart;
  /** The site page the post links to: "/earn". */
  path: string;
  /** How much the topic is worth telling now, 0 to 1. */
  interest: number;
  /** A word the post must hold (e.g. "risk" for a loop), checked by the guard; null when none. */
  mustSay: RegExp | null;
}

/** The site's data a post is made from. */
export interface SiteData {
  rates: SiteRates;
  profiles: SiteProfiles;
}

export interface Metric {
  type: string;
  value: number;
}

export type DraftStatus = 'pending' | 'publishing' | 'published' | 'rejected' | 'replaced' | 'expired' | 'failed';

export interface Draft {
  id: string;
  createdAtMs: number;
  kind: TopicKind;
  key: string;
  path: string;
  facts: Fact[];
  /** The post as it will go out, footer included. */
  text: string;
  /** The text the writer made, before any edit of the owner's. */
  writtenText: string;
  altText: string;
  imageFile: string;
  status: DraftStatus;
  telegramMessageId: number | null;
  /** The draft's messages before its last edit: a reply to them still edits it. */
  earlierMessageIds?: number[];
  /** Problems the guard found in an owner's edit (an edit is the owner's call: warned, not refused). */
  warnings: string[];
}

export interface Post {
  draftId: string;
  kind: TopicKind;
  text: string;
  writtenText: string;
  postedAtMs: number;
  bufferId: string;
  link: string | null;
  status: string;
  metrics: Metric[];
  metricsAtMs: number | null;
}

/** Everything the bot keeps between runs (one JSON file). */
export interface SocialState {
  telegramOffset: number;
  lastDraftAtMs: number;
  lastMetricsAtMs: number;
  drafts: Draft[];
  posts: Post[];
  /** Deposit rates as of the last draft, to tell what moved since: when, and each offer's APR by its key. */
  depositSnapshot: { atMs: number; aprs: Record<string, number> } | null;
}

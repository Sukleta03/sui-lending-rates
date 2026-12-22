import { DAY_MS } from '../math/time.ts';
import type { BufferApi } from './buffer.ts';
import { chartPng } from './chart.ts';
import { bodyLimit, footerOf, movedFacts, problemsOf } from './guard.ts';
import { ratedApps, stamp } from './site.ts';
import type { StateFile } from './state.ts';
import type { TelegramApi, TelegramMessage, TelegramUpdate } from './telegram.ts';
import { buildTopic, pickTopic, SNAPSHOT_MAX_AGE_MS, stableOffers } from './topics.ts';
import { TOPIC_KINDS, type Draft, type Fact, type SiteData, type SocialState, type Topic, type TopicKind } from './types.ts';
import type { Writer } from './writer.ts';

/**
 * The social bot. Every couple of days it makes a draft post from the site's data (topic and
 * figures by code, words by Claude, checked by code) and sends it to the owner's Telegram chat
 * with buttons. Publish re-reads the site, refuses a draft whose figures moved, and posts to X
 * through Buffer. A reply to a draft replaces its text; any other text is taken as a Reddit
 * question and gets a drafted answer for the owner to post themselves. It answers one chat only.
 */

export interface BotConfig {
  /** The owner's chat; every other chat is ignored. */
  chatId: string;
  /** The site's host, printed in posts: "suiaprcompass.com". */
  host: string;
  /** Time between scheduled drafts. */
  everyMs: number;
  /** Scheduled drafts are made from this hour (UTC) of the day on. */
  draftHourUtc: number;
  /** A draft not acted on within this time expires. */
  draftLifeMs: number;
  kinds: readonly TopicKind[];
  /** Kinds published without asking the owner first. */
  autoKinds: readonly TopicKind[];
  pollS: number;
}

export interface BotDeps {
  telegram: TelegramApi;
  buffer: BufferApi;
  writer: Writer;
  store: StateFile;
  data(nowMs: number): Promise<SiteData>;
  market(): Promise<Fact[]>;
  now(): number;
  log(message: string): void;
}

const TRIES = 3;
const HOUR_MS = 3_600_000;
const METRICS_EVERY_MS = 6 * HOUR_MS;
/** A post's figures are followed this long (X's are refreshed by Buffer for 20 days). */
const METRICS_FOR_MS = 21 * DAY_MS;

const HELP = [
  'Commands:',
  '/draft — a new draft now; /draft deposits | loops | movers | rating — about that',
  '/status — what the bot has done',
  'Reply to a draft with new text to change it (the link and the "not financial advice" line are added for you).',
  'Any other message is read as a Reddit question: you get a drafted answer to post yourself.',
].join('\n');

export class SocialBot {
  private state: SocialState | null = null;
  private lastTryMs = 0;

  private readonly config: BotConfig;
  private readonly deps: BotDeps;

  constructor(config: BotConfig, deps: BotDeps) {
    this.config = config;
    this.deps = deps;
  }

  private get s(): SocialState {
    if (!this.state) throw new Error('state not loaded');
    return this.state;
  }

  async start(): Promise<void> {
    this.state = await this.deps.store.load();
    // On a first start, messages and presses from before the bot ran are not acted on.
    if (this.s.telegramOffset === 0) {
      for (let updates = await this.deps.telegram.updates(0, 0); updates.length > 0; updates = await this.deps.telegram.updates(this.s.telegramOffset, 0)) {
        this.s.telegramOffset = updates.at(-1)!.update_id + 1;
      }
    }
    // A publish cut short (a crash between Buffer and the save) may or may not have posted: never post it again.
    for (const draft of this.s.drafts.filter((one) => one.status === 'publishing')) {
      draft.status = 'failed';
      await this.tell(`A publish was cut short and may or may not have gone out: check Buffer. Draft: ${draft.text.slice(0, 120)}`);
    }
    await this.deps.store.save(this.s);
  }

  /** The owner is the only one answered: a private chat whose id is the owner's user id. */
  private fromOwner(chatId: number | undefined, userId: number | undefined): boolean {
    return String(chatId) === this.config.chatId && String(userId) === this.config.chatId;
  }

  private async answer(callbackId: string, text: string): Promise<void> {
    try {
      await this.deps.telegram.answer(callbackId, text);
    } catch {}
  }

  /** One round: the owner's messages (waiting up to pollS for them), then what is due. */
  async step(): Promise<void> {
    const updates = await this.deps.telegram.updates(this.s.telegramOffset, this.config.pollS);
    for (const update of updates) {
      this.s.telegramOffset = update.update_id + 1;
      await this.deps.store.save(this.s);
      try {
        await this.handle(update);
      } catch (error) {
        await this.tell(`Failed: ${messageOf(error)}`);
      }
      await this.deps.store.save(this.s);
    }
    await this.due();
    await this.deps.store.save(this.s);
  }

  private async tell(text: string, replyTo?: number): Promise<void> {
    this.deps.log(text);
    await this.deps.telegram.sendText(this.config.chatId, text, replyTo);
  }

  private async handle(update: TelegramUpdate): Promise<void> {
    const callback = update.callback_query;
    if (callback) {
      if (!this.fromOwner(callback.message?.chat.id, callback.from.id)) return;
      const [action, id] = (callback.data ?? '').split(':');
      const draft = this.s.drafts.find((one) => one.id === id);
      if (!draft || draft.status !== 'pending') {
        await this.answer(callback.id, 'This draft is closed.');
        return;
      }
      if (action === 'p') {
        await this.answer(callback.id, 'Checking the figures and publishing…');
        await this.publish(draft);
      } else if (action === 'r') {
        await this.answer(callback.id, 'Writing a new draft…');
        await this.close(draft, 'replaced');
        await this.draft(draft.kind, draft.key);
      } else if (action === 'x') {
        await this.close(draft, 'rejected');
        await this.answer(callback.id, 'Rejected.');
      }
      return;
    }
    const message = update.message;
    if (!message || !this.fromOwner(message.chat.id, message.from?.id) || !message.text) return;
    await this.onMessage(message, message.text.trim());
  }

  private async onMessage(message: TelegramMessage, text: string): Promise<void> {
    const replied = message.reply_to_message?.message_id;
    const draft = replied === undefined ? undefined : this.s.drafts.find((one) => one.telegramMessageId === replied || one.earlierMessageIds?.includes(replied));
    if (draft && !text.startsWith('/')) return this.edit(draft, text);
    if (text.startsWith('/draft')) {
      const kind = text.split(/\s+/)[1];
      if (kind !== undefined && !TOPIC_KINDS.includes(kind as TopicKind)) return this.tell(`No such topic: ${kind}. Topics: ${TOPIC_KINDS.join(', ')}`);
      await this.draft(kind as TopicKind | undefined);
      return;
    }
    if (text.startsWith('/status')) return this.tell(this.status());
    if (text.startsWith('/')) return this.tell(HELP);
    return this.reddit(text, message.message_id);
  }

  private status(): string {
    const pending = this.s.drafts.filter((draft) => draft.status === 'pending').length;
    const last = this.s.posts.at(-1);
    const lines = [
      `Last draft: ${this.s.lastDraftAtMs ? stamp(this.s.lastDraftAtMs) : 'none yet'}; next from ${stamp(this.nextDraftMs())}.`,
      `Drafts waiting: ${pending}. Posts: ${this.s.posts.length}.`,
    ];
    if (last) lines.push(`Last post (${stamp(last.postedAtMs)}, ${last.status}): ${last.link ?? 'no link yet'}; ${last.metrics.map((metric) => `${metric.type} ${metric.value}`).join(', ') || 'no figures yet'}.`);
    return lines.join('\n');
  }

  /** When the next scheduled draft is due: `everyMs` after the last, at `draftHourUtc` or later. */
  private nextDraftMs(): number {
    const after = this.s.lastDraftAtMs + this.config.everyMs;
    const day = new Date(after);
    const hour = Date.UTC(day.getUTCFullYear(), day.getUTCMonth(), day.getUTCDate(), this.config.draftHourUtc);
    return Math.max(after, hour);
  }

  private async due(): Promise<void> {
    const now = this.deps.now();
    for (const draft of this.s.drafts) {
      if (draft.status === 'pending' && now - draft.createdAtMs > this.config.draftLifeMs) await this.close(draft, 'expired');
    }
    const waiting = this.s.drafts.some((draft) => draft.status === 'pending');
    // A failed try waits an hour before the next one.
    if (!waiting && now >= this.nextDraftMs() && now - this.lastTryMs >= HOUR_MS) {
      this.lastTryMs = now;
      try {
        await this.draft();
      } catch (error) {
        await this.tell(`The scheduled draft failed, next try in an hour: ${messageOf(error)}`);
      }
    }
    await this.followPosts(now);
  }

  private async close(draft: Draft, status: Draft['status']): Promise<void> {
    draft.status = status;
    if (draft.telegramMessageId !== null) {
      try {
        await this.deps.telegram.dropButtons(this.config.chatId, draft.telegramMessageId);
      } catch {}
    }
  }

  /** Makes a draft about `kind` (or the best topic now) and sends it, or publishes it when its kind is automatic. */
  async draft(kind?: TopicKind, key?: string): Promise<Draft | null> {
    const now = this.deps.now();
    const data = await this.deps.data(now);
    const topic = kind ? (buildTopic(kind, data, this.s, now, key) ?? buildTopic(kind, data, this.s, now)) : pickTopic(data, this.s, now, this.config.kinds);
    if (!topic) {
      await this.tell(kind ? `Nothing to say about ${kind} now.` : 'No topic has anything to say now.');
      return null;
    }
    const automatic = this.config.autoKinds.includes(topic.kind);
    // News from the web goes only into drafts the owner reads before they go out.
    const [market, news] = await Promise.all([this.deps.market(), automatic ? null : this.deps.writer.news().catch(() => null)]);
    const facts = [...topic.facts, ...market];
    const footer = footerOf(this.config.host, topic.path);
    let problems: string[] = [];
    let written: { text: string; altText: string } | null = null;
    for (let i = 0; i < TRIES; i++) {
      written = await this.deps.writer.post({
        topic,
        market,
        news,
        history: this.s.posts.slice(-10),
        rejected: this.s.drafts.filter((one) => one.status === 'rejected').slice(-5).map((one) => one.text),
        maxLength: bodyLimit(footer),
        problems,
      });
      problems = problemsOf(written.text, facts, footer, topic.mustSay);
      if (problems.length === 0) break;
    }
    if (!written || problems.length > 0) {
      await this.tell(`No draft: after ${TRIES} tries the text still failed the checks (${problems.join('; ')}).`);
      return null;
    }
    const draft: Draft = {
      id: `${now.toString(36)}${Math.floor(Math.random() * 1296).toString(36)}`,
      createdAtMs: now,
      kind: topic.kind,
      key: topic.key,
      path: topic.path,
      facts,
      text: written.text + footer,
      writtenText: written.text + footer,
      altText: written.altText,
      imageFile: '',
      status: 'pending',
      telegramMessageId: null,
      warnings: [],
    };
    const png = chartPng(topic.chart, this.config.host);
    await this.deps.store.saveImage(draft.id, png);
    draft.imageFile = this.deps.store.image(draft.id);
    // Kept only once the owner has it (or it is out): a draft the owner never saw would block the schedule.
    if (automatic) {
      await this.tell(`Publishing a ${draft.kind} post without asking (automatic kind):\n\n${draft.text}`);
      this.s.drafts.push(draft);
    } else {
      await this.send(draft, png, topic);
      this.s.drafts.push(draft);
    }
    this.s.lastDraftAtMs = now;
    this.noteDeposits(data, now, false);
    await this.deps.store.save(this.s);
    if (automatic) await this.publish(draft);
    return draft;
  }

  private async send(draft: Draft, png: Uint8Array, topic: Pick<Topic, 'kind'> | null): Promise<void> {
    const about = topic ? `${topic.kind} · figures checked against the site` : 'your edit';
    const warnings = draft.warnings.length ? `\nWarnings: ${draft.warnings.join('; ')}` : '';
    const caption = `${draft.text}\n\n———\n${about}, ${stamp(draft.createdAtMs)}. Expires ${stamp(draft.createdAtMs + this.config.draftLifeMs)}. Reply to change the text.${warnings}`;
    draft.telegramMessageId = await this.deps.telegram.sendPhoto(this.config.chatId, png, caption, [
      [
        { text: '✅ Publish', callback_data: `p:${draft.id}` },
        { text: '🔄 New draft', callback_data: `r:${draft.id}` },
        { text: '✖ Reject', callback_data: `x:${draft.id}` },
      ],
    ]);
  }

  /** The owner's new text for `draft`: checked and warned about, never refused (the owner decides). */
  private async edit(draft: Draft, text: string): Promise<void> {
    if (draft.status !== 'pending') return this.tell('That draft is closed; send /draft for a new one.');
    const footer = footerOf(this.config.host, draft.path);
    // The owner may paste the whole caption back: keep the body only.
    const body = text.split('\n———')[0]!.replace(footer.trim(), '').trim();
    draft.warnings = problemsOf(body, draft.facts, footer, null);
    draft.text = body + footer;
    // The new message first: if it fails, the old one keeps its buttons.
    const earlier = draft.telegramMessageId;
    await this.send(draft, await this.deps.store.readImage(draft.id), null);
    if (earlier !== null) {
      draft.earlierMessageIds = [...(draft.earlierMessageIds ?? []), earlier];
      try {
        await this.deps.telegram.dropButtons(this.config.chatId, earlier);
      } catch {}
    }
  }

  /** Publishes `draft` if its figures still hold; true when it went to Buffer. */
  async publish(draft: Draft): Promise<boolean> {
    const now = this.deps.now();
    const data = await this.deps.data(now);
    const topic = buildTopic(draft.kind, data, this.s, now, draft.key);
    const moved = topic ? movedFacts(draft.facts, topic.facts, draft.text) : ['the topic has nothing to say any more'];
    if (moved.length > 0) {
      await this.tell(`Not published, the figures moved since the draft:\n${moved.join('\n')}\nPress "New draft" for one with today's figures.`, draft.telegramMessageId ?? undefined);
      return false;
    }
    const target = await this.deps.buffer.target();
    const asset = await this.deps.buffer.uploadImage(target.organizationId, await this.deps.store.readImage(draft.id), `${draft.id}.png`);
    // From here Buffer may post even if its answer is lost: the draft can never be published twice.
    draft.status = 'publishing';
    await this.deps.store.save(this.s);
    let bufferId: string;
    try {
      bufferId = await this.deps.buffer.createPost(target.channelId, draft.text, asset, draft.altText);
    } catch (error) {
      await this.close(draft, 'failed');
      await this.tell(`Publishing failed and may or may not have gone out: ${messageOf(error)}\nCheck Buffer before posting it again (/draft makes a new draft).`, draft.telegramMessageId ?? undefined);
      return false;
    }
    this.s.posts.push({ draftId: draft.id, kind: draft.kind, text: draft.text, writtenText: draft.writtenText, postedAtMs: now, bufferId, link: null, status: 'sending', metrics: [], metricsAtMs: null });
    await this.close(draft, 'published');
    this.noteDeposits(data, now, true);
    await this.deps.store.save(this.s);
    await this.tell('Sent to X through Buffer. The link follows once it is out.', draft.telegramMessageId ?? undefined);
    return true;
  }

  /** Keeps the deposit rates to tell what moved: on each post, and when there is none or it is old. */
  private noteDeposits(data: SiteData, now: number, posted: boolean): void {
    const old = !this.s.depositSnapshot || now - this.s.depositSnapshot.atMs > SNAPSHOT_MAX_AGE_MS;
    if (!posted && !old) return;
    this.s.depositSnapshot = { atMs: data.rates.updatedAtMs, aprs: Object.fromEntries(stableOffers(data).map((offer) => [offer.key, offer.apr])) };
  }

  /** Follows the posts in Buffer: the link once out, errors, and X's figures for 21 days. */
  private async followPosts(now: number): Promise<void> {
    const sweep = now - this.s.lastMetricsAtMs >= METRICS_EVERY_MS;
    for (const post of this.s.posts) {
      // Every 2 minutes for the first half hour, then hourly for a day: within Buffer's 600 requests a day.
      const every = now - post.postedAtMs < 30 * 60_000 ? 2 * 60_000 : HOUR_MS;
      const fresh = post.status !== 'sent' && post.status !== 'error' && now - post.postedAtMs < DAY_MS && now - (post.metricsAtMs ?? 0) >= every;
      if (!fresh && !(sweep && now - post.postedAtMs < METRICS_FOR_MS)) continue;
      try {
        const read = await this.deps.buffer.post(post.bufferId);
        const wasOut = post.status === 'sent';
        const wasError = post.status === 'error';
        post.status = read.status;
        post.link = read.link ?? post.link;
        post.metrics = read.metrics;
        post.metricsAtMs = now;
        if (read.status === 'sent' && !wasOut) await this.tell(`Posted on X: ${post.link ?? '(no link from Buffer)'}`);
        if (read.status === 'error' && !wasError) await this.tell(`Buffer could not post it: ${read.error ?? 'no reason given'}`);
      } catch (error) {
        // A failed read waits like a good one, or a refused post would be read every round.
        post.metricsAtMs = now;
        this.deps.log(`Buffer post ${post.bufferId}: ${messageOf(error)}`);
      }
    }
    if (sweep) this.s.lastMetricsAtMs = now;
  }

  /** A drafted Reddit answer to `question`, for the owner to post from their own account. */
  private async reddit(question: string, replyTo: number): Promise<void> {
    const now = this.deps.now();
    const data = await this.deps.data(now);
    const ratings: Fact[] = ratedApps(data.profiles, data.rates).map((app) => ({ label: `Our rating of ${app.name} (our own opinion)`, value: `${app.scoreText}, ${app.level}`, amount: null, unit: 'text' }));
    const facts = [...(['deposits', 'loops'] as const).flatMap((kind) => buildTopic(kind, data, this.s, now)?.facts ?? []), ...ratings];
    const answer = await this.deps.writer.reply(question, facts);
    const problems = problemsOf(answer, facts, '', null).filter((problem) => !problem.startsWith('too long') && !problem.startsWith('a link'));
    const disclosure = `\n\n(Disclosure: I run ${this.config.host}, a free site that compares these rates.)`;
    await this.tell(`Draft Reddit answer, post it yourself:\n\n${answer}${disclosure}${problems.length ? `\n\n———\nCheck before posting: ${problems.join('; ')}` : ''}`, replyTo);
  }
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

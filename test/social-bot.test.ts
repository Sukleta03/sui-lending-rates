import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import type { SiteProfiles } from '../src/profiles/types.ts';
import type { SiteRates } from '../src/site/types.ts';
import { SocialBot, type BotConfig } from '../src/social/bot.ts';
import type { BufferApi } from '../src/social/buffer.ts';
import { StateFile } from '../src/social/state.ts';
import type { TelegramApi, TelegramButton, TelegramUpdate } from '../src/social/telegram.ts';
import type { PostRequest, Writer } from '../src/social/writer.ts';

const rates = JSON.parse(readFileSync(resolve(__dirname, '../site/public/rates.json'), 'utf8')) as SiteRates;
const profiles = JSON.parse(readFileSync(resolve(__dirname, '../site/public/protocols.json'), 'utf8')) as SiteProfiles;
const OWNER = 42;

const config: BotConfig = { chatId: String(OWNER), host: 'suiaprcompass.com', everyMs: 48 * 3_600_000, draftHourUtc: 0, draftLifeMs: 12 * 3_600_000, kinds: ['deposits'], autoKinds: [], pollS: 0 };

/** A writer that copies the topic's first rate, after one try with a figure of its own when asked to. */
function fakeWriter(firstTryWrong = false): Writer & { requests: PostRequest[]; questions: string[] } {
  const requests: PostRequest[] = [];
  const questions: string[] = [];
  return {
    requests,
    questions,
    news: async () => null,
    post: async (request) => {
      requests.push(request);
      const fact = request.topic.facts.find((one) => one.unit === 'percent')!;
      return { text: firstTryWrong && requests.length === 1 ? 'Rates are 99.99% now.' : `${fact.label} pays ${fact.value} now.`, altText: 'A bar chart.' };
    },
    reply: async (question, facts) => {
      questions.push(question);
      return `Try ${facts.find((one) => one.unit === 'percent')!.value} on the site.`;
    },
  };
}

class FakeTelegram implements TelegramApi {
  queue: TelegramUpdate[][] = [];
  texts: string[] = [];
  photos: Array<{ caption: string; buttons: TelegramButton[][] }> = [];
  dropped: number[] = [];
  answers: string[] = [];
  private id = 100;
  async updates(): Promise<TelegramUpdate[]> {
    return this.queue.shift() ?? [];
  }
  async sendText(_chat: string, text: string): Promise<number> {
    this.texts.push(text);
    return ++this.id;
  }
  async sendPhoto(_chat: string, _png: Uint8Array, caption: string, buttons: TelegramButton[][]): Promise<number> {
    this.photos.push({ caption, buttons });
    return ++this.id;
  }
  async dropButtons(_chat: string, messageId: number): Promise<void> {
    this.dropped.push(messageId);
  }
  async answer(_id: string, text: string): Promise<void> {
    this.answers.push(text);
  }
}

class FakeBuffer implements BufferApi {
  posts: Array<{ text: string; asset: string; alt: string }> = [];
  status = 'sending';
  async target() {
    return { organizationId: 'org', channelId: 'x' };
  }
  async uploadImage(): Promise<string> {
    return 'asset-1';
  }
  failing = false;
  async createPost(_channel: string, text: string, asset: string, alt: string): Promise<string> {
    if (this.failing) throw new Error('timed out');
    this.posts.push({ text, asset, alt });
    return 'post-1';
  }
  async post(id: string) {
    return { id, status: this.status, link: this.status === 'sent' ? 'https://x.com/a/status/1' : null, error: this.status === 'error' ? 'X refused it' : null, metrics: [{ type: 'reactions', value: 3 }] };
  }
}

let telegram: FakeTelegram;
let buffer: FakeBuffer;
let writer: ReturnType<typeof fakeWriter>;
let now: number;
let siteRates: SiteRates;

function botWith(chosen: Writer = writer): SocialBot {
  return new SocialBot(config, {
    telegram,
    buffer,
    writer: chosen,
    store: new StateFile(mkdtempSync(join(tmpdir(), 'social-'))),
    data: async () => ({ rates: siteRates, profiles }),
    market: async () => [],
    now: () => now,
    log: () => {},
  });
}

let updateId = 1;
const press = (data: string, from = OWNER, chat = OWNER): TelegramUpdate => ({ update_id: updateId++, callback_query: { id: 'cb', from: { id: from }, data, message: { message_id: 1, chat: { id: chat } } } });
const say = (text: string, replyTo?: number, chat = OWNER, from = OWNER): TelegramUpdate => ({ update_id: updateId++, message: { message_id: 7, chat: { id: chat }, from: { id: from }, text, ...(replyTo ? { reply_to_message: { message_id: replyTo } } : {}) } });

beforeEach(() => {
  telegram = new FakeTelegram();
  buffer = new FakeBuffer();
  writer = fakeWriter();
  now = rates.updatedAtMs + 60_000;
  siteRates = structuredClone(rates);
});

describe('the social bot', { timeout: 30_000 }, () => {
  it('makes a scheduled draft and sends it to the owner with three buttons', async () => {
    const bot = botWith();
    await bot.start();
    await bot.step();
    expect(telegram.photos).toHaveLength(1);
    const { caption, buttons } = telegram.photos[0]!;
    expect(caption).toMatch(/pays \d+\.\d\d% now\.\n\nsuiaprcompass\.com\/earn · not financial advice/);
    expect(buttons[0]!.map((button) => button.callback_data.split(':')[0])).toEqual(['p', 'r', 'x']);
    await bot.step();
    expect(telegram.photos).toHaveLength(1);
  });

  it('asks the writer again with what the checks refused', async () => {
    writer = fakeWriter(true);
    const bot = botWith();
    await bot.start();
    await bot.draft('deposits');
    expect(writer.requests).toHaveLength(2);
    expect(writer.requests[1]!.problems[0]).toContain('99.99');
  });

  it('publishes through Buffer on Publish and follows the post until it is out', async () => {
    const bot = botWith();
    await bot.start();
    const draft = (await bot.draft('deposits'))!;
    telegram.queue.push([press(`p:${draft.id}`)]);
    await bot.step();
    expect(buffer.posts).toEqual([{ text: draft.text, asset: 'asset-1', alt: 'A bar chart.' }]);
    expect(draft.status).toBe('published');
    expect(telegram.texts.at(-1)).toContain('Sent to X');
    buffer.status = 'sent';
    now += 5 * 60_000;
    await bot.step();
    expect(telegram.texts.at(-1)).toBe('Posted on X: https://x.com/a/status/1');
    telegram.queue.push([press(`p:${draft.id}`)]);
    await bot.step();
    expect(buffer.posts).toHaveLength(1);
    expect(telegram.answers.at(-1)).toBe('This draft is closed.');
  });

  it('refuses to publish a draft whose figures moved', async () => {
    const bot = botWith();
    await bot.start();
    const draft = (await bot.draft('deposits'))!;
    for (const coin of siteRates.coins) for (const offer of coin.offers) offer.totalApr *= 0.5;
    expect(await bot.publish(draft)).toBe(false);
    expect(buffer.posts).toHaveLength(0);
    expect(telegram.texts.at(-1)).toContain('Not published, the figures moved');
    expect(draft.status).toBe('pending');
  });

  it('takes a reply to a draft as its new text, warned about but kept', async () => {
    const bot = botWith();
    await bot.start();
    const draft = (await bot.draft('deposits'))!;
    telegram.queue.push([say('A whole new text with 77.7%', draft.telegramMessageId!)]);
    await bot.step();
    expect(draft.text).toBe('A whole new text with 77.7%\n\nsuiaprcompass.com/earn · not financial advice');
    expect(draft.warnings[0]).toContain('77.7');
    expect(telegram.photos.at(-1)!.caption).toContain('Warnings:');
    expect(draft.writtenText).not.toBe(draft.text);
  });

  it('drafts a Reddit answer for any other message, with a disclosure', async () => {
    const bot = botWith();
    await bot.start();
    telegram.queue.push([say('Where do I get the best USDC rate on Sui?')]);
    await bot.step();
    expect(writer.questions).toEqual(['Where do I get the best USDC rate on Sui?']);
    expect(telegram.texts.at(-1)).toMatch(/^Draft Reddit answer, post it yourself:\n\nTry \d+\.\d\d% on the site\.\n\n\(Disclosure: I run suiaprcompass\.com/);
  });

  it('answers nobody but the owner', async () => {
    const bot = botWith();
    await bot.start();
    const draft = (await bot.draft('deposits'))!;
    // Another user, a group with the owner in it, and another chat.
    telegram.queue.push([press(`p:${draft.id}`, 7), press(`p:${draft.id}`, OWNER, -100), say('/draft', undefined, 7, 7), say('/draft', undefined, -100, OWNER)]);
    await bot.step();
    expect(buffer.posts).toHaveLength(0);
    expect(telegram.photos).toHaveLength(1);
  });

  it('lets a draft expire and closes its buttons', async () => {
    const bot = botWith();
    await bot.start();
    const draft = (await bot.draft('deposits'))!;
    now += 13 * 3_600_000;
    siteRates.updatedAtMs = now;
    await bot.step();
    expect(draft.status).toBe('expired');
    expect(telegram.dropped).toContain(draft.telegramMessageId);
  });

  it('never publishes twice when Buffer does not answer', async () => {
    const bot = botWith();
    await bot.start();
    const draft = (await bot.draft('deposits'))!;
    buffer.failing = true;
    telegram.queue.push([press(`p:${draft.id}`)]);
    await bot.step();
    expect(draft.status).toBe('failed');
    expect(telegram.texts.at(-1)).toContain('may or may not have gone out');
    buffer.failing = false;
    telegram.queue.push([press(`p:${draft.id}`)]);
    await bot.step();
    expect(buffer.posts).toHaveLength(0);
  });

  it("tells a Buffer error once, not at every round", async () => {
    const bot = botWith();
    await bot.start();
    const draft = (await bot.draft('deposits'))!;
    await bot.publish(draft);
    buffer.status = 'error';
    for (let i = 0; i < 3; i++) {
      now += 7 * 3_600_000;
      siteRates.updatedAtMs = now;
      await bot.step();
    }
    expect(telegram.texts.filter((text) => text.startsWith('Buffer could not post it'))).toEqual(['Buffer could not post it: X refused it']);
  });

  it('takes a command replied to a draft as a command, and a reply to an earlier message as an edit', async () => {
    const bot = botWith();
    await bot.start();
    const draft = (await bot.draft('deposits'))!;
    const first = draft.telegramMessageId!;
    telegram.queue.push([say('/status', first)]);
    await bot.step();
    expect(telegram.texts.at(-1)).toContain('Drafts waiting: 1');
    telegram.queue.push([say('Second text', first)]);
    await bot.step();
    telegram.queue.push([say('Third text', first)]);
    await bot.step();
    expect(draft.text.startsWith('Third text')).toBe(true);
    expect(writer.questions).toEqual([]);
  });

  it('acts on nothing sent before its first start', async () => {
    telegram.queue.push([say('/draft')], []);
    const bot = botWith();
    await bot.start();
    await bot.step();
    expect(telegram.photos).toHaveLength(1);
    expect(telegram.texts).toEqual([]);
  });
});

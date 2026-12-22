import { mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { describeError } from '../chain/errors.ts';
import { bufferApi } from '../social/buffer.ts';
import { SocialBot, type BotConfig } from '../social/bot.ts';
import { chartPng } from '../social/chart.ts';
import { marketFacts, siteData } from '../social/data.ts';
import { bodyLimit, footerOf, problemsOf } from '../social/guard.ts';
import { StateFile } from '../social/state.ts';
import { telegramApi } from '../social/telegram.ts';
import { buildTopic, pickTopic } from '../social/topics.ts';
import { TOPIC_KINDS, type TopicKind } from '../social/types.ts';
import { claudeWriter } from '../social/writer.ts';

/**
 * The social bot (src/social/bot.ts).
 *   node src/cli/social.ts run                    the bot: Telegram drafts, X posts through Buffer
 *   node src/cli/social.ts try [kind] [--write]   one draft into ./social-try, nothing sent;
 *                                                 --write asks Claude for the words (costs cents)
 *   node src/cli/social.ts buffer                 the Buffer organization and X channel it would use
 * Settings come from the environment: see deploy/social.env.example.
 */

function need(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is not set`);
  return value;
}

function kindsOf(text: string | undefined): TopicKind[] {
  const kinds = (text ?? '').split(',').map((kind) => kind.trim()).filter(Boolean);
  for (const kind of kinds) if (!TOPIC_KINDS.includes(kind as TopicKind)) throw new Error(`no such topic: ${kind}`);
  return kinds as TopicKind[];
}

function hoursOf(name: string, fallback: number): number {
  const value = Number(process.env[name] ?? fallback);
  if (!Number.isFinite(value) || value <= 0) throw new Error(`${name} must be a positive number of hours`);
  return value;
}

function hourOf(text: string): number {
  const hour = Number(text);
  if (!Number.isInteger(hour) || hour < 0 || hour > 23) throw new Error('SOCIAL_DRAFT_HOUR_UTC must be a whole hour, 0 to 23');
  return hour;
}

const SITE = (process.env.SITE_URL ?? 'https://suiaprcompass.com').replace(/\/$/, '');
const HOST = new URL(SITE).host;

async function run(): Promise<void> {
  const config: BotConfig = {
    chatId: need('TELEGRAM_CHAT_ID'),
    host: HOST,
    everyMs: hoursOf('SOCIAL_EVERY_HOURS', 48) * 3_600_000,
    draftHourUtc: hourOf(process.env.SOCIAL_DRAFT_HOUR_UTC || '13'),
    draftLifeMs: hoursOf('SOCIAL_DRAFT_LIFE_HOURS', 12) * 3_600_000,
    kinds: TOPIC_KINDS,
    autoKinds: kindsOf(process.env.SOCIAL_AUTO_KINDS),
    pollS: 50,
  };
  need('ANTHROPIC_API_KEY');
  const bot = new SocialBot(config, {
    telegram: telegramApi(need('TELEGRAM_BOT_TOKEN')),
    buffer: bufferApi(need('BUFFER_API_KEY'), { organizationId: process.env.BUFFER_ORGANIZATION_ID, channelId: process.env.BUFFER_CHANNEL_ID }),
    writer: claudeWriter(HOST),
    store: new StateFile(resolve(process.env.SOCIAL_STATE_DIR ?? 'social-state')),
    data: (nowMs) => siteData(SITE, nowMs),
    market: marketFacts,
    now: () => Date.now(),
    log: (message) => console.log(message),
  });
  await bot.start();
  console.log(`social bot: chat ${config.chatId}, a draft every ${config.everyMs / 3_600_000} h from ${config.draftHourUtc}:00 UTC, automatic: ${config.autoKinds.join(', ') || 'none'}`);
  for (;;) {
    try {
      await bot.step();
    } catch (error) {
      console.error(describeError(error));
      await new Promise((done) => setTimeout(done, 30_000));
    }
  }
}

async function tryDraft(args: string[]): Promise<void> {
  const write = args.includes('--write');
  const kind = kindsOf(args.find((arg) => !arg.startsWith('--')))[0];
  const now = Date.now();
  const data = await siteData(SITE, now);
  const state = await new StateFile(resolve(process.env.SOCIAL_STATE_DIR ?? 'social-state')).load();
  const topic = kind ? buildTopic(kind, data, state, now) : pickTopic(data, state, now, TOPIC_KINDS);
  if (!topic) throw new Error('no topic has anything to say now');
  const out = resolve('social-try');
  await mkdir(out, { recursive: true });
  await writeFile(join(out, `${topic.kind}.png`), chartPng(topic.chart, HOST));
  const market = await marketFacts();
  console.log(`topic: ${topic.kind} (${topic.key}) -> ${HOST}${topic.path}\nangle: ${topic.angle}\nfacts:\n${[...topic.facts, ...market].map((fact) => `  ${fact.label}: ${fact.value}`).join('\n')}`);
  console.log(`chart: ${join(out, `${topic.kind}.png`)}`);
  if (!write) return;
  const writer = claudeWriter(HOST);
  const news = await writer.news();
  console.log(`news:\n${news ?? 'none'}`);
  const footer = footerOf(HOST, topic.path);
  const written = await writer.post({ topic, market, news, history: state.posts.slice(-10), rejected: [], maxLength: bodyLimit(footer), problems: [] });
  console.log(`\npost:\n${written.text}${footer}\nalt: ${written.altText}\nproblems: ${problemsOf(written.text, [...topic.facts, ...market], footer, topic.mustSay).join('; ') || 'none'}`);
}

async function showBuffer(): Promise<void> {
  const target = await bufferApi(need('BUFFER_API_KEY'), { organizationId: process.env.BUFFER_ORGANIZATION_ID, channelId: process.env.BUFFER_CHANNEL_ID }).target();
  console.log(`organization ${target.organizationId}, X channel ${target.channelId}`);
}

const [command, ...args] = process.argv.slice(2);
const main = command === 'run' ? run : command === 'try' ? () => tryDraft(args) : command === 'buffer' ? showBuffer : null;
if (!main) {
  console.error('usage: node src/cli/social.ts run | try [kind] [--write] | buffer');
  process.exitCode = 2;
} else {
  main().catch((error) => {
    console.error(describeError(error));
    process.exitCode = 1;
  });
}

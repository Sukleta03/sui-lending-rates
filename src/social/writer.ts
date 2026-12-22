import Anthropic from '@anthropic-ai/sdk';
import type { Fact, Post, Topic } from './types.ts';

/**
 * The words of a post, written by Claude from facts the code gives it. Claude writes the prose
 * only: the figures are the facts' (social/guard.ts checks each one), the footer is the code's.
 * One call finds the week's Sui news with web search (background only); one writes the post.
 */

const MODEL = 'claude-opus-5-5';

/** What the bot needs from the writer; tests give a fake one. */
export interface Writer {
  news(): Promise<string | null>;
  post(request: PostRequest): Promise<{ text: string; altText: string }>;
  reply(question: string, facts: readonly Fact[]): Promise<string>;
}

export interface PostRequest {
  topic: Topic;
  /** Market facts from outside the site (SUI price, Sui TVL). */
  market: readonly Fact[];
  news: string | null;
  /** The account's last posts, with how they did and the owner's edits. */
  history: readonly Post[];
  /** Drafts the owner turned down lately. */
  rejected: readonly string[];
  maxLength: number;
  /** What the guard found wrong with the last try, to fix; [] on a first try. */
  problems: readonly string[];
}

/** The system prompt: what is written (`task`) for the site at `host`, and the rules it keeps. */
function voice(host: string, task: string): string {
  return `You write ${task} Sui APR Compass (${host}), a free, independent site that compares lending and looping rates across Sui apps.
Voice: calm, precise, data first, like a good financial journalist. Short sentences. No hype, no emojis (one at most when it truly helps), at most one hashtag, no @mentions.
Rules you must keep:
- Use only the figures in the facts, copied exactly as written there (same digits, same decimals). Never round, convert or compute a new figure, never add a date or count of your own.
- Never advise, predict or tell anyone what to do: no "buy", "should", "will rise", "don't miss", "safe", "guaranteed".
- Rates change every minute: say "now" or give the time the facts give, never imply they will last.
- No link and no "not financial advice" line: the code adds both under your text.
- Write in English.`;
}

function factLines(facts: readonly Fact[]): string {
  return facts.map((fact) => `- ${fact.label}: ${fact.value}`).join('\n');
}

function historyLines(history: readonly Post[]): string {
  if (history.length === 0) return 'None yet: this is one of the first posts.';
  return history
    .map((post) => {
      const metrics = post.metrics.length ? post.metrics.map((metric) => `${metric.type} ${metric.value}`).join(', ') : 'no figures yet';
      const edit = post.writtenText !== post.text ? `\n  (the owner edited it; the draft was: ${JSON.stringify(post.writtenText)})` : '';
      return `- ${new Date(post.postedAtMs).toISOString().slice(0, 10)} [${post.kind}] ${JSON.stringify(post.text)}\n  results: ${metrics}${edit}`;
    })
    .join('\n');
}

const POST_SCHEMA = {
  type: 'object',
  properties: {
    text: { type: 'string', description: 'The post, without link or disclaimer.' },
    altText: { type: 'string', description: 'Alt text for the chart image: what it shows, in one or two plain sentences.' },
  },
  required: ['text', 'altText'],
  additionalProperties: false,
} as const;

const REPLY_SCHEMA = {
  type: 'object',
  properties: { text: { type: 'string', description: 'The Reddit reply.' } },
  required: ['text'],
  additionalProperties: false,
} as const;

export function claudeWriter(host: string, client: Anthropic = new Anthropic()): Writer {
  async function ask(system: string, prompt: string, schema: { [key: string]: unknown }, effort: 'low' | 'medium' | 'high'): Promise<unknown> {
    const response = await client.beta.messages.create({
      model: MODEL,
      max_tokens: 16000,
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      output_config: { effort, format: { type: 'json_schema', schema } },
      system,
      messages: [{ role: 'user', content: prompt }],
    });
    if (response.stop_reason === 'refusal') throw new Error('Claude declined to write this');
    if (response.stop_reason === 'max_tokens') throw new Error('Claude ran out of room');
    const text = response.content.flatMap((block) => (block.type === 'text' ? [block.text] : [])).join('');
    return JSON.parse(text);
  }

  return {
    async news() {
      const response = await client.beta.messages.create({
        model: MODEL,
        max_tokens: 16000,
        betas: ['server-side-fallback-2026-07-01'],
        fallbacks: 'default',
        output_config: { effort: 'low' },
        tools: [{ type: 'web_search_20260318', name: 'web_search', max_uses: 3 }],
        messages: [
          {
            role: 'user',
            content: `Find news from the last three days about DeFi on the Sui blockchain that matters to people who lend, borrow or loop there: lending apps (NAVI, Suilend, Scallop, Current, DeepBook Margin, Fluid), stablecoins on Sui, incidents, big changes in rates or rewards, the SUI price. Answer with at most five lines, each "- what happened (source URL)", plain and factual. If nothing notable happened, answer exactly "none".`,
          },
        ],
      });
      if (response.stop_reason !== 'end_turn') return null;
      const text = response.content.flatMap((block) => (block.type === 'text' ? [block.text] : [])).join('').trim();
      return text === '' || /^none\b/i.test(text) ? null : text;
    },

    async post(request) {
      const prompt = [
        `Write one X post.`,
        `Angle: ${request.topic.angle}`,
        `Facts (the only figures you may use):\n${factLines([...request.topic.facts, ...request.market])}`,
        request.news ? `Recent Sui news, background only (you may mention an event in words, never its figures):\n${request.news}` : '',
        `The account's last posts and how they did (learn what works; do not repeat their openings):\n${historyLines(request.history)}`,
        request.rejected.length ? `Drafts the owner turned down lately (avoid what they did):\n${request.rejected.map((text) => `- ${JSON.stringify(text)}`).join('\n')}` : '',
        `Length: at most ${request.maxLength} characters. A chart of these facts goes with the post.`,
        request.problems.length ? `Your last try was refused for: ${request.problems.join('; ')}. Fix every one.` : '',
      ]
        .filter(Boolean)
        .join('\n\n');
      const answer = (await ask(voice(host, 'posts for the X account of'), prompt, POST_SCHEMA, 'medium')) as { text: string; altText: string };
      return { text: answer.text.trim(), altText: answer.altText.trim() };
    },

    async reply(question, facts) {
      const prompt = [
        `Draft a Reddit reply to the question below. The owner of Sui APR Compass will read, edit and post it themselves from their own account.`,
        `Answer the question first and honestly, also where the site does not help. Use figures only from these facts, copied exactly:\n${factLines(facts)}`,
        `Keep it short and useful, like a knowledgeable redditor, not an ad. Mention ${host} at most once and only where it really answers the question; the code adds a disclosure line.`,
        `Question:\n${question}`,
      ].join('\n\n');
      const answer = (await ask(voice(host, 'Reddit replies for the owner of'), prompt, REPLY_SCHEMA, 'medium')) as { text: string };
      return answer.text.trim();
    },
  };
}

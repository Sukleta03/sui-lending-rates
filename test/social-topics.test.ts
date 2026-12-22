import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { SiteProfiles } from '../src/profiles/types.ts';
import type { SiteRates } from '../src/site/types.ts';
import { chartPng, chartSvg } from '../src/social/chart.ts';
import { emptyState } from '../src/social/state.ts';
import { buildTopic, pickTopic, stableOffers } from '../src/social/topics.ts';
import { TOPIC_KINDS, type SocialState } from '../src/social/types.ts';

const rates = JSON.parse(readFileSync(resolve(__dirname, '../site/public/rates.json'), 'utf8')) as SiteRates;
const profiles = JSON.parse(readFileSync(resolve(__dirname, '../site/public/protocols.json'), 'utf8')) as SiteProfiles;
const data = { rates, profiles };
const now = rates.updatedAtMs;

describe('the topics of posts', () => {
  it('builds the deposits, loops and rating topics from the site data, each figure a fact', () => {
    for (const kind of ['deposits', 'loops', 'rating'] as const) {
      const topic = buildTopic(kind, data, emptyState(), now)!;
      expect(topic.kind).toBe(kind);
      expect(topic.facts.length).toBeGreaterThan(3);
      expect(topic.chart.bars.length).toBeGreaterThan(1);
      // A rating chart's bars are scores, which are not among the facts.
      if (kind !== 'rating') for (const bar of topic.chart.bars) expect(topic.facts.map((fact) => fact.value)).toContain(bar.valueText);
    }
  });

  it('asks a loop post to name the risk and a rating post to say it is our opinion', () => {
    expect(buildTopic('loops', data, emptyState(), now)!.mustSay!.test('risk')).toBe(true);
    const rating = buildTopic('rating', data, emptyState(), now)!;
    expect(rating.mustSay!.test('our own opinion')).toBe(true);
    expect(rating.chart.note).toContain('opinion');
  });

  it('goes round the apps in rating posts and rebuilds the same one by its key', () => {
    const first = buildTopic('rating', data, emptyState(), now)!;
    const state: SocialState = { ...emptyState(), drafts: [{ kind: 'rating', key: first.key, createdAtMs: now } as SocialState['drafts'][number]] };
    expect(buildTopic('rating', data, state, now)!.key).not.toBe(first.key);
    expect(buildTopic('rating', data, state, now, first.key)!.key).toBe(first.key);
  });

  it('tells moved deposit rates only against a snapshot half a day to eight days old', () => {
    const offers = stableOffers(data);
    const aprs = Object.fromEntries(offers.map((offer) => [offer.key, offer.apr]));
    aprs[offers[0]!.key] = offers[0]!.apr - 0.02;
    expect(buildTopic('movers', data, { ...emptyState(), depositSnapshot: { atMs: now - 86_400_000, aprs } }, now)!.facts.map((fact) => fact.label)).toContain(`${offers[0]!.symbol} on ${offers[0]!.app} now`);
    expect(buildTopic('movers', data, { ...emptyState(), depositSnapshot: { atMs: now - 3_600_000, aprs } }, now)).toBeNull();
    expect(buildTopic('movers', data, emptyState(), now)).toBeNull();
  });

  it("rebuilds a deposits or movers topic from the draft's own rates, however they rank now", () => {
    const deposits = buildTopic('deposits', data, emptyState(), now)!;
    const reordered = { rates: { ...rates, coins: rates.coins.map((coin) => ({ ...coin, offers: coin.offers.map((offer) => ({ ...offer, totalApr: offer.totalApr / 2 })) })) }, profiles };
    expect(buildTopic('deposits', reordered, emptyState(), now, deposits.key)!.facts.slice(1).map((fact) => fact.label)).toEqual(deposits.facts.slice(1).map((fact) => fact.label));
    const offers = stableOffers(data);
    const aprs = Object.fromEntries(offers.map((offer) => [offer.key, offer.apr - 0.02]));
    const state = { ...emptyState(), depositSnapshot: { atMs: now - 86_400_000, aprs } };
    const movers = buildTopic('movers', data, state, now)!;
    const keys = movers.key.split(',');
    expect(buildTopic('movers', data, state, now + 9 * 86_400_000, movers.key)!.key).toBe(movers.key);
    expect(buildTopic('movers', data, state, now, [keys[1], keys[0]].join(','))!.key).toBe([keys[1], keys[0]].join(','));
  });

  it('picks another kind after posts of the same kind', () => {
    const published = (kind: 'deposits' | 'loops') => ({ kind, key: '', status: 'published', createdAtMs: now }) as SocialState['drafts'][number];
    const state: SocialState = { ...emptyState(), drafts: [published('deposits'), published('deposits')] };
    expect(pickTopic(data, emptyState(), now, TOPIC_KINDS)!.kind).toBe('deposits');
    expect(pickTopic(data, state, now, TOPIC_KINDS)!.kind).not.toBe('deposits');
  });

  it('draws the chart as a PNG and escapes its words', () => {
    const chart = { title: 'A & B <test>', subtitle: 's', bars: [{ label: 'x', value: 1, valueText: '1%', accent: true }], note: '' };
    expect(chartSvg(chart, 'example.org')).toContain('A &amp; B &lt;test&gt;');
    expect([...chartPng(chart, 'example.org').subarray(0, 4)]).toEqual([0x89, 0x50, 0x4e, 0x47]);
  });
});

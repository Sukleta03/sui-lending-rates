/// <reference types="vite/client" />
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { stamp } from '../site/src/core/data/format.ts';
import type { SiteProfiles } from '../src/profiles/types.ts';
import type { SiteRates } from '../src/site/types.ts';
import { tvlAt } from '../src/site/series.ts';
import { lookOf, appPageIds } from '../site/src/core/data/apps.ts';
import { BATTERY_LEGEND, BATTERY_LEVELS } from '../site/src/core/views/apps/battery.ts';
import { APPS_LIST_COPY, APPS_LIST_META, CREDIT_WORDS, DEFILLAMA_CREDIT } from '../site/src/core/views/apps/copy.ts';
import {
  CARD_LOSSES,
  appListProps,
  appListView,
  appSitemapPaths,
  appSharesProps,
  appSharesView,
} from '../site/src/core/views/apps/list.ts';
import {
  appPageDescription,
  appPageIndexed,
  appPageTitle,
  appProfileProps,
  appProfileView,
  isVaultApp,
} from '../site/src/core/views/apps/profile.ts';
import { lastDays, seriesSince } from '../site/src/core/views/apps/series.ts';

const DAY = 86_400_000;
const profiles = JSON.parse(readFileSync(resolve(__dirname, '../site/public/protocols.json'), 'utf8')) as SiteProfiles;
const rates = JSON.parse(readFileSync(resolve(__dirname, '../site/public/rates.json'), 'utf8')) as SiteRates;
const size = (value: unknown) => JSON.stringify(value).length;
// The server renders at the profiles' date; the browser later, up to a year on for the test.
const nows = [profiles.updatedAtMs, profiles.updatedAtMs + 3 * DAY, profiles.updatedAtMs + 365 * DAY];

describe('seriesSince', () => {
  const series: Array<[number, number]> = [0, 1, 2, 3, 4, 5, 6].map((day) => [day * DAY, 100 + day]);

  it('keeps the day at or before the cut and every later day', () => {
    expect(seriesSince(series, 2)).toEqual(series.slice(4));
    expect(seriesSince(series, 2.5)).toEqual(series.slice(3));
  });

  it('keeps a series that does not reach back that far, and an empty one', () => {
    expect(seriesSince(series, 10)).toBe(series);
    expect(seriesSince(series, 6)).toBe(series);
    expect(seriesSince([], 3)).toEqual([]);
  });
});

describe('apps island props', () => {
  it('gives an app profile only its own profile, and it shows the same as from the whole file', () => {
    for (const id of appPageIds()) {
      const props = appProfileProps(profiles, id);
      expect(props.protocols.map((profile) => profile.id)).toEqual(profiles.protocols.some((profile) => profile.id === id) ? [id] : []);
      for (const now of nows) {
        for (const range of [90, 365, Infinity]) {
          expect(appProfileView(id, props, rates, now, range, true)).toEqual(appProfileView(id, profiles, rates, now, range, true));
        }
      }
    }
  });

  it('gives the apps list a smaller file that shows the same list and the same year of TVL', () => {
    const props = appListProps(profiles);
    for (const now of nows) expect(appListView(props, rates, now)).toEqual(appListView(profiles, rates, now));
    for (const profile of profiles.protocols) {
      const kept = props.protocols.find((candidate) => candidate.id === profile.id)!;
      expect(lastDays(kept.tvl, 365)).toEqual(lastDays(profile.tvl, 365));
    }
    expect(size(props)).toBeLessThan(size(profiles) * 0.35);
  });

  it("keeps the list's TVL to the year it draws and the days the rating reads, and leaves out the incident summaries", () => {
    const props = appListProps(profiles);
    for (const profile of profiles.protocols) {
      const kept = props.protocols.find((candidate) => candidate.id === profile.id)!;
      const year = lastDays(profile.tvl, 365).length;
      // The year, the day before it, the first day and one day per incident at most.
      expect(kept.tvl.length).toBeLessThanOrEqual(Math.min(profile.tvl.length, year + 2 + profile.incidents.length));
      expect(kept.tvl[0]).toEqual(profile.tvl[0]);
      for (const incident of kept.incidents) expect([incident.what, incident.description]).toEqual(['', '']);
      expect([kept.raises, kept.notes]).toEqual([[], []]);
    }
    // An incident older than the year still weighs its loss against the TVL of its day.
    const old = profiles.protocols.flatMap((profile) => profile.incidents.map((incident) => ({ profile, incident })));
    for (const { profile, incident } of old) {
      const kept = props.protocols.find((candidate) => candidate.id === profile.id)!;
      expect(tvlAt(kept, incident.atMs)).toBe(tvlAt(profile, incident.atMs));
    }
  });

  it('gives the bar of shares names, kinds and money held only, in the order of the list', () => {
    const props = appSharesProps(profiles);
    const fromList = appListView(profiles, rates, profiles.updatedAtMs)
      .groups.filter((group) => group.category === 'lending')
      .flatMap((group) => group.cards.map(({ id, name, href, color, tvlUsd }) => ({ id, name, href, color, tvlUsd })));
    expect(fromList.length).toBeGreaterThan(0);
    expect(appSharesView(props)).toEqual(fromList);
    expect(appSharesView(profiles)).toEqual(fromList);
    expect(size(props)).toBeLessThan(size(profiles) * 0.15);
  });
});

describe('apps words', () => {
  it('names each level by the points that set it, and says admin keys are scored', () => {
    expect([3, 2, 1].map((level) => BATTERY_LEVELS[level as 1 | 2 | 3].label)).toEqual(['Strong', 'Fair', 'Weak']);
    expect(BATTERY_LEVELS[3].text).toMatch(/^75 or more of 100 points/);
    expect(BATTERY_LEVELS[2].text).toMatch(/^55 to 74 of 100 points/);
    expect(BATTERY_LEVELS[1].text).toMatch(/^Under 55 of 100 points/);
    expect(BATTERY_LEGEND.map((item) => item.text)).toEqual([3, 2, 1].map((level) => BATTERY_LEVELS[level as 1 | 2 | 3].text));
    expect(APPS_LIST_COPY.lead).toContain('admin keys');
    expect(APPS_LIST_COPY.lead).not.toContain('not scored');
  });

  it('shows on each card what costs it the most points, and on its profile every loss adding up to its score', () => {
    const cards = appListView(profiles, rates, profiles.updatedAtMs).groups.flatMap((group) => group.cards);
    let vaults = 0;
    for (const id of appPageIds()) {
      const view = appProfileView(id, profiles, rates, profiles.updatedAtMs, 365, false);
      if (view === null) continue;
      const card = cards.find((candidate) => candidate.id === id)!;
      expect(card.losses.length).toBeLessThanOrEqual(CARD_LOSSES);
      // The card names the profile's biggest losses, in the same order.
      expect(card.losses.map((text) => text.split(':')[0])).toEqual(view.losses.items.slice(0, CARD_LOSSES).map((item) => item.text.split(':')[0]));
      expect(view.scoreText).toBe(`${view.score} of 100`);
      const lost = view.losses.items.reduce((sum, item) => sum + item.points, 0);
      // Losses that round to 0 are not shown, so the shown ones add up to the score within rounding.
      expect(Math.abs(100 - lost - view.score), id).toBeLessThanOrEqual(0.6);
      for (const item of view.losses.items) expect(item.pointsText).toMatch(/^−\d+(\.\d)?$/);
      expect(view.factors.factors.map((factor) => factor.key)).toEqual(['control', 'record', 'reviews', 'liquidity', 'size', 'oracles', 'income']);
      expect(view.factors.method.href).toBe('/apps/rating');
      if (isVaultApp(id)) {
        vaults += 1;
        expect(view.factors.factors.map((factor) => factor.label)).toContain('Withdrawals');
        expect(view.factors.fine).toContain('Withdrawals are read every few minutes');
      } else {
        expect(view.factors.factors.map((factor) => factor.label)).toContain('Liquidity');
        expect(view.factors.fine).toContain('Liquidity is read every few minutes');
      }
    }
    expect(vaults).toBeGreaterThan(0);
  });

  it('keeps every app profile description at 155 characters or fewer, with the app named', () => {
    for (const id of appPageIds()) {
      const name = lookOf(id, profiles.protocols.find((profile) => profile.id === id)).name;
      const description = appPageDescription(name, isVaultApp(id));
      expect(description.length, description).toBeLessThanOrEqual(155);
      expect(description.startsWith(`${name}, a ${isVaultApp(id) ? 'vault' : 'lending'} app on Sui`)).toBe(true);
    }
  });
});

describe('apps pages for search', () => {
  const views = appPageIds().flatMap((id) => {
    const view = appProfileView(id, profiles, rates, profiles.updatedAtMs, 365, false);
    return view === null ? [] : [{ id, view }];
  });

  it('lets search engines index the list and every profile page with a profile, never one without', () => {
    expect(APPS_LIST_META.index).toBe(true);
    expect(views.length).toBeGreaterThan(0);
    for (const { view } of views) expect(appPageIndexed(view)).toBe(true);
    expect(appPageIndexed(null)).toBe(false);
    expect(appSitemapPaths(profiles)).toEqual(['/apps', ...views.map(({ id }) => `/apps/${id}`)]);
  });

  it('keeps titles and descriptions free of numbers, the descriptions at 155 characters or fewer', () => {
    const heads = [
      { name: '', title: APPS_LIST_META.title, description: APPS_LIST_META.description },
      ...views.map(({ id, view }) => ({ name: view.name, title: appPageTitle(view.name), description: appPageDescription(view.name, isVaultApp(id)) })),
    ];
    // An app's own name may hold a digit ("Bucket Protocol V2"); no live figure may.
    for (const { name, title, description } of heads) {
      expect(title.replace(name, ''), title).not.toMatch(/\d/);
      expect(description.replace(name, ''), description).not.toMatch(/\d/);
      expect(description.length, description).toBeLessThanOrEqual(155);
    }
  });

  it("opens each profile with a dated answer-first lead built from the figures the profile shows", () => {
    const cards = appListView(profiles, rates, profiles.updatedAtMs).groups.flatMap((group) => group.cards);
    for (const { id, view } of views) {
      const { lead } = view;
      const tvl = view.tiles.find((tile) => tile.key === 'tvl')!.text;
      expect(lead.dateText).toBe(stamp(profiles.updatedAtMs));
      expect(lead.dateText).toMatch(/^\d{1,2} [A-Z][a-z]{2} \d{4}, \d{2}:\d{2} UTC$/);
      expect(new Date(lead.dateIso).getTime()).toBe(Math.floor(profiles.updatedAtMs / 1000) * 1000);
      expect(lead.rest).toBe(`, ${view.name} holds ${tvl} on Sui.`);
      expect(lead.text.startsWith(`As of ${lead.dateText}, ${view.name} holds ${tvl} on Sui. Our rating: ${view.battery.label}, ${view.scoreText}.`), lead.text).toBe(true);
      expect(lead.text).toBe([`As of ${lead.dateText}${lead.rest}`, ...lead.facts].join(' '));
      for (const fact of lead.facts) expect(fact).toMatch(/\.$/);

      // Audits as the card counts them.
      const card = cards.find((candidate) => candidate.id === id)!;
      const firms = card.facts.find((fact) => fact.key === 'auditFirms')!;
      const audits = lead.facts[1]!;
      if (firms.label === 'Audit firms' && firms.text !== '0') expect(audits).toMatch(firms.text === '1' ? /^Audited by [^\d]+\.$/ : new RegExp(`^Audited by ${firms.text} firms: `));
      else if (firms.text === '0') expect(audits).toBe('No audit found.');
      else expect(audits).toBe(`${firms.text} audit reports, no firm named.`);

      // Admin keys as "Who can change it" lists them.
      const keys = lead.facts[2]!;
      for (const row of view.control.rows.filter((candidate) => candidate.key !== 'codeVersion' && candidate.text !== 'Not read')) {
        expect(keys.toLowerCase(), keys).toContain(row.text.toLowerCase());
      }
      if (view.control.rows.length === 0) expect(keys).toBe('Admin keys: not read yet.');

      // The last incident as the incidents list heads it.
      const last = [...view.incidents.incidents].sort((a, b) => b.atMs - a.atMs)[0];
      const incident = lead.facts[3]!;
      if (last === undefined) expect(incident).toBe('We found no incident.');
      else expect(incident.startsWith(`Last incident: ${last.headText.replace(': ', ', ')}`), incident).toBe(true);
    }
  });

  it('says it in plain words for NAVI', () => {
    const navi = views.find(({ id }) => id === 'navi')?.view;
    if (navi === undefined) return;
    expect(navi.lead.text).toMatch(/^As of \d{1,2} \w{3,4} \d{4}, \d{2}:\d{2} UTC, NAVI holds \$[\d.]+[KMB] on Sui\. Our rating: (Strong|Fair|Weak), \d{1,3} of 100\. Audited by \d+ firms: .+\. Admin keys: settings by .+\. (Last incident: .+|We found no incident)\.$/);
  });

  it('credits DefiLlama under the incidents it summarises and for the logo the profile is drawn with', () => {
    let credited = 0;
    for (const { view } of views) {
      if (view.incidents.incidents.length === 0) expect(view.incidents.credit).toBeNull();
      else {
        credited += 1;
        expect(view.incidents.credit).toEqual({ before: 'Incident summary: ', link: { label: 'DefiLlama', href: 'https://defillama.com/hacks' } });
      }
      expect(view.logoCredit === null).toBe(view.iconSrc === null);
      if (view.logoCredit !== null) expect(view.logoCredit).toEqual({ before: CREDIT_WORDS.logo, link: DEFILLAMA_CREDIT });
    }
    expect(credited).toBeGreaterThan(0);
    expect(DEFILLAMA_CREDIT.href).toBe('https://defillama.com');
  });
});

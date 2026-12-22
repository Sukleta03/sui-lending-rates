import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { noteMarkets } from '../site/src/core/data/apps.ts';
import { stamp } from '../site/src/core/data/format.ts';
import type { SiteProfiles } from '../src/profiles/types.ts';
import { TRUST_MAX, trustScoreOf } from '../src/site/trust.ts';
import type { SiteRates } from '../src/site/types.ts';
import { indexedPaths, llmsTxt } from '../site/src/core/views/about.ts';
import { RATING_PAGE, RATING_RULES } from '../site/src/core/views/rating/copy.ts';
import { ratedApps, ratingView } from '../site/src/core/views/rating/view.ts';

const SITE = new URL('https://example.org');
const profiles = JSON.parse(readFileSync(resolve(__dirname, '../site/public/protocols.json'), 'utf8')) as SiteProfiles;
const rates = JSON.parse(readFileSync(resolve(__dirname, '../site/public/rates.json'), 'utf8')) as SiteRates;
noteMarkets(rates);

describe('the rating method page', () => {
  const view = ratingView(profiles, rates);

  it('states one rule per factor of the score, with the same points at most', () => {
    expect(RATING_RULES.map((rule) => [rule.key, rule.max])).toEqual(Object.entries(TRUST_MAX));
    expect(RATING_RULES.reduce((sum, rule) => sum + rule.max, 0)).toBe(100);
    const factors = view.sections.find((section) => section.id === 'factors')!;
    const items = factors.blocks.flatMap((block) => (block.kind === 'list' ? block.items : []));
    expect(items).toHaveLength(7);
  });

  it("dates its lead by the profiles' read and lists every app's points, the highest first", () => {
    expect(view.lead.atMs).toBe(profiles.updatedAtMs);
    expect(view.lead.after).toContain(`the ${profiles.protocols.length} apps`);
    const table = view.sections[0]!.blocks.find((block) => block.kind === 'table');
    if (table?.kind !== 'table') throw new Error('no table');
    expect(table.caption).toBe(`Points per factor, as of ${stamp(profiles.updatedAtMs)}`);
    expect(table.head).toHaveLength(2 + 7);
    expect(table.rows).toHaveLength(profiles.protocols.length);
    const apps = ratedApps(profiles, rates);
    expect(apps.map((app) => app.score.total)).toEqual([...apps.map((app) => app.score.total)].sort((a, b) => b - a));
    for (const [i, app] of apps.entries()) {
      const profile = profiles.protocols.find((candidate) => candidate.id === app.id)!;
      // The same score as the app's own pages.
      expect(app.score.total).toBe(trustScoreOf(profile, profiles.suiTvl, rates, profiles.updatedAtMs).total);
      const cells = table.rows[i]!.map((cell) => cell.map((run) => (typeof run === 'string' ? run : run.text)).join(''));
      expect(cells[0]).toBe(app.name);
      expect(cells[1]).toBe(`${app.score.total}, ${app.level}`);
      const added = cells.slice(2).reduce((sum, cell) => sum + Number(cell), 0);
      expect(Math.abs(added - app.score.total), app.id).toBeLessThanOrEqual(1);
    }
  });

  it('keeps live figures out of its title and description, and is in the sitemap and llms.txt', () => {
    for (const text of [RATING_PAGE.title, RATING_PAGE.description]) expect(text).not.toMatch(/[$%]|\d+(\.\d+)? of 100/);
    expect(indexedPaths(rates, profiles)).toContain('/apps/rating');
    const text = llmsTxt(SITE, rates, profiles);
    expect(text).toContain('[How we rate apps](https://example.org/apps/rating)');
    const ratings = text.split('## Our rating of the apps')[1]!;
    for (const app of ratedApps(profiles, rates)) expect(ratings).toContain(`- [${app.name}](https://example.org${app.href}): ${app.level}, ${app.score.total} of 100`);
    // Without the profiles (the tests of the rates alone), no ratings section.
    expect(llmsTxt(SITE, rates)).not.toContain('## Our rating of the apps');
  });
});

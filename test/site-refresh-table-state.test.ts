import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { INITIAL_SAVED_TABLE, savedTableOf, withSavedTable } from '../site/src/core/views/loop-table.ts';

/**
 * A family page keeps what the visitor picked in its address (history.replaceState), so Back from a
 * loop finds the same listing, of the same height, under the restored scroll.
 */

const PAGE = 'https://example.test/loops/stable';

describe('the listing state in the address', () => {
  it('leaves the address clean while nothing is picked', () => {
    expect(withSavedTable(PAGE, INITIAL_SAVED_TABLE)).toBe(PAGE);
    expect(savedTableOf(PAGE)).toBeNull();
  });

  it('round-trips every choice', () => {
    const saved = { scope: 'one', start: 'USDSUI', sort: 'leverage', amountUsd: 50_000, unfolded: true } as const;
    const href = withSavedTable(PAGE, saved);
    expect(href).toBe(`${PAGE}?scope=one&start=USDSUI&sort=leverage&usd=50000&all=1`);
    expect(savedTableOf(href)).toEqual(saved);
  });

  it('keeps other parts of the address and drops a choice put back to its default', () => {
    const href = withSavedTable(`${PAGE}?ref=x&scope=two#market`, { ...INITIAL_SAVED_TABLE, sort: 'health' });
    expect(href).toBe(`${PAGE}?ref=x&sort=health#market`);
  });

  it('ignores values it does not know', () => {
    expect(savedTableOf(`${PAGE}?scope=three&sort=size&usd=1e9&all=yes`)).toBeNull();
    expect(savedTableOf(`${PAGE}?scope=three&start=WAL`)).toEqual({ ...INITIAL_SAVED_TABLE, start: 'WAL' });
  });
});

describe('the open phone listing on Back', () => {
  const source = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');

  it('is opened before the scroll is restored, whichever page Back starts from', () => {
    // The router's swap: the layout's script runs on every page, also on a loop page loaded by a
    // reload, where no family page's script ever ran.
    const layout = source('../site/src/layouts/Paper.astro');
    expect(layout).toMatch(/astro:before-swap[\s\S]*searchParams\.get\('all'\) !== '1'[\s\S]*classList\.remove\('is-folded'\)/);
    // A full load of the family page: an inline script right after the listing.
    const family = source('../site/src/pages/loops/[group].astro');
    expect(family).toMatch(/<FamilyMarket[^>]*\/>\s*\{\/\*[\s\S]*?\*\/\}\s*<script is:inline>[\s\S]*classList\.remove\('is-folded'\)/);
    expect(family).not.toContain('astro:before-swap');
  });
});

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { coinHrefOf } from '../site/src/core/data/coins.ts';
import type { SiteRates } from '../src/site/types.ts';
import { savedTableOf, INITIAL_LOOP_TABLE_STATE, loopTableView } from '../site/src/core/views/loop-table.ts';
import { groupBlocksView } from '../site/src/core/views/home/view.ts';

/** The coin logos of a family's block: each leads to the coin's page, or else to the family's loops that start from it. */

const rates = JSON.parse(readFileSync(resolve(__dirname, '../site/public/rates.json'), 'utf8')) as SiteRates;

describe('the coin logos of the family blocks', () => {
  const blocks = groupBlocksView(rates).blocks;

  it('links every coin, including one a single app offers', () => {
    expect(blocks.length).toBeGreaterThan(0);
    for (const block of blocks) for (const coin of block.shownCoins) expect(coin.href, `${block.name} ${coin.symbol}`).not.toBeNull();
    // The local rates file has coins with no page of their own among the shown ones.
    expect(blocks.flatMap((block) => block.shownCoins).some((coin) => coin.href!.includes('?start='))).toBe(true);
  });

  it('sends a coin without a page to its family table, filtered to the loops starting from it', () => {
    for (const block of blocks) {
      for (const coin of block.shownCoins.filter((shown) => shown.href!.includes('?start='))) {
        expect(coin.href!.startsWith(`${block.href}?start=`)).toBe(true);
        expect(coin.href!.endsWith('#market-title')).toBe(true);
        const saved = savedTableOf(`https://suiaprcompass.com${coin.href!}`)!;
        expect(saved.start).toBe(coin.symbol);
        const table = loopTableView(rates, block.id, { ...INITIAL_LOOP_TABLE_STATE, start: saved.start });
        expect(table.held, `${block.name} ${coin.symbol}`).toBe(coin.symbol);
        expect(table.rows.length).toBeGreaterThan(0);
      }
    }
  });

  it('keeps the page link for a coin that has one', () => {
    const usdc = rates.coins.find((coin) => coin.symbol === 'USDC')!;
    const shown = blocks.flatMap((block) => block.shownCoins).find((coin) => coin.symbol === 'USDC');
    expect(shown?.href).toBe(coinHrefOf(usdc.coinType, rates));
  });
});

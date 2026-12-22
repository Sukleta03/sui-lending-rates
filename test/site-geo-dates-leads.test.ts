import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { shortUsd, upToUsd } from '../site/src/core/backend.ts';
import { appOf, noteMarkets } from '../site/src/core/data/apps.ts';
import { datedText, percent, stamp } from '../site/src/core/data/format.ts';
import type { Strategy } from '../src/site/loops.ts';
import type { SiteRates, SiteVault } from '../src/site/types.ts';
import { allLoops, GROUPS, healthOf, loopsOf, plainOf, soloCoinOf, titleOf } from '../site/src/core/data/strategy.ts';
import { EARN_AS_OF_COIN, earnAsOf, rateCardsView } from '../site/src/core/views/earn/cards.ts';
import { HOME_AS_OF_COIN, homeAsOf } from '../site/src/core/views/home/view.ts';
import { groupAsOf, groupPageView } from '../site/src/core/views/loop-table.ts';
import { loopAsOf, loopTiles } from '../site/src/core/views/loop/overview.ts';
import { loopModels, loopPageView } from '../site/src/core/views/loop/page.ts';
import { vaultsAsOf } from '../site/src/core/views/vaults.ts';

const rates = JSON.parse(readFileSync(resolve(__dirname, '../site/public/rates.json'), 'utf8')) as SiteRates;
noteMarkets(rates);
const loops = allLoops(rates);
const AS_OF = `As of ${stamp(rates.updatedAtMs)}, `;

/** Words that must never reach a sentence: a figure that failed, or a sign meant for a tile. */
const BROKEN = /NaN|undefined|null|Infinity|∞|\$0\b|up to ×1\.0/;

function loopById(id: string): Strategy {
  const found = loops.find((loop) => loop.id === id);
  if (!found) throw new Error(`no loop ${id} in the rates`);
  return found;
}

/** The rates with nothing to loop, deposit or put in a vault: every sentence must still be true. */
const emptyRates: SiteRates = { ...rates, coins: [], legs: [], vaults: [] };

describe("a loop page's dated answer", () => {
  it('is dated with the year and carries the figures of the head for every loop', () => {
    for (const loop of loops) {
      const text = datedText(loopAsOf(loop, rates));
      expect(text.startsWith(AS_OF)).toBe(true);
      expect(text).not.toMatch(BROKEN);
      const [apr, leverage, plain, size] = loopTiles(loop, rates);
      expect(text).toContain(`${apr!.text} a year`);
      expect(text).toContain(`${leverage!.text} leverage`);
      expect(text).toContain(`against ${plain!.text} for a plain ${loop.holdings[0]!.symbol} deposit`);
      if (loop.maxSizeUsd !== null && loop.maxSizeUsd >= 1) expect(text).toContain(`up to ${size!.text} of your own money`);
    }
  });

  it('reads as one sentence on a loop in one app', () => {
    const loop = loopById('loop:current.USDT:current.USDC');
    const risk = loop.risks[0]!;
    expect(datedText(loopAsOf(loop, rates))).toBe(
      `${AS_OF}the USDT / USDC loop on Current pays ${percent(loop.netApr)}% a year on $1,000 at up to ×${loop.leverage.toFixed(1)} leverage, before swap costs, ` +
        `against ${percent(plainOf(loop, rates))}% for a plain USDT deposit on Current. It is liquidated if USDT falls ${percent(risk.buffer!)}% against USDC, ` +
        `and it can be closed again with up to ${upToUsd(loop.maxSizeUsd!)} of your own money.`,
    );
  });

  it('names both apps and the nearest liquidation on a loop across two apps', () => {
    const loop = loops.find((candidate) => candidate.kind === 'cross-loop' && new Set(candidate.protocols).size > 1)!;
    const text = datedText(loopAsOf(loop, rates));
    expect(text).toContain(`the ${titleOf(loop, rates)} loop on ${loop.protocols.map((protocol) => appOf(protocol).name).join(' and ')} `);
    const nearest = [...loop.risks].sort((a, b) => a.buffer - b.buffer)[0]!;
    expect(text).toContain(`It is liquidated if ${nearest.collateralSymbol} falls ${percent(nearest.buffer)}% against ${nearest.debtSymbol}`);
  });

  it('compares a staking-token loop with a plain deposit of the staking token', () => {
    const loop = loopById('loop:navi.vSUI:navi.SUI');
    const text = datedText(loopAsOf(loop, rates));
    expect(text).toContain(`the vSUI / SUI loop on NAVI pays ${percent(loop.netApr)}% a year`);
    expect(text).toContain(`against ${percent(plainOf(loop, rates))}% for a plain vSUI deposit on NAVI`);
  });

  it('stays true for a loop that loses money, has no leverage, no size limit or no price risk', () => {
    const loop = loopById('loop:current.USDT:current.USDC');
    expect(datedText(loopAsOf({ ...loop, netApr: -0.0123 }, rates))).toContain('loses 1.23% a year');
    const flat = datedText(loopAsOf({ ...loop, leverage: 1.01 }, rates));
    expect(flat).toContain('at ×1.0 leverage');
    expect(flat).not.toContain('up to ×1.0');
    expect(datedText(loopAsOf({ ...loop, maxSizeUsd: null }, rates))).toMatch(/, and no app limits its size\.$/);
    const noDebt = { ...loop, risks: loop.risks.map((risk) => ({ ...risk, healthFactor: Infinity, buffer: 1 })) };
    expect(datedText(loopAsOf(noDebt, rates))).toContain('. No price move can liquidate it, and');
    const full = { ...loop, maxSizeUsd: 0.5, roomLimitUsd: 0.5 };
    expect(datedText(loopAsOf(full, rates))).toMatch(/, but a pool it needs has no room left\.$/);
  });

  it('is part of the page view, under the headline', () => {
    const id = 'loop:current.USDT:current.USDC';
    const view = loopPageView(loopModels(id, rates, 1, null), { id, rates, history: undefined, past: [], range: 180, nowMs: null });
    expect(view.status).toBe('ready');
    if (view.status === 'ready') expect(view.asOf).toEqual(loopAsOf(loopById(id), rates));
  });
});

describe("a group page's dated answer", () => {
  it('names the best loop, the count and the range of every group, or says there is none', () => {
    for (const group of GROUPS) {
      const text = datedText(groupAsOf(group, rates));
      expect(text.startsWith(AS_OF)).toBe(true);
      expect(text).not.toMatch(BROKEN);
      expect(groupPageView(group.id, rates).asOf).toEqual(groupAsOf(group, rates));
      const all = loopsOf(group, rates);
      const best = all[0];
      if (best === undefined) {
        const solo = soloCoinOf(group, rates);
        expect(text).toBe(
          solo === null
            ? `${AS_OF}no ${group.word} loop on Sui pays more than a plain deposit.`
            : `${AS_OF}there is no ${group.word} loop on Sui. The best plain ${solo.symbol} deposit pays ${solo.aprText}% a year, on ${solo.appName}.`,
        );
        continue;
      }
      expect(text).toContain(`the best ${group.word} loop on Sui is ${titleOf(best, rates)} on `);
      expect(text).toContain(`${percent(best.netApr)}% a year`);
      if (all.length === 1) expect(text).toContain(`It is the only ${group.word} loop the table lists.`);
      else {
        expect(text).toContain(`${all.length === 2 ? 'both' : `all ${all.length}`} ${group.word} loops`);
        expect(text).toContain(`from ${percent(Math.min(...all.map((loop) => loop.netApr)))}% to ${percent(best.netApr)}% a year.`);
      }
    }
  });

  it('gives the health of the best stablecoin loop as the table does', () => {
    const group = GROUPS.find((candidate) => candidate.id === 'stable')!;
    const best = loopsOf(group, rates)[0]!;
    expect(datedText(groupAsOf(group, rates))).toContain(`, health ${healthOf(best).toFixed(2)}.`);
  });

  it('says so when a group has no loop at all', () => {
    for (const group of GROUPS) {
      expect(datedText(groupAsOf(group, emptyRates))).toBe(`${AS_OF}no ${group.word} loop on Sui pays more than a plain deposit.`);
    }
  });
});

describe("the home page's dated answer", () => {
  it('names the best deposit of the rate list, USDC, and the best loop', () => {
    const text = datedText(homeAsOf(rates));
    expect(text.startsWith(AS_OF)).toBe(true);
    expect(text).not.toMatch(BROKEN);
    const cards = rateCardsView(rates);
    const best = [...cards].sort((a, b) => b.apr - a.apr)[0]!;
    expect(text).toContain(`the best plain deposit among the largest coins on Sui is ${best.aprText}% a year for ${best.symbol} on ${best.appName}`);
    const usdc = cards.find((card) => card.symbol === HOME_AS_OF_COIN);
    if (usdc && usdc !== best) expect(text).toContain(`the best for USDC is ${usdc.aprText}% on ${usdc.appName}`);
    const loop = [...loops].sort((a, b) => b.netApr - a.netApr)[0]!;
    expect(text).toContain(`The best loop, ${titleOf(loop, rates)} on `);
    expect(text).toContain(`pays ${percent(loop.netApr)}% a year on $1,000 at up to ×${loop.leverage.toFixed(1)} leverage`);
  });

  it('stays true without deposits or loops', () => {
    expect(datedText(homeAsOf(emptyRates))).toBe(`${AS_OF}no loop pays more than a plain deposit right now.`);
  });
});

describe("the deposit rates page's dated answer", () => {
  it('names the best deposit of the largest coins and what USDC pays at most', () => {
    const text = datedText(earnAsOf(rates));
    expect(text.startsWith(AS_OF)).toBe(true);
    expect(text).not.toMatch(BROKEN);
    const cards = rateCardsView(rates);
    const best = [...cards].sort((a, b) => b.apr - a.apr)[0]!;
    expect(text).toContain(`the best deposit among the largest coins on Sui is ${best.aprText}% a year for ${best.symbol} on ${best.appName}`);
    const usdc = cards.find((card) => card.symbol === EARN_AS_OF_COIN);
    if (usdc && usdc !== best) expect(text).toContain(`; USDC pays up to ${usdc.aprText}% on ${usdc.appName}.`);
    // The same best deposit as the home page's sentence.
    expect(datedText(homeAsOf(rates))).toContain(`${best.aprText}% a year for ${best.symbol} on ${best.appName}`);
  });

  it('leaves USDC out when it is the best itself, and stays true without deposits', () => {
    const usdcOnly = { ...rates, coins: rates.coins.filter((coin) => coin.symbol === 'USDC') };
    expect(datedText(earnAsOf(usdcOnly))).toMatch(/is \d+\.\d\d% a year for USDC on [^;]+\.$/);
    expect(datedText(earnAsOf(emptyRates))).toBe(`${AS_OF}no lending app on Sui has a deposit offer we list.`);
  });
});

describe("the vaults page's dated answer", () => {
  it('gives the count, the dollars and the largest vault with its dated window', () => {
    const vaults = rates.vaults ?? [];
    const text = datedText(vaultsAsOf(rates));
    expect(text.startsWith(AS_OF)).toBe(true);
    expect(text).not.toMatch(BROKEN);
    const providers = new Set(vaults.map((vault) => vault.provider)).size;
    expect(text).toContain(`${vaults.length} vaults from ${providers} providers hold ${shortUsd(vaults.reduce((sum, vault) => sum + vault.assetsUsd, 0))} on Sui.`);
    const largest = [...vaults].sort((a, b) => b.assetsUsd - a.assetsUsd)[0]!;
    expect(text).toContain(`The largest, ${largest.name} (${largest.symbol}), holds ${shortUsd(largest.assetsUsd)}; `);
    if (largest.apr !== null && largest.aprToMs !== null) expect(text).toMatch(/ a year from \d{1,2} [A-Z][a-z]{2}( \d{4})? to \d{1,2} [A-Z][a-z]{2} \d{4}\.$/);
  });

  it('stays true with one vault, a vault without a measured growth, or none', () => {
    const one: SiteVault = { ...rates.vaults![0]!, apr: null };
    expect(datedText(vaultsAsOf({ ...rates, vaults: [one] }))).toBe(
      `${AS_OF}one vault is listed: ${one.name} (${one.symbol}) holds ${shortUsd(one.assetsUsd)} on Sui; the growth of its share price could not be measured.`,
    );
    expect(datedText(vaultsAsOf(emptyRates))).toBe(`${AS_OF}there is no vault data yet.`);
  });
});

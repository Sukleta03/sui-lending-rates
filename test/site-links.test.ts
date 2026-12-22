import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { appHrefOf, appOf, appPageIds, homeOf, marketLinkOf, marketUrlOf, noteMarkets, vaultUrlOf, LENDING_APPS, VAULT_APPS } from '../site/src/core/data/apps.ts';
import { coinHrefOf } from '../site/src/core/data/coins.ts';
import type { SiteCoin, SiteRates } from '../src/site/types.ts';
import { appRatesView, APP_RATES_SHOWN } from '../site/src/core/views/apps/rates.ts';
import { coinPagesOf } from '../site/src/core/views/earn/coin-pages.ts';

const rates = JSON.parse(readFileSync(resolve(__dirname, '../site/public/rates.json'), 'utf8')) as SiteRates;

// Side markets as the rates name them, so the rules do not depend on what today's file holds.
noteMarkets({
  ...rates,
  markets: {
    ...rates.markets,
    'test-navi-prime': { app: 'navi', name: 'NAVI · Test/USDC' },
    'test-suilend-side': { app: 'suilend', name: 'Suilend Test' },
  } as NonNullable<SiteRates['markets']>,
});

describe('the link to an app page', () => {
  it('leads a lending app to its own page and a side market to its app', () => {
    expect(appHrefOf('navi')).toBe('/apps/navi');
    expect(appHrefOf('test-navi-prime')).toBe('/apps/navi');
    expect(appHrefOf('test-suilend-side')).toBe('/apps/suilend');
    for (const [id, market] of Object.entries(rates.markets ?? {})) expect(appHrefOf(id)).toBe(`/apps/${market.app}`);
  });

  it('leads a vault provider to the page of its vaults: NAVI to NAVI’s vaults, not NAVI’s lending', () => {
    expect(appHrefOf('navi', true)).toBe('/apps/navi-vaults');
    expect(appHrefOf('ember', true)).toBe('/apps/ember');
    expect(appHrefOf('ember')).toBe('/apps/ember');
    expect(appHrefOf('bucket', true)).toBe('/apps/bucket');
  });

  it('is null for what has no page', () => {
    expect(appHrefOf('cetus')).toBeNull();
    expect(appHrefOf('idle')).toBeNull();
    expect(appHrefOf('toString')).toBeNull();
    expect(appHrefOf('suilend', true)).toBeNull();
  });

  it('leads only to pages the site builds, and every page has a way in', () => {
    const pages = new Set(appPageIds().map((id) => `/apps/${id}`));
    const ids = [...Object.keys(LENDING_APPS), ...Object.keys(rates.markets ?? {})];
    const hrefs = [...ids.map((id) => appHrefOf(id)), ...Object.keys(VAULT_APPS).map((id) => appHrefOf(id, true))];
    for (const href of hrefs) expect(pages.has(href!)).toBe(true);
    expect(new Set(hrefs)).toEqual(pages);
  });
});

describe('the link into an app', () => {
  const usdc = rates.coins.find((coin) => coin.symbol === 'USDC')!;
  const sui = rates.legs.find((leg) => leg.symbol === 'SUI')!;

  it('opens the coin’s market on NAVI, in the market the rate is from', () => {
    expect(marketUrlOf('navi', usdc, 'deposit')).toBe(`https://app.naviprotocol.io/pool?coinType=${usdc.coinType}&market=main`);
    expect(marketUrlOf('navi-prime-7', usdc, 'deposit')).toBe(`https://app.naviprotocol.io/pool?coinType=${usdc.coinType}&market=vsui-usdc`);
    expect(marketUrlOf('navi', sui, 'borrow')).toContain('coinType=0x2::sui::SUI&');
  });

  it('writes each app’s address the way the app does', () => {
    const type = usdc.coinType;
    expect(marketUrlOf('suilend', usdc, 'deposit')).toBe('https://suilend.fi/lend/main-pool/USDC');
    expect(marketUrlOf('suilend', { coinType: '0x1::usdsui::USDSUI', symbol: 'USDSUI' }, 'borrow')).toBe('https://suilend.fi/lend/main-pool/USDsui');
    expect(marketUrlOf('current-market01', usdc, 'deposit')).toBe(`https://app.current.finance/lend/fe1d8929d13b00aaecd7642dec1c6d41cab82882a1b139efa46bf61dfd6380bf::market_type::Market01/${type.slice(2)}`);
    expect(marketUrlOf('current-market01', { coinType: '0x1::susn::SUSN', symbol: 'sUSN' }, 'deposit')).toBe(LENDING_APPS.current.url);
    expect(marketUrlOf('fluid', usdc, 'deposit')).toBe('https://fluid.io/sui/lending/usdc?mode=deposit');
    expect(marketUrlOf('fluid', usdc, 'borrow')).toBe('https://fluid.io/sui/borrowing/vaults/1');
  });

  it('does not guess the address of a coin or a vault it does not know', () => {
    expect(marketUrlOf('fluid', { coinType: '0x1::usdt::USDT', symbol: 'USDT' }, 'deposit')).toBe(LENDING_APPS.fluid.url);
    expect(marketUrlOf('fluid', { coinType: '0x1::usdt::USDT', symbol: 'USDT' }, 'borrow')).toBe(LENDING_APPS.fluid.url);
    for (const provider of ['ember', 'current'] as const) expect(vaultUrlOf({ provider, id: '0x1' })).toBe(VAULT_APPS[provider].url);
  });

  it('tells two coins of one symbol apart in the words of a link', () => {
    const labels = appRatesView('suilend', 'Suilend', rates)!.lists.flatMap((list) => list.rows.filter((row) => /^wbtc/i.test(row.name)).map((row) => row.open!.label.toLowerCase()));
    expect(new Set(labels).size).toBe(labels.length);
  });

  it('has an address of its own for every vault the site lists', () => {
    for (const vault of rates.vaults ?? []) expect(vaultUrlOf(vault), vault.name).not.toBe(VAULT_APPS[vault.provider].url);
  });

  it('opens the app itself for a market it does not know', () => {
    expect(marketUrlOf('test-navi-prime', usdc, 'deposit')).toBe(LENDING_APPS.navi.url);
  });

  it('says what it opens and stays on the app’s own site, for every rate', () => {
    expect(marketLinkOf('navi', usdc, 'deposit')).toMatchObject({ text: 'Deposit', label: 'Deposit USDC on NAVI' });
    for (const leg of rates.legs) {
      for (const side of ['deposit', 'borrow'] as const) {
        const link = marketLinkOf(leg.protocol, leg, side);
        expect(link.label).toContain(appOf(leg.protocol).name);
        expect(new URL(link.href).protocol).toBe('https:');
        expect(new URL(link.href).host.split('.').slice(-2)).toEqual(new URL(appOf(homeOf(leg.protocol)).url).host.split('.').slice(-2));
      }
    }
  });

  it('opens the vault itself where its address is known', () => {
    expect(vaultUrlOf({ provider: 'navi', id: '0xabc' })).toBe('https://app.naviprotocol.io/lending-vaults/0xabc');
    for (const vault of rates.vaults ?? []) expect(new URL(vaultUrlOf(vault)).protocol).toBe('https:');
  });
});

describe('the rates on an app page', () => {
  it('lists an app’s own deposits, best first, loans, cheapest first, and loops inside it', () => {
    const view = appRatesView('navi', 'NAVI', rates)!;
    expect(view.title).toBe('Rates on NAVI');
    expect(view.lists.map((list) => list.key)).toEqual(['deposits', 'loans', 'loops']);
    for (const list of view.lists) {
      expect(list.rows.length).toBeLessThanOrEqual(APP_RATES_SHOWN);
      const figures = list.rows.map((row) => Number.parseFloat(row.rateText.replace('−', '-').replace(/,/g, '')));
      expect(figures).toEqual([...figures].sort((a, b) => (list.key === 'loans' ? a - b : b - a)));
      for (const row of list.rows) if (row.open) expect(row.open.href).toContain('naviprotocol.io');
    }
  });

  it('names every side market a loop uses', () => {
    const loops = appRatesView('navi', 'NAVI', rates)!.lists.find((list) => list.key === 'loops')!.rows;
    const across = loops.find((row) => row.name.includes('⇄'))!;
    const names = Object.values(rates.markets!).filter((market) => market.app === 'navi').map((market) => market.name);
    expect(names.some((name) => across.marketName!.includes(name))).toBe(true);
  });

  it('leaves out a paused vault and a full one', () => {
    const [first, second] = appRatesView('ember', 'Ember', rates)!.lists[0]!.rows;
    const closed = { ...rates, vaults: rates.vaults!.map((vault) => (vault.id === first!.key ? { ...vault, paused: true } : vault.id === second!.key ? { ...vault, roomUsd: 0 } : vault)) };
    const keys = appRatesView('ember', 'Ember', closed)!.lists[0]!.rows.map((row) => row.key);
    expect(keys).not.toContain(first!.key);
    expect(keys).not.toContain(second!.key);
  });

  it('lists a vault provider’s vaults, each with a way in, and nothing for an unknown app', () => {
    const view = appRatesView('ember', 'Ember', rates)!;
    expect(view.lists.map((list) => list.key)).toEqual(['vaults']);
    for (const row of view.lists[0]!.rows) expect(row.href).toMatch(/^\/vaults#vault-0x/);
    expect(appRatesView('nobody', 'Nobody', rates)).toBeNull();
  });
});

const coin = (symbol: string, coinType: string, offers: number): SiteCoin =>
  ({ symbol, coinType, kind: 'bitcoin', priceUsd: 1, suppliedUsd: 1, offers: Array.from({ length: offers }, () => ({ protocol: 'navi' })) }) as unknown as SiteCoin;

describe('the link to a coin page', () => {
  // Suilend's WBTC and the bridged wBTC: two coins whose symbols differ only in case.
  const WBTC = '0x0041f9f9344cac094454cd574e333c4fdb132d7bcc9379bcd4aab485b2a63942::wbtc::WBTC';
  const wBTC = '0xaafb102dd0902f5055cadecd687fb5b71ca82ef0e0285d90afde828ec58ca96b::btc::BTC';
  const USDC = '0xdba34672e30cb065b1f93e3ab55318768fd6fef66c15942c9f7cb846e2f900e7::usdc::USDC';
  const SOL = '0xb7844e289a8410e50fb3ca48d69eb9cf29e27d223ef90353fe1bd8e27ff8f3f8::coin::COIN';
  const built = { coins: [coin('USDC', USDC, 11), coin('wBTC', wBTC, 2), coin('WBTC', WBTC, 2), coin('SOL', SOL, 1)], legs: [] } as unknown as SiteRates;

  it('leads a coin offered by two apps to its page', () => {
    expect(coinHrefOf(USDC, built)).toBe('/earn/usdc');
  });

  it('tells two coins that share a symbol apart by their type', () => {
    expect(coinHrefOf(wBTC, built)).toBe('/earn/wbtc-aafb');
    expect(coinHrefOf(WBTC, built)).toBe('/earn/wbtc-41f9');
    // Only one of them with a page: the other gets no link, not its twin's.
    const one = { ...built, coins: [coin('wBTC', wBTC, 2), coin('WBTC', WBTC, 1)] } as unknown as SiteRates;
    expect(coinHrefOf(wBTC, one)).toBe('/earn/wbtc-aafb');
    expect(coinHrefOf(WBTC, one)).toBeNull();
  });

  it('is null for a coin without a page: one offer, or none', () => {
    expect(coinHrefOf(SOL, built)).toBeNull();
    expect(coinHrefOf('0x2::nothing::HERE', built)).toBeNull();
  });

  it('leads only to the coin pages the site builds', () => {
    const pages = new Set(coinPagesOf(rates).map((page) => `/earn/${page.slug}`));
    const hrefs = rates.coins.map((listed) => coinHrefOf(listed.coinType, rates)).filter((href) => href !== null);
    expect(new Set(hrefs)).toEqual(pages);
  });
});

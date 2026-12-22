import { MIN_ROOM_USD, SMALLEST_SHOWN_APR, type SiteRates } from '../../backend.ts';
import { appOf, homeOf, marketLinkOf, VAULT_APPS, type AppLink } from '../../data/apps.ts';
import { coinHrefOf, coinNameOf, coinSlugOf } from '../../data/coins.ts';
import { percent } from '../../data/format.ts';
import { allLoops } from '../../data/strategy.ts';
import { BORROW_PAGE_OFFERS, borrowRowsOf, hrefOfBorrowPage } from '../borrow.ts';
import { loopLinkOf } from '../earn/coin-pages.ts';
import { vaultGroups } from '../vaults.ts';

/**
 * The rates of one app on its profile page: its best deposits, cheapest loans and best loops, or a
 * vault provider's vaults, each leading to the site's own page and into the app. Words and rules
 * only, no markup.
 */

/** How many lines each list shows. */
export const APP_RATES_SHOWN = 5;

/** One line: a coin, a loop or a vault with its rate. */
export interface AppRateRow {
  key: string;
  /** The coin whose logo stands before the name; null for a loop. */
  symbol: string | null;
  /** "USDC", "USDSUI / USDC", "Ember Earn". */
  name: string;
  /** The side markets it is in ("NAVI · WBTC/USDC"), joined by " + "; null for the app's main one alone. */
  marketName: string | null;
  /** The site's page about it; null when there is none. */
  href: string | null;
  /** "8.27%"; for a loop "31.71% at ×7.1". */
  rateText: string;
  /** The way into the app; null for a loop, whose page has it. */
  open: AppLink | null;
}

export interface AppRatesView {
  /** "Rates on NAVI". */
  title: string;
  lists: Array<{ key: 'deposits' | 'loans' | 'loops' | 'vaults'; title: string; rows: AppRateRow[]; more: { label: string; href: string } }>;
}

const LISTS = {
  deposits: { title: 'Best deposits', more: { label: 'All deposit rates', href: '/earn' } },
  loans: { title: 'Cheapest loans', more: { label: 'All loans', href: '/borrow' } },
  loops: { title: 'Best loops', more: { label: 'All loops', href: '/' } },
  vaults: { title: 'Best vaults', more: { label: 'All vaults', href: '/vaults' } },
} as const;

/** The rates of the app or vault provider of the profile `id`; null when none is known. */
export function appRatesView(id: string, name: string, rates: SiteRates): AppRatesView | null {
  const marketName = (...protocols: string[]) => {
    const sides = [...new Set(protocols)].filter((protocol) => protocol !== id).map((protocol) => appOf(protocol).name);
    return sides.length === 0 ? null : sides.join(' + ');
  };
  const deposits = rates.coins
    .flatMap((coin) => coin.offers.map((offer) => ({ coin, offer })))
    .filter(({ offer }) => homeOf(offer.protocol) === id && offer.totalApr >= SMALLEST_SHOWN_APR && (offer.roomUsd === null || offer.roomUsd >= MIN_ROOM_USD))
    .sort((a, b) => b.offer.totalApr - a.offer.totalApr)
    .map(({ coin, offer }): AppRateRow => ({
      key: `${offer.protocol}|${coin.coinType}`,
      symbol: coin.symbol,
      name: coinNameOf(coin, rates),
      marketName: marketName(offer.protocol),
      href: coinHrefOf(coin.coinType, rates),
      rateText: `${percent(offer.totalApr)}%`,
      open: marketLinkOf(offer.protocol, coin, 'deposit', coinNameOf(coin, rates)),
    }));
  const lent = new Map(rates.legs.filter((leg) => homeOf(leg.protocol) === id).map((leg) => [leg.coinType, leg.symbol]));
  const loans = [...lent]
    .flatMap(([coinType, symbol]) => {
      const rows = borrowRowsOf(rates, coinType);
      const href = rows.length >= BORROW_PAGE_OFFERS ? hrefOfBorrowPage(coinSlugOf({ coinType, symbol }, rates)) : null;
      return rows.map((row) => ({ coinType, symbol, row, href }));
    })
    .filter(({ row }) => homeOf(row.protocol) === id)
    .sort((a, b) => a.row.cost - b.row.cost)
    .map(({ coinType, symbol, row, href }): AppRateRow => ({
      key: `${row.protocol}|${coinType}`,
      symbol,
      name: coinNameOf({ coinType, symbol }, rates),
      marketName: marketName(row.protocol),
      href,
      rateText: `${row.costText}%`,
      open: row.open,
    }));
  // Only a lending app has loops; working out every loop is the slow part.
  const loops = (lent.size === 0 ? [] : allLoops(rates))
    .filter((loop) => loop.netApr > 0 && loop.protocols.every((protocol) => homeOf(protocol) === id))
    .sort((a, b) => b.netApr - a.netApr)
    .slice(0, APP_RATES_SHOWN)
    .map((loop): AppRateRow => {
      const link = loopLinkOf(loop, rates);
      return { key: loop.id, symbol: null, name: link.title, marketName: marketName(...loop.protocols), href: link.href, rateText: `${link.aprText}% at ${link.leverageText}`, open: null };
    });
  const vaults = vaultGroups(rates, rates.updatedAtMs)
    .flatMap((group) => group.vaults)
    .filter((vault) => VAULT_APPS[vault.provider].profileId === id && vault.apr !== null && !vault.paused && (vault.roomUsd === null || vault.roomUsd >= MIN_ROOM_USD))
    .sort((a, b) => b.apr! - a.apr!)
    .map((vault): AppRateRow => ({
      key: vault.id,
      symbol: vault.symbol,
      name: vault.name,
      marketName: null,
      href: `/vaults#vault-${vault.id}`,
      rateText: vault.aprText,
      open: { text: 'Open', label: `Open ${vault.name} on ${vault.providerName}`, href: vault.linkHref },
    }));
  const lists = (Object.entries({ deposits, loans, loops, vaults }) as Array<[keyof typeof LISTS, AppRateRow[]]>)
    .filter(([, rows]) => rows.length > 0)
    .map(([key, rows]) => ({ key, ...LISTS[key], rows: rows.slice(0, APP_RATES_SHOWN) }));
  return lists.length === 0 ? null : { title: `Rates on ${name}`, lists };
}

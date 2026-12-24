import { PROFILE_SOURCES, type SiteMarket, type SiteOffer, type SiteProfile, type SiteRates, type SiteVault } from '../backend.ts';

/**
 * The one registry of the apps the site names: what each is called, where it lives and how it
 * differs from the others. A new protocol or vault provider gets its entry here and everything
 * else follows from it. No React, so the collector's side can read it too.
 */

export interface AppInfo {
  name: string;
  url: string;
  /** The app's colour in diagrams. */
  color: string;
}

export interface LendingApp extends AppInfo {
  /**
   * True when its bonus rewards are paid through Merkl, off the chain (Fluid's SUI reward for
   * lenders). Merkl's past is not on the chain, so the daily record has no such rewards.
   */
  rewardsOffRecord?: boolean;
  /**
   * The app's own page of a coin's market, where a deposit or a loan is made; null for a side market
   * whose address is not known. Absent for an app without such pages: its front page is linked.
   */
  marketUrl?: (market: string, coin: AppCoin, side: MarketSide) => string | null;
}

/** What a reader goes to an app to do. */
export type MarketSide = 'deposit' | 'borrow';

/** The coin of a market, as the rates name it. */
export interface AppCoin {
  coinType: string;
  symbol: string;
}

/** The way from a figure into the app it is about: a link's address, its words and what it leads to. */
export interface AppLink {
  /** "Deposit". */
  text: string;
  /** "Deposit USDC on NAVI": what the link says to a screen reader. */
  label: string;
  href: string;
}

/** Who runs a vault: its name, site, how its share price is set and how withdrawals work. */
export interface VaultApp extends AppInfo {
  /** The id of the /apps profile that tells about its vaults. */
  profileId: string;
  /** Where the share price comes from, in words; for a vault that pays interest, who sets it. */
  price: string;
  /** How withdrawals are paid, in words. */
  withdraw: string;
  /** What can go wrong with the money, one or two plain sentences: on every card of its vaults. */
  risk: string;
  /** Whom its terms exclude, as a sentence; absent when not known. */
  notFor?: string;
  /** The app's own page of the vault with this id; absent where only the app's front page is known. */
  vaultUrl?: (id: string) => string | null;
  /** True when its exit fee is fixed and every withdrawal pays it. */
  fixedExitFee?: boolean;
  /** What to know of its manager's fees where their size is not read. */
  managerFees?: string;
}

/** The colour of an app that has none of its own, and of NAVI Prime where it stands beside NAVI. */
export const NEUTRAL_APP_COLOR = '#9db8d4';

/** A coin's type as the apps write it: "0x2::sui::SUI", without the zeros in front. */
function shortType(coinType: string): string {
  return coinType.replace(/^0x0+(?=[0-9a-f])/, '0x');
}

/**
 * The apps' addresses of a coin's market, as their own sites link to them (read December 2026). A
 * market or a coin an app names in its own way stands in the lists below; an unknown one gets the
 * app's front page.
 */

/** NAVI's names of its markets, by the collector's market id. */
const NAVI_MARKETS: Readonly<Record<string, string>> = {
  navi: 'main',
  'navi-prime-2': 'rwa',
  'navi-prime-5': 'wbtc-usdc',
  'navi-prime-7': 'vsui-usdc',
  'navi-prime-11': 'eearn-usdc',
};

/** Suilend's names of its markets. */
const SUILEND_MARKETS: Readonly<Record<string, string>> = {
  suilend: 'main-pool',
  'suilend-ember': 'ember-market',
  'suilend-bitwise': 'bitwise',
  'suilend-matrixdock-gold': 'matrixdock-gold',
};

/** The coins Suilend writes otherwise than the rates do; its addresses tell capitals apart. */
const SUILEND_SYMBOLS: Readonly<Record<string, string>> = { wBTC: 'suiWBTC', ETH: 'suiETH', USDT: 'suiUSDT', USDSUI: 'USDsui', XAUM: 'XAUm' };

/** Current's names of its markets, and the package that names them in the addresses of its lending pages. */
const CURRENT_MARKETS: Readonly<Record<string, string>> = { current: 'MainMarket', 'current-ember': 'EmberMarket', 'current-market01': 'Market01' };
const CURRENT_MARKET_TYPE = 'fe1d8929d13b00aaecd7642dec1c6d41cab82882a1b139efa46bf61dfd6380bf::market_type::';

/** Fluid's hBTC / USDC vault, the one place on Sui it lends against a coin, and its pages by coin and side. */
const FLUID_LOANS = 'https://fluid.io/sui/borrowing/vaults/1';
const FLUID_PAGES: Readonly<Record<string, Partial<Record<MarketSide, string>>>> = {
  USDC: { deposit: 'https://fluid.io/sui/lending/usdc?mode=deposit', borrow: FLUID_LOANS },
  hBTC: { deposit: FLUID_LOANS },
};

/** Current's names of its vaults, by vault id. */
const CURRENT_VAULTS: Readonly<Record<string, string>> = { '0x788016dc7413a8414cc4d11f28d5f75e3d5c6c07de360af9f23f37d3c5e6ef8e': 'usdc-commodity-yield' };

/** The share coins of Ember's vaults, which name them in its addresses, by vault id. */
const EMBER_SHARES: Readonly<Record<string, string>> = {
  '0x0779d2a4e1a6d3412982404cfe5567aac8cea229f17622c7b72d198b22a22e37': 'eEARN',
  '0x6013f760aa089ef027e9b92f7c09edf5fef73ef6b48fc5ecd8af62a4ef2db3d8': 'mrcUSD',
  '0x33b41edcd060eea264f7c37417ec2891ea12fcbc8b4c8d15d0d5d9ecc917ea53': 'PPLUS',
  '0xfaf4d0ec9b76147c926c0c8b2aba39ea21ec991500c1e3e53b60d447b0e5f655': 'eSUI',
  '0x4a0722fe7d134b28fbd4092cc04ffe18c77c3829ab9da53db7f9b131d662e70d': 'eRIVER',
  '0xa3b66debf56687e8bf6a035cc733bd5b81739018de0e42d4f97ea7568651ae66': 'ATMC',
  '0x94c2826b24e44f710c5f80e3ed7ce898258d7008e3a643c894d90d276924d4b9': 'egUSDC',
  '0x1fdbd27ba90a7a5385185e3e0b76477202f2cadb0e4343163288c5625e7c5505': 'eBASIS',
};

/** The lending apps, by the collector's protocol id. */
export const LENDING_APPS: Record<SiteMarket['app'], LendingApp> = {
  navi: {
    name: 'NAVI',
    url: 'https://app.naviprotocol.io',
    color: '#4da2ff',
    marketUrl: (market, { coinType }) => (NAVI_MARKETS[market] ? `https://app.naviprotocol.io/pool?coinType=${shortType(coinType)}&market=${NAVI_MARKETS[market]}` : null),
  },
  suilend: {
    name: 'Suilend',
    url: 'https://suilend.fi',
    color: '#7fe3f5',
    // One page for both sides; it opens on the deposit.
    marketUrl: (market, { symbol }) => (SUILEND_MARKETS[market] ? `https://suilend.fi/lend/${SUILEND_MARKETS[market]}/${SUILEND_SYMBOLS[symbol] ?? symbol}` : null),
  },
  // Its pages have no addresses of their own.
  scallop: { name: 'Scallop', url: 'https://app.scallop.io', color: '#b7a6ff' },
  current: {
    name: 'Current',
    url: 'https://app.current.finance',
    color: '#6fe3a8',
    // sUSN's page does not open in the app: left to the front page. The types stand without their 0x.
    marketUrl: (market, { coinType, symbol }) =>
      CURRENT_MARKETS[market] && symbol !== 'sUSN' ? `https://app.current.finance/lend/${CURRENT_MARKET_TYPE}${CURRENT_MARKETS[market]}/${coinType.replace(/^0x/, '')}` : null,
  },
  fluid: {
    name: 'Fluid',
    url: 'https://fluid.io',
    color: '#3f7cf4',
    rewardsOffRecord: true,
    marketUrl: (_market, { symbol }, side) => FLUID_PAGES[symbol]?.[side] ?? null,
  },
  'deepbook-margin': { name: 'DeepBook Margin', url: 'https://deepbook.xyz', color: '#f2b84b' },
};

/** The providers of the vaults, by `SiteVault.provider`, each with a profile page of its own (/apps/ember). */
export const VAULT_APPS: Record<SiteVault['provider'], VaultApp> = {
  ember: {
    name: 'Ember',
    url: 'https://ember.so',
    color: NEUTRAL_APP_COLOR,
    profileId: 'ember',
    vaultUrl: (id) => (EMBER_SHARES[id] ? `https://ember.so/earn/${EMBER_SHARES[id]}` : null),
    price: "Posted by the vault's operator",
    withdraw: 'On request; the operator pays it out',
    fixedExitFee: true,
    // https://learn.ember.so: "Fees are embedded directly into the vault share price".
    managerFees: 'Already out of the share price',
    risk: 'The money leaves the contract, and the contract does not check the share price the operator posts. You can lose part or all of it.',
    notFor: 'US persons, and people in the UK, China and North Korea',
  },
  haedal: {
    name: 'Haedal',
    url: 'https://haedal.xyz',
    color: NEUTRAL_APP_COLOR,
    profileId: 'haedal',
    vaultUrl: (id) => `https://haedal.xyz/lending/${id}`,
    price: 'Balances in the lending apps it uses; HAEDAL rewards for staked shares are paid apart and not counted',
    withdraw: 'At once, from the apps it lends to',
    risk: 'It lends in other apps: if one of them loses money, you can lose part or all of yours.',
  },
  // NAVI's vaults have a profile apart from NAVI's lending.
  navi: {
    ...LENDING_APPS.navi,
    profileId: 'navi-vaults',
    vaultUrl: (id) => `https://app.naviprotocol.io/lending-vaults/${id}`,
    price: "Its balances in NAVI's markets; NAVI rewards are paid apart and not counted",
    withdraw: 'At once, as far as the markets it lends to have money free',
    risk: 'Its curator picks the markets: a loss in one of them is shared by everyone in the vault, and you can lose part or all of your deposit.',
  },
  // Its vaults are told about on the app's own page.
  current: {
    ...LENDING_APPS.current,
    profileId: 'current',
    vaultUrl: (id) => (CURRENT_VAULTS[id] ? `https://app.current.finance/earn/${CURRENT_VAULTS[id]}` : null),
    price: 'Current, by hand; it can change any day. It pays interest on the money it draws',
    withdraw: 'At once, but only from money Current has not drawn',
    risk: 'Not a lending market: no collateral with a market price backs a deposit, and depositors bear any loss. You can lose part or all of it.',
    notFor: 'People in the US, the UK, China, North Korea and places under US sanctions',
  },
  bucket: {
    name: 'Bucket',
    url: 'https://www.bucketprotocol.io',
    color: NEUTRAL_APP_COLOR,
    profileId: 'bucket',
    vaultUrl: () => 'https://www.bucketprotocol.io/earn/stable',
    price: "USDB it holds; interest at Bucket's set savings rate is added as the pool is used",
    withdraw: 'At once, from the USDB the pool holds',
    risk: "USDB is Bucket's own dollar: if what backs it falls short, you can lose part or all of your deposit.",
  },
  // Volo is NAVI's; its vaults run on a contract of their own. Each has its own price source and risk (`vault-facts.ts`).
  volo: {
    name: 'Volo',
    url: 'https://www.volosui.com/vaults',
    color: NEUTRAL_APP_COLOR,
    profileId: 'volo',
    price: "Set by the vault's operator",
    withdraw: 'On request; the operator pays it out',
    fixedExitFee: true,
    risk: 'Its operator moves the money: you can lose part or all of it.',
  },
};

/** The lending apps whose bonus rewards the daily record does not have (`rewardsOffRecord`). */
export const OFF_RECORD_APPS: readonly string[] = Object.entries(LENDING_APPS).flatMap(([id, app]) => (app.rewardsOffRecord ? [id] : []));

/** The entry of `id` in a registry; undefined when it has none. */
function entryOf<App>(apps: Record<string, App>, id: string): App | undefined {
  return Object.hasOwn(apps, id) ? apps[id] : undefined;
}

/** Side markets shown as apps of their own (NAVI Prime's, Suilend's Ember, ...), as the rates name them. */
const MARKETS = new Map<string, { info: AppInfo; app: string; backing: readonly string[] }>();

/** Learns the names of the side markets in `next`; build-time pages call it with the built rates. */
export function noteMarkets(next: SiteRates): void {
  for (const [id, market] of Object.entries(next.markets ?? {})) {
    const app = entryOf(LENDING_APPS, market.app);
    MARKETS.set(id, { info: { name: market.name, url: app?.url ?? '#', color: app?.color ?? NEUTRAL_APP_COLOR }, app: market.app, backing: market.backing ?? [] });
  }
}

export function appOf(protocol: string): AppInfo {
  return entryOf(LENDING_APPS, protocol) ?? MARKETS.get(protocol)?.info ?? entryOf(VAULT_APPS, protocol) ?? { name: protocol, url: '#', color: NEUTRAL_APP_COLOR };
}

/**
 * What a deposit in a side market stands on, under the market's name: "separate market, its
 * loans backed by WBTC"; null for an app's main market.
 */
export function marketNote(protocol: string): string | null {
  const market = MARKETS.get(protocol);
  if (market === undefined) return null;
  return market.backing.length === 0 ? 'separate market' : `separate market, its loans backed by ${market.backing.join(', ')}`;
}

/** The app whose profile page tells about `protocol`: itself, or the app a side market belongs to. */
export function homeOf(protocol: string): string {
  return MARKETS.get(protocol)?.app ?? protocol;
}

/** Where a deposit or a loan of `coin` is made in `protocol` (an app or a side market): the coin's market in the app, or the app itself. */
export function marketUrlOf(protocol: string, coin: AppCoin, side: MarketSide): string {
  return entryOf(LENDING_APPS, homeOf(protocol))?.marketUrl?.(protocol, coin, side) ?? appOf(protocol).url;
}

/** The words of the links into the apps. */
const SIDE_WORDS: Record<MarketSide, string> = { deposit: 'Deposit', borrow: 'Borrow' };

/** The link to `marketUrlOf`: "Deposit", for "Deposit USDC on NAVI"; `name` where the symbol alone does not tell the coin from its twin. */
export function marketLinkOf(protocol: string, coin: AppCoin, side: MarketSide, name: string = coin.symbol): AppLink {
  return { text: SIDE_WORDS[side], label: `${SIDE_WORDS[side]} ${name} on ${appOf(protocol).name}`, href: marketUrlOf(protocol, coin, side) };
}

/** A vault's own page in its provider's app, or the app itself. */
export function vaultUrlOf(vault: Pick<SiteVault, 'provider' | 'id'>): string {
  const app = VAULT_APPS[vault.provider];
  return app.vaultUrl?.(vault.id) ?? app.url;
}

/**
 * The address of the profile page that tells about `protocol`: "/apps/navi" for NAVI and for each
 * of its NAVI Prime markets; null when the site has no page for it. With `vaults`, `protocol` is a
 * vault provider and the page is that of its vaults ("navi" is then "/apps/navi-vaults").
 */
export function appHrefOf(protocol: string, vaults = false): string | null {
  const id = vaults ? entryOf(VAULT_APPS, protocol)?.profileId : homeOf(protocol);
  if (id === undefined) return null;
  return Object.hasOwn(LENDING_APPS, id) || Object.values(VAULT_APPS).some((app) => app.profileId === id) ? `/apps/${id}` : null;
}

/** Apps as words, each once: "NAVI", "NAVI and Suilend". */
export function appNamesText(protocols: readonly string[]): string {
  return [...new Set(protocols.map((protocol) => appOf(protocol).name))].join(' and ');
}

export function protocolOf(offer: SiteOffer): AppInfo {
  return appOf(offer.protocol);
}

/** The apps with a profile page: every lending app the site lists and every vault provider with a profile source. */
export function appPageIds(): string[] {
  const vaultApps = Object.entries(PROFILE_SOURCES).flatMap(([id, source]) => (source.vault === undefined ? [] : [id]));
  return [...new Set([...Object.keys(LENDING_APPS), ...vaultApps])];
}

/**
 * How an app's profile is named and drawn. A vault provider goes by its profile's name (its
 * DefiLlama listing: "Haedal Lending Vault") and by the logo, colour and link of the provider its
 * vaults name (`navi` for NAVI's vaults); `icon` is the id whose logo it is drawn with.
 */
export function lookOf(id: string, profile: Pick<SiteProfile, 'name' | 'vault'> | undefined): AppInfo & { icon: string } {
  if (profile?.vault === undefined) return { ...appOf(id), icon: id };
  return { ...appOf(profile.vault.provider), name: profile.name, icon: profile.vault.provider };
}

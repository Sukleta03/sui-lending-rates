/** The borrow pages' addresses and fixed words: headings, leads, table labels and the calculator's. */

import { withSite } from '../../data/seo.ts';
import { AGAINST_BTC_NOTES, AGAINST_SUI_NOTES, type BorrowNote } from './notes.ts';

export const BORROW_PATH = '/borrow';
export const AGAINST_SUI_PATH = '/borrow/against-sui';
export const AGAINST_BTC_PATH = '/borrow/against-btc';

export const BORROW_PAGE = {
  title: withSite('Sui loans: borrow rates compared'),
  description: 'Sui loans compared: what borrowing USDC, USDT, SUI and more costs on NAVI, Suilend, Scallop, Current and Fluid, and what collateral each takes.',
  index: true,
} as const;

export const BORROW_HERO = {
  eyebrow: 'Sui loans, compared',
  heading: 'Borrow rates',
  lead: 'Put up a coin you hold, borrow another, and keep the first. Every lending app on Sui charges its own rate for it and lends a different amount. Here they are side by side, read from the blockchain.',
} as const;

export const BORROW_COINS_SECTION = {
  id: 'coins',
  heading: 'Every coin you can borrow',
  lead: 'What each app charges for the coin, after bonus rewards, and what it accepts as collateral. Cheapest first.',
  /** After the coin's name in the link to its page. */
  pageLinkAfter: ' borrow rates',
} as const;

/** A page of dollar loans against one kind of collateral. */
export interface AgainstPage {
  path: string;
  /** The collateral: every coin of this kind that some app lends dollars against. */
  kind: 'sui' | 'bitcoin';
  title: string;
  description: string;
  index: boolean;
  heading: string;
  eyebrow: string;
  lead: string;
  /** How much of the coin the calculator starts with. */
  start: string;
  notes: readonly BorrowNote[];
}

export const AGAINST_SUI_PAGE: AgainstPage = {
  path: AGAINST_SUI_PATH,
  kind: 'sui',
  title: 'SUI-backed loans: borrow against SUI, compared',
  description: 'Borrow dollars against your SUI without selling it: the cost on every Sui lending app, how much each lends, and the SUI price that would liquidate you.',
  index: true,
  heading: 'Borrow against SUI',
  eyebrow: 'SUI-backed loans',
  lead: 'Keep your SUI and borrow stablecoins against it: what it costs, how much each app lends, and how far SUI can fall before you are liquidated.',
  start: '1000',
  notes: AGAINST_SUI_NOTES,
};

export const AGAINST_BTC_PAGE: AgainstPage = {
  path: AGAINST_BTC_PATH,
  kind: 'bitcoin',
  title: 'Bitcoin-backed loans on Sui: borrow USDC against BTC',
  description: 'Borrow USDC against bitcoin on Sui without selling it: what each lending app charges for hBTC and other wrappers, and the price that liquidates you.',
  index: true,
  heading: 'Borrow against bitcoin',
  eyebrow: 'Bitcoin-backed loans',
  lead: 'Keep your bitcoin and borrow dollars against it: what it costs with hBTC and the other bitcoin coins on Sui, how much each app lends, and how far bitcoin can fall before you are liquidated.',
  start: '0.1',
  notes: AGAINST_BTC_NOTES,
};

/** The pages of loans against one kind of collateral. */
export const AGAINST_PAGES: readonly AgainstPage[] = [AGAINST_SUI_PAGE, AGAINST_BTC_PAGE];

export const BORROW_TABLE_TEXT = {
  app: 'App',
  coin: 'You borrow',
  interest: 'Interest',
  rewards: 'Bonus rewards',
  cost: 'Cost a year',
  fee: 'Fee, once',
  room: 'Left to borrow',
  against: 'Against',
  most: 'Up to, per $100',
  earns: (symbol: string) => `Your ${symbol} earns`,
  none: '—',
  caption: (name: string) => `What borrowing ${name} costs on every Sui lending app, cheapest first`,
  againstHeading: (symbol: string) => `${symbol}-backed loans, app by app`,
  againstCaption: (symbol: string) => `Stablecoin loans against ${symbol} on every Sui lending app, cheapest first`,
  collateralLabel: 'The coin you put up',
  collateralLegend: 'I hold',
} as const;

export const BORROW_COIN_TEXT = {
  offersHeading: 'Every app that lends',
  pastHeading: (name: string) => `What borrowing ${name} has cost`,
  pastLead: 'Averages of the daily cost, after bonus rewards.',
  moreHeading: 'Before you borrow',
  back: 'Every coin you can borrow',
  gone: (symbol: string) => `${symbol} is no longer lent by two markets.`,
} as const;

export const LOAN_TEXT = {
  heading: (symbol: string) => `Try it with your ${symbol}`,
  heldLabel: 'I put up',
  loanLabel: 'I borrow',
  loanUnit: 'dollars',
  caption: (symbol: string) => `What your loan would cost on each app and the ${symbol} price that would liquidate it`,
  app: 'App',
  /** When no app lends dollars against the page's coins. */
  nobody: 'No lending app on Sui we follow lends dollars against it right now.',
  net: 'You pay a year',
  /** After the amount on phones, where the column has no heading. */
  perYear: ' a year',
  cost: 'Loan costs',
  earns: (symbol: string) => `Your ${symbol} earns`,
  price: (symbol: string) => `Liquidated at ${symbol}`,
  fall: (symbol: string) => `${symbol} may fall`,
  penalty: 'Penalty',
  tooMuch: (most: string) => `Too much: it lends up to ${most}`,
  noRoom: (room: string) => `Only ${room} left to borrow`,
  gets: (amount: string) => `You get ${amount}`,
  /** After an app's name, before " as collateral": "takes only $10K more hBTC". */
  fullOf: (room: string, symbol: string) => `takes only ${room} more ${symbol}`,
  note: 'You pay the loan’s cost less what your collateral earns meanwhile; the least comes first. At today’s rates and prices, one-time fees aside. The penalty is what a liquidation takes on top of the debt it repays. Interest adds to the debt over time, so the liquidation price creeps up. Rates move every day, and the bonuses in them can end.',
} as const;

/**
 * What a loan costs: /borrow (every coin that can be borrowed, app by app), /borrow/<slug> (one
 * coin), and /borrow/against-sui and /borrow/against-btc (dollar loans with SUI or a bitcoin coin as
 * the collateral, with a calculator).
 * Words, numbers and rules only, no markup.
 *
 * A loan's cost is the interest less the bonus rewards borrowers get, a fraction a year; below
 * zero the rewards pay more than the interest costs. What may be borrowed follows the app's own
 * terms for the pair of coins, its pair modes and borrow weights included.
 */

export { AGAINST_BTC_PAGE, AGAINST_BTC_PATH, AGAINST_PAGES, AGAINST_SUI_PAGE, AGAINST_SUI_PATH, BORROW_COIN_TEXT, BORROW_COINS_SECTION, BORROW_HERO, BORROW_PAGE, BORROW_PATH, BORROW_TABLE_TEXT, LOAN_TEXT, type AgainstPage } from './borrow/copy.ts';
export { AGAINST_SUI_NOTES, BORROW_NOTES, type BorrowNote } from './borrow/notes.ts';
export { borrowCost, borrowTerms, type BorrowTerms } from './borrow/terms.ts';
export {
  BORROW_PAGE_OFFERS,
  borrowAsOf,
  borrowCoinDescription,
  borrowCoinHeading,
  borrowCoinTitle,
  borrowCrumbs,
  borrowHrefOf,
  borrowPagesOf,
  borrowPast,
  borrowPaths,
  borrowRowsOf,
  borrowTablesView,
  hrefOfBorrowPage,
  type BorrowRow,
  type BorrowTableView,
} from './borrow/coins.ts';
export { againstLinkOf, againstPageOf, backingsOf, chosenBacking, fullAppsOf, loansAgainst, loansAnswer, onwardNote, roomNote, type Backing, type CoinLoan } from './borrow/against.ts';
export { loanResults, startingLoan, type LoanResultRow } from './borrow/calculator.ts';
export { useBorrowCoin, useBorrowTables, useLoansAgainst, type BorrowCoinView, type LoanFieldView, type LoansView } from './borrow/hooks.ts';

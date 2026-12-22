/** Changes older than this are not shown. */
export const CHANGES_DAYS = 180;
/** At most this many changes kept per app. */
export const MAX_CHANGES = 60;

/**
 * What an admin action of a lending app means for someone who deposits there, in plain words.
 * The site shows these next to each change; they state what the setting does, never whether the
 * change is good or bad.
 */
export const CHANGE_KINDS = {
  'deposit-limit': { title: 'Deposit limit changed', effect: 'Caps new deposits in this coin. Money already deposited is not affected.' },
  'borrow-limit': { title: 'Borrow limit changed', effect: 'Caps new loans in this coin. Deposits are not affected.' },
  'borrow-power': { title: 'Borrowing power changed', effect: 'How much can be borrowed against this coin. Applies to borrowers.' },
  'liquidation-line': { title: 'Liquidation line moved', effect: 'The point at which loans backed by this coin can be liquidated. Applies to borrowers.' },
  'risk-model': {
    title: 'Borrowing power and liquidation line set',
    effect: 'How much can be borrowed against this coin and where such loans get liquidated. Applies to borrowers.',
  },
  'liquidation-terms': { title: 'Liquidation terms changed', effect: 'How much of a loan a liquidation closes and what the liquidator earns. Applies to borrowers.' },
  'interest-curve': { title: 'Interest curve changed', effect: 'How rates follow demand for this coin. Deposit and borrow rates can move.' },
  'app-share': { title: "App's share of interest changed", effect: "The part of borrowers' interest the app keeps; depositors get the rest." },
  'coin-settings': { title: 'Coin settings set again', effect: 'Limits, borrowing power or rates of this coin were written anew. Which values changed is not shown yet.' },
  fees: { title: 'Fees changed', effect: 'Fees on borrowing or on flash loans.' },
  pause: { title: 'Paused or resumed', effect: 'While something is paused, deposits, withdrawals or loans in it can be stopped.' },
  'coin-switch': { title: 'Coin switched on, off or restricted', effect: 'Changes what this coin can be used for in the app.' },
  'new-coin': { title: 'New coin or market added', effect: 'A new place to deposit or borrow. Existing deposits are not affected.' },
  'price-source': { title: 'Price source set', effect: "Where the app reads this coin's price. Prices decide when loans are liquidated." },
  'bonus-added': { title: 'Bonus program added', effect: 'Extra rewards for depositors or borrowers of this coin.' },
  'bonus-ended': { title: 'Bonus program ended', effect: 'These extra rewards stop.' },
  'bonus-settings': { title: 'Bonus settings changed', effect: 'How extra rewards are shared out.' },
  'fee-withdrawal': { title: "App's fee income withdrawn", effect: "The team took the app's own share of the fees it collected." },
  'bonus-withdrawal': { title: 'Unspent bonus funds taken back', effect: 'Tokens set aside for rewards were withdrawn by the team.' },
  'outflow-limit': { title: 'Withdrawal speed limit changed', effect: 'Caps how much can leave the app in a set time. A tight limit can delay large withdrawals.' },
  'new-version': { title: 'Moved to a new contract version', effect: "Follows a change of the app's code." },
  'admin-right': { title: 'Admin right granted', effect: 'Another key received a right to manage the app.' },
  'admin-revoked': { title: 'Admin right taken back', effect: 'A key lost a right to manage the app.' },
  'liquidation-access': { title: 'Liquidation access changed', effect: 'Who may liquidate certain loans.' },
  'team-liquidation': { title: 'The team liquidated a loan', effect: "An admin key closed a borrower's position itself." },
  'debt-written-off': { title: 'Unpaid debt written off', effect: "A loan that could not be repaid was taken off this coin's books." },
  'flash-loans': { title: 'Flash loan settings changed', effect: 'Settings of loans taken and repaid in one transaction.' },
  'funds-moved': { title: 'Funds moved between contracts', effect: 'The app moved balances it holds to another contract.' },
  // Vault providers
  'allocation-rules': { title: 'Where deposits go changed', effect: 'Which apps or markets the vault lends to, how much to each, and what leaving each costs.' },
  'exit-market': { title: 'Fee-free exit market changed', effect: "Withdrawals from this market are free; from the vault's other markets they pay that market's fee." },
  'vault-fee': { title: 'Vault fee changed', effect: 'The part of the earnings, or of the deposits, the vault keeps for itself.' },
  'share-price-limits': { title: 'Share price limits changed', effect: 'How far and how often the operator may move the share price.' },
  'safety-limits': { title: 'Safety checks changed', effect: 'Limits the vault checks before it acts: on balances, price moves, losses or the smallest withdrawal.' },
  'loss-recorded': { title: 'Loss booked', effect: "A loss in one of the vault's markets was written into its books; the share price falls by it." },
  'recall-short': { title: 'Recall allowed to come back short', effect: "The money pulled out of a lending app could come back short by up to a set limit; what was missing came off the vault's books." },
  'admin-recall': { title: 'Money recalled into the vault', effect: "An admin pulled money out of a lending app into the vault's own reserve." },
  'access-list': { title: 'Address access changed', effect: 'An address was barred, let back in, or put on the list of who may use the app.' },
  'saving-rate': { title: 'Savings rate changed', effect: 'The rate the savings pool pays its depositors.' },
  other: { title: 'Other admin action', effect: 'Not described here yet; the transaction shows what was called.' },
} as const;

export type ChangeKind = keyof typeof CHANGE_KINDS;

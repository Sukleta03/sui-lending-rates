/**
 * What the chain does not say about a vault: what its manager does with the money. Kept by hand,
 * each from the manager's own pages, and changed only with a source.
 */
export interface VaultFacts {
  /** What the money goes into, one or two sentences. */
  invests: string;
  /** Who runs it, where that is not the provider alone: "Bitwise manages it, Ember runs the operations". */
  manager?: string;
  /** How long a withdrawal takes by the manager's own word: "up to 7 days, Ember says". */
  exitTime?: string;
  /** Where its share price comes from, where that is not the same for every vault of the provider. */
  price?: string;
  /** What can go wrong with it, where that is not the same for every vault of the provider. */
  risk?: string;
  /** Whether the exit fee was paid of late; said after the fee, only while there is one. */
  feeSeen?: string;
}

/** The quick way out of Ember Earn and Bitwise Premium+; the fee rises as the reserve is used up. */
const ATOMIC_EXIT = 'or up to 90% at once through Ember Atomic for a fee from 0.2%, while its shared reserve lasts, and the rest later';

/**
 * NAVI's vaults, read 2026-12-22. The contract pays at once and takes 2% on what it has to pull out of
 * a market other than the vault's default one; since 11 December the two USDC vaults have no default,
 * so only idle money leaves free. None of their 317 withdrawals from 23 November to 22 December paid
 * the fee (the shares burned by each WithdrawEvent): the default market or idle money covered them,
 * some of it freed by NAVI just before (`deallocate`). The docs: "Prime vaults settle withdrawals on a
 * schedule (daily or weekly, shown per vault)", High Yield lending is "Instant",
 * https://naviprotocol.gitbook.io/navi-protocol-docs/user-guides/earn/prime-vault.md and high-yield-vault.md
 */
const NAVI_FEE_SEEN = 'no withdrawal from 23 Nov to 22 Dec 2026 paid it, the free money covered them all';

/** The facts by the vault's id. A vault that is missing shows none: nothing is guessed. */
const VAULT_FACTS: Readonly<Record<string, VaultFacts>> = {
  // NAVI USDC Prime
  '0x908c978d1a007aec4bcdc8233a0273de27ab059b9e6611bdad083457abb7f062': {
    invests: "Loans of USDC in NAVI's isolated markets.",
    feeSeen: `${NAVI_FEE_SEEN}; NAVI's docs speak of a daily or weekly schedule for its Prime vaults`,
  },
  // NAVI USDC High Yield
  '0x54359eb5d0e4364bd26989899fdb472f5594d1885e1f0d816ef4a066cab2ae4c': {
    invests: "Loans of USDC in NAVI's main and isolated markets.",
    feeSeen: NAVI_FEE_SEEN,
  },
  // NAVI SUI High Yield
  '0x864527a8ed2435aed828b46c6d9d0244506b418761cca25b7dd47a83c7797a29': { invests: "Loans of SUI in NAVI's main and isolated markets." },
  // Ember's own list, read 2026-12-22: https://vaults.api.prod.ember.so/api/v2/vaults
  // Ember Earn (eEARN)
  '0x0779d2a4e1a6d3412982404cfe5567aac8cea229f17622c7b72d198b22a22e37': {
    invests: 'A mix the manager chooses: tokenized real-world assets, fixed income, exchange liquidity and lending.',
    exitTime: `3 days by Ember's word, ${ATOMIC_EXIT}`,
  },
  // R25 rcUSD Vault
  '0x6013f760aa089ef027e9b92f7c09edf5fef73ef6b48fc5ecd8af62a4ef2db3d8': {
    invests: "R25's rcUSDp, a token of a one-year fixed-income strategy.",
    manager: 'R25 and Ember',
    exitTime: "4 days by Ember's word",
  },
  // Bitwise Premium+ (PPLUS); the manager's page: https://onchain.bitwiseinvestments.com/vaults/pplus
  '0x33b41edcd060eea264f7c37417ec2891ea12fcbc8b4c8d15d0d5d9ecc917ea53': {
    invests: 'Leveraged credit: loans tied to tokenized real-world assets, made with borrowed money.',
    manager: 'Bitwise picks the investments, Ember runs the vault',
    exitTime: `up to 7 days by Ember's word, ${ATOMIC_EXIT}`,
  },
  // Ember SUI
  '0xfaf4d0ec9b76147c926c0c8b2aba39ea21ec991500c1e3e53b60d447b0e5f655': { invests: 'Loops with SUI in lending apps on Sui.', exitTime: "2 days by Ember's word" },
  // Ember Concentrated Liquidity
  '0x4a0722fe7d134b28fbd4092cc04ffe18c77c3829ab9da53db7f9b131d662e70d': { invests: 'Liquidity on exchanges on Sui, moved by an algorithm.', exitTime: "3 days by Ember's word" },
  // Gamma USDC (Ember USD Metavault)
  '0x94c2826b24e44f710c5f80e3ed7ce898258d7008e3a643c894d90d276924d4b9': { invests: 'Apps on Sui and other Ember vaults.', exitTime: "2 days by Ember's word" },
  // Ember Atomic
  '0xa3b66debf56687e8bf6a035cc733bd5b81739018de0e42d4f97ea7568651ae66': { invests: 'Cash advanced to people who leave other Ember vaults at once.', exitTime: "7 days by Ember's word" },
  // Ember Basis
  '0x1fdbd27ba90a7a5385185e3e0b76477202f2cadb0e4343163288c5625e7c5505': { invests: 'Basis trades: a coin held against a short perpetual future on Bluefin.', exitTime: "3 days by Ember's word" },
  // Current USDC Vault: https://current-finance.gitbook.io/current/product/earn/usdc-vault/how-it-works.md
  '0x788016dc7413a8414cc4d11f28d5f75e3d5c6c07de360af9f23f37d3c5e6ef8e': {
    invests: 'Current draws the USDC and places it where it chooses. Its terms let it add places off the chain, with notice.',
  },
  // Bucket savings (sUSDB): https://docs.bucketprotocol.io/mechanism/usdb-peg.md
  '0xa0bfd8f31cc869c5f91cc23cb24414f3e225f015d269803279dc8a2179ce964f': { invests: "Bucket's savings pool: it holds USDB and earns a rate Bucket sets.", exitTime: 'you get USDB; changing it to USDC costs 0.30%' },
  // Volo's vaults, read from the chain on 2026-12-24: the Multiply vault's NAVI account; what the curator of
  // SUI Prime holds and signs (0x99db3734…c503d1); the rounds of 45 days (`DepositExecuted`, `WithdrawExecuted`).
  // SUI/vSUI Multiply
  '0x4b7349d64e06d296c894fba6aad84988a299981675eeb25bc2ac29878d878caa': {
    invests: "A loop on NAVI: vSUI deposited, SUI borrowed against it and staked again, to about 3.3 times the vault's own money in December 2026.",
    price: 'The vSUI and the SUI loan it has on NAVI, worked out on chain',
    exitTime: 'paid once a day so far',
    risk: "When borrowing SUI costs more than vSUI earns, the share price falls, and a liquidation would take part of your money. In April 2026 a stolen admin key drained about $3.5M from three other Volo vaults; most was recovered, and Volo says it covered the rest.",
  },
  // Volo SUI Prime
  '0x9e5f6de2bbef99ab554c064765e762483a6babab1eac6b8ef328c521c01a266c': {
    invests: "The SUI goes to a curator's own address. On chain it is seen in NAVI's vaults, in loops on Suilend and Volo, and in the liquidity pool of a perpetuals exchange.",
    manager: 'A curator Volo approved, not named on chain',
    price: 'Stated by its curator once a week and approved by Volo; the contract does not check it',
    exitTime: 'paid once a week so far, on Tuesdays; a deposit waits for the same day and pays 0.02%',
    risk: 'The money leaves the contract, and nothing on chain checks what the curator says it is worth. You can lose part or all of it. In April 2026 a stolen admin key drained about $3.5M from three other Volo vaults; most was recovered, and Volo says it covered the rest.',
  },
};

/** What is known by hand of the vault `id`; undefined for a vault nobody has read up on. */
export function vaultFactsOf(id: string): VaultFacts | undefined {
  return Object.hasOwn(VAULT_FACTS, id) ? VAULT_FACTS[id] : undefined;
}

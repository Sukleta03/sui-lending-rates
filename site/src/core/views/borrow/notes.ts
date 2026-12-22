/** The words under the borrow tables: what to know before a loan. */

import { BITCOIN_WRAPPERS_NOTE } from '../../data/words.ts';

export interface BorrowNote {
  heading: string;
  text: string;
}

/** What to know before any loan: /borrow and the coin pages. */
export const BORROW_NOTES: readonly BorrowNote[] = [
  {
    heading: 'How a loan on Sui works',
    text: 'You deposit a coin as collateral and borrow another against it, in the same app. There is no credit check, no fixed term and no monthly payment: interest adds to the debt until you repay, and then you take your collateral back. Some apps lend more for certain pairs of coins in a mode of their own (often called e-mode), which you turn on first; the figures here count it.',
  },
  {
    heading: 'Cheapest is not always best',
    text: 'Bonus rewards make some loans look nearly free. They can end on any day, and some go only to borrowers who join the program in the app. The order counts the cost of a year; a one-time fee stands apart, and on a loan of a month it can weigh more than the interest. Compare the interest too, check that the app takes the coin you hold, and look at how much is left to borrow.',
  },
  {
    heading: 'When the app sells your collateral',
    text: 'If your collateral loses value, or the coin you borrowed gains, your debt can cross the app’s limit. Anyone may then repay part of it and take your collateral at a discount: that is a liquidation, and you pay for it. Borrow well below the limit.',
  },
  {
    heading: 'Rates move',
    text: 'Interest follows how much of the pool is lent out, so a cheap loan can become an expensive one within days. Look at the averages over months, not only at today.',
  },
];

/** The questions of a loan against SUI. */
export const AGAINST_SUI_NOTES: readonly BorrowNote[] = [
  {
    heading: 'How to borrow against SUI',
    text: 'Open the app you chose, deposit your SUI and turn it on as collateral where the app asks. Then borrow a stablecoin against it. To close the loan, repay what you borrowed with the interest and withdraw the SUI. Keep a little SUI aside for network fees.',
  },
  {
    heading: 'How much is safe to borrow',
    text: 'The most an app lends is not a safe amount: a small fall in SUI from there is a liquidation. SUI has halved within months before. The calculator above shows the price at which each app would sell your coins; choose a loan that leaves room for a fall like that. Some apps lend more for certain pairs of coins in a mode of their own (often called e-mode), which you turn on first; the table counts it.',
  },
  {
    heading: 'What a SUI-backed loan costs',
    text: 'The interest, less any bonus rewards for borrowers, plus a one-time fee on some apps. Most apps also pay you interest on the SUI you put up, which takes some of the cost back. Scallop pays nothing on collateral.',
  },
  {
    heading: 'SUI or staked SUI as collateral',
    text: 'Some apps also take staking tokens such as haSUI, vSUI or sSUI. They keep earning the staking yield while they back a loan, but often on other terms, and their price can slip against SUI in a rush to sell.',
  },
  {
    heading: 'If SUI falls',
    text: 'Add collateral or repay part of the loan before the liquidation price is reached. The apps do not call you first. After a liquidation you keep what you borrowed, but part of your SUI is gone, at a worse price than the market’s.',
  },
  {
    heading: 'Borrow or sell',
    text: 'A loan keeps your SUI, with its rises and its falls, and costs interest for as long as it is open. It makes sense when you need dollars for a time and could repay them without selling the SUI in a hurry. This is information, not advice.',
  },
];

/** The questions of a loan against bitcoin. Hashi's facts: https://mystenlabs.github.io/hashi/design/hbtc/faq.md, read 2026-12-22. */
export const AGAINST_BTC_NOTES: readonly BorrowNote[] = [
  {
    heading: 'How to borrow USDC against bitcoin on Sui',
    text: 'The apps take a coin on Sui that stands for bitcoin, not bitcoin itself. To get hBTC, send BTC to your own deposit address at Hashi, 0.0003 BTC or more, then submit the deposit request on Sui: without it no hBTC is made. It arrives in the same amount after Bitcoin has confirmed the payment, which takes about an hour, and the signers have checked and approved it; they can decline. Deposit it in the app you chose and borrow USDC against it. To close the loan, repay the USDC with the interest and withdraw your coin. Every step on Sui needs a little SUI for the network fee.',
  },
  {
    heading: 'hBTC, wBTC, xBTC, LBTC: what is the difference',
    text: `Who holds the bitcoin behind it. For hBTC it is a group of Sui’s validators and a separate signer, the Guardian, who have to sign together; if the Guardian’s key is ever lost, the validators alone can move the coins after 60 days. ${BITCOIN_WRAPPERS_NOTE} The apps set their own terms for each coin: pick yours above the calculator.`,
  },
  {
    heading: 'Getting your bitcoin back',
    text: 'Repaying the loan returns the coin on Sui; turning hBTC into BTC is a second step with no fixed time. Hashi limits how much bitcoin leaves at once, so a request can wait in line, and one above its limit waits until the limit is raised. It charges no fee of its own, only the Bitcoin network’s. The lending apps can limit withdrawals too. Do not count on having the bitcoin the same day.',
  },
  {
    heading: 'How much is safe to borrow',
    text: 'The most an app lends is not a safe amount: a small fall in bitcoin from there is a liquidation. Bitcoin has more than halved several times in its history. The calculator above shows the price at which each app would sell your coins and the penalty it takes; choose a loan that leaves room for a fall like that.',
  },
  {
    heading: 'What a bitcoin-backed loan costs',
    text: 'The interest, less any bonus rewards for borrowers, plus a one-time fee on some apps. Some apps also pay you for the bitcoin you put up. With a small loan against a lot of bitcoin that can weigh more than the interest, so the app with the lowest loan rate is not always the cheapest: the calculator counts both.',
  },
  {
    heading: 'Borrow or sell',
    text: 'A loan keeps your bitcoin, with its rises and its falls, and costs interest for as long as it is open. It makes sense when you need dollars for a time and could repay them without selling the bitcoin in a hurry. This is information, not advice.',
  },
];

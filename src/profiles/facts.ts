import { UNNAMED_FIRM } from '../site/trust.ts';
import { NAVI_ORACLE_CONFIG_ID } from '../protocols/navi/constants.ts';
import { SCALLOP_X_ORACLE_ID } from '../protocols/scallop/constants.ts';
import type { SiteAudit, SiteBounty, SiteIncident, SiteProfile } from './types.ts';

const NAVI_AUDITS = 'https://github.com/naviprotocol/navi-smart-contracts/tree/main/audits';
const NAVI_REPORT = (name: string) => `https://github.com/naviprotocol/navi-smart-contracts/blob/main/audits/NAVI_${name}.pdf`;
const SCALLOP_AUDITS = 'https://docs.scallop.io/protocol/auditing';
const CURRENT_AUDITS = 'https://current-finance.gitbook.io/current/security-and-risk/audit-reports';
const FLUID_AUDITS = 'https://docs.fluid.instadapp.io/audits-and-security.html';
const FLUID_PDF = (name: string) => `https://docs.fluid.instadapp.io/${name}.pdf`;
const DEEPBOOK_SECURITY = 'https://github.com/MystenLabs/deepbookv3/blob/main/SECURITY.md';
const CURRENT_X_ORACLE = 'https://suiscan.xyz/mainnet/object/0x7aca2c7d1aa11640f8de16c4b6a2c3a672eb69872eddd59ed22a073908840e1a';
const DEEPBOOK_MARGIN_DOCS = 'https://docs.sui.io/standards/deepbook-margin';
const CURRENT_SHERLOCK = 'https://sherlock.xyz/case-studies/current-finance-x-sherlock-securing-suis-capital-efficiency-engine-before-launch';
const SUISCAN = 'https://suiscan.xyz/mainnet';
const EMBER_REPORT = (name: string) => `https://github.com/ember-protocol/ember-vaults/blob/main/audits/${encodeURIComponent(name)}.pdf`;
const EMBER_ASYMPTOTIC = (page: string) => `https://ember.asymptotic.tech/vaults/${page}`;
const EMBER_CODE = 'https://github.com/ember-protocol/ember-vaults';
const HAEDAL_AUDITS = 'https://github.com/haedallsd/audit-report';
const HAEDAL_REPORT = (name: string) => `${HAEDAL_AUDITS}/blob/main/${name}.pdf`;
const BUCKET_REPORT = (name: string) => `https://github.com/Bucket-Protocol/Audit/blob/main/BucketV2/${name}.pdf`;

/** Facts kept by hand for one app. */
export interface ProfileFacts {
  audits?: SiteAudit[];
  bugBounty?: SiteBounty;
  /** Price sources that replace DefiLlama's, with where they were read. */
  oracles?: { names: string[]; url: string };
  notes?: Array<{ text: string; url: string | null }>;
  /** Admin changes that wait in a timelock, with where that was read (see `SiteProfile.timelock`). */
  timelock?: NonNullable<SiteProfile['timelock']>;
  /** Whether its contracts' source code is public, with where that was read. */
  sourceCode?: NonNullable<SiteProfile['sourceCode']>;
  /** Incidents DefiLlama does not list, each with its source in `url`. */
  incidents?: SiteIncident[];
}

const VOLO_CODE = 'https://github.com/Sui-Volo/volo-smart-contracts';
const VOLO_REPORT = (file: string) => `${VOLO_CODE}/blob/main/audit/${file}`;

/** Told in our words: DefiLlama's summary gives the recovered part as 90%, which is of the money that had left Sui. */
const VOLO_INCIDENT: SiteIncident = {
  atMs: Date.UTC(2026, 3, 21),
  product: 'Volo Vault',
  inLending: false,
  lossUsd: 3_500_000,
  // About $3.44M recovered, the rest covered by Volo.
  returnedUsd: 3_500_000,
  what: 'Stolen admin key',
  description: 'An attacker with a stolen admin key drained about $3.5M from three Volo vaults: WBTC, XAUm and USDC. About $3.44M was recovered, and Volo said it covered the remaining $60K or so from its own treasury. We could not confirm each repayment.',
  url: 'https://rekt.news/volo-rekt',
};

/**
 * Facts about the apps that DefiLlama does not carry, each from the app's own documents, its
 * code repository, the bounty platform's page or the chain (the link is the source), read on
 * 2026-12-10; timelocks, source code and DeepBook Margin's incident on 2026-12-12; the incidents of
 * Haedal, Suilend and Fluid, the countries Ember and Current exclude, the bug bounties of Current and
 * DeepBook, the audit reports of NAVI and Ember, and the price sources of NAVI, Scallop and Current on
 * 2026-12-22. NAVI's vaults have no source code entry: their package is in none of NAVI's public
 * repositories, while NAVI's security page says all its contracts are open, so it stays not known.
 * Change only with a source.
 */
export const PROFILE_FACTS: Record<string, ProfileFacts> = {
  navi: {
    // The audits folder of its repository, all 13 reports, dated by the reports themselves.
    audits: [
      { firm: 'Asymptotic', date: '2026-09', scope: 'Formal verification', url: NAVI_REPORT('Formal_Verification_Asymptotic_2026') },
      { firm: 'MoveBit', date: '2026-07', scope: 'Oracle, move to Pyth Pro', url: NAVI_REPORT('Oracle_PythPro_Increment_Audit_MoveBit_2026') },
      { firm: 'MoveBit', date: '2026-01', scope: 'E-mode', url: NAVI_REPORT('EMode_Increment_Audit_MoveBit_2026') },
      { firm: 'Veridise', date: '2026-01', scope: 'E-mode', url: NAVI_REPORT('EMode_Increment_Audit_Veridise_2026') },
      { firm: 'OtterSec', date: '2025-12', scope: 'Pools and SUI staking', url: NAVI_REPORT('Pool_Increment_Audit_OtterSec_2025') },
      { firm: 'OtterSec', date: '2025-05', scope: 'Lending, full audit', url: NAVI_REPORT('Full_Audit_OtterSec_2025') },
      { firm: 'MoveBit', date: '2025-02', scope: 'Bonus rewards', url: NAVI_REPORT('Incentive_Increment_Audit_Movebit_2025') },
      { firm: 'Veridise', date: '2024-10', scope: 'Lending, full audit', url: NAVI_REPORT('Full_Audit_Veridise_2024') },
      { firm: 'Veridise', date: '2024-06', scope: 'Oracle', url: NAVI_REPORT('Oracle_Increment_Audit_Veridise_2024') },
      { firm: 'Salus', date: '2024-01', scope: 'Penetration test', url: NAVI_REPORT('Penetration_Test_Salus_2023') },
      { firm: 'OtterSec', date: '2024-01', scope: 'Lending, changes', url: NAVI_REPORT('Increment_Audit_OtterSec_2024') },
      { firm: 'MoveBit', date: '2023-07', scope: 'Lending, full audit', url: NAVI_REPORT('Full_Audit_Movebit_2023') },
      { firm: 'OtterSec', date: '2023-06', scope: 'Lending, full audit', url: NAVI_REPORT('Full_Audit_OtterSec_2023') },
    ],
    // The price contract on chain: Pyth first for all 42 feeds, Supra second for 18 of them.
    oracles: { names: ['Pyth', 'Supra for some coins'], url: `${SUISCAN}/object/${NAVI_ORACLE_CONFIG_ID}` },
    bugBounty: { platform: 'HackenProof', maxUsd: 300_000, url: 'https://hackenproof.com/programs/navi-protocol' },
    notes: [
      {
        text: "NAVI takes every coin's price from Pyth and checks it against Supra for some, among them SUI, USDC and USDT. Others, among them USDSUI, eEARN, XAUM, xBTC and WAL, rest on Pyth alone.",
        url: `${SUISCAN}/object/${NAVI_ORACLE_CONFIG_ID}`,
      },
      {
        text: 'Signed up to the SEAL Safe Harbor agreement for white-hat rescues of funds under attack; it covers the lending core and the price oracle.',
        url: 'https://naviprotocol.gitbook.io/navi-protocol-docs/security/seal-safe-harbor',
      },
      {
        // Read from the chain: the one storage admin key and the owner keys act on Prime storages too.
        text: "NAVI Prime's isolated markets are run with the same admin keys as the main market: the same storage admin and owner keys change both, as in this pause of Prime and main markets together.",
        url: `${SUISCAN}/tx/7T3UjdEDghLntARj8VVBhQAW2iafLLRLVPdsKAZxAz34`,
      },
    ],
    incidents: [VOLO_INCIDENT],
    sourceCode: { public: true, url: 'https://github.com/naviprotocol/navi-smart-contracts' },
  },
  suilend: {
    audits: [
      { firm: 'Certora', date: '2026-02', scope: 'Formal verification', url: 'https://drive.google.com/file/d/13KGaBLKB88C03U45uTSprzlKbfoN3kMd/view' },
      { firm: 'OtterSec', date: '2024-03', scope: 'Lending', url: 'https://drive.google.com/file/d/1I8g5AT5oDu77gULyops3-YTi5RMB2E2j/view' },
      { firm: 'Zellic', date: '2024-03', scope: 'Lending', url: 'https://drive.google.com/file/d/1eKdeVL2kkmE6S8LJXAZtqQYcr8N25gTI' },
    ],
    notes: [
      { text: 'Bad debt in the main pool has been covered from the insurance fund in the past.', url: 'https://docs.suilend.fi/security/risks' },
      { text: "Each side market stands apart from the main one. Suilend's docs name an insurance fund only for the main pool: if a side market's loans go bad, its own depositors can share the loss.", url: 'https://docs.suilend.fi/security/risks' },
      { text: "No bug bounty found: Suilend's docs do not mention one.", url: 'https://docs.suilend.fi/security/suilend-audit' },
    ],
    incidents: [
      {
        // The day it was announced.
        atMs: Date.UTC(2025, 8, 9),
        product: 'Suilend',
        inLending: true,
        lossUsd: 379_000,
        // No refund was found.
        returnedUsd: null,
        what: 'Bad debt',
        description: "A spike in IKA's price left about $379K of bad debt. IKA depositors took the loss: their balances were cut by about 6%. Suilend said other coins were not affected. We found no report of a refund.",
        url: 'https://www.chaincatcher.com/en/article/2204336',
      },
    ],
    sourceCode: { public: true, url: 'https://github.com/suilend/suilend' },
  },
  scallop: {
    // The app's audit page lists the reports on the lending core, without dates.
    audits: [
      { firm: 'Zellic', date: null, scope: 'Lending core', url: SCALLOP_AUDITS },
      { firm: 'OtterSec', date: null, scope: 'Lending core, 2 reports', url: SCALLOP_AUDITS },
      { firm: 'MoveBit', date: null, scope: 'Lending core, 2 reports', url: SCALLOP_AUDITS },
      { firm: 'Asymptotic', date: null, scope: 'Lending core', url: SCALLOP_AUDITS },
    ],
    bugBounty: { platform: 'HackenProof', maxUsd: 300_000, url: 'https://hackenproof.com/programs/scallop-protocol-smart-contract' },
    // DefiLlama also lists Supra and Switchboard. The price contract (xOracle) on chain has one rule
    // at most per coin, Pyth's for every coin with one but SCA, and no second rule for any; Scallop's docs say the same.
    oracles: { names: ['Pyth'], url: `${SUISCAN}/object/${SCALLOP_X_ORACLE_ID}` },
    notes: [
      { text: 'MoveBit also reviewed its sCoin wrapper, the SCA token, veSCA and the borrow bonus programs.', url: SCALLOP_AUDITS },
      {
        text: "Its price contract takes each coin's price from Pyth alone, with no second source to check it. The one exception is its own token, SCA, whose price is posted by addresses Scallop authorises.",
        url: `${SUISCAN}/object/${SCALLOP_X_ORACLE_ID}`,
      },
      { text: "The team's treasury and vesting wallets are multisig.", url: 'https://docs.scallop.io/token/team-control-sca-address' },
      {
        text: 'After the attack of 26 April 2026 on an old rewards contract, Scallop said it would cover the loss in full from its treasury and that its lending pools were not affected. We could not confirm that it was paid.',
        url: 'https://www.coinlive.com/news/sui-based-scallop-protocol-hit-by-flash-loan-exploit-as-attacker',
      },
    ],
    sourceCode: { public: true, url: 'https://github.com/scallop-io/sui-lending-protocol' },
  },
  current: {
    // The app's audit page lists these reports, mostly without dates; the contest's are Sherlock's.
    audits: [
      { firm: 'Sherlock', date: '2026-03', scope: 'Public contest, whole lending protocol', url: CURRENT_SHERLOCK },
      { firm: 'Asymptotic', date: null, scope: 'Lending', url: CURRENT_AUDITS },
      { firm: 'Asymptotic', date: null, scope: 'Formal verification', url: CURRENT_AUDITS },
      { firm: 'Asymptotic', date: null, scope: 'Leverage and governance', url: CURRENT_AUDITS },
      { firm: UNNAMED_FIRM, date: '2025-09', scope: 'Lending (as Pebble)', url: CURRENT_AUDITS },
      { firm: 'MoveBit', date: null, scope: 'Governance', url: CURRENT_AUDITS },
      { firm: 'MoveBit', date: null, scope: 'FLP (as Pebble)', url: CURRENT_AUDITS },
      { firm: 'ScaleBit', date: null, scope: 'Penetration test (as Pebble)', url: CURRENT_AUDITS },
    ],
    bugBounty: { platform: 'HackenProof', maxUsd: 15_000, url: 'https://hackenproof.com/programs/current-smart-contracts' },
    // DefiLlama lists Pyth alone. The price contract on chain (30 coins): Pyth prices all but sUSN, which
    // Stork prices, and Stork is the check for 12; the rest are checked against the contract's `AdminRef` prices.
    // Its lending code asks for the check when it values a loan or a withdrawal, not in a liquidation.
    oracles: { names: ['Pyth', 'Stork for some coins'], url: CURRENT_X_ORACLE },
    notes: [
      {
        text: "Current prices its coins by Pyth, and sUSN by Stork. Before a loan or a withdrawal it checks some of them, among them SUI, wBTC, xBTC and hBTC, against Stork, and others, among them USDC, USDSUI and eEARN, only against a reference price it keeps itself. Liquidations use the price without this check.",
        url: CURRENT_X_ORACLE,
      },
      { text: "Current's terms exclude people in the US, the UK, China, North Korea and places under US sanctions.", url: 'https://current-finance.gitbook.io/current/legal/eligibility-requirements' },
      {
        text: 'Its USDC Vault is not a lending market: Current itself draws the deposits and places them where it chooses, no collateral with a market price backs them, and depositors bear any loss. This rating does not cover it.',
        url: 'https://current-finance.gitbook.io/current/product/earn/usdc-vault/how-it-works',
      },
      {
        text: 'Current caps how much of each coin can leave a day, by loans and by withdrawals. A withdrawal that would go over the cap has to wait.',
        url: 'https://current-finance.gitbook.io/current/protocol-mechanism/daily-caps',
      },
      { text: 'Sherlock contest: 10 findings, 2 high and most medium fixed, 2 medium acknowledged without a fix.', url: CURRENT_SHERLOCK },
      { text: 'Only bots the team authorises may liquidate loans.', url: CURRENT_SHERLOCK },
      { text: "Every admin change is first proposed through Current's governance contract and can be carried out no sooner than 24 hours later. Five watcher addresses may pause a coin or the market at once; only the super admin can lift that.", url: 'https://suiscan.xyz/mainnet/object/0xd2d3e35ff8f53c93f2481873633cb4c7cfe7ccb2534942a48a94baf691fdc968' },
      { text: 'The full contract source is not public; only its interface is.', url: 'https://github.com/current-finance/contract-interface' },
    ],
    timelock: { settings: true, upgrades: false, url: 'https://suiscan.xyz/mainnet/object/0xd2d3e35ff8f53c93f2481873633cb4c7cfe7ccb2534942a48a94baf691fdc968' },
    sourceCode: { public: false, url: 'https://github.com/current-finance/contract-interface' },
  },
  'deepbook-margin': {
    // No audit of the margin package was found in its repository, docs or blog.
    audits: [],
    bugBounty: { platform: 'HackenProof (Sui bug bounty)', maxUsd: 100_000, url: 'https://hackenproof.com/programs/sui-protocol' },
    notes: [
      { text: "The Sui bug bounty covers DeepBook Margin, with DeepBook v3's rewards.", url: DEEPBOOK_SECURITY },
      { text: "Lends to margin traders on DeepBook's order books. Borrowed coins stay in the trader's margin account and can be taken out only while it holds twice its debt.", url: DEEPBOOK_MARGIN_DOCS },
      { text: 'Suppliers get the interest less a 20% spread; half the spread goes to whoever owns the referral a deposit was made under.', url: DEEPBOOK_MARGIN_DOCS },
      { text: "On 9 May 2026 the team's key liquidated positions and put capital into a pool; news reports put the bad debt at about $240k, covered by DeepBook's insurance fund. No official post-mortem was found.", url: 'https://suiscan.xyz/mainnet/tx/26UxUgoMPRpTRJ5eVAGUuCPC9zESt3oQQZvKfVzJpnLr' },
      { text: 'DefiLlama does not list DeepBook Margin on its own; its size here is our own daily reading of its pools on chain.', url: null },
      { text: 'Settings change at once, with no timelock; the package can be upgraded by the DeepBook multisig.', url: DEEPBOOK_SECURITY },
    ],
    incidents: [
      {
        atMs: Date.UTC(2026, 4, 9),
        product: 'DeepBook Margin',
        inLending: true,
        lossUsd: 240_000,
        // Covered by DeepBook's insurance fund: suppliers lost nothing.
        returnedUsd: 240_000,
        what: 'Bad debt',
        description: "The team's key liquidated positions and put capital into a pool; news reports put the bad debt at about $240k, covered by DeepBook's insurance fund. No official post-mortem was found.",
        url: 'https://suiscan.xyz/mainnet/tx/26UxUgoMPRpTRJ5eVAGUuCPC9zESt3oQQZvKfVzJpnLr',
      },
    ],
    sourceCode: { public: true, url: 'https://github.com/MystenLabs/deepbookv3/tree/main/packages/deepbook_margin' },
  },
  fluid: {
    // Audits of the Sui (Move) code only; Fluid's audits of its EVM contracts do not cover it.
    audits: [
      { firm: 'OtterSec', date: '2026-08', scope: 'Sui liquidity layer', url: FLUID_PDF('OtterSec_Fluid_Sui_Liquidity_Layer_Audit') },
      { firm: 'OtterSec', date: '2026-10', scope: 'Sui vaults', url: FLUID_PDF('OtterSec_Fluid_Sui_Vaults_Audit') },
      { firm: 'OtterSec', date: null, scope: 'Sui lending and rewards, oracle, timelock', url: FLUID_AUDITS },
      { firm: 'Certora', date: '2026-10', scope: 'Sui oracles', url: FLUID_AUDITS },
      { firm: 'Certora', date: '2026-10', scope: 'Sui timelock', url: FLUID_AUDITS },
      { firm: 'Certora', date: null, scope: 'Sui liquidity layer, vaults, lending and rewards, formal verification', url: FLUID_AUDITS },
    ],
    bugBounty: { platform: 'Immunefi', maxUsd: 500_000, url: 'https://immunefi.com/bug-bounty/instadapp/' },
    // DefiLlama lists Chainlink, Fluid's oracle on EVM chains. No Sui document names the oracle,
    // so the source is the hBTC vault's oracle object on chain: main RedStone, guard Pyth.
    oracles: { names: ['RedStone', 'Pyth'], url: `${SUISCAN}/object/0x6f745622c8cdddf8bf285bd57c394dab718f224adbe51d068e3b702939653784` },
    notes: [
      { text: 'Live on Sui since November 2026: USDC lending and one vault, hBTC collateral against USDC debt. Fluid also runs on Ethereum and other chains; the figures here are its Sui part.', url: 'https://fluid.io/blog/protocol-fluid-launches-hbtc-lending-markets-on-sui' },
      {
        text: "On Sui its vault's oracle takes the price from RedStone and checks it against Pyth. DefiLlama names Chainlink, which Fluid uses on other chains.",
        url: `${SUISCAN}/object/0x6f745622c8cdddf8bf285bd57c394dab718f224adbe51d068e3b702939653784`,
      },
      { text: "Bonus rewards for USDC lenders are paid off the chain through Merkl; the rates shown count them for the days a campaign has paid.", url: 'https://app.merkl.xyz' },
      { text: 'Every admin change waits in a timelock before it applies: 6 hours for rates and limits, 12 hours for the rest. A guardian may pause and veto.', url: FLUID_AUDITS },
      { text: 'The code was first published from a single key; on 18 November 2026 its upgrade rights were moved into the timelock, so an upgrade now waits there too.', url: null },
      { text: 'The Sui source is not public.', url: FLUID_AUDITS },
    ],
    incidents: [
      {
        atMs: Date.UTC(2026, 2, 22),
        product: 'Fluid on other chains',
        inLending: false,
        lossUsd: 21_000_000,
        returnedUsd: null,
        what: 'Bad debt',
        description: 'The exploit of Resolv left Fluid with about $21M of bad debt on other chains, before Fluid came to Sui. Fluid said that Resolv, its own treasury and its team would cover it and that user deposits were not affected; Resolv covered some liquidity providers only in part.',
        url: 'https://gov.fluid.io/t/1774',
      },
    ],
    timelock: { settings: true, upgrades: true, url: FLUID_AUDITS },
    sourceCode: { public: false, url: FLUID_AUDITS },
  },
  ember: {
    // The repository's audit folder (the firm of each stands in the report itself, not in its file name)
    // and Asymptotic's page on Ember.
    audits: [
      { firm: 'Asymptotic', date: '2026-10', scope: 'Atomic liquidity vault, changes', url: EMBER_ASYMPTOTIC('upgrade-audit-alv-updates-september.html') },
      { firm: 'OtterSec', date: '2026-10', scope: 'Sui atomic liquidity vault', url: EMBER_REPORT('2026-10 - Sui Atomic Liquidity Vault Audit') },
      { firm: 'Asymptotic', date: '2026-09', scope: 'Vaults, changes', url: EMBER_ASYMPTOTIC('upgrade-audit-v8-v9.html') },
      { firm: 'Asymptotic', date: '2026-06', scope: 'Vaults, changes', url: EMBER_ASYMPTOTIC('upgrade-audit-v7-v8.html') },
      { firm: 'Asymptotic', date: '2025-12', scope: 'Vaults', url: EMBER_REPORT('2025-12 - ember-audit-report') },
      { firm: 'OtterSec', date: '2025-09', scope: 'Vaults', url: EMBER_REPORT('2025-09 -ember_protocol_audit') },
      { firm: 'Asymptotic', date: null, scope: 'Vaults, formal verification', url: EMBER_ASYMPTOTIC('fv-report.html') },
    ],
    bugBounty: { platform: 'HackenProof', maxUsd: 15_000, url: 'https://hackenproof.com/programs/ember-vaults-smart-contracts' },
    notes: [
      { text: 'Ember does not offer its vaults to US persons and restricts them in the UK, China and North Korea.', url: 'https://learn.ember.so/ember-protocol/legal/eligibility-requirements' },
      { text: "Every Ember vault on Sui names the same admin and the same operator. The contract has no timelock: the admin's changes (pauses, blocked addresses, limits, fees) apply at once.", url: EMBER_CODE },
      { text: 'Most of the money sits with the operator\'s strategies outside the contract. The share price is what the operator posts, within a set change per update; the contract does not check it against the holdings.', url: EMBER_CODE },
      { text: 'Ember also runs on Ethereum and other chains; the figures here are its Sui part.', url: null },
    ],
    // Readable, under a proprietary licence (published for audit and verification).
    sourceCode: { public: true, url: 'https://github.com/ember-protocol/Ember-Vaults' },
  },
  haedal: {
    audits: [
      { firm: 'MoveBit', date: '2026-10', scope: 'Lending vault', url: HAEDAL_REPORT('20261023-Haedal-Lending-Vault-Final-Audit-Report-MoveBit') },
      { firm: 'MoveBit', date: '2026-09', scope: 'Lending vault', url: HAEDAL_REPORT('20260923-Haedal-Lending-Vault-Final-Audit-Report-MoveBit') },
    ],
    notes: [
      { text: "Haedal's HackenProof bug bounty (up to $200,000) covers its haSUI and haWAL contracts; the lending vault is not in its scope.", url: 'https://hackenproof.com/programs/haedal-smart-contracts' },
      { text: "Haedal's other products (haSUI, haWAL, HaeVault) were audited by MoveBit, CertiK and OtterSec.", url: HAEDAL_AUDITS },
      {
        text: 'Each pool names its own admins, who change its settings, and keepers, who sync its balances and move money between apps. One more key holds the global admin right, and a few addresses may pause every pool at once. Changes apply at once; the contract has no timelock. An admin may recall money from a lending app into the pool\'s reserve.',
        url: `${SUISCAN}/object/0x3777fbddf314316bb4b3618538255b09eff5460de094f5084f21edbeacbec9a8`,
      },
      {
        text: 'The recalls of 10 and 18 December 2026 could come back at most 0.5% short, one of them 1%. Where the vaults booked anything as lost, it was a rounding remainder, far below a cent.',
        url: `${SUISCAN}/tx/BC2Sy1esbr7jEhDHMSAJ5fLZFZ7tYYqG6KLUFyrromWu`,
      },
      { text: 'The vault\'s source code is not public; only the audit reports are.', url: HAEDAL_AUDITS },
      { text: "This profile is Haedal's lending vault; its liquid staking (haSUI) is another product of the team.", url: 'https://haedal.xyz/lending' },
    ],
    incidents: [
      {
        // The day SlowMist and most news give; the attack may have been late on the 8th.
        atMs: Date.UTC(2026, 5, 9),
        product: 'HaeVault',
        inLending: false,
        lossUsd: 915_000,
        returnedUsd: null,
        what: 'Contract flaw after an upgrade',
        description: 'HaeVault, another product of the team, was exploited for about $915K through an old deposit function that an upgrade had left open. Haedal said it would cover users in full, and on 18 June that the new vaults were refilled to what they held before. We could not confirm each repayment.',
        url: 'https://www.coinlive.com/news-flash/1114702',
      },
    ],
    sourceCode: { public: false, url: HAEDAL_AUDITS },
  },
  'navi-vaults': {
    // No audit of the vault package found: NAVI's 13 published reports are on its lending core, oracle and staking.
    audits: [],
    notes: [
      { text: "No audit of the vault contracts was found: NAVI's 13 published reports cover its lending core, price oracle and SUI staking.", url: NAVI_AUDITS },
      { text: "NAVI's HackenProof bug bounty (up to $300,000) covers its lending core and oracle; the vaults are not named in its scope.", url: 'https://hackenproof.com/programs/navi-protocol' },
      {
        text: 'The admin key adds markets, sets fees and the fee-free exit market, and pauses, all at once. Curators set the vault cap and rewards at once; their changes to markets and fees wait in a timelock. Allocators move money between markets; an emergency key may book a loss on a market.',
        url: `${SUISCAN}/object/0x51cecaacaed0bd436f04ebbd8ba0ca1627c9c4d0e54ad28eff095ca78591518c`,
      },
      { text: "The vaults lend into NAVI's own markets, mostly NAVI Prime; DefiLlama counts this money in NAVI's size too.", url: 'https://defillama.com/protocol/navi-curator' },
    ],
    incidents: [VOLO_INCIDENT],
  },
  bucket: {
    // Bucket's audit page lists these three reports on V2, without their scope.
    audits: [
      { firm: 'MoveBit', date: '2025-09', scope: 'Bucket V2', url: BUCKET_REPORT('Movebit_Bucket_V2_Report_Final_Report') },
      { firm: 'Hashlock', date: '2025-08', scope: 'Bucket V2', url: BUCKET_REPORT('Hashlock_Bucket_V2_Report_Final_Report') },
      { firm: 'Quantstamp', date: '2025-08', scope: 'Bucket V2', url: BUCKET_REPORT('Quantstamp_Bucket_V2_Final_Report') },
    ],
    bugBounty: { platform: 'HackenProof', maxUsd: 15_000, url: 'https://hackenproof.com/programs/bucket-protocol-smart-contracts' },
    notes: [
      { text: "Bucket's docs give its bug bounty as up to $500,000; the HackenProof program page lists $15,000 for a critical finding.", url: 'https://docs.bucketprotocol.io/developer-and-security/bug-bounty' },
      { text: 'One admin key runs all of Bucket V2: the savings rate, USDB mint limits, fees, price sources and who may liquidate. Its changes apply at once; no timelock was found.', url: `${SUISCAN}/object/0x14bdc35f9759cdba6d6a76b5cb4f56341f7421e2bc814317a53463c003020e30` },
      { text: 'The savings pool (sUSDB) pays a rate the admin sets; on chain it is not tied to what borrowers pay.', url: `${SUISCAN}/object/0x872d08a70db3db498aa7853276acea8091fdd9871b2d86bc8dcb8524526df622` },
      { text: 'Savings are paid back in USDB. Changing USDB to USDC at Bucket costs 0.30%; changing USDC to USDB is free.', url: 'https://docs.bucketprotocol.io/mechanism/usdb-peg' },
      { text: 'This profile is Bucket V2 as a whole: USDB loans against collateral, its PSM and the savings pool. The vaults page shows the savings pool only.', url: null },
    ],
    // Its public repository holds the V2 interface only: the functions' bodies are `abort 0`.
    sourceCode: { public: false, url: 'https://github.com/Bucket-Protocol/bucket-interface' },
  },
  volo: {
    // The vaults' reports only; Volo's staking (vSUI) has its own. Read 2026-12-24.
    audits: [
      { firm: 'Veridise', date: '2026-03', scope: 'Vaults, version 1.3 and several NAVI markets', url: VOLO_REPORT('Vault_V1.3_Audit_Veridise_2026.pdf') },
      { firm: 'Veridise', date: '2025-07', scope: 'Vaults', url: VOLO_REPORT('Vault_Full_Audit_Veridise_2025.pdf') },
      { firm: 'Certora', date: '2025', scope: 'Vaults', url: VOLO_REPORT('Vault_Full_Audit_Certora_2025.pdf') },
    ],
    notes: [
      {
        text: 'Volo belongs to NAVI, whose app offers these vaults next to its own. They run on another contract than NAVI\'s vaults, with other keys, so they have a profile of their own.',
        url: VOLO_CODE,
      },
      {
        text: "The two vaults on this site work differently. SUI/vSUI Multiply keeps its money in NAVI's main market, and its share price is worked out on chain. Volo SUI Prime sends its SUI to a curator's own address: once a week the curator states what it is worth and a Volo operator approves the figure, which the contract does not check.",
        url: `${SUISCAN}/object/0x9e5f6de2bbef99ab554c064765e762483a6babab1eac6b8ef328c521c01a266c`,
      },
      { text: 'Deposits and withdrawals are requests that a Volo operator settles, with no deadline on chain. In November and December 2026 that was once a day for Multiply and once a week for SUI Prime.', url: null },
      { text: "The admin's changes (pauses, fees, operators, price sources) apply at once; the contract has no timelock.", url: VOLO_CODE },
      { text: 'Volo lists a December 2025 audit of the part that lets outside curators run a vault, without the firm or a public report. The price source was changed in September 2026, after the newest report.', url: 'https://volosui.gitbook.io/volo/volo-vaults/audit' },
      { text: "Volo names a HackenProof bug bounty that covers its contracts. We could not read its rewards, so it is not counted here.", url: 'https://github.com/Sui-Volo/volo-smart-contracts/blob/main/SECURITY.md' },
      { text: "The size here is what the two vaults on this site hold, by our own read of the chain. DefiLlama's listing counts Volo's SUI staking together with its vaults and gives another figure.", url: 'https://defillama.com/protocol/volo-vault' },
    ],
    incidents: [{ ...VOLO_INCIDENT, inLending: true }],
    sourceCode: { public: true, url: VOLO_CODE },
  },
};

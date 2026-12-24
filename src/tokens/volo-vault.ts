import { bcs } from '@mysten/sui/bcs';
import { deriveDynamicFieldID } from '@mysten/sui/utils';
import { canonicalCoinType } from '../chain/coin-type.ts';
import { describeError } from '../chain/errors.ts';
import type { ChainEvent, EventIndex } from '../chain/history.ts';
import { asArray, asBigInt, asBytes, asObject, asSafeInt, asString } from '../chain/json.ts';
import { keptForAnHour } from '../chain/kept.ts';
import type { VaultSnapshot } from '../model.ts';
import { RAY } from '../protocols/navi/constants.ts';
import { type RateState, type TrackedToken, voloRate, VOLO_STATE_IDS } from './rates.ts';

/** Volo's vault package (original id): one shared `vault::Vault<T>` per vault, T deposited. */
export const VOLO_VAULT_PACKAGE = '0xcd86f77503a755c48fe6c87e1b8e9a137ec0c1bf37aac8878b6083262b27fefa';
/** The package that first defined `curator_position`: money a vault hands to an outside manager. */
export const VOLO_CURATOR_PACKAGE = '0x1c57ee5ac5daa5943a350588d33b339a9d64472451b2248498a2fb7cae92feb0';

const SUI = canonicalCoinType('0x2::sui::SUI');
/** vSUI as Move's `type_name` writes it: how a vault names what it holds. */
const VSUI_NAME = '549e8b69270defbfafd4f94e17ec44cdbdd99820b33bda2278dea3b9a32d3f55::cert::CERT';
const SUI_NAME = `${'2'.padStart(64, '0')}::sui::SUI`;

/** The vaults are used once a day and once a week, and an unwinding costs a step; a month evens them out. */
const WINDOW_EPOCHS = 30;
/** Fees are parts of 10,000. */
const FEE_SCALE = 10_000;
/** `status` of a vault its admin switched off (`VAULT_DISABLED_STATUS`); 1 is a vault in the middle of an operation. */
const DISABLED = 2;

// ---------- SUI/vSUI Multiply ----------

/** The vault that deposits vSUI in NAVI's main market and borrows SUI against it, several times over. */
export const VOLO_MULTIPLY_ID = '0x4b7349d64e06d296c894fba6aad84988a299981675eeb25bc2ac29878d878caa';
/** The NAVI account its one `AccountCap` owns, and the bag that holds its spare coins. */
const MULTIPLY_ACCOUNT = '0xa163b7f6bd4e93b14665ddacd95c754913bea7c600efb470536c4bb449124d5d';
const MULTIPLY_COINS = '0xc5ba05a920dca779a2af52159059153c1b46ec242290a2a0f1f13de479064c01';
/** What the vault may hold for the formula to count all of it. */
const MULTIPLY_ASSETS: ReadonlySet<string> = new Set([SUI_NAME, '66c91a8560cd64d73d93dd1ec7b61f3f21ad2f66553dd3d7038ca69255479bb7::account::AccountCap0', VSUI_NAME]);

/** NAVI's tables of the main market: reserves by number, each account's coins, and its scaled balances. */
const NAVI_RESERVES = '0xe6d4c6610b86ce7735ea754596d71d72d10c7980b5052fc3c8cdf8d09fea9b4b';
const NAVI_ACCOUNTS = '0xabc6c3fbc89b96e3351fdbeb5730bcc5398648367260c6a4e201779e34694e04';
const NAVI_SUI = 0;
const NAVI_VSUI = 5;
const NAVI_VSUI_DEPOSITS = '0xe6457d247b6661b1cac123351998f88f3e724ff6e9ea542127b5dcb3176b3841';
const NAVI_SUI_LOANS = '0xe7ff0daa9d090727210abe6a8b6c0c5cd483f3692a10610386e4dc9c57871ba7';

/** The list of NAVI markets the vault may use, a dynamic field of the vault since 28 August 2026: a day before it has no price. */
const MULTIPLY_NAVI_MARKETS = deriveDynamicFieldID(
  VOLO_MULTIPLY_ID,
  '0x7518aa0d909c44c66db3f7e3881d812e7339aa16efe0de37205873e444fa83cf::navi_adaptor::NaviMarketRegistryKey',
  bcs.bool().serialize(false).toBytes(),
);

/** Refuses a vault that holds something outside `counted`: a price without that part would be wrong, not incomplete. */
function onlyHolds(vault: Record<string, unknown>, counted: ReadonlySet<string>, path: string): void {
  for (const [i, entry] of asArray(vault.asset_types, `${path}.asset_types`).entries()) {
    const name = asString(entry, `${path}.asset_types[${i}]`);
    if (!counted.has(name)) throw new Error(`the vault holds ${name}, which is not counted`);
  }
}

const reserveId = (asset: number) => deriveDynamicFieldID(NAVI_RESERVES, 'u8', bcs.u8().serialize(asset).toBytes());
const accountField = (table: string) => deriveDynamicFieldID(table, 'address', bcs.Address.serialize(MULTIPLY_ACCOUNT).toBytes());

/** The states behind the Multiply share price, in the order `voloMultiply` takes them. */
export const VOLO_MULTIPLY_STATES: string[] = [
  VOLO_MULTIPLY_ID,
  deriveDynamicFieldID(MULTIPLY_COINS, '0x1::ascii::String', bcs.string().serialize(VSUI_NAME).toBytes()),
  accountField(NAVI_ACCOUNTS),
  accountField(NAVI_VSUI_DEPOSITS),
  accountField(NAVI_SUI_LOANS),
  reserveId(NAVI_VSUI),
  reserveId(NAVI_SUI),
  ...VOLO_STATE_IDS,
  MULTIPLY_NAVI_MARKETS,
];

/** What the Multiply vault holds, in units of SUI (9 decimals). */
interface MultiplyHoldings {
  /** vSUI deposited in NAVI, at Volo's own exchange rate, less the SUI borrowed there. */
  navi: bigint;
  /** vSUI and SUI in the vault itself. */
  spare: bigint;
  shares: bigint;
  /** When NAVI last added interest to the older of the two balances. */
  updatedAtMs: number;
}

/**
 * What the Multiply vault holds: `calculate_navi_position_value` of Volo's `navi_adaptor`, but in SUI
 * rather than in dollars, with vSUI at the rate Volo redeems it (the vault takes Pyth's feed of the
 * same rate). It counts vSUI deposits and SUI loans only, so a vault or an account that holds
 * anything else is refused, not shown without it.
 */
export function voloMultiply(states: unknown[]): MultiplyHoldings {
  const [vaultJson, coinJson, accountJson, depositJson, loanJson, vsuiJson, suiJson, poolJson, metadataJson, marketsJson] = states;
  const vault = asObject(vaultJson, 'volo multiply');
  onlyHolds(vault, MULTIPLY_ASSETS, 'volo multiply');
  // The account below is the main market's: money in another market of NAVI would not be seen in it.
  const markets = asObject(asObject(asObject(marketsJson, 'volo multiply markets').value, 'volo multiply markets.value').markets, 'volo multiply markets.value.markets');
  const marketCount = asSafeInt(markets.size, 'volo multiply markets.value.markets.size');
  if (marketCount !== 1) throw new Error(`the vault may use ${marketCount} NAVI markets, only the main one is counted`);
  const account = asObject(asObject(accountJson, 'volo multiply account').value, 'volo multiply account.value');
  for (const [field, counted] of [['collaterals', NAVI_VSUI], ['loans', NAVI_SUI]] as const) {
    const other = asBytes(account[field], `volo multiply account.${field}`).find((asset) => asset !== counted);
    if (other !== undefined) throw new Error(`the vault's NAVI account has asset ${other} in its ${field}, which is not counted`);
  }
  const amount = (json: unknown, path: string) => asBigInt(asObject(json, path).value, `${path}.value`);
  const vsuiReserve = asObject(asObject(vsuiJson, 'navi vSUI reserve').value, 'navi vSUI reserve.value');
  const suiReserve = asObject(asObject(suiJson, 'navi SUI reserve').value, 'navi SUI reserve.value');
  const deposited = (amount(depositJson, 'volo multiply deposit') * asBigInt(vsuiReserve.current_supply_index, 'navi vSUI reserve.current_supply_index')) / RAY;
  const borrowed = (amount(loanJson, 'volo multiply loan') * asBigInt(suiReserve.current_borrow_index, 'navi SUI reserve.current_borrow_index')) / RAY;
  const vsui = voloRate(poolJson, metadataJson);
  if (vsui.tokens <= 0n) throw new Error(`vSUI supply ${vsui.tokens} is not a supply`);
  const inSui = (amountOfVsui: bigint) => (amountOfVsui * vsui.base) / vsui.tokens;
  return {
    navi: inSui(deposited) - borrowed,
    spare: inSui(amount(coinJson, 'volo multiply vSUI')) + asBigInt(vault.free_principal, 'volo multiply.free_principal'),
    shares: asBigInt(vault.total_shares, 'volo multiply.total_shares'),
    updatedAtMs: Math.min(
      asSafeInt(vsuiReserve.last_update_timestamp, 'navi vSUI reserve.last_update_timestamp'),
      asSafeInt(suiReserve.last_update_timestamp, 'navi SUI reserve.last_update_timestamp'),
    ),
  };
}

const multiplyToken: TrackedToken = {
  coinType: VOLO_MULTIPLY_ID,
  baseCoinType: SUI,
  stateIds: VOLO_MULTIPLY_STATES,
  formula: (states) => {
    const { navi, spare, shares } = voloMultiply(states);
    return { base: navi + spare, tokens: shares, refreshEpoch: null };
  },
  windowEpochs: WINDOW_EPOCHS,
  bounds: { rate: { min: 0.5, max: 2 }, apr: { min: -0.5, max: 1 } },
};

// ---------- Volo SUI Prime ----------

/** The vault that hands its SUI to a curator, and the curator's position in it. */
export const VOLO_PRIME_ID = '0x9e5f6de2bbef99ab554c064765e762483a6babab1eac6b8ef328c521c01a266c';
export const VOLO_PRIME_POSITION = '0x8d76ac20280531755390be26335a016690d46f59fa6dbecf7f209c9e387a06ec';
/** Its receipt of another Volo vault, from before the curator; empty since July 2026. */
const PRIME_RECEIPT = `${VOLO_VAULT_PACKAGE.slice(2)}::receipt::Receipt0`;
const PRIME_ASSETS: ReadonlySet<string> = new Set([SUI_NAME, PRIME_RECEIPT, `${VOLO_CURATOR_PACKAGE.slice(2)}::curator_position::CuratorPosition0`]);
/** The vault, and what it last valued that receipt at (an entry of its `assets_value`). */
export const VOLO_PRIME_STATES: string[] = [
  VOLO_PRIME_ID,
  deriveDynamicFieldID('0x1581631b27c61ec8d9c3cacb28c5cb54554d97d701350826e8fe08f2c9778186', '0x1::ascii::String', bcs.string().serialize(PRIME_RECEIPT).toBytes()),
];

/** The share price a weekly round set, and when. */
export interface PrimePost {
  atMs: number;
  /** SUI the position is worth with what the round added to it, over the shares after the round. */
  base: bigint;
  shares: bigint;
}

/**
 * The share price after each weekly round of a curator's vault. Once a week the curator states what
 * the position is worth in SUI (`CuratorPositionValueSubmitted`), waiting withdrawals and deposits are
 * settled at that price, and what is left over goes to the curator (`CuratorPositionLoopedIn`). The
 * vault's objects keep the stated value but not the money sent after it, so the value alone over the
 * shares would be up to 3% short until the next week; the events have both. On 16 rounds from September
 * to December 2026 this is within 0.02% of what depositors and leavers were paid.
 *
 * A value stated again within a round replaces the one before it. A round is priced once money is
 * sent; if all of it went to those leaving, the old price would stand with its date (not seen so far).
 * Money taken back from the curator (`CuratorPositionLoopedOut`) has always come with a new value that
 * no longer counts it, so that event is not needed.
 */
export function primePosts(values: readonly ChainEvent[], sent: readonly ChainEvent[], position: string): PrimePost[] {
  const events = [...values.map((event) => ({ event, isValue: true })), ...sent.map((event) => ({ event, isValue: false }))]
    .filter(({ event }) => asObject(event.json, 'volo curator event').curator_position_id === position)
    // In one transaction nothing is both valued and sent; a tie would only be two values, equal or in order.
    .sort((a, b) => a.event.atMs - b.event.atMs);
  const posts: PrimePost[] = [];
  let value = 0n;
  let added = 0n;
  for (const { event, isValue } of events) {
    const json = asObject(event.json, 'volo curator event');
    if (isValue) {
      const stated = asBigInt(json.position_value, 'volo curator value.position_value');
      // Before the first money is worked with, the position is stated as 0: that money still counts.
      if (stated === 0n && value === 0n) continue;
      value = stated;
      added = 0n;
      continue;
    }
    added += asBigInt(json.principal_amount, 'volo curator money.principal_amount');
    posts.push({ atMs: event.atMs, base: value + added, shares: asBigInt(json.total_shares, 'volo curator money.total_shares') });
  }
  return posts;
}

/**
 * The share price in force at a moment: the last round's. Money the vault holds outside the curator's
 * position is not in it, so a vault with any is refused.
 */
export function primeRate(states: unknown[], posts: readonly PrimePost[], atMs: number): RateState {
  const [vaultJson, receiptJson] = states;
  onlyHolds(asObject(vaultJson, 'volo prime'), PRIME_ASSETS, 'volo prime');
  const receipt = asBigInt(asObject(receiptJson, 'volo prime receipt').value, 'volo prime receipt.value');
  if (receipt !== 0n) throw new Error('the vault has money in another Volo vault, which is not counted');
  const post = posts.findLast((round) => round.atMs <= atMs);
  if (post === undefined) throw new Error(`no weekly round up to ${new Date(atMs).toISOString()}`);
  return { base: post.base, tokens: post.shares, refreshEpoch: null, updatedAtMs: post.atMs };
}

const primeToken = (posts: readonly PrimePost[]): TrackedToken => ({
  coinType: VOLO_PRIME_ID,
  baseCoinType: SUI,
  stateIds: VOLO_PRIME_STATES,
  formula: (states, atMs) => primeRate(states, posts, atMs),
  windowEpochs: WINDOW_EPOCHS,
  // A share was worth 2.9 SUI when the vault moved to the curator in July 2026.
  bounds: { rate: { min: 1, max: 6 }, apr: { min: -0.5, max: 1 } },
  posted: true,
});

const keptPosts = keptForAnHour<PrimePost[]>((posts) => posts.length > 0);

/**
 * Volo's two vaults of the size the site shows, by id: what each holds is read its own way, so one
 * Volo opens later is not shown until its way is known. Shares are a ledger in the vault
 * (`receipts`), so the vault's id stands for the share's coin type.
 */
export async function voloVaultTokens(index: EventIndex, nowMs: number, problems: string[]): Promise<TrackedToken[]> {
  const found = await keptPosts(nowMs, async () => {
    const [values, sent] = await Promise.all(
      ['CuratorPositionValueSubmitted', 'CuratorPositionLoopedIn'].map((name) => index.eventsOfType(`${VOLO_CURATOR_PACKAGE}::curator_position::${name}`)),
    );
    return primePosts(values!, sent!, VOLO_PRIME_POSITION);
  });
  if (found.failed) problems.push(`volo prime rounds not read${found.value === undefined ? '' : ', last finding used'}: ${describeError(found.error)}`);
  return found.value === undefined ? [multiplyToken] : [multiplyToken, primeToken(found.value)];
}

// ---------- what the site shows ----------

/** What a Volo vault holds, in whole SUI, and what waits and costs to leave it. */
export function voloVault(vaultId: string, coins: { deposit: string; share: string }, vaultJson: unknown, decimals: number, token: TrackedToken, states: unknown[], nowMs: number): VaultSnapshot {
  const vault = asObject(vaultJson, 'volo vault');
  const unit = 10 ** decimals;
  const shares = asBigInt(vault.total_shares, 'volo vault.total_shares');
  const price = token.formula(states, nowMs);
  if (price.tokens <= 0n) throw new Error(`${price.tokens} shares are not a price`);
  const assets = Number((price.base * shares) / price.tokens) / unit;
  const multiply = vaultId === VOLO_MULTIPLY_ID ? voloMultiply(states) : null;
  const requests = asObject(asObject(vault.request_buffer, 'volo vault.request_buffer').withdraw_requests, 'volo vault.request_buffer.withdraw_requests');
  return {
    provider: 'volo',
    vaultId,
    // As NAVI's app names them: the contract has no names.
    name: multiply === null ? 'Volo SUI Prime' : 'SUI/vSUI Multiply',
    depositCoinType: coins.deposit,
    shareCoinType: coins.share,
    assets,
    depositRoom: null,
    paused: asSafeInt(vault.status, 'volo vault.status') === DISABLED,
    priceUpdatedAtMs: multiply?.updatedAtMs ?? price.updatedAtMs ?? null,
    // The requests' sizes are in a table of their own, one object each: only their number is read.
    queue: { requests: asSafeInt(requests.size, 'volo vault.request_buffer.withdraw_requests.size'), coins: null },
    performanceFee: null,
    allocations:
      multiply === null
        ? [{ app: 'drawn', coins: assets, target: 0 }]
        : [
            { app: 'navi', coins: Number(multiply.navi) / unit, target: 0 },
            { app: 'idle', coins: Number(multiply.spare) / unit, target: 0 },
          ],
    exit: { freeCoins: 0, fee: Number(asBigInt(vault.withdraw_fee_rate, 'volo vault.withdraw_fee_rate')) / FEE_SCALE },
  };
}

import { canonicalCoinType } from '../chain/coin-type.ts';
import type { AdminHistory, ChainTransaction } from '../chain/admin-history.ts';
import { asArray, asObject, asString } from '../chain/json.ts';
import { DAY_MS } from '../math/time.ts';
import type { AppId } from '../model.ts';
import { CURRENT_GOVERNANCE_PACKAGE, CURRENT_MAIN_MARKET_ID } from '../protocols/current/constants.ts';
import { DEEPBOOK_MARGIN_REGISTRY_ID } from '../protocols/deepbook-margin/constants.ts';
import { FLUID_GOVERNANCE_PACKAGE, FLUID_LENDING_PACKAGE, FLUID_LIQUIDITY_PACKAGE, FLUID_VAULT_PACKAGE } from '../protocols/fluid/constants.ts';
import { NAVI_STORAGE_ID } from '../protocols/navi/constants.ts';
import { SCALLOP_MARKET_ID } from '../protocols/scallop/constants.ts';
import { SUILEND_REGISTRY_ID } from '../protocols/suilend/constants.ts';
import { BUCKET_SAVING_PACKAGE, USDB } from '../tokens/bucket-saving.ts';
import { EMBER_VAULT_PACKAGE } from '../tokens/ember.ts';
import { HAEDAL_VAULT_PACKAGE } from '../tokens/haedal-vault.ts';
import { NAVI_VAULT_PACKAGE } from '../tokens/navi-vault.ts';
import { VOLO_VAULT_PACKAGE } from '../tokens/volo-vault.ts';
import { CHANGES_DAYS, MAX_CHANGES } from './change-kinds.ts';
import { changeOfTransaction, type CoinNaming } from './changes.ts';
import type { SiteChange, SiteControl, SiteSigners } from './types.ts';

/**
 * Admin roles an app keeps as addresses inside its own objects rather than as caps (Ember's vault
 * admin and operator, Haedal's pool admins and keepers). Those objects are also touched by every
 * deposit, so only their transactions sent by a role holder count, and of those only the admin
 * functions `changes.ts` knows: the rest is routine work (price posts, syncs, rebalances).
 */
export interface RoleSource {
  /** The objects' Move type; without type arguments it matches every instance. */
  type: string;
  /** The role holders one object names. */
  roles: (json: unknown) => Array<{ address: string; role: string }>;
}

/**
 * Where to find who runs each app. Admin rights on Sui are objects ("caps"); every admin action
 * passes one, so the transactions that touched a cap are the app's admin log. Caps are found by
 * their type in the app's own package, which the type of a known root object names; no cap id
 * is kept here. Some apps keep their caps inside a shared governance object (a timelock): that
 * object then stands for the caps, and whoever sends its transactions is who runs the app.
 */
export interface ControlSource {
  /** An object of the app; its type's package is the app's original package. */
  rootObjectId?: string;
  /** The app's original package, where no root object is known. */
  package?: string;
  /** Other packages of the app, whose type arguments are not coins. */
  alsoPackages?: string[];
  /** Admin cap structs in that package, `module::Name`, or full types in a governance package. */
  caps: string[];
  /** Keep only caps of the app's own market (Suilend makes one cap per market, many run by others). */
  ownMarketOnly?: boolean;
  /**
   * The code's upgrade rights sit in the governance object: who published the current code is
   * then not who can upgrade it, so that line is left out.
   */
  upgradesInGovernance?: boolean;
  /** NAVI passes coins as asset numbers: read them from its reserves table. */
  naviAssets?: boolean;
  /** Role holders named in the app's own objects, besides the cap holders. */
  roles?: RoleSource[];
}

/** Holders of a Haedal access list (`vault_acl::Acl`: address to role number), named by `names`. */
export function aclRoles(aclJson: unknown, path: string, names: Record<string, string>): Array<{ address: string; role: string }> {
  return asArray(asObject(asObject(aclJson, path).roles, `${path}.roles`).contents, `${path}.roles.contents`).map((entry, i) => {
    const item = asObject(entry, `${path}.roles.contents[${i}]`);
    const number = String(item.value);
    const role = names[number];
    // A role number not read from the code must not pass as a known one.
    if (role === undefined) throw new Error(`${path}: unknown role ${number}`);
    return { address: asString(item.key, `${path}.roles.contents[${i}].key`), role };
  });
}

/** Ember's vault admin and operator (the same two addresses in every vault on 2026-12-10). */
export function emberRoles(vaultJson: unknown): Array<{ address: string; role: string }> {
  const vault = asObject(vaultJson, 'ember vault');
  return [
    { address: asString(vault.admin, 'ember vault.admin'), role: 'Vault admin' },
    { address: asString(vault.operator, 'ember vault.operator'), role: 'Vault operator' },
  ];
}

export const CONTROL_SOURCES: Readonly<Record<string, ControlSource>> = {
  navi: { rootObjectId: NAVI_STORAGE_ID, caps: ['storage::StorageAdminCap', 'storage::OwnerCap', 'pool::PoolAdminCap'], naviAssets: true },
  suilend: { rootObjectId: SUILEND_REGISTRY_ID, caps: ['lending_market::LendingMarketOwnerCap'], ownMarketOnly: true },
  scallop: { rootObjectId: SCALLOP_MARKET_ID, caps: ['app::AdminCap'] },
  current: { rootObjectId: CURRENT_MAIN_MARKET_ID, caps: [`${CURRENT_GOVERNANCE_PACKAGE}::governance::DragonBallCollector`] },
  fluid: {
    package: FLUID_LIQUIDITY_PACKAGE,
    alsoPackages: [FLUID_VAULT_PACKAGE, FLUID_LENDING_PACKAGE],
    caps: ['auth::Auth', 'cap_store::CapStore', 'timelock::Timelock'].map((cap) => `${FLUID_GOVERNANCE_PACKAGE}::${cap}`),
    upgradesInGovernance: true,
  },
  'deepbook-margin': {
    rootObjectId: DEEPBOOK_MARGIN_REGISTRY_ID,
    caps: ['margin_registry::MarginAdminCap', 'margin_registry::MaintainerCap', 'margin_registry::MarginPauseCap'],
  },
  // Vault providers. Ember: the protocol's AdminCap, and each vault's admin and operator.
  ember: {
    package: EMBER_VAULT_PACKAGE,
    caps: ['admin::AdminCap'],
    roles: [{ type: `${EMBER_VAULT_PACKAGE}::vault::Vault`, roles: emberRoles }],
  },
  // Haedal: the global admin cap; each pool's admins (role 1) and keepers (role 2), and the
  // global object's emergency pausers (numbers from `vault_pool::role_pool_admin` and `role_keeper`).
  haedal: {
    package: HAEDAL_VAULT_PACKAGE,
    caps: ['vault_admin::VaultGlobalAdminCap'],
    roles: [
      {
        type: `${HAEDAL_VAULT_PACKAGE}::vault_pool::VaultPool`,
        roles: (json) => aclRoles(asObject(json, 'haedal pool').acl, 'haedal pool.acl', { 1: 'Pool admin', 2: 'Pool keeper' }),
      },
      {
        type: `${HAEDAL_VAULT_PACKAGE}::vault_admin::VaultGlobal`,
        roles: (json) => aclRoles(asObject(json, 'haedal global').emergency_acl, 'haedal global.emergency_acl', { 1: 'Emergency pauser' }),
      },
    ],
  },
  // NAVI vaults: every cap of the vault package (the pause cap has no holder on 2026-12-10).
  'navi-vaults': {
    package: NAVI_VAULT_PACKAGE,
    caps: ['AdminCap', 'CuratorCap', 'AllocatorCap', 'EmergencyCap', 'PerformanceFeeCap', 'ManagementFeeCap', 'PauseCap'].map((cap) => `navi_vault::${cap}`),
  },
  // Bucket: one AdminCap of the USDB package runs all of V2; the code shown is the savings pool's.
  bucket: {
    package: BUCKET_SAVING_PACKAGE,
    caps: [`${USDB.split('::')[0]}::admin::AdminCap`],
  },
  // Volo: one AdminCap over every vault. The operators' caps run the daily and weekly rounds, which change no settings.
  volo: { package: VOLO_VAULT_PACKAGE, caps: ['vault::AdminCap'] },
} satisfies Record<AppId, ControlSource>;

/** Admin transactions read per cap on each run: enough to cover the days between runs. */
const TRANSACTIONS_PER_CAP = 40;
/**
 * Transactions read per role holder, newest first, back to the shown window. An admin key sends a
 * few a week and is read whole; a vault operator sends ~100 a day, so a run covers its last few
 * days and the file keeps what earlier daily runs found.
 */
const TRANSACTIONS_PER_ROLE_HOLDER = 300;

/** Who controls one app and what its admins did lately. */
export async function readControl(
  history: AdminHistory,
  source: ControlSource,
  nowMs: number,
): Promise<{ control: SiteControl; changes: SiteChange[] }> {
  const root = source.rootObjectId === undefined ? null : await history.typeOf(source.rootObjectId);
  const pkg = source.package ?? canonicalCoinType(root?.type ?? '').split('::')[0]!;
  if (!pkg.startsWith('0x')) throw new Error('control source names neither a root object nor a package');

  const types = source.caps.map((cap) => (cap.startsWith('0x') ? cap : `${pkg}::${cap}`));
  const caps = (await Promise.all(types.map((type) => history.holdersOfType(type)))).flat();
  const own = source.ownMarketOnly ? caps.filter((cap) => marketMarkerOf(cap.type)?.startsWith(`${pkg}::`)) : caps;
  if (own.length === 0) throw new Error(`no admin cap of ${pkg} found`);

  const naming: CoinNaming = { ownPackages: new Set([pkg, ...(source.alsoPackages ?? []), ...types.map((type) => type.split('::')[0]!)]) };
  if (source.naviAssets) naming.assetCoinType = await naviAssets(history, root?.json);

  const byDigest = new Map<string, ChainTransaction>();
  const latestByHolder = new Map<string, ChainTransaction>();
  // Owned caps whose holder signed none of the transactions read: the latest one touching it.
  const unsignedByHolder = new Map<string, ChainTransaction>();
  const keepLatest = (map: Map<string, ChainTransaction>, holder: string, tx: ChainTransaction) => {
    const known = map.get(holder);
    if (known === undefined || tx.atMs > known.atMs) map.set(holder, tx);
  };
  for (const cap of own) {
    const transactions = await history.transactionsTouching(cap.address, TRANSACTIONS_PER_CAP);
    for (const tx of transactions) {
      byDigest.set(tx.digest, tx);
      if (!tx.ok || tx.signature === null) continue;
      // A cap an address owns is used by that address; a shared one by whoever sends to it. A
      // signature is its sender's: a mint or transfer the previous owner signed says nothing
      // about how the new owner signs.
      if (cap.owner !== null && senderOf(tx.json) !== cap.owner) keepLatest(unsignedByHolder, cap.owner, tx);
      else keepLatest(latestByHolder, cap.owner ?? senderOf(tx.json) ?? cap.address, tx);
    }
  }

  // Role holders named in the app's objects, and what each may do.
  const rolesOf = new Map<string, Set<string>>();
  for (const roleSource of source.roles ?? []) {
    const objects = await history.holdersOfType(roleSource.type);
    if (objects.length === 0) throw new Error(`no object of ${roleSource.type} found`);
    for (const object of objects) {
      for (const { address, role } of roleSource.roles(object.json)) rolesOf.set(address, (rolesOf.get(address) ?? new Set()).add(role));
    }
  }
  // A role holder's admin calls are read from what it sent: the last transactions touching a busy
  // vault are deposits and withdrawals, which push its settings changes out of reach. Read only
  // this way, a transaction shows only its known admin functions: the rest is the holder's routine
  // work or its other business.
  const roleOnly = new Set<string>();
  for (const holder of rolesOf.keys()) {
    for (const tx of await history.transactionsSentBy(holder, nowMs - CHANGES_DAYS * DAY_MS, TRANSACTIONS_PER_ROLE_HOLDER)) {
      if (senderOf(tx.json) !== holder) throw new Error(`transaction ${tx.digest} read as sent by ${holder} has another sender`);
      if (!byDigest.has(tx.digest)) roleOnly.add(tx.digest);
      byDigest.set(tx.digest, tx);
      if (tx.ok && tx.signature !== null) keepLatest(latestByHolder, holder, tx);
    }
  }

  const settings = [
    ...[...latestByHolder].map(([address, tx]) => signersOf(address, tx)),
    ...[...unsignedByHolder]
      .filter(([address]) => !latestByHolder.has(address))
      .map(([address, tx]): SiteSigners => ({ address, digest: tx.digest, atMs: tx.atMs, kind: 'unknown', threshold: null, keys: null })),
    // A role holder that sent none of the transactions read: named, its keys not read.
    ...[...rolesOf.keys()]
      .filter((address) => !latestByHolder.has(address) && !unsignedByHolder.has(address))
      .map((address): SiteSigners => ({ address, digest: '', atMs: 0, kind: 'unknown', threshold: null, keys: null })),
  ].map((signers) => {
    const roles = rolesOf.get(signers.address);
    return roles === undefined ? signers : { ...signers, role: [...roles].join(', ') };
  });
  const published = await history.latestPackage(pkg);
  const control: SiteControl = {
    settings,
    upgrades: source.upgradesInGovernance ? null : signersOf(senderOf(published.published.json) ?? '', published.published),
    codeVersion: published.version,
    readAtMs: nowMs,
  };

  const changes = [...byDigest.values()]
    .filter((tx) => tx.ok && tx.atMs >= nowMs - CHANGES_DAYS * DAY_MS)
    .map((tx) => changeOfTransaction(tx.digest, tx.atMs, tx.ok, tx.json, naming))
    .map((change) => (roleOnly.has(change.digest) ? knownOnly(change) : change))
    .filter((change) => change.actions.length > 0)
    .sort((a, b) => b.atMs - a.atMs)
    .slice(0, MAX_CHANGES);
  return { control, changes };
}

/** A change without its "other" part: a role holder's routine calls are not admin actions. */
function knownOnly(change: SiteChange): SiteChange {
  const { functions: _unknown, ...rest } = change;
  return { ...rest, actions: change.actions.filter((action) => action.kind !== 'other') };
}

/** The first type argument of a generic cap: the market it belongs to. */
function marketMarkerOf(type: string): string | undefined {
  const open = type.indexOf('<');
  if (open < 0) return undefined;
  return canonicalCoinType(type.slice(open + 1, type.lastIndexOf('>')).split(',')[0]!.trim());
}

/** NAVI's asset numbers and their coin types, from the reserves table its storage points to. */
async function naviAssets(history: AdminHistory, storageJson: unknown): Promise<(asset: number) => string | undefined> {
  const tableId = (storageJson as { reserves?: { id?: unknown } } | null)?.reserves?.id;
  if (typeof tableId !== 'string') throw new Error('navi storage: no reserves table');
  const assets = new Map<number, string>();
  for (const field of await history.fieldValues(tableId)) {
    const coin = (field.value as { coin_type?: unknown } | null)?.coin_type;
    const asset = Number(field.name);
    if (typeof coin === 'string' && Number.isInteger(asset)) assets.set(asset, `0x${coin.replace(/^0x/, '')}`);
  }
  return (asset) => assets.get(asset);
}

function senderOf(json: unknown): string | null {
  const sender = (json as { sender?: unknown } | null)?.sender;
  return typeof sender === 'string' ? sender : null;
}

// Byte lengths by the tag of the BCS enum inside a multisig (not the signature flag), as in
// @mysten/sui's CompressedSignature and PublicKey: 0 ed25519, 1 secp256k1, 2 secp256r1, 3 zkLogin,
// 4 passkey, 5 ML-DSA-65. A tag not listed is bytes with their own length prefix (zkLogin
// signatures and keys, passkey signatures).
const SIGNATURE_LENGTH: Record<number, number> = { 0: 64, 1: 64, 2: 64, 5: 3309 };
const KEY_LENGTH: Record<number, number> = { 0: 32, 1: 33, 2: 33, 4: 33, 5: 1952 };

/**
 * The signer setup behind a transaction's first signature. Sui puts the scheme first: 3 is a
 * multisig, followed by its BCS (signatures, bitmap, then the key set with weights and the
 * threshold); any other scheme is one key.
 */
export function signersOf(address: string, tx: ChainTransaction): SiteSigners {
  const base = { address, digest: tx.digest, atMs: tx.atMs };
  if (tx.signature === null) return { ...base, kind: 'unknown', threshold: null, keys: null };
  const bytes = Buffer.from(tx.signature, 'base64');
  if (bytes[0] !== 3) return { ...base, kind: 'single', threshold: 1, keys: 1 };
  try {
    let at = 1;
    const uleb = (): number => {
      let value = 0;
      for (let shift = 0; ; shift += 7) {
        const byte = bytes[at++];
        if (byte === undefined) throw new Error('multisig: cut short');
        value |= (byte & 0x7f) << shift;
        if ((byte & 0x80) === 0) return value;
      }
    };
    const skip = (lengths: Record<number, number>) => {
      const scheme = bytes[at++]!;
      // The length first: `uleb()` moves `at` past the prefix.
      const length = lengths[scheme] ?? uleb();
      at += length;
    };
    const signatures = uleb();
    for (let i = 0; i < signatures; i++) skip(SIGNATURE_LENGTH);
    at += 2; // bitmap of who signed
    const keyCount = uleb();
    let weight = 0;
    for (let i = 0; i < keyCount; i++) {
      skip(KEY_LENGTH);
      weight += bytes[at++]!;
    }
    const threshold = bytes.readUInt16LE(at);
    if (keyCount === 0 || threshold === 0 || threshold > weight) throw new Error('multisig: no sense');
    // Weights other than one per key would make "k of n" misleading: count by weight then.
    return { ...base, kind: 'multisig', threshold, keys: weight };
  } catch {
    return { ...base, kind: 'unknown', threshold: null, keys: null };
  }
}

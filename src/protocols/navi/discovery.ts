import type { SuiGrpcClient } from '../../chain/client.ts';
import { describeError } from '../../chain/errors.ts';
import type { TypeIndex } from '../../chain/history.ts';
import { asObject, asSafeInt } from '../../chain/json.ts';
import { keptForAnHour } from '../../chain/kept.ts';
import { listFields, readJsonObjects } from '../../chain/objects.ts';
import { NAVI_INCENTIVE_PACKAGE, NAVI_LENDING_PACKAGE, NAVI_STORAGE_ID } from './constants.ts';
import { parseNaviIncentive } from './parse.ts';

/** One NAVI market: its storage, its incentive object and how the site names it. */
export interface NaviMarket {
  storageId: string;
  incentiveId: string;
  label: string;
  /** Set for a Prime market, whose reward lines must name it. */
  lineMarket?: string;
}

interface PrimeMarkets {
  markets: NaviMarket[];
  problems: string[];
  /** Whether a storage could not be paired with an incentive object. */
  leftOut: boolean;
}

/**
 * Only a finding that left no storage out is kept: an index lagging a new object can leave a
 * market out for a moment, so it is tried again. A kept one repeats its problems on every pass.
 */
const keptPrime = keptForAnHour<PrimeMarkets>((found) => !found.leftOut);

/**
 * NAVI Prime's markets: every storage of NAVI's type but the main one, each paired with the
 * incentive object that records the same market number. Kept for an hour unless a storage was
 * left out, which is retried on the next pass; when the finding fails, the last one is used and
 * a problem says so.
 */
export async function primeMarkets(client: SuiGrpcClient, index: TypeIndex, nowMs: number, problems: string[]): Promise<NaviMarket[]> {
  const prime = await keptPrime(nowMs, () => findPrimeMarkets(client, index));
  if (prime.failed) {
    problems.push(`navi prime markets not found${prime.value === undefined ? '' : ', last finding used'}: ${describeError(prime.error)}`);
    return prime.value?.markets ?? [];
  }
  problems.push(...prime.value.problems);
  return prime.value.markets;
}

async function findPrimeMarkets(client: SuiGrpcClient, index: TypeIndex): Promise<PrimeMarkets> {
  const [storages, incentives] = await Promise.all([
    index.objectsOfType(`${NAVI_LENDING_PACKAGE}::storage::Storage`),
    index.objectsOfType(`${NAVI_INCENTIVE_PACKAGE}::incentive_v3::Incentive`),
  ]);
  const found: string[] = [];
  const incentiveOf = new Map<number, FoundIncentive>();
  for (const incentive of incentives) {
    const number = await marketNumber(client, incentive.address, '::incentive_v3::MARKET_ID_KEY', (value) => value);
    if (number === null) continue;
    const candidate: FoundIncentive = { address: incentive.address, updatedAtMs: incentiveUpdatedAtMs(incentive.json) };
    const other = incentiveOf.get(number);
    if (other === undefined) {
      incentiveOf.set(number, candidate);
      continue;
    }
    // A migrated rewards object can leave two objects with one number: the one settled last
    // pays; without settlement times the lower address is taken, so the pick does not follow
    // index order.
    const chosen = newerIncentive(other, candidate);
    found.push(`navi market ${number}: incentive objects ${other.address} and ${candidate.address} record the same market number, ${chosen.address} used`);
    incentiveOf.set(number, chosen);
  }
  const markets: NaviMarket[] = [];
  let leftOut = false;
  for (const storage of storages) {
    if (storage.address === NAVI_STORAGE_ID) continue;
    const number = await marketNumber(client, storage.address, '::storage::MARKET_KEY', (value) => asObject(value, 'market').market_id);
    const incentiveId = number === null ? undefined : incentiveOf.get(number)?.address;
    if (number === null || number === 0 || incentiveId === undefined) {
      found.push(`navi storage ${storage.address}: no market number or incentive object, left out`);
      leftOut = true;
      continue;
    }
    markets.push({ storageId: storage.address, incentiveId, label: `PRIME_${number}`, lineMarket: storage.address });
  }
  markets.sort((a, b) => a.label.localeCompare(b.label, 'en', { numeric: true }));
  return { markets, problems: found, leftOut };
}

/** When the incentive object last settled a rule, `null` when it records none or cannot be parsed. */
function incentiveUpdatedAtMs(json: unknown): number | null {
  try {
    return parseNaviIncentive(json).updatedAtMs;
  } catch {
    return null;
  }
}

interface FoundIncentive {
  address: string;
  updatedAtMs: number | null;
}

/** The incentive object settled last; one recording no time loses; a tie goes to the lower address. */
function newerIncentive(a: FoundIncentive, b: FoundIncentive): FoundIncentive {
  const aAt = a.updatedAtMs ?? -Infinity;
  const bAt = b.updatedAtMs ?? -Infinity;
  if (aAt !== bAt) return aAt > bAt ? a : b;
  return a.address <= b.address ? a : b;
}

/** The market number a NAVI object records under a field whose key type ends with `keySuffix`. */
async function marketNumber(client: SuiGrpcClient, objectId: string, keySuffix: string, numberOf: (value: unknown) => unknown): Promise<number | null> {
  const field = (await listFields(client, objectId)).find((candidate) => candidate.keyType.endsWith(keySuffix));
  if (field === undefined) return null;
  const [json] = await readJsonObjects(client, [field.fieldId]);
  if (json instanceof Error) throw json;
  return asSafeInt(numberOf(asObject(json, 'market field').value), `${objectId} market number`);
}

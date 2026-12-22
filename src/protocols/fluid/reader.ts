import type { SuiGrpcClient } from '../../chain/client.ts';
import { canonicalCoinType, coinTypeTail } from '../../chain/coin-type.ts';
import { describeError } from '../../chain/errors.ts';
import { AbsentObjectError, type TypeIndex } from '../../chain/history.ts';
import { asObject, asString } from '../../chain/json.ts';
import { limitedClient } from '../../chain/limited.ts';
import { parseEach, readAttached, readJsonObjects, readTable } from '../../chain/objects.ts';
import type { CoinDecimals, ProtocolRead } from '../../model.ts';
import { discoverFluid } from './discovery.ts';
import {
  parseFluidBorrowPosition,
  parseFluidOracle,
  parseFluidPriceField,
  parseFluidRateData,
  parseFluidRegistry,
  parseFluidReserve,
  parseFluidSupplyPosition,
  parseFluidVault,
} from './parse.ts';
import { fluidPairModes, fluidSnapshots, type FluidPriceRaw, type FluidReserveRaw, type FluidVaultRaw } from './reserve.ts';

const CONCURRENCY = 4;

/**
 * Reads Fluid's liquidity layer on Sui: every coin it holds with its rate curve and the supply
 * and borrow positions of the vaults and fTokens in it, every vault's terms, and the RedStone
 * prices the vaults' oracles use.
 */
export async function readFluid(node: SuiGrpcClient, nowMs: number, decimals: CoinDecimals, index: TypeIndex): Promise<ProtocolRead> {
  const client = limitedClient(node, CONCURRENCY);
  const problems: string[] = [];
  const found = await discoverFluid(index, nowMs, problems);
  const [registryJson, ...jsons] = await readJsonObjects(client, [found.registryId, ...found.reserves.map((r) => r.id), ...found.vaults.map((v) => v.id)]);
  // A day of the history before Fluid came to Sui (November 2026): it had nothing listed.
  if (registryJson instanceof AbsentObjectError) return { reserves: [], pairModes: [], problems: [`fluid: no registry yet (${registryJson.message})`] };
  if (registryJson instanceof Error) throw registryJson;
  const layout = parseFluidRegistry(registryJson, found.registryId);

  const reserves = (
    await Promise.all(
      found.reserves.map(async (object, i) => {
        try {
          const json = jsons[i];
          if (json instanceof Error) throw json;
          return await readReserve(client, json, object.type, problems);
        } catch (error) {
          problems.push(`fluid reserve ${object.id}: ${describeError(error)}`);
          return null;
        }
      }),
    )
  ).filter((reserve): reserve is FluidReserveRaw => reserve !== null);

  const vaults: FluidVaultRaw[] = [];
  found.vaults.forEach((object, i) => {
    try {
      const json = jsons[found.reserves.length + i];
      if (json instanceof Error) throw json;
      vaults.push(parseFluidVault(json, object.type));
    } catch (error) {
      problems.push(`fluid vault ${object.id}: ${describeError(error)}`);
    }
  });

  const [prices] = await Promise.all([readPrices(client, vaults, reserves, problems), checkRewards(client, found.fTokens, problems)]);
  const coinDecimals = await decimals(reserves.map((reserve) => canonicalCoinType(reserve.coinType)));
  const snapshots = fluidSnapshots(reserves, vaults, layout, { nowMs, prices, decimals: coinDecimals });
  problems.push(...snapshots.problems);
  return { reserves: snapshots.reserves, pairModes: fluidPairModes(vaults, reserves, layout), problems };
}

async function readReserve(client: SuiGrpcClient, json: unknown, type: string, problems: string[]): Promise<FluidReserveRaw> {
  const { supplyTableId, borrowTableId, ...reserve } = parseFluidReserve(json, type);
  const label = `fluid ${coinTypeTail(reserve.coinType)}`;
  const [[attached], supplyFields, borrowFields] = await Promise.all([
    readAttached(client, [reserve.id]),
    readTable(client, supplyTableId),
    readTable(client, borrowTableId),
  ]);
  return {
    ...reserve,
    rateData: parseFluidRateData(attached!),
    supplyPositions: parseEach(supplyFields, (field) => parseFluidSupplyPosition(field), `${label} supply position`, problems),
    borrowPositions: parseEach(borrowFields, (field) => parseFluidBorrowPosition(field), `${label} borrow position`, problems),
  };
}

/**
 * Coin prices from the RedStone adapters the vaults' oracles name. A coin is priced by the feed
 * its vault uses for it as collateral, else by the feed named after its type (`USDC`).
 */
async function readPrices(client: SuiGrpcClient, vaults: FluidVaultRaw[], reserves: FluidReserveRaw[], problems: string[]): Promise<Map<string, FluidPriceRaw>> {
  const oracleIds = [...new Set(vaults.map((vault) => vault.oracleId))];
  const oracles = new Map<string, { adapterId: string; feed: string } | null>();
  (await readJsonObjects(client, oracleIds)).forEach((json, i) => {
    try {
      if (json instanceof Error) throw json;
      oracles.set(oracleIds[i]!, parseFluidOracle(json));
    } catch (error) {
      problems.push(`fluid oracle ${oracleIds[i]}: ${describeError(error)}`);
    }
  });
  const feedOf = new Map<string, string>();
  for (const vault of vaults) {
    const oracle = oracles.get(vault.oracleId);
    if (oracle != null) feedOf.set(canonicalCoinType(vault.collateralCoinType), oracle.feed);
  }
  const adapterIds = [...new Set([...oracles.values()].flatMap((oracle) => (oracle === null ? [] : [oracle.adapterId])))];
  const feeds = new Map<string, FluidPriceRaw>();
  const adapters = await readJsonObjects(client, adapterIds);
  for (const [i, json] of adapters.entries()) {
    try {
      if (json instanceof Error) throw json;
      const tableId = asString(asObject(asObject(json, 'adapter').prices, 'adapter.prices').id, 'adapter.prices.id');
      for (const price of parseEach(await readTable(client, tableId), (field) => parseFluidPriceField(field), 'fluid price', problems)) {
        if (!feeds.has(price.feed)) feeds.set(price.feed, price);
      }
    } catch (error) {
      problems.push(`fluid price adapter ${adapterIds[i]}: ${describeError(error)}`);
    }
  }
  const prices = new Map<string, FluidPriceRaw>();
  for (const reserve of reserves) {
    const coinType = canonicalCoinType(reserve.coinType);
    const price = feeds.get(feedOf.get(coinType) ?? coinTypeTail(coinType));
    if (price !== undefined) prices.set(coinType, price);
  }
  return prices;
}

/** fTokens may pay rewards on the chain under `RewardsKey`; none do yet, so they are only reported. */
async function checkRewards(client: SuiGrpcClient, fTokenIds: string[], problems: string[]): Promise<void> {
  let attached: Awaited<ReturnType<typeof readAttached>>;
  try {
    attached = await readAttached(client, fTokenIds);
  } catch (error) {
    // A check, not a read the rates need: on the day Fluid launched the fToken did not exist yet.
    problems.push(`fluid fToken rewards not checked: ${describeError(error)}`);
    return;
  }
  attached.forEach((fields, i) => {
    if (fields.some((field) => field.keyType.endsWith('::RewardsKey'))) {
      problems.push(`fluid fToken ${fTokenIds[i]}: pays rewards on the chain, which are not read yet`);
    }
  });
}

import { coinTypeTail, typeArguments } from '../../chain/coin-type.ts';
import { describeError } from '../../chain/errors.ts';
import type { TypeIndex } from '../../chain/history.ts';
import { keptForAnHour } from '../../chain/kept.ts';
import { CURRENT_LEVERAGE_PACKAGE, CURRENT_ORACLE_PACKAGE, CURRENT_PACKAGE } from './constants.ts';
import type { CurrentMarketRef } from './reserve.ts';

interface CurrentLayout {
  markets: CurrentMarketRef[];
  oracleId: string;
  /** The leverage app, whose table says which e-mode groups are open to all; `null` when not found. */
  leverageAppId: string | null;
}

const keptLayout = keptForAnHour<CurrentLayout>();

/**
 * Every market of the protocol, the oracle that prices them and the leverage app, by type. When
 * the index fails the last finding is used and the failure is reported; with none yet the read
 * fails.
 */
export async function discoverCurrent(index: TypeIndex, nowMs: number, problems: string[]): Promise<CurrentLayout> {
  const layout = await keptLayout(nowMs, async () => {
    const [markets, oracles, leverageApps] = await Promise.all([
      index.objectsOfType(`${CURRENT_PACKAGE}::market::Market`),
      index.objectsOfType(`${CURRENT_ORACLE_PACKAGE}::x_oracle::XOracle`),
      index.objectsOfType(`${CURRENT_LEVERAGE_PACKAGE}::leverage_app::LeverageApp`),
    ]);
    if (oracles.length !== 1) throw new Error(`expected one oracle, found ${oracles.length}`);
    return { markets: markets.map(currentMarketRef), oracleId: oracles[0]!.address, leverageAppId: leverageApps.length === 1 ? leverageApps[0]!.address : null };
  });
  if (!layout.failed) return layout.value;
  if (layout.value === undefined) throw new Error(`current markets not found by type: ${describeError(layout.error)}`);
  problems.push(`current markets not found by type, last finding used: ${describeError(layout.error)}`);
  return layout.value;
}

/** A market and its short name: the marker type it is generic over (`MainMarket`). */
export function currentMarketRef(object: { address: string; type: string }): CurrentMarketRef {
  const [marker] = typeArguments(object.type);
  if (marker === undefined) throw new Error(`current market ${object.address} has no marker type: ${object.type}`);
  return { id: object.address, label: coinTypeTail(marker) };
}

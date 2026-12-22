import { describeError } from '../../chain/errors.ts';
import type { TypeIndex } from '../../chain/history.ts';
import { keptForAnHour } from '../../chain/kept.ts';
import { PYTH_PACKAGE } from './constants.ts';

const keptPythState = keptForAnHour<string>();

/**
 * Pyth's state, by type. When the index fails the last finding is used and the failure is
 * reported, so a hiccup does not cost every reserve its price; with none yet the failure is thrown.
 */
export async function pythStateId(index: TypeIndex, nowMs: number, problems: string[]): Promise<string> {
  const state = await keptPythState(nowMs, async () => {
    const states = await index.objectsOfType(`${PYTH_PACKAGE}::state::State`);
    if (states.length !== 1) throw new Error(`expected one Pyth state, found ${states.length}`);
    return states[0]!.address;
  });
  if (!state.failed) return state.value;
  if (state.value === undefined) throw state.error;
  problems.push(`deepbook-margin Pyth state not found by type, last finding used: ${describeError(state.error)}`);
  return state.value;
}

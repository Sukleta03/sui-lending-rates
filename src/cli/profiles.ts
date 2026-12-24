import { resolve } from 'node:path';
import { GraphqlAdminHistory } from '../chain/admin-history.ts';
import { createClient } from '../chain/client.ts';
import { CoinDirectory } from '../chain/coins.ts';
import { describeError } from '../chain/errors.ts';
import { GraphqlHistory } from '../chain/history.ts';
import { PROTOCOL_IDS } from '../model.ts';
import { updateProfiles } from '../profiles/file.ts';
import { appTotals, OWN_PROFILES } from '../profiles/own.ts';
import { PROTOCOLS } from '../protocols/index.ts';

/**
 * Writes the lending apps' profiles (size, its history, income, audits, incidents) from
 * DefiLlama's public API. A few requests, a few seconds. Apps DefiLlama does not list on their
 * own (DeepBook Margin) are sized from a read of their pools on chain; Volo's vaults only by the
 * collector, so here Volo keeps the profile the file has.
 *   node src/cli/profiles.ts [path]    default: site/public/protocols.json
 * The collector service refreshes the file itself once a day when SITE_RATES_PATH is set.
 */
async function main(): Promise<void> {
  const path = resolve(process.argv[2] ?? 'site/public/protocols.json');
  const client = createClient();
  const coins = new CoinDirectory(client);
  const history = new GraphqlHistory();
  const nowMs = Date.now();
  const own = PROTOCOL_IDS.filter((id) => id in OWN_PROFILES);
  const reads = await Promise.all(own.map((id) => PROTOCOLS[id].read(client, nowMs, (types) => coins.decimals(types), history)));
  const { profiles, problems } = await updateProfiles(path, undefined, nowMs, new GraphqlAdminHistory(), appTotals(reads.flatMap((read) => read.reserves), []));
  for (const profile of profiles.protocols) {
    console.log(`${profile.id}: TVL $${Math.round(profile.tvlUsd / 1e6)}M, ${profile.tvl.length} days, ${profile.audits.length} audits, ${profile.incidents.length} incidents`);
  }
  console.log(`${path}: problems=${problems.length}`);
  for (const problem of problems) console.error(`PROBLEM: ${problem}`);
}

main().catch((error) => {
  console.error(describeError(error));
  process.exitCode = 1;
});

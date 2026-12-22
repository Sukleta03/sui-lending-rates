import { resolve } from 'node:path';
import { createClient } from '../chain/client.ts';
import { CoinDirectory } from '../chain/coins.ts';
import { describeError } from '../chain/errors.ts';
import { collectSnapshot } from '../collect.ts';
import { publishSiteRates } from '../site/write.ts';
import { CetusQuoter } from '../swaps/quotes.ts';

/**
 * Reads every protocol once and writes the file the site shows. Needs no database.
 *   node src/cli/export-site.ts [path]    default: site/public/rates.json
 * The collector service writes the same file after every pass when SITE_RATES_PATH is set.
 */
async function main(): Promise<void> {
  const path = resolve(process.argv[2] ?? 'site/public/rates.json');
  const client = createClient();
  const snapshot = await collectSnapshot(client, new CoinDirectory(client));
  const { rates, problems: swapProblems } = await publishSiteRates(path, snapshot, new CetusQuoter());
  const problems = [...snapshot.problems, ...swapProblems];
  const offers = rates.coins.reduce((sum, coin) => sum + coin.offers.length, 0);
  console.log(
    `${path}: ${rates.coins.length} coins, ${offers} offers, ${rates.swaps?.length ?? 0} swaps quoted, problems=${problems.length}`,
  );
  for (const problem of problems) console.error(`PROBLEM: ${problem}`);
}

main().catch((error) => {
  console.error(describeError(error));
  process.exitCode = 1;
});

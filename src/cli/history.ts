import { resolve } from 'node:path';
import { createClient } from '../chain/client.ts';
import { CoinDirectory } from '../chain/coins.ts';
import { describeError } from '../chain/errors.ts';
import { GraphqlHistory } from '../chain/history.ts';
import { HISTORY_DAYS, updateHistory } from '../history/legs.ts';
import { countArg } from './args.ts';

/**
 * Reads the days the history file lacks from the chain and writes it. The first run reads the
 * last 180 days (some minutes); later runs read only the days since.
 *   node src/cli/history.ts [path] [max new days]    default: site/public/history.json, all
 * The collector service adds each new day itself when SITE_RATES_PATH is set.
 */
async function main(): Promise<void> {
  const path = resolve(process.argv[2] ?? 'site/public/history.json');
  const maxNewDays = countArg(process.argv[3], HISTORY_DAYS, 'max new days');
  const client = createClient();
  const started = Date.now();
  const { history, added, problems } = await updateHistory(path, client, new CoinDirectory(client), new GraphqlHistory(), {
    maxNewDays,
    concurrency: 1,
    log: (line) => console.log(line),
  });
  const seconds = Math.round((Date.now() - started) / 1000);
  console.log(`${path}: ${history.days.length} days, ${Object.keys(history.legs).length} legs, ${added} read now in ${seconds} s, problems=${problems.length}`);
  const counts = new Map<string, number>();
  for (const problem of problems) {
    const kind = problem.replace(/epoch \d+/g, 'epoch N').replace(/checkpoint \d+/g, 'checkpoint N').slice(0, 160);
    counts.set(kind, (counts.get(kind) ?? 0) + 1);
  }
  for (const [kind, count] of counts) console.error(`PROBLEM x${count}: ${kind}`);
  // Days left unread: a wrapper must be able to tell this run from a clean one.
  if (problems.length > 0) process.exitCode = 2;
}

main().catch((error) => {
  console.error(describeError(error));
  process.exitCode = 1;
});

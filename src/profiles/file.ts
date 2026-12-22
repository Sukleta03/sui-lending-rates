import { describeError } from '../chain/errors.ts';
import { readJsonIfThere, writeFileAtomic } from '../files.ts';
import { GraphqlAdminHistory, type AdminHistory } from '../chain/admin-history.ts';
import { DAY_MS } from '../math/time.ts';
import { CHANGES_DAYS, MAX_CHANGES } from './change-kinds.ts';
import { CONTROL_SOURCES, readControl } from './control.ts';
import { readProfiles } from './defillama.ts';
import { OWN_PROFILES, ownProfile, type AppTotals } from './own.ts';
import { dataLicense } from '../site/license.ts';
import type { SiteChange, SiteProfiles, SiteProfilesLicense } from './types.ts';

/**
 * Reads the profiles anew and writes them to `path`. An app that cannot be read this time keeps
 * the profile the file had for it, so one failed request does not take a page down. Who controls
 * each app and what its admins did come from the chain (public GraphQL); when that read fails the
 * app keeps what the file had. Apps DefiLlama does not list are profiled from `totals`, our own
 * reads; without their totals they keep what the file had. A file that is there but cannot be
 * read fails the update and stays as it is: part of its history is kept nowhere else.
 */
export async function updateProfiles(
  path: string,
  fetchImpl?: (url: string, init?: RequestInit) => Promise<Response>,
  nowMs = Date.now(),
  history: AdminHistory = new GraphqlAdminHistory(),
  totals: ReadonlyMap<string, AppTotals> = new Map(),
): Promise<{ profiles: SiteProfiles; problems: string[] }> {
  const { profiles, problems, unread } = await readProfiles(fetchImpl, nowMs);
  const previous = readJsonIfThere(path) as SiteProfiles | null | undefined;
  if (previous !== undefined && !Array.isArray(previous?.protocols)) throw new Error(`${path}: not a profiles file`);
  // A part DefiLlama did not answer this run keeps its last known value, not an empty one.
  for (const profile of profiles.protocols) {
    const before = previous?.protocols.find((p) => p.id === profile.id);
    if (before === undefined) continue;
    for (const part of unread.get(profile.id) ?? []) {
      if (part === 'incidents') profile.incidents = before.incidents;
      else if (part === 'raises') {
        // The team's age comes from the same answer as the raises (the parent listing).
        profile.raises = before.raises;
        if (before.teamSinceMs !== undefined) profile.teamSinceMs = before.teamSinceMs;
      }
      else profile[part] = before[part];
    }
  }
  for (const id of Object.keys(OWN_PROFILES)) {
    const own = totals.get(id);
    if (own === undefined) problems.push(`${id}: no totals of our own this run, last profile kept`);
    else profiles.protocols.push(ownProfile(id, own, previous?.protocols.find((p) => p.id === id), nowMs));
  }
  const read = new Set(profiles.protocols.map((profile) => profile.id));
  for (const kept of previous?.protocols ?? []) {
    if (!read.has(kept.id)) profiles.protocols.push(kept);
  }
  if (profiles.suiTvl.length === 0 && previous?.suiTvl !== undefined) profiles.suiTvl = previous.suiTvl;
  if (profiles.protocols.length === 0) throw new Error(`no profile could be read: ${problems.join('; ')}`);

  for (const profile of profiles.protocols) {
    const before = previous?.protocols.find((p) => p.id === profile.id);
    const source = CONTROL_SOURCES[profile.id];
    try {
      if (source === undefined) throw new Error('no admin source known');
      const { control, changes } = await readControl(history, source, nowMs);
      profile.control = control;
      profile.changes = mergeChanges(changes, renamedRecalls(profile.id, before?.changes ?? []), nowMs);
    } catch (error) {
      problems.push(`${profile.id} admin: ${describeError(error)}`);
      profile.control = before?.control ?? null;
      profile.changes = before?.changes ?? [];
    }
  }

  const { license: _previous, ...rest } = profiles;
  const written: SiteProfiles = { license: profilesLicense(), ...rest };
  writeFileAtomic(path, `${JSON.stringify(written)}\n`);
  return { profiles: written, problems };
}

/** DefiLlama's site, credited for the incident summaries and the app logos. */
const DEFILLAMA_URL = 'https://defillama.com';

/**
 * The licence written at the top of protocols.json: the app facts are ours to give under CC BY 4.0
 * (credit as for the rates), except the incident summaries that carry no `url` of our own and the app logos, which come from
 * DefiLlama and are credited to it.
 */
export function profilesLicense(siteUrl?: string): SiteProfilesLicense {
  return {
    ...dataLicense(siteUrl),
    source: "Read from the Sui blockchain, DefiLlama and the apps' own documents",
    excluded: [
      { part: 'Incident summaries (protocols[].incidents[].what and .description, where there is no .url)', owner: 'DefiLlama', url: `${DEFILLAMA_URL}/hacks` },
      { part: 'App logos shown on the site', owner: 'DefiLlama', url: DEFILLAMA_URL },
    ],
  };
}

/**
 * Changes written to the file before 22 December 2026 list Haedal's recalls as a booked loss,
 * though they lost nothing (`recall-short`). Those too old to be read again are renamed here.
 * Can go once they leave the window, in May 2027.
 */
export function renamedRecalls(id: string, kept: SiteChange[]): SiteChange[] {
  if (id !== 'haedal') return kept;
  return kept.map((change) => ({ ...change, actions: change.actions.map((action) => (action.kind === 'loss-recorded' ? { ...action, kind: 'recall-short' } : action)) }));
}

/** Changes read now plus older ones the file kept (each run reads only the latest few). */
function mergeChanges(fresh: SiteChange[], kept: SiteChange[], nowMs: number): SiteChange[] {
  const byDigest = new Map(kept.map((change) => [change.digest, change]));
  for (const change of fresh) byDigest.set(change.digest, change);
  return [...byDigest.values()]
    .filter((change) => change.atMs >= nowMs - CHANGES_DAYS * DAY_MS)
    .sort((a, b) => b.atMs - a.atMs)
    .slice(0, MAX_CHANGES);
}

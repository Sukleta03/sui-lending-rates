import { levelOf, trustScoreOf, type SiteProfiles, type SiteRates } from '../../backend.ts';
import type { BatteryLevel } from './battery.ts';

/** The rating level of each app with a profile, by its profile's id: "ember", "navi-vaults". */
export type AppRatings = Readonly<Record<string, BatteryLevel>>;

/**
 * The levels the apps pages show, for pages that print a rating beside a rate. They are taken at
 * build time: a level moves with a profile, and a new one comes with a new build.
 */
export function appRatings(profiles: SiteProfiles, rates: SiteRates): AppRatings {
  return Object.fromEntries(
    profiles.protocols.map((profile) => [profile.id, levelOf(trustScoreOf(profile, profiles.suiTvl, rates, profiles.updatedAtMs).total)]),
  );
}

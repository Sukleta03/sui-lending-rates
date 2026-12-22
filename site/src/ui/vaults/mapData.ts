/* The funds page's map: the core's vault map turned into what YieldMap draws (marks, key, quarters). */
import type { VaultGroupView, VaultMapView } from '../../core/views/vaults.ts';
import type { YieldMapPoint, YieldMapQuadrants } from '../../viz/YieldMap.layout.ts';

/** The map has this many inks: coins beyond them share the last one. */
const MAP_INKS = 4;

/** The funds map's design words. */
export const VAULT_MAP_WORDS = {
  axes: { x: 'holds more money →', y: '↑ earned more' },
  /** The key's last entry when there are more coins than inks. */
  otherCoins: 'Other vaults',
  /** The quarters' captions, by corner: top right is big and paying well. */
  quadrants: {
    tr: 'big and paying well',
    tl: 'small but paying well',
    br: 'big, paying less',
    bl: 'small, paying less',
  },
} as const;

/** The map's marks: the core's notable vaults named (name and rate), every vault's facts in its tip; each a link to its entry. */
export function vaultMapPoints(map: VaultMapView): YieldMapPoint[] {
  return map.plotted.map(({ vault, group }) => ({
    key: vault.id,
    label: `${vault.name} ${vault.aprText}`,
    x: vault.assetsUsd,
    y: vault.apr!,
    group: Math.min(group, MAP_INKS - 1),
    named: map.named.includes(vault.id) ? map.named.indexOf(vault.id) : null,
    href: `#vault-${vault.id}`,
    text: `${vault.name}, ${vault.providerName}: ${vault.aprText}, holds ${vault.assetsText}`,
    tip: [vault.name, `${vault.aprText} a year · holds ${vault.assetsText}`, `${vault.symbol} · ${vault.providerName}`],
  }));
}

/** The key's entries, in the inks' order: one per coin's group, the last ink naming all the rest. */
export function vaultMapKey(groups: ReadonlyArray<Pick<VaultGroupView, 'heading'>>): string[] {
  const headings = groups.map((group) => group.heading);
  return headings.length > MAP_INKS ? [...headings.slice(0, MAP_INKS - 1), VAULT_MAP_WORDS.otherCoins] : headings;
}

/** The map's quarters: split where the core splits it, captioned in the page's words. */
export function vaultMapQuadrants(map: VaultMapView): YieldMapQuadrants {
  return { x: map.splitUsd, y: map.splitApr, captions: VAULT_MAP_WORDS.quadrants };
}

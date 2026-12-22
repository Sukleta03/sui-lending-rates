import type { GroupBlock } from '../core/views/home/view.ts';
import { AppIcon, CoinIcon, coinNames, LogoRow } from './Logo.tsx';

/** A family's apps and coins as logo rows, the same wherever a family is shown. */

/**
 * The apps' logos, "+N" for those past `max`. `decorative` ones stand inside a link of their own or
 * next to words that say the same: unnamed and unlinked.
 */
export function AppLogos({ apps, max, decorative = false }: { apps: GroupBlock['apps']; max?: number; decorative?: boolean }) {
  const shown = apps.slice(0, max);
  return (
    <LogoRow label={decorative ? undefined : apps.map((app) => app.name).join(', ')}>
      {shown.map((app) => (
        <AppIcon key={app.protocol} protocol={app.protocol} size="s" decorative={decorative} href={decorative ? undefined : app.href} />
      ))}
      {apps.length > shown.length ? <span className="logo-row__more">+{apps.length - shown.length}</span> : null}
    </LogoRow>
  );
}

/** The family's coins, stacked, each a way to its page, their names in words under them. */
export function FamilyCoins({ block }: { block: GroupBlock }) {
  return (
    <LogoRow stack more={block.moreText} label={block.symbols.join(', ')} caption={coinNames(block.shownSymbols)}>
      {block.shownCoins.map((coin) => (
        <CoinIcon key={coin.symbol} symbol={coin.symbol} size="m" href={coin.href} />
      ))}
    </LogoRow>
  );
}

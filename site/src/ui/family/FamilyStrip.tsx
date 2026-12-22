import type { Group } from '../../core/data/strategy.ts';
import { GROUP_BLOCK_WORDS } from '../../core/views/home/copy.ts';
import { useGroupBlocks } from '../../core/views/home/hooks.ts';
import { pageRates } from '../../lib/page-rates.ts';
import Flap from '../Flap.tsx';
import { AppLogos } from '../FamilyLogos.tsx';
import { CoinIcon, LogoRow } from '../Logo.tsx';
import './FamilyStrip.css';

/**
 * FamilyStrip: the "Hot picks" of a family page, set as the top strip of a section front: every
 * family in the home view's compact blocks, one ruled column each, the family in force printed on a
 * sheet under an ink bar (aria-current). It is the family switch: each block is one link, and its
 * name carries into the next page's section head (shared element). Figures flap on refresh.
 *
 * Narrow blocks follow the core's rules, measured on the block (container queries): below 250 px
 * the 'up to ' prefix goes; below 170 px the short name and the rough rate stand in, and the apps
 * and the count go. The short forms are drawn by CSS from `data-text` (aria-hidden), so the page's
 * text holds each name and rate once.
 *
 *   <FamilyStrip client:load current="stable" heading="Hot picks" />
 */
export default function FamilyStrip({ current, heading }: { current?: Group['id']; heading: string }) {
  const view = useGroupBlocks(pageRates(), current, true);
  return (
    <nav className="strip" aria-labelledby="strip-title">
      <h2 className="strip__title" id="strip-title">
        {heading}
      </h2>
      {view.emptyText !== null ? (
        <p className="strip__empty">{view.emptyText}</p>
      ) : (
        <ol className="strip__list" role="list">
          {view.blocks.map((block) => (
            <li key={block.id} className="strip__item">
              <a className={block.current ? 'pick is-current' : 'pick'} href={block.href} aria-current={block.current ? 'page' : undefined}>
                <span className="pick__name">
                  <span className="pick__long" data-shared-name={block.current ? undefined : `family-${block.id}`}>
                    {block.name}
                  </span>
                  <span className="pick__short" aria-hidden="true" data-text={block.shortName} />
                </span>{' '}
                <span className="pick__figure">
                  <span className="pick__long">
                    <span className="pick__before">{GROUP_BLOCK_WORDS.aprBefore} </span>
                    <Flap value={block.aprText} mount="view" className="flap--head" />%
                  </span>
                  <span className="pick__short" aria-hidden="true" data-text={`${block.roughAprText}%`} />
                </span>{' '}
                <span className="pick__facts">
                  <span>
                    <span className="pick__prefix">{GROUP_BLOCK_WORDS.leveragePrefix}</span>
                    {block.maxLeverageText}
                  </span>{' '}
                  <span className="pick__count">{block.loopCountText}</span>
                </span>
                {' '}
                <span className="pick__logos">
                  <LogoRow stack more={block.moreText}>
                    {block.shownSymbols.map((symbol) => (
                      <CoinIcon key={symbol} symbol={symbol} size="s" decorative />
                    ))}
                  </LogoRow>
                  <span className="pick__apps">
                    <AppLogos apps={block.apps} max={4} decorative />
                  </span>
                </span>
              </a>
            </li>
          ))}
        </ol>
      )}
    </nav>
  );
}

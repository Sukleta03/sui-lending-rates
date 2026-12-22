import { useRates } from '../../core/data/store.ts';
import type { DatedText } from '../../core/data/format.ts';
import type { LoopReadyView } from '../../core/views/loop/page.ts';
import { pageRates } from '../../lib/page-rates.ts';
import { typeset } from '../../lib/typeset.ts';
import Flap from '../Flap.tsx';
import { Icon, Txt } from '../Icon.tsx';
import { Dated } from '../LiveBadge.tsx';
import { AppIcon, CoinIcon, LogoRow } from '../Logo.tsx';
import { KeepCase, Kicker } from '../Type.tsx';
import { ARTICLE_WORDS } from './LoopArticle.words.ts';

/**
 * The head of a loop's article: the kicker, the pair as the headline, the dated answer, the loop in
 * a sentence, the apps and coins, and the figures at the highest leverage.
 */
export default function LoopHead({ view }: { view: LoopReadyView }) {
  const { group, head, asOf, tiles, howItWorks, position } = view;
  const longTitle = head.title.length > 16;
  return (
    <header className="article__head">
      <div className="article__words">
      <Kicker className="article__kicker">
        {group ? (
          <>
            <a className="hit" href={group.href}>
              {group.name}
            </a>
            {` · ${head.tag}`}
          </>
        ) : (
          head.tag
        )}
      </Kicker>
      <h1 className={`article__title${longTitle ? ' article__title--long' : ''}`}>
        <Txt>{head.title}</Txt> <span className="article__title-apps">{head.appsText}</span>
      </h1>
      <AsOf text={asOf} />
      {view.caution !== null && <p className="article__caution">{typeset(view.caution)}</p>}
      {/*
        Phones: the three answers (what it pays, what it costs to open, how far liquidation is) and the
        jump to "Try it", here in the text so the keyboard meets them where the eye does, before the byline.
        Wider screens hide them ("Try it" is on the first screen and says the same).
      */}
      <Answers position={position} />
      <p className="article__deck">{typeset(howItWorks.summary)}</p>
      <div className="article__byline">
        <p className="article__apps">
          <span className="article__by">{ARTICLE_WORDS.byline}</span>
          {head.apps.map((app, i) => (
            <span key={app.protocol}>
              {i > 0 && <span aria-hidden="true"> + </span>}
              {app.href ? (
                <a href={app.href} className="article__app-link">
                  <AppIcon protocol={app.protocol} size="s" decorative />
                  {/* One span: the link is a flex box, which would part the name's pieces. */}
                  <span>
                    <KeepCase>{app.name}</KeepCase>
                  </span>
                </a>
              ) : (
                <>
                  <AppIcon protocol={app.protocol} size="s" decorative />
                  {app.name}
                </>
              )}
            </span>
          ))}
        </p>
        <LogoRow stack more={head.moreCoinsText} label={head.coins.map((coin) => coin.symbol).join(', ')}>
          {head.shownCoins.map((coin) => (
            <CoinIcon key={coin.symbol} symbol={coin.symbol} size="m" href={coin.href} />
          ))}
        </LogoRow>
      </div>
      </div>
      {/* Wider screens: the four figures at the highest leverage beside the words. */}
      <div className="article__quotes">
        <p className="article__quotes-title" aria-hidden="true">
          {ARTICLE_WORDS.quotes}
        </p>
        <Quotes tiles={tiles} />
      </div>
    </header>
  );
}

/**
 * The dated answer under the headline. Like the notes it reads the rates' time itself: a refresh
 * that brings nothing else does not render the head around it.
 */
function AsOf({ text }: { text: DatedText }) {
  const at = useRates(pageRates()).updatedAtMs;
  return (
    <p className="article__asof">
      <Dated text={text} atMs={Math.max(at, text.atMs)} />
    </p>
  );
}

/** The four figures at the highest leverage, as a quote strip. */
export function Quotes({ tiles }: { tiles: LoopReadyView['tiles'] }) {
  return (
    <dl className="quotes" aria-label={ARTICLE_WORDS.quotes}>
      {tiles.map((tile) => (
        <div key={tile.label} className={`quote${tile.accent ? ' quote--accent' : ''}`}>
          <dt className="quote__label">{tile.label}</dt>
          <dd className="quote__figure">
            <Flap value={typeset(tile.text)} className="flap--head" />
          </dd>
          {tile.note !== null && <dd className="quote__note">{typeset(tile.note)}</dd>}
          {tile.past && <dd className={`quote__past${tile.past.below ? ' is-below' : ''}`}>{typeset(tile.past.text)}</dd>}
        </div>
      ))}
    </dl>
  );
}

/**
 * The answers strip (phones): the position at the page's amount and leverage in three ruled lines,
 * what it pays, what it costs to open and the nearest liquidation, with a jump down to the
 * calculator. The same position view as "Try it", so it answers to the slider too. Red for a losing
 * net APR, a warned opening cost and a tight liquidation.
 */
function Answers({ position }: { position: LoopReadyView['position'] }) {
  const cost = position.openingCost;
  const nearest = position.liquidations.reduce<LoopReadyView['position']['liquidations'][number] | null>(
    (least, risk) => (least === null || (risk.buffer ?? Infinity) < (least.buffer ?? Infinity) ? risk : least),
    null,
  );
  return (
    <section className="answers" aria-label={position.heading}>
      <p className="answers__head" aria-hidden="true">
        <span>{position.heading}</span>
        <span>
          {position.amount.shown} <span className="headline__keep">{position.amount.symbol}</span> · {position.leverage.text}
        </span>
      </p>
      <dl className="answers__list">
        <div className={`answer answer--net${!position.tooLarge && position.netAprValue < 0 ? ' is-risk' : ''}`}>
          <dt className="answer__label">{position.netApr.label}</dt>
          <dd className="answer__figure">
            <Flap value={typeset(position.netApr.text)} className="flap--head" />
          </dd>
        </div>
        {cost && (
          <div className={`answer${cost.warning ? ' is-risk' : ''}`}>
            <dt className="answer__label">{cost.label}</dt>
            <dd className="answer__figure">
              <Flap value={typeset(cost.text)} className="flap--head" />
            </dd>
          </div>
        )}
        {nearest && (
          <div className={`answer${nearest.tight ? ' is-risk' : ''}`}>
            <dt className="answer__label">
              <KeepCase>{nearest.label}</KeepCase>
            </dt>
            <dd className="answer__figure">
              <Flap value={typeset(nearest.text)} className="flap--head" />
            </dd>
          </div>
        )}
      </dl>
      <a className="answers__jump" href="#position-title">
        {ARTICLE_WORDS.tryIt}
        <Icon name="arrow-down" className="answers__arrow" />
      </a>
    </section>
  );
}

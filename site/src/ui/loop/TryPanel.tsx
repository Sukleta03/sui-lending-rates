import { useMemo, type CSSProperties, type ReactNode } from 'react';
import type { SiteRates } from '../../core/backend.ts';
import { useRates } from '../../core/data/store.ts';
import type { LoopReadyView } from '../../core/views/loop/page.ts';
import { loopPageShare } from '../../core/views/page-share.ts';
import { pageRates } from '../../lib/page-rates.ts';
import { typeset } from '../../lib/typeset.ts';
import AmountNote from '../AmountNote.tsx';
import Figure from '../Figure.tsx';
import Flap from '../Flap.tsx';
import HealthMark from '../HealthMark.tsx';
import { Icon } from '../Icon.tsx';
import { InkButton } from '../Links.tsx';
import { AppIcon, CoinIcon, LogoName } from '../Logo.tsx';
import RuledSlider from '../RuledSlider.tsx';
import { KeepCase } from '../Type.tsx';
import Share from '../share/Share.tsx';
import { ARTICLE_WORDS } from './LoopArticle.words.ts';
import { Quotes } from './LoopHead.tsx';
import { ruleOf } from './slideRule.ts';

/** Characters of the net APR figure ("54.11") set at full size; a longer one is scaled down to this width. */
const NET_FIGURE_CHARS = 5;

/**
 * "Try it": the working calculator of the position, its figures and the buttons that open the apps.
 */
export default function TryPanel({
  view,
  rates,
  setAmountText,
  setLeverage,
}: {
  view: LoopReadyView;
  rates: SiteRates;
  setAmountText: (raw: string) => void;
  setLeverage: (wanted: number) => void;
}) {
  const { tiles, position } = view;
  const { leverage, amount } = position;

  // The slide rule's lower scale and bands: the APR at each whole leverage, the health's stretches.
  const rule = useMemo(() => ruleOf(view.id, rates, leverage.max), [view.id, rates, leverage.max]);

  const cost = position.openingCost;
  // The swap's warning stands on the whole cost, or on its swap part when the cost is split.
  const costWarning = cost ? (cost.warning ?? (cost.breakdown?.quoted ? cost.breakdown.swapWarning : null)) : null;
  // Client-computed figures can be negative: every one goes through typeset (a true minus).
  const netText = typeset(position.netApr.text).replace(/%$/, '');

  return (
    <section className="article__try try" aria-labelledby="position-title">
      <span className="try__scissors" aria-hidden="true">
        <Icon name="scissors" />
      </span>
      <header className="try__head">
        <p className="try__kicker">{ARTICLE_WORDS.tryIt}</p>
        <h2 className="try__title" id="position-title">
          {position.heading}
        </h2>
        <span className="try__pill">{position.pill}</span>
      </header>

      <div className="try__main">
        <div className="try__top">
        {/* A long figure (a huge amount can drive the rate to −233.78%) is set smaller, so the amount stays beside it. */}
        <div
          className="try__net"
          style={netText.length > NET_FIGURE_CHARS ? ({ '--fit': (NET_FIGURE_CHARS / netText.length).toFixed(3) } as CSSProperties) : undefined}
        >
          <Figure
            value={netText}
            label={position.tooLarge ? position.tooLarge.text : typeset(position.netApr.text)}
            unit={position.tooLarge ? '' : '%'}
            before={position.netApr.label}
            size="section"
            plates
            risk={!position.tooLarge && position.netAprValue < 0}
          />
          {position.netApr.note && <p className="try__note">{position.netApr.note}</p>}
        </div>

        <div className="try__amount">
          <label className="try__label" htmlFor="loop-amount">
            {amount.label}
          </label>
          <div className="try__field">
            <CoinIcon symbol={amount.symbol} size="m" decorative />
            <input
              id="loop-amount"
              className="try__input"
              inputMode="decimal"
              autoComplete="off"
              spellCheck={false}
              value={amount.text}
              aria-describedby="loop-amount-note"
              onChange={(event) => setAmountText(event.target.value)}
            />
            <span className="try__symbol">{amount.symbol}</span>
          </div>
          <p className="try__usd">
            {ARTICLE_WORDS.approx} <Flap value={amount.usdText} className="flap--data" />
          </p>
          <AmountNote id="loop-amount-note" note={amount.note} refusals={amount.refusals} />
        </div>
        </div>
        {position.netApr.warning && (
          <p className="try__warning" role="status">
            {typeset(position.netApr.warning)}
          </p>
        )}
        {position.tooLarge && (
          <div className="try__over">
            <p className="try__warning" role="status">
              {position.tooLarge.text}
            </p>
            {position.tooLarge.fill && (
              <button type="button" className="try__fill" onClick={() => setAmountText(position.tooLarge!.fill!.amountText)}>
                {position.tooLarge.fill.label}
              </button>
            )}
          </div>
        )}

        <RuledSlider
          id="loop-leverage"
          label={leverage.label}
          min={leverage.min}
          max={leverage.max}
          step={leverage.step}
          keyStep={0.1}
          pageStep={1}
          value={leverage.value}
          valueText={leverage.text}
          onChange={setLeverage}
          marks={rule.marks}
          scale={{ label: ARTICLE_WORDS.scale, marks: rule.scale }}
          zones={rule.zones}
        />
        {leverage.note !== null && (
          <p className="try__note" role="status">
            {leverage.note}
          </p>
        )}
        {position.plainText !== null && (
          <p className="try__note" role="status">
            {typeset(position.plainText)}
          </p>
        )}
        {/* Phones: the figures at the highest leverage move here, under the rule they end. */}
        <div className="try__quotes">
          <p className="try__subhead">{ARTICLE_WORDS.quotes}</p>
          <Quotes tiles={tiles} />
        </div>
      </div>

      <dl className="try__facts">
        <Fact label={position.earn.label}>
          <span className="fact__figure">
            <Flap value={typeset(position.earn.text)} className="flap--head" />
          </span>
          {position.earn.usdText !== null && (
            <span className="fact__note">
              <Flap value={typeset(position.earn.usdText)} className="flap--data" />
            </span>
          )}
        </Fact>
        {cost && (
          <Fact label={cost.label}>
            <span className={`fact__figure${cost.warning ? ' is-risk' : ''}`}>
              <Flap value={typeset(cost.text)} className="flap--head" />
            </span>
            {/* A block, so text readers get it on its own line: with no swap the cost and its fee are the same figure. */}
            {cost.breakdown && (
              <div className="fact__note">
                {cost.breakdown.quoted ? (
                  <>
                    {typeset(cost.breakdown.borrowFeeText)}
                    {cost.breakdown.joiner}
                    {typeset(cost.breakdown.swapText)}
                  </>
                ) : (
                  cost.breakdown.text
                )}
              </div>
            )}
            {cost.closingHint && <span className="fact__note fact__note--close">{typeset(cost.closingHint)}</span>}
            {costWarning && (
              <span className="fact__warning" role="status">
                {typeset(costWarning)}
              </span>
            )}
          </Fact>
        )}
        {position.payback && (
          <Fact label={position.payback.label}>
            <span className={`fact__line${position.payback.risk ? ' is-risk' : ''}`}>
              <Flap value={typeset(position.payback.text)} className="flap--data" />
            </span>
            <span className="fact__note">{typeset(position.payback.note)}</span>
            {position.payback.warning && (
              <span className="fact__warning" role="status">
                {position.payback.warning}
              </span>
            )}
          </Fact>
        )}
        <Fact label={position.health.label}>
          <span className={`fact__figure fact__health is-${position.health.tone}`}>
            <Flap value={position.health.text} className="flap--head" />
            <HealthMark tone={position.health.tone} word />
          </span>
          <span className="fact__note">{position.health.note}</span>
        </Fact>
        {position.liquidations.map((risk) => (
          <Fact key={risk.key} label={risk.label} small>
            <span className={`fact__line${risk.tight ? ' is-risk' : ''}`}>
              <Flap value={typeset(risk.text)} className="flap--data" />
            </span>
            {risk.note && <span className="fact__note">{risk.note}</span>}
            {risk.details.map((line) => (
              <span key={line} className="fact__note fact__note--close">
                {typeset(line)}
              </span>
            ))}
          </Fact>
        ))}
      </dl>

      <div className="try__spread">
        <h3 className="try__subhead">{position.spreadHeading}</h3>
        <ul className="spread" role="list">
          {position.spread.map((app) => (
            <li key={app.protocol} className="spread__app">
              <p className="spread__name">
                <LogoName href={app.href} className="hit" icon={<AppIcon protocol={app.protocol} size="s" decorative />}>
                  {app.name}
                </LogoName>
              </p>
              <ul className="spread__lines" role="list">
                {app.lines.map((line) => (
                  <li key={line.key} className={`spread__line spread__line--${line.side}`}>
                    <span className="spread__label">{line.label}</span>
                    <Flap value={line.text} className="flap--data spread__amount" />
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ul>
      </div>

      <div className="try__open">
        <ul className="try__buttons" role="list">
          {position.open.map((link) => (
            <li key={link.protocol}>
              <InkButton href={link.href} external>
                {link.text}
              </InkButton>
            </li>
          ))}
          {/* No yield is given for an amount that does not fit, so there is none to share. */}
          {!position.tooLarge && (
            <li>
              <LoopShare view={view} rates={rates} />
            </li>
          )}
        </ul>
        <p className="try__fine">{position.openFine}</p>
      </div>
    </section>
  );
}

function Fact({ label, children, small = false }: { label: string; children: ReactNode; small?: boolean }) {
  return (
    <div className={`fact${small ? ' fact--small' : ''}`}>
      <dt className="fact__label">
        <KeepCase>{label}</KeepCase>
      </dt>
      <dd className="fact__value">{children}</dd>
    </div>
  );
}

/**
 * The position's "Share": the card, the words and the link of the position as the page shows it,
 * at the rates' time (read here, so a refresh of the time alone redraws this button, not the page).
 */
function LoopShare({ view, rates }: { view: LoopReadyView; rates: SiteRates }) {
  const atMs = useRates(pageRates()).updatedAtMs;
  const make = (showAmounts: boolean) =>
    loopPageShare(view, rates, {
      pathname: window.location.pathname,
      // The fallback page (`/loop?s=<id>`) names its loop in the address: the link keeps it.
      loopParam: new URLSearchParams(window.location.search).get('s'),
      atMs,
      showAmounts,
    });
  return <Share make={make} />;
}

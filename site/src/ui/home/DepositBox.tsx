import type { ReactNode } from 'react';
import { navLinks } from '../../core/views/chrome.ts';
import { EARN_HERO, EARN_RATES_SECTION, EARN_STEPS, RATE_CARD_TEXT } from '../../core/views/earn/copy.ts';
import { useRateCards } from '../../core/views/earn/hooks.ts';
import { CALL_TO_ACTION } from '../../core/views/home/copy.ts';
import { pageRates } from '../../lib/page-rates.ts';
import { typeset } from '../../lib/typeset.ts';
import Clipping from '../Clipping.tsx';
import Flap from '../Flap.tsx';
import { JumpLink } from '../Links.tsx';
import { CoinIcon } from '../Logo.tsx';
import SplitBar, { splitParts } from '../SplitBar.tsx';
import './DepositBox.css';

/**
 * The way to the plain deposit rates, printed as a clipping from the deposit pages: the home view's
 * question (CALL_TO_ACTION) as its headline with the jump line under it, and beside them a coin
 * index, "Best rates right now" (rateCardsView, the largest coins): each coin in the condensed
 * face, its best rate and app, a bar of the rate's parts (interest in ink, bonus rewards in blue,
 * named in the key over the index) and the core's split in words. Under the jump line the deposit
 * page's own "Three steps, no sign-up" (EARN_STEPS) is set as a numbered column (three columns
 * across on a tablet, stacked on a phone: every sentence at every width), and its three promises
 * (EARN_HERO.trust) close the column on a rule, level with the foot of the index.
 * Follows the 60 s refresh.
 */

/** The key's words: the parts of a rate, as the split text names them (price growth only when a coin shown has it). */
const SPLIT_KEY = [
  { tone: 'ink', text: 'Interest' },
  { tone: 'blue', text: 'Bonus rewards' },
  { tone: 'sui', text: 'Price growth' },
] as const;

/** A coin's index entry (logo, symbol, kind): one link to the coin's page when it has one. */
function CoinEntry({ href, children }: { href: string | null; children: ReactNode }) {
  return href ? (
    <a className="deposit__coin hit" href={href}>
      {children}
    </a>
  ) : (
    <span className="deposit__coin">{children}</span>
  );
}

export default function DepositBox() {
  const cards = useRateCards(pageRates());
  const scale = Math.max(0, ...cards.map((card) => card.apr));
  const growth = cards.some((card) => card.split.hasGrowth);
  const section = navLinks('loops').find((link) => link.href === CALL_TO_ACTION.href)?.label;

  return (
    <Clipping label={section} className="deposit">
      <div className="deposit__grid">
        <div className="deposit__ask">
          <h2 className="deposit__heading">{CALL_TO_ACTION.heading}</h2>
          <JumpLink href={CALL_TO_ACTION.href}>
            {CALL_TO_ACTION.label}
          </JumpLink>
          <div className="deposit__steps">
            <h3 className="deposit__steps-head">{EARN_STEPS.heading}</h3>
            <ol className="deposit__step-list" role="list">
              {EARN_STEPS.steps.map((step) => (
                <li key={step.number} className="deposit__step">
                  <span className="deposit__step-number" aria-hidden="true" data-n={step.number} />
                  <span className="deposit__step-words">
                    <strong className="deposit__step-title">
                      <span className="sr-only">{step.number}. </span>
                      {step.title}
                    </strong>{' '}
                    <span className="deposit__step-text">{typeset(step.text)}</span>
                  </span>
                </li>
              ))}
            </ol>
          </div>
          <p className="deposit__trust parted">
            {EARN_HERO.trust.map((promise) => (
              <span key={promise}>{promise}</span>
            ))}
          </p>
        </div>
        <div>
          <div className="deposit__head">
            <h3 className="deposit__caption">{EARN_RATES_SECTION.heading}</h3>
            <ul className="deposit__key" role="list" aria-hidden="true">
              {SPLIT_KEY.filter((part) => growth || part.tone !== 'sui').map((part) => (
                <li key={part.tone} className={`deposit__swatch deposit__swatch--${part.tone}`}>
                  {part.text}
                </li>
              ))}
            </ul>
          </div>
          <ol className="deposit__list" role="list">
            {cards.map((card) => (
              <li key={card.symbol} className="deposit__row">
                <CoinEntry href={card.coinHref}>
                  <CoinIcon symbol={card.symbol} size="m" decorative />
                  <span className="deposit__symbol">{card.symbol}</span>
                  <span className="deposit__kind">{card.kindText}</span>
                </CoinEntry>
                <span className="deposit__rate">
                  <span className="deposit__apr">
                    <Flap value={`${card.aprText}%`} className="flap--data" />
                  </span>{' '}
                  <span className="deposit__on">
                    {RATE_CARD_TEXT.aYearOn}{' '}
                    {card.appHref ? (
                      <a className="deposit__app hit" href={card.appHref}>
                        {card.appName}
                      </a>
                    ) : (
                      <span className="deposit__app">{card.appName}</span>
                    )}
                  </span>
                </span>
                <SplitBar className="deposit__bar" scale={scale} parts={splitParts(card.split, growth)} />
                <span className="deposit__split">{typeset(card.split.text)}</span>
                {card.large && <span className="deposit__note">{typeset(card.large.text)}</span>}
                {card.coinNotes.map((note) => (
                  <span key={note} className="deposit__note">
                    {typeset(note)}
                  </span>
                ))}
              </li>
            ))}
          </ol>
        </div>
      </div>
    </Clipping>
  );
}

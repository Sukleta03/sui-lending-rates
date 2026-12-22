import { useEffect, useMemo, useRef, useState } from 'react';
import type { SiteHistory, SiteRates } from '../../core/backend.ts';
import { useHistory, useRatesData } from '../../core/data/store.ts';
import { navLinks } from '../../core/views/chrome.ts';
import { GROUP_BLOCK_WORDS } from '../../core/views/home/copy.ts';
import { useGroupBlocks } from '../../core/views/home/hooks.ts';
import type { GroupBlock, SoloBlock } from '../../core/views/home/view.ts';
import { COLUMNS, groupById, groupPageView, SIZE_COLUMN_LABEL, tableFinePrint, type LoopRow } from '../../core/views/loop-table.ts';
import { type PastAverage, pastText } from '../../core/views/loop/history.ts';
import { depositId } from '../../lib/charts.ts';
import { familyLeads, familySeries, soloSeries, type FamilySeries } from '../../lib/edition.ts';
import { pageRates } from '../../lib/page-rates.ts';
import { publishHistory } from '../../lib/store.ts';
import { typeset } from '../../lib/typeset.ts';
import { useSeen } from '../../motion/active.ts';
import { Annotation } from '../Annotation.tsx';
import AprFigure from '../Figure.tsx';
import Flap from '../Flap.tsx';
import HealthMark from '../HealthMark.tsx';
import { Icon, Txt } from '../Icon.tsx';
import { AppNames, JumpLink } from '../Links.tsx';
import { AppLogos, FamilyCoins } from '../FamilyLogos.tsx';
import { coinNames, CoinIcon, LogoRow } from '../Logo.tsx';
import Sparkline from '../Sparkline.tsx';
import { Deck, Headline, Kicker } from '../Type.tsx';
import './FrontPage.css';

/**
 * The front page's stories: one per family of coins, in the order the home view returns them.
 * The first is the lead (gigantic split-flap figure printed from two plates, deck, facts, the loop
 * behind the figure, the blue-pencil note on what the figure assumes), the next three are the
 * secondary stories (smaller flaps, the best loop's daily history, logos, a jump line), any others
 * are briefs; the index lists every family and the other sections (last in reading order, set in
 * the lead's right-hand column on wide screens). Follows the 60 s refresh: every figure that
 * changes flaps. The history is fetched once the secondary stories come into view; until then the
 * charts show the history the page was built with.
 */

const HEALTH_LABEL = COLUMNS.find((column) => column.id === 'health')!.label;
/** Design words of a family of one coin. */
const SOLO_WORDS = { kicker: 'Plain deposit, no loop', on: 'on', rates: 'deposit rates', noHistory: 'There is no history for this deposit yet.' } as const;
const APR_LABEL = COLUMNS.find((column) => column.id === 'apr')!.label;
const LEVERAGE_LABEL = COLUMNS.find((column) => column.id === 'leverage')!.label;

export default function FrontPage({
  series: built,
  averages,
}: {
  series: Record<string, FamilySeries>;
  /** The loops' averages of the last 90 days, from the build. */
  averages: Record<string, PastAverage>;
}) {
  const initial = pageRates();
  const rates = useRatesData(initial);
  const view = useGroupBlocks(initial);
  const leads = useMemo(() => familyLeads(rates), [rates]);
  const [history, setHistory] = useState<SiteHistory | null | undefined>(undefined);
  const seconds = useRef<HTMLDivElement>(null);
  const seen = useSeen(seconds, '0px 0px 200px 0px');

  const series = useMemo(() => (history ? { ...familySeries(rates, history), ...soloSeries(rates, history) } : built), [history, rates, built]);

  if (view.blocks.length === 0) {
    return (
      <div className="front">
        <section className="front__lead lead lead--empty" aria-labelledby="lead-empty">
          <Kicker as="h2">
            <span id="lead-empty">{navLinks('loops')[0]!.label}</span>
          </Kicker>
          <p className="lead__empty">{view.emptyText}</p>
        </section>
        <IndexBox blocks={[]} />
      </div>
    );
  }

  const [lead, ...rest] = view.blocks;
  const secondary = rest.slice(0, 3);
  const briefs = rest.slice(3);
  // Families of one coin have no loop: their deposits, with their own history, take the places left in the row.
  const solos = view.solos.slice(0, 3 - secondary.length);

  /** The history of a family's best loop or deposit: the one behind its figure now, or nothing yet. */
  const pointsOf = (familyId: string, loopId: string | undefined) => {
    const found = series[familyId];
    if (found && found.loopId === loopId) return found.points;
    return history === null ? null : undefined;
  };

  return (
    <div className="front">
      {seen && <HistoryLoader onLoad={setHistory} />}
      <LeadStory block={lead!} row={leads.get(lead!.id)?.row ?? null} averages={averages} rates={initial} />
      {secondary.length + solos.length > 0 && (
        <div className="front__seconds" ref={seconds}>
          {secondary.map((block, i) => (
            <Story key={block.id} block={block} row={leads.get(block.id)?.row ?? null} points={pointsOf(block.id, leads.get(block.id)?.loopId)} order={i} rates={initial} />
          ))}
          {solos.map((solo, i) => (
            <SoloStory key={solo.id} solo={solo} points={pointsOf(solo.id, depositId(solo.protocol, solo.symbol))} order={secondary.length + i} />
          ))}
        </div>
      )}
      {briefs.length > 0 && (
        <ul className="front__briefs" role="list">
          {briefs.map((block) => (
            <li key={block.id}>
              <Brief block={block} />
            </li>
          ))}
        </ul>
      )}
      <IndexBox blocks={view.blocks} />
    </div>
  );
}

/** Fetches the history (core's useHistory) once mounted and hands it up; publishes the edition's epoch. */
function HistoryLoader({ onLoad }: { onLoad: (history: SiteHistory | null) => void }) {
  const history = useHistory();
  useEffect(() => {
    if (history === undefined) return;
    publishHistory(history);
    onLoad(history);
  }, [history, onLoad]);
  return null;
}

/**
 * "Up to 75.72% APR" on flaps; the words are the home view's. The numerals stand in one column, the
 * % sign and the word APR in a narrow second column beside them: the sign hung from the top of the
 * figures, the word on their baseline, a fixed gap from the last digit at every size.
 */
function Figure({ block, size, delay, plates = false }: { block: Pick<GroupBlock, 'aprText'>; size: 'lead' | 'story' | 'brief'; delay: number; plates?: boolean }) {
  // The lead rattles with the load; the figures below it, the first time they are on screen.
  return (
    <AprFigure
      value={block.aprText}
      before={GROUP_BLOCK_WORDS.aprBefore}
      after={GROUP_BLOCK_WORDS.aprAfter}
      size={size}
      mount={size === 'lead' ? true : 'view'}
      delay={delay}
      plates={plates}
    />
  );
}

/** "up to ×12.7 · 90 loops": the family's facts in the home view's words. */
function Facts({ block, count = true }: { block: GroupBlock; count?: boolean }) {
  return (
    <p className={count ? 'facts parted' : 'facts'}>
      <span>
        {GROUP_BLOCK_WORDS.leveragePrefix}
        <strong>{block.maxLeverageText}</strong>
      </span>
      {count && <span>{block.loopCountText}</span>}
    </p>
  );
}

/** Design words: what the lead's counts count (the figures are the home view's). */
const COUNT_WORDS = { coin: ['coin', 'coins'], app: ['app', 'apps'] } as const;
const counted = (n: number, [one, many]: readonly [string, string]) => (n === 1 ? one : many);

/**
 * The lead's facts set as a strip of four ruled figures, like the key numbers of a market report:
 * the family's highest leverage, its loops, its coins and its apps, the last two with their logos
 * under them. Every figure flaps when a refresh changes it.
 */
function LeadFacts({ block }: { block: GroupBlock }) {
  return (
    <dl className="keyfacts">
      <div className="keyfacts__item">
        <dt className="keyfacts__label">{LEVERAGE_LABEL}</dt>
        <dd className="keyfacts__figure">
          <span className="sr-only">{GROUP_BLOCK_WORDS.leveragePrefix}</span>
          {/* The condensed face's × is a small mark: the sign is set in the data face, the figure flaps.
              The sign is real text and the flap reads the number alone, so "×12.7" is printed once. */}
          {block.maxLeverageText.startsWith('×') ? (
            <>
              <span className="keyfacts__times">×</span>
              <Flap value={block.maxLeverageText.slice(1)} className="flap--head" />
            </>
          ) : (
            <Flap value={block.maxLeverageText} className="flap--head" />
          )}
        </dd>
      </div>
      <div className="keyfacts__item">
        <dt className="keyfacts__label">{block.loopsWord}</dt>
        <dd className="keyfacts__figure">
          <Flap value={String(block.loopCount)} label={block.loopCountText} className="flap--head" />
        </dd>
      </div>
      <div className="keyfacts__item keyfacts__item--coins">
        <dt className="keyfacts__label">{counted(block.symbols.length, COUNT_WORDS.coin)}</dt>
        <dd className="keyfacts__figure">
          <Flap value={String(block.symbols.length)} className="flap--head" />
        </dd>
        <dd className="keyfacts__logos">
          <LogoRow stack more={block.moreText} label={block.symbols.join(', ')} caption={coinNames(block.shownSymbols)}>
            {block.shownCoins.map((coin) => (
              <CoinIcon key={coin.symbol} symbol={coin.symbol} size="s" href={coin.href} />
            ))}
          </LogoRow>
        </dd>
      </div>
      <div className="keyfacts__item keyfacts__item--apps">
        <dt className="keyfacts__label">{counted(block.apps.length, COUNT_WORDS.app)}</dt>
        <dd className="keyfacts__figure">
          <Flap value={String(block.apps.length)} className="flap--head" />
        </dd>
        <dd className="keyfacts__logos">
          <AppLogos apps={block.apps} max={5} />
        </dd>
      </div>
    </dl>
  );
}

/** The coins and apps of a family, as logos. */
function Logos({ block }: { block: GroupBlock }) {
  return (
    <span className="logos">
      <FamilyCoins block={block} />
      <AppLogos apps={block.apps} max={5} />
    </span>
  );
}

const jumpTexts = new Map<string, string>();

/** "All Stablecoin loops": the heading of the family page's table, which does not change with the rates. */
function jumpText(block: GroupBlock, rates: SiteRates): string {
  let text = jumpTexts.get(block.id);
  if (text === undefined) {
    text = groupById(block.id) ? groupPageView(block.id, rates).tableHeading : block.title;
    jumpTexts.set(block.id, text);
  }
  return text;
}

/** "All Stablecoin loops →": the jump to the family's page. */
function Jump({ block, rates }: { block: GroupBlock; rates: SiteRates }) {
  const text = jumpText(block, rates);
  return <JumpLink href={block.href}>{text}</JumpLink>;
}

function LeadStory({ block, row, averages, rates }: { block: GroupBlock; row: LoopRow | null; averages: Record<string, PastAverage>; rates: SiteRates }) {
  const blurb = groupById(block.id)?.blurb;
  return (
    <article className="front__lead lead" aria-labelledby={`story-${block.id}`}>
      <header className="lead__head">
        <Kicker>{block.loopCountText}</Kicker>
        <Headline level={2} size="lead" shared={`family-${block.id}`} id={`story-${block.id}`}>
          <a href={block.href}>{block.title}</a>
        </Headline>
      </header>
      <div className="lead__figure">
        <Figure block={block} size="lead" delay={60} plates />
        <div className="lead__note">
          <Annotation kind="arrow" direction="up-left" className="lead__arrow" delay={900} />
          <p>{typeset(tableFinePrint())}</p>
        </div>
      </div>
      <div className="lead__story">
        <div className="lead__words">
          {blurb && <Deck size="m">{blurb}</Deck>}
          <LeadFacts block={block} />
          <Jump block={block} rates={rates} />
        </div>
        {row && <LoopBox row={row} past={averages[row.id] ? pastText(averages[row.id]!) : null} />}
      </div>
    </article>
  );
}

/** The loop behind a family's figure, set as a small data box. */
function LoopBox({ row, past }: { row: LoopRow; past: { text: string; below: boolean } | null }) {
  return (
    <div className="loopbox">
      <p className="loopbox__label">
        {row.tag} · <AppNames apps={row.apps} />
      </p>
      <a className="loopbox__title" href={row.href}>
        <span data-shared="loop-title">
          <Txt>{row.title}</Txt>
        </span>
        <Icon name="arrow-right" className="loopbox__arrow" />
      </a>
      <dl className="loopbox__figures">
        <div>
          <dt>{APR_LABEL}</dt>
          <dd>
            <Flap value={`${row.aprText}%`} className="flap--data" />
          </dd>
        </div>
        <div>
          <dt>{LEVERAGE_LABEL}</dt>
          <dd>
            <Flap value={row.leverageText} className="flap--data" />
          </dd>
        </div>
        <div>
          <dt>{HEALTH_LABEL}</dt>
          <dd className={`tone tone--${row.tone}`}>
            <Flap value={row.healthText} className="flap--data" />
            <HealthMark tone={row.tone} />
          </dd>
        </div>
        <div>
          <dt>{SIZE_COLUMN_LABEL}</dt>
          <dd>{row.sizeText}</dd>
        </div>
      </dl>
      <p className="loopbox__plain">
        {past && (
          <>
            <span className={past.below ? 'tone--tight' : undefined}>{typeset(past.text)}</span> ·{' '}
          </>
        )}
        {row.plainText}
      </p>
    </div>
  );
}

function Story({ block, row, points, order, rates }: { block: GroupBlock; row: LoopRow | null; points: Array<[number, number]> | null | undefined; order: number; rates: SiteRates }) {
  const blurb = groupById(block.id)?.blurb;
  return (
    <article className="story" aria-labelledby={`story-${block.id}`}>
      <Kicker>{block.loopCountText}</Kicker>
      <Headline level={2} size="story" caps shared={`family-${block.id}`} id={`story-${block.id}`}>
        <a href={block.href}>{block.title}</a>
      </Headline>
      <Figure block={block} size="story" delay={order * 120} />
      <Facts block={block} count={false} />
      {blurb && <Deck size="s">{blurb}</Deck>}
      <Sparkline points={points} days={90} title={row ? <Txt>{row.title}</Txt> : undefined} />
      <Logos block={block} />
      <Jump block={block} rates={rates} />
    </article>
  );
}

/** A family of one coin: what its plain deposit pays and paid, and why there is no loop of it. */
function SoloStory({ solo, points, order }: { solo: SoloBlock; points: Array<[number, number]> | null | undefined; order: number }) {
  return (
    <article className="story" aria-labelledby={`story-${solo.id}`}>
      <Kicker>{SOLO_WORDS.kicker}</Kicker>
      <Headline level={2} size="story" caps id={`story-${solo.id}`}>
        <a href={solo.href}>{solo.title}</a>
      </Headline>
      <Figure block={solo} size="story" delay={order * 120} />
      <p className="facts">
        <span>
          {SOLO_WORDS.on} <strong>{solo.appName}</strong>
        </span>
      </p>
      <Deck size="s">{typeset(solo.reason)}</Deck>
      <Sparkline points={points} days={90} title={`${solo.symbol} ${SOLO_WORDS.on} ${solo.appName}`} emptyText={SOLO_WORDS.noHistory} />
      <span className="logos">
        <LogoRow stack label={solo.symbol} caption={coinNames([solo.symbol])}>
          <CoinIcon symbol={solo.symbol} size="m" href={solo.href} />
        </LogoRow>
        <AppLogos apps={solo.apps} max={5} />
      </span>
      <JumpLink href={solo.href}>{`${solo.symbol} ${SOLO_WORDS.rates}`}</JumpLink>
    </article>
  );
}

function Brief({ block }: { block: GroupBlock }) {
  return (
    <article className="brief" aria-labelledby={`story-${block.id}`}>
      <Headline level={2} size="brief" caps shared={`family-${block.id}`} id={`story-${block.id}`}>
        <a href={block.href}>{block.title}</a>
      </Headline>
      <Figure block={block} size="brief" delay={0} />
      <Facts block={block} />
    </article>
  );
}

/** The index: every family with its figure, then the other sections of the paper. */
function IndexBox({ blocks }: { blocks: GroupBlock[] }) {
  const sections = navLinks('loops').filter((link) => !link.current);
  return (
    <nav className="front__index index" aria-labelledby="index-title">
      <h2 className="index__title" id="index-title">
        Index
      </h2>
      {blocks.length > 0 && (
        <ol className="index__families" role="list">
          {blocks.map((block) => (
            <li key={block.id}>
              <a href={block.href} className="index__family">
                <span className="index__name">{block.name}</span>
                <span className="index__dots" aria-hidden="true" />
                <span className="index__apr">
                  <Flap value={block.aprText} className="flap--data" />%
                </span>
                <span className="index__meta">
                  {GROUP_BLOCK_WORDS.leveragePrefix}
                  {block.maxLeverageText} · {block.loopCountText}
                </span>
              </a>
            </li>
          ))}
        </ol>
      )}
      <ul className="index__sections" role="list">
        {sections.map((link) => (
          <li key={link.href}>
            <a href={link.href} className="index__section">
              <span>{link.label}</span>
              <Icon name="arrow-right" />
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}

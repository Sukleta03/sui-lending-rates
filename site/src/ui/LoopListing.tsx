import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { COLUMNS, HEALTH_LEGEND, loopCountText, SIZE_COLUMN_LABEL, SORT_VALUE, TOO_LARGE_TEXT, type LoopRow, type SortKey } from '../core/views/loop-table.ts';
import { type PastAverage, pastText } from '../core/views/loop/history.ts';
import { typeset } from '../lib/typeset.ts';
import Flap from './Flap.tsx';
import HealthMark from './HealthMark.tsx';
import { Txt } from './Icon.tsx';
import ListingTable, { type ListingColumn } from './ListingTable.tsx';
import { CoinIcon, LogoRow } from './Logo.tsx';
import './LoopListing.css';

/**
 * LoopListing: loops as a market table, the core's row view per line. Each row is two lines: the
 * coins' logos and the pair, then the family, the kind of loop and the apps; the APR, then what a
 * plain deposit pays. Sorts by the core's columns, highest first (head click; FLIP reorder and the
 * APR flap come from ListingTable). The row's link holds the pair and the meta line (its words name
 * the apps). On phones each row is a listed entry: pair and APR, then
 * "×6.0 · health 1.04 ▮▯▯ at −4.13% · fits up to $18K", then "90-day avg 12.86% · deposit pays
 * 23.24%" (the average in red where a plain deposit paid more over the same days), then "Loop in one
 * app · NAVI".
 * A row may carry the name of its family for listings that mix families. `notes` draws pen notes
 * over column heads (by column id: 'apr', 'leverage', 'health', 'size').
 *
 *   <LoopListing caption="Top loops of each family" rows={rows} />
 */

export type ListedLoop = LoopRow & {
  family?: string;
  /** What it paid on average over the last 90 days (`pastText`); `below`: a plain deposit paid more over the same days. */
  past?: { text: string; below: boolean };
};

/** Rows with the averages a page carries from the build (`pastAverages`), where there is one. */
export function withPast<Row extends LoopRow>(rows: Row[], averages: Record<string, PastAverage>): Array<Row & Pick<ListedLoop, 'past'>> {
  return rows.map((row) => (averages[row.id] ? { ...row, past: pastText(averages[row.id]!) } : row));
}

/** Design words of the listing. */
const LISTING_WORDS = {
  /** Before the count on the fold button of phones and tablets: "Show all 90 loops". */
  showAll: 'Show all',
} as const;

const columnLabel = (id: SortKey) => COLUMNS.find((column) => column.id === id)!.label;

/** The words the phone's fact line puts before a figure: the column's own label, shortened. */
const PHONE_LABELS = { leverage: null, health: 'health', size: SIZE_COLUMN_LABEL.toLowerCase() } as const;

export default function LoopListing({
  rows,
  caption,
  emptyText = null,
  notes = {},
  sort: sortBy,
  onSort,
  countText,
  aprLabel,
  fold,
  unfolded,
  onUnfold,
  className = '',
}: {
  /** Phones and tablets (up to 1023 px): the first rows, then a "Show all N loops" button. */
  fold?: number;
  /** The fold held by the page (a family page keeps it across Back): open or not, and the button's action. */
  unfolded?: boolean;
  onUnfold?: () => void;
  rows: ListedLoop[];
  caption: string;
  emptyText?: string | null;
  notes?: Partial<Record<'apr' | 'leverage' | 'health' | 'size', ReactNode>>;
  /**
   * Controlled sort (a family page follows the core's `useLoopTable`): `rows` arrive sorted and
   * `onSort` asks for another column. Without it the listing sorts its rows itself.
   */
  sort?: SortKey;
  onSort?: (sort: SortKey) => void;
  /** The first head's words when the core gives them ("12 loops"); counted from the rows otherwise. */
  countText?: string;
  /** The rate column's head when the rows are at another amount than the lists' own. */
  aprLabel?: string;
  className?: string;
}) {
  const [ownSort, setOwnSort] = useState<SortKey>('apr');
  const controlled = sortBy !== undefined && onSort !== undefined;
  const sort = controlled ? sortBy : ownSort;
  const setSort = controlled ? onSort : setOwnSort;
  const sorted = useMemo(() => (controlled ? rows : [...rows].sort((a, b) => SORT_VALUE[sort](b) - SORT_VALUE[sort](a) || 0)), [rows, sort, controlled]);
  const count = countText ?? loopCountText(sorted.length);
  const label = (id: SortKey) => (id === 'apr' && aprLabel) || columnLabel(id);

  const columns: ListingColumn<ListedLoop, SortKey>[] = [
    {
      // The first column's head is the count of rows, as on the family pages.
      id: 'loop',
      label: count,
      title: true,
      span: 5,
      cell: (row) => {
        const apps = row.apps.map((app) => app.name).join(' + ');
        return (
          <div className="loops__loop">
            <span className="loops__logos">
              <LogoRow stack>
                {row.symbols.slice(0, 4).map((symbol) => (
                  <CoinIcon key={symbol} symbol={symbol} size="s" decorative />
                ))}
              </LogoRow>
            </span>
            {/*
              The link holds the pair and, under it, the meta line: family and kind, then the apps, so
              loops of one pair in different apps are told apart by their links' words too. Phones
              leave the meta line to screen readers and print the kind and the apps on the entry's last
              line from a copy outside the link, hidden from screen readers.
            */}
            <a href={row.href} className="loops__title" data-row-link="">
              <span className="loops__pair" data-shared="loop-title">
                <Txt>{row.title}</Txt>
              </span>{' '}
              <span className="loops__meta">
                {[row.family, row.tag].filter(Boolean).map((part) => `${part} · `).join('')}
                {apps}
              </span>
            </a>
            <span className="loops__apps" aria-hidden="true">
              {row.tag} · {apps}
            </span>
          </div>
        );
      },
    },
    {
      id: 'apr',
      label: label('apr'),
      sortable: true,
      align: 'end',
      span: 2,
      phone: 'figure',
      note: notes.apr,
      cell: (row, pulse) => (
        <span className="loops__apr">
          <RowFlap value={row.fits ? `${row.aprText}%` : TOO_LARGE_TEXT} pulse={pulse} className={`flap--data loops__apr-figure${row.fits ? '' : ' is-over'}`} />
          {row.past && <span className={`loops__past${row.past.below ? ' is-below' : ''}`}>{typeset(row.past.text)}</span>}
          <span className="loops__plain">{row.plainText}</span>
        </span>
      ),
    },
    {
      id: 'leverage',
      label: label('leverage'),
      sortable: true,
      align: 'end',
      span: 1.5,
      phoneLabel: PHONE_LABELS.leverage,
      note: notes.leverage,
      cell: (row) => <RowFlap value={row.leverageText} className="flap--data" />,
    },
    {
      id: 'health',
      label: label('health'),
      sortable: true,
      align: 'end',
      span: 2,
      phoneLabel: PHONE_LABELS.health,
      note: notes.health,
      cell: (row) => (
        <span className={`loops__health tone tone--${row.tone}`}>
          <RowFlap value={row.healthText} className="flap--data" />
          <HealthMark tone={row.tone} />
          <span className="loops__fall">{row.fallText}</span>
        </span>
      ),
    },
    {
      id: 'size',
      label: SIZE_COLUMN_LABEL,
      align: 'end',
      span: 1.5,
      phoneLabel: PHONE_LABELS.size,
      note: notes.size,
      cell: (row) => <span>{row.sizeText}</span>,
    },
  ];

  return (
    <ListingTable
      className={`loops ${className}`.trim()}
      caption={caption}
      columns={columns}
      rows={sorted}
      rowKey={(row) => row.id}
      sort={sort}
      onSort={setSort}
      status={`${count}, ${label(sort)} first`}
      emptyText={emptyText}
      fold={fold === undefined ? undefined : { first: fold, text: `${LISTING_WORDS.showAll} ${count}`, open: unfolded, onOpen: onUnfold }}
    />
  );
}

/** The line under a table that explains the health column's marks and figures. */
export function HealthLegend() {
  return (
    <p className="loops__legend">
      {HEALTH_LEGEND.tones.map(({ tone, text }) => (
        <span key={tone} className="loops__legend-item">
          <HealthMark tone={tone} word /> {text}
        </span>
      ))}
      <span className="loops__legend-text">{HEALTH_LEGEND.fall}</span>
    </p>
  );
}

/** How long a row's split-flap stays after its last move before the figure is printed plain again. */
const FLAP_REST_MS = 2000;

/** True when `element` is drawn inside the window (not scrolled away, not folded away). */
function onScreen(element: HTMLElement | null): boolean {
  if (element === null) return false;
  const box = element.getBoundingClientRect();
  return box.width > 0 && box.bottom > 0 && box.top < window.innerHeight;
}

/**
 * A row's figure: printed as plain text (one element, not a span per character: a family's listing
 * has hundreds of rows) while it rests. A hover pulse, or a change of value on screen, puts the
 * split-flap in its place, which flips from the figure that was printed; once still again it is
 * printed plain. A figure off screen takes its new value without moving.
 */
function RowFlap({ value, pulse = 0, className }: { value: string; pulse?: number; className: string }) {
  const plain = useRef<HTMLSpanElement>(null);
  const printed = useRef(value);
  const pulsed = useRef(pulse);
  // While it moves: the figure the flap shows, and the hover count its pulses start from.
  const [flap, setFlap] = useState<{ value: string; since: number } | null>(null);
  if (flap === null && (pulse !== pulsed.current || (value !== printed.current && onScreen(plain.current)))) {
    setFlap({ value: printed.current, since: pulse !== pulsed.current ? pulsed.current : pulse });
  }
  useLayoutEffect(() => {
    printed.current = value;
    pulsed.current = pulse;
    // The flap has mounted on the old figure: now it turns to the new one.
    if (flap !== null && flap.value !== value) setFlap({ ...flap, value });
  }, [value, pulse, flap]);
  useEffect(() => {
    if (flap === null || flap.value !== value) return;
    const timer = window.setTimeout(() => setFlap(null), FLAP_REST_MS);
    return () => window.clearTimeout(timer);
  }, [flap, value, pulse]);
  if (flap === null)
    return (
      <span ref={plain} className={`flap ${className}`}>
        {value}
      </span>
    );
  return <Flap value={flap.value} pulse={pulse - flap.since} className={className} />;
}

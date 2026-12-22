import { useEffect, useId, useMemo, useRef, useState, type CSSProperties, type MouseEvent, type PointerEvent, type ReactNode } from 'react';
import { useFlip } from '../motion/flip.ts';
import { Icon } from './Icon.tsx';
import './ListingTable.css';

/**
 * ListingTable: a table set like the market pages of a paper. Mono figures on hairline rows of two
 * lines (the title and its meta line; a figure and its note), columns measured on the 12-column
 * grid, a head that sticks under the running head with its ink rule, sortable columns that sort
 * highest first (click the head; the arrow stands to the left of right-aligned heads so every head
 * keeps its column's right edge), rows that slide to their new places as opaque plates (FLIP).
 *
 * Under the pointer or keyboard focus one blue highlighter band sweeps behind the whole row from
 * left to right, and the row's figure flaps once (a column's `cell` receives `pulse`). The row's
 * link (mark it `data-row-link`) covers the whole row, so the row is one target of its full height.
 *
 * `fold` (phones and tablets, up to 1023 px, and only once scripts run): after the first rows a full-width button
 * "Show all 90 loops" opens the rest; every row stays in the HTML (no scripts: all are shown) and
 * the fold closes again when the set of rows changes (a filter).
 *
 * Phones: each row becomes a listed entry: the title and the lead figure on line 1, the other
 * figures as one mono line under it (each with its `phoneLabel`), then whatever the cells place
 * after (see LoopListing.css); the sortable heads become one row of sort buttons.
 *
 *   <ListingTable caption="Top loops" columns={columns} rows={rows} rowKey={(r) => r.id}
 *     sort={sort} onSort={setSort} status="11 loops" emptyText={NO_MATCH_TEXT} />
 */

/** A column: one the rows sort by has an id of the table's `Sort`, which a click on its head asks for. */
export type ListingColumn<Row, Sort extends string = string> = ColumnLook<Row> & ({ id: Sort; sortable: true } | { id: string; sortable?: false });

interface ColumnLook<Row> {
  /** The head's words. */
  label: string;
  align?: 'start' | 'end';
  /** The row's title cell: the wide one, holding the row's link (mark the link with data-row-link). */
  title?: boolean;
  /** Width in columns of the 12-column grid. */
  span: number;
  /**
   * On phones: 'title' (line 1, left), 'figure' (line 1, right), 'fact' (the mono line under it),
   * 'none' (left out: its content must be said elsewhere in the row).
   */
  phone?: 'title' | 'figure' | 'fact' | 'none';
  /** Before the value in the phone's fact line; the label when omitted, nothing when null. */
  phoneLabel?: string | null;
  /** A pen note drawn over the head's words (Annotation's PenNote); decorative. */
  note?: ReactNode;
  cell: (row: Row, pulse: number) => ReactNode;
}

export interface ListingTableProps<Row, Sort extends string = string> {
  caption: string;
  columns: ListingColumn<Row, Sort>[];
  rows: Row[];
  rowKey: (row: Row) => string;
  /** The column sorted by. */
  sort?: Sort;
  onSort?: (id: Sort) => void;
  /** Read out when it changes: the count of rows, for instance. */
  status?: string;
  /** Shown in place of rows when there are none. */
  emptyText?: string | null;
  /** Rows that are not links: no pointer, no band, no flap pulse (a plain listing). */
  plain?: boolean;
  /**
   * Phones: show the first rows and a button with `text` that opens the rest. With `open` and
   * `onOpen` the page holds the fold's state (and decides when it closes again).
   */
  fold?: { first: number; text: string; open?: boolean; onOpen?: () => void };
  className?: string;
}

export default function ListingTable<Row, Sort extends string = string>({
  caption,
  columns,
  rows,
  rowKey,
  sort,
  onSort,
  status,
  emptyText,
  plain = false,
  fold,
  className = '',
}: ListingTableProps<Row, Sort>) {
  const body = useRef<HTMLTableSectionElement>(null);
  useFlip(body, rows.map(rowKey).join('|'));
  const bodyId = useId();

  // The fold: closed again whenever the set of rows changes (a filter), not when they are re-sorted;
  // unless the page holds its state.
  const [ownOpen, setOpen] = useState(false);
  const open = fold?.open ?? ownOpen;
  const rowSet = useMemo(() => rows.map(rowKey).sort().join('|'), [rows, rowKey]);
  const shownRowSet = useRef(rowSet);
  useEffect(() => {
    if (shownRowSet.current === rowSet) return;
    shownRowSet.current = rowSet;
    setOpen(false);
  }, [rowSet]);
  const folds = fold !== undefined && rows.length > fold.first;
  const folded = folds && !open;
  const unfold = () => {
    if (fold?.onOpen) fold.onOpen();
    else setOpen(true);
    // Keyboard users go on from the first row that was folded away.
    requestAnimationFrame(() => body.current?.querySelector<HTMLElement>(`tr:nth-child(${fold!.first + 1}) a`)?.focus());
  };

  return (
    <div className={`listing${plain ? ' listing--plain' : ''}${folded ? ' is-folded' : ''} ${className}`.trim()}>
      <table role="table">
        <caption className="sr-only">{caption}</caption>
        <colgroup>
          {columns.map((column) => (
            <col key={column.id} style={{ width: `${(column.span / 12) * 100}%` }} />
          ))}
        </colgroup>
        <thead role="rowgroup" className={columns.some((column) => column.sortable && onSort) ? 'is-sticky' : undefined}>
          <tr role="row">
            {columns.map((column) => {
              const sorted = sort === column.id;
              const classes = ['listing__head', column.align === 'end' && 'is-end', column.title && 'is-title', column.sortable && 'is-sortable', sorted && 'is-sorted'].filter(Boolean).join(' ');
              return (
                <th key={column.id} role="columnheader" scope="col" className={classes} aria-sort={column.sortable ? (sorted ? 'descending' : 'none') : undefined}>
                  {column.sortable && onSort ? (
                    <button type="button" className="listing__sort" onClick={() => onSort(column.id)}>
                      <span className="listing__words">
                        {column.label}
                        <span className="listing__mark" aria-hidden="true">
                          <Icon name="arrow-down" />
                        </span>
                        {column.note}
                      </span>
                    </button>
                  ) : (
                    <span className="listing__label">
                      <span className="listing__words">
                        {column.label}
                        {column.note}
                      </span>
                    </span>
                  )}
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody ref={body} id={bodyId} role="rowgroup">
          {rows.length === 0 && emptyText ? (
            <tr role="row" className="listing__empty">
              <td role="cell" colSpan={columns.length}>{emptyText}</td>
            </tr>
          ) : (
            rows.map((row, i) => {
              const key = rowKey(row);
              return <ListingRow key={key} flipKey={key} row={row} columns={columns} plain={plain} beyond={folds && i >= fold!.first} />;
            })
          )}
        </tbody>
      </table>
      {folded && (
        <button type="button" className="listing__more" aria-expanded="false" aria-controls={bodyId} onClick={unfold}>
          <span>{fold!.text}</span>
          <Icon name="arrow-down" className="listing__more-arrow" />
        </button>
      )}
      {status !== undefined && (
        <p className="listing__status" role="status">
          {status}
        </p>
      )}
    </div>
  );
}

function ListingRow<Row>({
  row,
  columns,
  flipKey,
  plain,
  beyond = false,
}: {
  beyond?: boolean;
  row: Row;
  columns: ListingColumn<Row>[];
  flipKey: string;
  plain: boolean;
}) {
  const [pulse, setPulse] = useState(0);

  const enter = (event: PointerEvent<HTMLTableRowElement>) => {
    if (!plain && event.pointerType === 'mouse') setPulse((count) => count + 1);
  };

  // The link covers the row; a click that lands elsewhere (a figure's own text) still opens it.
  const open = (event: MouseEvent<HTMLTableRowElement>) => {
    if (plain) return;
    const target = event.target as HTMLElement;
    if (target.closest('a, button, input, select, textarea, label')) return;
    if (window.getSelection()?.toString()) return;
    event.currentTarget.querySelector<HTMLAnchorElement>('a[data-row-link]')?.click();
  };

  let fact = 0;
  return (
    <tr
      role="row"
      data-flip-key={flipKey}
      onPointerEnter={enter}
      onClick={open}
      className={`listing__row${beyond ? ' is-beyond' : ''}`}
    >
      {columns.map((column) => {
        const phone = column.phone ?? (column.title ? 'title' : 'fact');
        const label = column.phoneLabel === undefined ? column.label : column.phoneLabel;
        const classes = ['listing__cell', column.align === 'end' && 'is-end', column.title && 'is-title', `is-phone-${phone}`].filter(Boolean).join(' ');
        const style = phone === 'fact' ? ({ '--fact': fact++ } as CSSProperties) : undefined;
        return (
          <td key={column.id} role="cell" className={classes} style={style}>
            <span className="listing__in">
              {phone === 'fact' && label ? <span className="listing__inline-label">{label} </span> : null}
              {column.cell(row, pulse)}
            </span>
          </td>
        );
      })}
    </tr>
  );
}

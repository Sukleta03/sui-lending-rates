import { BORROW_TABLE_TEXT, type BorrowRow, type BorrowTableView } from '../../core/views/borrow.ts';
import { typeset } from '../../lib/typeset.ts';
import ListingTable, { type ListingColumn } from '../ListingTable.tsx';
import { RankedApp, RateFigure, withAppColumn } from '../coin/rankedColumns.tsx';
import '../coin/CoinTable.css';

/**
 * BorrowTable: every market's loan of one coin (the core's `borrowTablesView`), cheapest first: the
 * app, interest, bonus rewards (only when some market pays them), the cost a year, the one-time
 * fee, how much is left to borrow and what it takes as collateral. Set as CoinTable is, with its
 * styles (ui/coin); figures are plain text.
 *
 *   <BorrowTable table={table} />
 */

/** Widths of the figure columns in twelfths; the app's column takes the rest. */
const SPANS = { interest: 1.2, rewards: 1.3, cost: 1.3, fee: 0.9, room: 1.3, against: 3 } as const;

export default function BorrowTable({ table }: { table: BorrowTableView }) {
  const figures: ListingColumn<BorrowRow>[] = [
    {
      id: 'interest',
      label: BORROW_TABLE_TEXT.interest,
      align: 'end',
      span: SPANS.interest,
      phoneLabel: 'interest',
      cell: (row) => <span className="ctable__part">{typeset(`${row.interestText}%`)}</span>,
    },
    ...(table.rewards
      ? [
          {
            id: 'rewards',
            label: BORROW_TABLE_TEXT.rewards,
            align: 'end',
            span: SPANS.rewards,
            phoneLabel: 'rewards',
            cell: (row) => <span className="ctable__part ctable__part--rewards">{row.rewardText === null ? BORROW_TABLE_TEXT.none : `${row.rewardText}%`}</span>,
          } satisfies ListingColumn<BorrowRow>,
        ]
      : []),
    {
      id: 'cost',
      label: BORROW_TABLE_TEXT.cost,
      align: 'end',
      span: SPANS.cost,
      phone: 'figure',
      cell: (row) => <RateFigure text={typeset(`${row.costText}%`)} best={row.best} today={row.todayText === null ? null : typeset(row.todayText)} />,
    },
    {
      id: 'fee',
      label: BORROW_TABLE_TEXT.fee,
      align: 'end',
      span: SPANS.fee,
      phoneLabel: 'fee',
      cell: (row) => <span className="ctable__room">{row.feeText}</span>,
    },
    {
      id: 'room',
      label: BORROW_TABLE_TEXT.room,
      align: 'end',
      span: SPANS.room,
      phoneLabel: 'left',
      cell: (row) => <span className="ctable__room">{row.roomText}</span>,
    },
    {
      id: 'against',
      label: BORROW_TABLE_TEXT.against,
      span: SPANS.against,
      phoneLabel: 'against',
      cell: (row) => (
        <span className="ctable__ends">
          {row.againstText}, {row.mostText}
        </span>
      ),
    },
  ];
  const columns = withAppColumn(BORROW_TABLE_TEXT.app, (row) => <RankedApp row={row} />, figures);
  return <ListingTable caption={BORROW_TABLE_TEXT.caption(table.name)} columns={columns} rows={table.rows} rowKey={(row) => row.protocol} plain className="ctable" />;
}

import type { CoinOfferRowView, CoinTableView } from '../../core/views/earn/coin-pages.ts';
import { OFFER_TABLE_TEXT } from '../../core/views/earn/copy.ts';
import { typeset } from '../../lib/typeset.ts';
import ListingTable, { type ListingColumn } from '../ListingTable.tsx';
import { RankedApp, RateFigure, withAppColumn } from '../coin/rankedColumns.tsx';
import '../coin/CoinTable.css';

/**
 * CoinTable: every app's offer for one coin as a plain data table (the core's `coinTableView`),
 * best first: the app (its rank, and its logo and name as one link to its profile), interest, bonus rewards, price
 * growth (only when some offer of the coin has it), the rate a year, what a $100K deposit gets, the room left and when the
 * rewards end (only when some offer has rewards). Figures are plain text, so the built page reads
 * the same to a person, a search engine and a script that does not run JavaScript.
 *
 *   <CoinTable table={table} />
 */

/** Widths of the figure columns in twelfths; the app's column takes the rest. */
const SPANS = { interest: 1.1, rewards: 1.3, growth: 1.1, total: 1.3, large: 1.2, room: 1.2, ends: 2.1 } as const;

export default function CoinTable({ table }: { table: CoinTableView }) {
  const figures: ListingColumn<CoinOfferRowView>[] = [
    {
      id: 'interest',
      label: OFFER_TABLE_TEXT.interest,
      align: 'end',
      span: SPANS.interest,
      phoneLabel: OFFER_TABLE_TEXT.interest.toLowerCase(),
      cell: (row) => <span className="ctable__part">{row.split.interestAprText}%</span>,
    },
    {
      id: 'rewards',
      label: OFFER_TABLE_TEXT.rewards,
      align: 'end',
      span: SPANS.rewards,
      phoneLabel: 'rewards',
      cell: (row) => <span className="ctable__part ctable__part--rewards">{row.split.hasRewards ? `${row.split.rewardAprText}%` : OFFER_TABLE_TEXT.none}</span>,
    },
    ...(table.growth
      ? [
          {
            id: 'growth',
            label: OFFER_TABLE_TEXT.growth,
            align: 'end',
            span: SPANS.growth,
            phoneLabel: 'growth',
            cell: (row) => <span className="ctable__part">{row.split.hasGrowth ? `${row.split.tokenAprText}%` : OFFER_TABLE_TEXT.none}</span>,
          } satisfies ListingColumn<CoinOfferRowView>,
        ]
      : []),
    {
      id: 'total',
      label: OFFER_TABLE_TEXT.total,
      align: 'end',
      span: SPANS.total,
      phone: 'figure',
      cell: (row) => <RateFigure text={`${row.aprText}%`} best={row.best} today={row.split.todayText} />,
    },
    {
      id: 'large',
      label: OFFER_TABLE_TEXT.large,
      align: 'end',
      span: SPANS.large,
      phoneLabel: OFFER_TABLE_TEXT.large.toLowerCase(),
      cell: (row) => <span className={`ctable__part${row.largeBest ? ' ctable__part--best' : ''}`}>{row.largeText}</span>,
    },
    {
      id: 'room',
      label: OFFER_TABLE_TEXT.room,
      align: 'end',
      span: SPANS.room,
      phoneLabel: OFFER_TABLE_TEXT.room.toLowerCase(),
      cell: (row) => <span className="ctable__room">{row.roomText}</span>,
    },
    ...(table.rewards
      ? [
          {
            id: 'ends',
            label: OFFER_TABLE_TEXT.ends,
            span: SPANS.ends,
            phoneLabel: 'rewards end',
            cell: (row) => <span className={`ctable__ends${row.split.hasRewards ? '' : ' is-none'}`}>{typeset(row.endsText)}</span>,
          } satisfies ListingColumn<CoinOfferRowView>,
        ]
      : []),
  ];
  const columns = withAppColumn(OFFER_TABLE_TEXT.app, (row) => <RankedApp row={row} />, figures);
  return (
    <ListingTable
      caption={OFFER_TABLE_TEXT.caption(table.name)}
      columns={columns}
      rows={table.rows}
      rowKey={(row) => row.protocol}
      plain
      className="ctable"
    />
  );
}

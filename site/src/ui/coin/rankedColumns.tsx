import type { ReactNode } from 'react';
import type { AppLink } from '../../core/data/apps.ts';
import { OpenLink } from '../Links.tsx';
import type { ListingColumn } from '../ListingTable.tsx';
import { AppIcon, LogoName } from '../Logo.tsx';

/** The app's column of a coin's tables, and the ranked app it holds (styled by CoinTable.css). */

/** The app's column before the `figures`: it takes what their widths leave of the twelve. */
export function withAppColumn<Row>(label: string, cell: (row: Row) => ReactNode, figures: ListingColumn<Row>[]): ListingColumn<Row>[] {
  const taken = figures.reduce((sum, column) => sum + column.span, 0);
  return [{ id: 'app', label, title: true, span: 12 - taken, cell }, ...figures];
}

/** A row's rate or cost, the best one marked, over what the app pays or takes today where that is not the same. */
export function RateFigure({ text, best, today }: { text: ReactNode; best: boolean; today: ReactNode }) {
  return (
    <span className="ctable__figure">
      <strong className={`ctable__total${best ? ' is-best' : ''}`}>{text}</strong>
      {/* A space in the page's text between the two; they stand on lines of their own. */}
      {today !== null && <> <span className="ctable__today">{today}</span></>}
    </span>
  );
}

/** An app by its rank: the number, its logo and name as one link to its profile, the way into the app itself, and what a side market is. */
export function RankedApp({ row }: { row: { rank: number; best: boolean; href: string | null; protocol: string; name: string; marketText?: string | null; open: AppLink } }) {
  return (
    <span className="ctable__app">
      <span className="ctable__rank" aria-hidden="true">
        {row.rank}
      </span>
      {/* A space in the page's text between the rank and the name ("1 NAVI"); the grid draws none. */}{' '}
      <span className="ctable__who">
        <LogoName href={row.href} className="ctable__name hit" icon={<AppIcon protocol={row.protocol} size="s" decorative />}>
          {row.name}
        </LogoName>{' '}
        <OpenLink link={row.open} main={row.best} />
        {row.marketText != null && <> <span className="ctable__market">{row.marketText}</span></>}
      </span>
    </span>
  );
}

import type { RewardRow } from '../../core/views/loop/page.ts';
import { typeset } from '../../lib/typeset.ts';
import type { ListingColumn } from '../ListingTable.tsx';
import { AppIcon } from '../Logo.tsx';

/** The bonus listing's columns: the core's headings, the core's figures. */
export function rewardColumns(headings: readonly string[]): ListingColumn<RewardRow>[] {
  return [
    {
      id: 'program',
      label: headings[0] ?? '',
      title: true,
      span: 5,
      phone: 'title',
      cell: (row) => (
        <div className="rewards__program">
          <AppIcon protocol={row.protocol} size="s" decorative href={row.appHref} />
          <span className="rewards__what">{row.what}</span>
          <span className="rewards__detail">
            {row.detailBefore}
            {row.appHref ? (
              <a className="hit" href={row.appHref}>
                {row.appName}
              </a>
            ) : (
              row.appName
            )}
            {row.detailAfter}
          </span>
        </div>
      ),
    },
    { id: 'today', label: headings[1] ?? '', align: 'end', span: 2, phone: 'figure', cell: (row) => <span className="rewards__figure">{typeset(row.todayText)}</span> },
    {
      id: 'counted',
      label: headings[2] ?? '',
      align: 'end',
      span: 2,
      phone: 'fact',
      cell: (row) => (
        <span className="rewards__counted">
          {typeset(row.countedText)}
          {row.cutText !== null && <span className="rewards__cut">{typeset(row.cutText)}</span>}
        </span>
      ),
    },
    { id: 'ends', label: headings[3] ?? '', align: 'end', span: 3, phone: 'fact', cell: (row) => <span className="rewards__ends">{row.endText}</span> },
  ];
}

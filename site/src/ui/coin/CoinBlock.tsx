import type { ReactNode } from 'react';
import { typeset } from '../../lib/typeset.ts';
import { JumpLink } from '../Links.tsx';
import { CoinIcon, LogoName } from '../Logo.tsx';

/**
 * CoinBlock: one coin's block on a page that goes through the coins (/earn, /borrow), under its own
 * anchor (`#usdc`): the coin's name and kind, a link to its own page when it has one, the answer in
 * one sentence, the coin's notes and its table. Styled by CoinTables.css, which the section that
 * holds the blocks brings.
 *
 *   <CoinBlock table={table} pageLinkAfter={EARN_COINS_SECTION.pageLinkAfter}><CoinTable table={table} /></CoinBlock>
 */
export default function CoinBlock({
  table,
  pageLinkAfter,
  notes = [],
  children,
}: {
  table: { slug: string; symbol: string; name: string; kindText: string; pageHref: string | null; summary: string };
  /** The words after the coin's name in the link to its page. */
  pageLinkAfter: string;
  notes?: readonly string[];
  children: ReactNode;
}) {
  const titleId = `coin-${table.slug}-title`;
  return (
    <section className="coin" id={table.slug} aria-labelledby={titleId}>
      <div className="coin__top">
        <h3 className="coin__title" id={titleId}>
          <LogoName href={table.pageHref} className="coin__title-link hit" icon={<CoinIcon symbol={table.symbol} size="m" decorative />}>
            <span className="headline__keep">{table.name}</span>
          </LogoName>
        </h3>
        <p className="coin__kind">{table.kindText}</p>
        {table.pageHref && (
          <JumpLink href={table.pageHref} className="coin__page">
            <span className="headline__keep">{table.name}</span>
            {pageLinkAfter}
          </JumpLink>
        )}
      </div>
      <p className="coin__summary">{typeset(table.summary)}</p>
      {notes.map((note) => (
        <p key={note} className="coin__note">
          {typeset(note)}
        </p>
      ))}
      {children}
    </section>
  );
}

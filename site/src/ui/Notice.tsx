import type { ReactNode } from 'react';
import './Notice.css';

/**
 * Notice: a numbered item of a notice box ("What can go wrong"): the number large, a pictogram,
 * the heading and the text. `tone="risk"` prints the number and the pictogram's screen in red.
 * The big number is drawn by CSS from `data-n`; its text copy is the sr-only "1. " of the heading.
 *
 *   <Notice number={1} title="Liquidation" picture={<Pictogram kind="liquidation" />}>…</Notice>
 */
export default function Notice({
  number,
  title,
  children,
  picture,
  tone = 'risk',
}: {
  number: number;
  title: string;
  children: ReactNode;
  picture?: ReactNode;
  tone?: 'risk' | 'plain';
}) {
  return (
    <article className={`notice notice--${tone}`}>
      <p className="notice__number" aria-hidden="true" data-n={number} />
      {picture && <div className="notice__picture">{picture}</div>}
      <h3 className="notice__title">
        <span className="sr-only">{number}. </span>
        {title}
      </h3>
      <div className="notice__text">{children}</div>
    </article>
  );
}

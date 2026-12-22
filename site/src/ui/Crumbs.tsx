import { Fragment } from 'react';
import { Icon } from './Icon.tsx';
import './Crumbs.css';

/**
 * Crumbs: "where you are", the line of section names over a page's head, in mono capitals. The
 * core's crumbs, its label and its separator (drawn as the arrow icon, the character kept for
 * screen readers and copying); the page itself is the last step and carries aria-current. Coin
 * symbols in a step keep their case.
 *
 *   <Crumbs crumbs={page.crumbs} label={page.crumbsLabel} separator={page.crumbSeparator} />
 */
export interface Crumb {
  label: string;
  href: string | null;
}

export default function Crumbs({ crumbs, label, separator, className = '' }: { crumbs: readonly Crumb[]; label: string; separator: string; className?: string }) {
  return (
    <nav className={`crumbs ${className}`.trim()} aria-label={label}>
      <ol className="crumbs__list" role="list">
        {crumbs.map((crumb, i) => (
          <Fragment key={`${crumb.label}${i}`}>
            <li className={crumb.href === null ? 'crumbs__step is-here' : 'crumbs__step'}>
              {i > 0 && (
                <span className="crumbs__sep" aria-hidden="true">
                  <Icon name="arrow-right" />
                  <span className="sr-only">{separator}</span>
                </span>
              )}
              {crumb.href === null ? (
                <span aria-current="page">{crumb.label}</span>
              ) : (
                <a href={crumb.href} className="crumbs__link">
                  {crumb.label}
                </a>
              )}
            </li>
          </Fragment>
        ))}
      </ol>
    </nav>
  );
}

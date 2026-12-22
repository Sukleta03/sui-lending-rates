import { Fragment, type ReactNode } from 'react';
import type { AppLink } from '../core/data/apps.ts';
import { Icon } from './Icon.tsx';
import { KeepCase } from './Type.tsx';
import './Links.css';

/**
 * The paper's two kinds of link that act like buttons.
 *
 * JumpLink: the jump line at the end of a story, "All Stablecoin loops →", in mono capitals with a
 * blue underline; the arrow steps forward on hover and further on press.
 *
 *   <JumpLink href="/loops/stable">All Stablecoin loops</JumpLink>
 *
 * InkButton: the one solid block of ink a section may have, for its main way on.
 *
 *   <InkButton href="/earn">Compare plain deposit rates</InkButton>
 */
export function JumpLink({ href, children, className = '' }: { href: string; children: ReactNode; className?: string }) {
  return (
    <a className={`jump ${className}`.trim()} href={href}>
      <span>{typeof children === 'string' ? <KeepCase>{children}</KeepCase> : children}</span>
      <Icon name="arrow-right" className="jump__arrow" />
    </a>
  );
}

/**
 * `external`: the app's own site, in a new tab (target _blank, rel noopener noreferrer), its arrow
 * pointing out of the page; the arrow steps up and out on hover.
 */
export function InkButton({ href, children, external = false, className = '' }: { href: string; children: ReactNode; external?: boolean; className?: string }) {
  return (
    <a
      className={`ink-button${external ? ' ink-button--out' : ''} ${className}`.trim()}
      href={href}
      {...(external ? { target: '_blank', rel: 'noopener noreferrer' } : {})}
    >
      <span>{typeof children === 'string' ? <KeepCase>{children}</KeepCase> : children}</span>
      <Icon name={external ? 'arrow-out' : 'arrow-right'} className="ink-button__arrow" />
    </a>
  );
}

/**
 * The way from a row of figures into the app itself: "Deposit ↗", in a new tab; its name for screen
 * readers says what it opens ("Deposit USDC on NAVI"). `main` for the row a reader most likely wants.
 */
export function OpenLink({ link, main = false }: { link: AppLink; main?: boolean }) {
  return (
    <a className={`openlink${main ? ' openlink--main' : ''}`} href={link.href} aria-label={link.label} target="_blank" rel="noopener noreferrer">
      {link.text} <Icon name="arrow-out" />
    </a>
  );
}

/**
 * Apps by name, joined by " + ", each a link to its profile page where it has one (a small link
 * that stands alone, so a touch target tall on touch screens): "NAVI + Suilend".
 */
export function AppNames({ apps }: { apps: ReadonlyArray<{ protocol: string; name: string; href: string | null }> }) {
  return (
    <>
      {apps.map((app, i) => (
        <Fragment key={`${app.protocol}${i}`}>
          {i > 0 && ' + '}
          {app.href ? (
            <a className="hit" href={app.href}>
              {app.name}
            </a>
          ) : (
            app.name
          )}
        </Fragment>
      ))}
    </>
  );
}

import type { ReactNode } from 'react';
import { Icon } from './Icon.tsx';
import './Clipping.css';

/**
 * Clipping: a box printed to be cut out, like a coupon: a dashed cut line around it and the
 * scissors on the line. For the one thing a page hands the reader to take away (the way to the
 * plain deposit rates on the front page).
 *
 *   <Clipping label="Deposit rates">…</Clipping>
 */
export default function Clipping({ children, label, className = '' }: { children: ReactNode; label?: string; className?: string }) {
  return (
    <div className={`clipping ${className}`.trim()}>
      <span className="clipping__scissors" aria-hidden="true">
        <Icon name="scissors" />
      </span>
      {label && <p className="clipping__label">{label}</p>}
      <div>{children}</div>
    </div>
  );
}

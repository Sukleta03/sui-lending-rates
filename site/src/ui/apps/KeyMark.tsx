import type { SiteSigners } from '../../core/backend.ts';
import './KeyMark.css';

/** Words a screen reader gets for the drawn keys (design words). */
const KEY_MARK_WORDS = {
  keys: (k: number, n: number) => `${k} of ${n} keys must sign`,
  oneKey: 'One key signs',
} as const;

/** The largest multisig drawn key by key; bigger ones are told in words only. */
const KEYS_DRAWN = 12;

/** A signer setup drawn as its keys: the ones that must sign filled, the rest open. */
export default function KeyMark({ signers }: { signers: SiteSigners }) {
  if (signers.kind === 'single') {
    return (
      <span className="keymark" role="img" aria-label={KEY_MARK_WORDS.oneKey}>
        <span className="keymark__key is-needed" />
      </span>
    );
  }
  if (signers.kind !== 'multisig' || signers.threshold === null || signers.keys === null || signers.keys > KEYS_DRAWN) return null;
  return (
    <span className="keymark" role="img" aria-label={KEY_MARK_WORDS.keys(signers.threshold, signers.keys)}>
      {Array.from({ length: signers.keys }, (_, i) => (
        <span key={i} className={`keymark__key${i < signers.threshold! ? ' is-needed' : ''}`} />
      ))}
    </span>
  );
}

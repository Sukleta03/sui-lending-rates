import { vaultsAsOf } from '../../core/views/vaults.ts';
import { LiveDated } from '../LiveBadge.tsx';

/** The dated sentence at the head of /vaults, following the rates: `<VaultsAsOf client:load />`. */
export default function VaultsAsOf() {
  return <LiveDated sentence={vaultsAsOf} />;
}

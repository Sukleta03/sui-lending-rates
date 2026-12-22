/**
 * The pictograms of "What can go wrong", drawn for the paper: ink lines with the risky part
 * screened in red halftone (the #press-ht-* patterns of Defs.astro). 64 by 64, decorative.
 * The order follows the core's RISKS: liquidation, rates move, rewards end, it costs to open.
 */

const INK = { stroke: 'var(--ink)', strokeWidth: 2.25, fill: 'none', strokeLinecap: 'square', strokeLinejoin: 'miter' } as const;
const RED = { ...INK, stroke: 'var(--red)' } as const;

function Liquidation() {
  return (
    <>
      <rect x="2" y="38" width="60" height="24" fill="url(#press-ht-red)" />
      <path d="M2 38H62" {...RED} strokeDasharray="4 3" strokeLinecap="butt" />
      <path d="M3 15L15 21L25 11L35 25L45 20L57 49" {...INK} />
      <rect x="54" y="46" width="7" height="7" fill="var(--ink)" />
    </>
  );
}

function RatesMove() {
  return (
    <>
      <path d="M36 30L62 30L62 11C53 13 44 22 36 30Z" fill="url(#press-ht-red)" />
      <path d="M2 31C20 29 44 31 62 30" {...INK} />
      <path d="M2 52C18 50 29 39 36 30S53 13 62 11" {...RED} />
      <path d="M2 60H62" stroke="var(--ink)" strokeWidth="1" />
    </>
  );
}

function RewardsEnd() {
  return (
    <>
      <path d="M24 59C26 50 30 46 32 44C34 46 38 50 40 59Z" fill="url(#press-ht-red)" />
      <path d="M27 14C29 20 31 22 32 25C33 22 35 20 37 14Z" fill="url(#press-ht-ink)" />
      <path d="M17 4H47M17 60H47" {...INK} />
      <path d="M21 4C21 18 30 24 32 32C34 24 43 18 43 4" {...INK} />
      <path d="M21 60C21 46 30 40 32 32C34 40 43 46 43 60" {...INK} />
      <path d="M32 33V45" {...RED} strokeWidth="1.5" />
    </>
  );
}

function CostsToOpen() {
  return (
    <>
      <path d="M36 27L36 5A22 22 0 0 1 55.05 16Z" fill="url(#press-ht-red)" />
      <path d="M36 27L36 5A22 22 0 0 1 55.05 16Z" {...RED} />
      <path d="M30 34L30 12A22 22 0 1 0 49.05 23Z" {...INK} />
      <circle cx="30" cy="34" r="14" fill="none" stroke="var(--ink)" strokeWidth="1" />
    </>
  );
}

const DRAWINGS = [Liquidation, RatesMove, RewardsEnd, CostsToOpen];

/** The pictogram of the risk at `index` in RISKS (0-3). */
export default function Pictogram({ index }: { index: number }) {
  const Drawing = DRAWINGS[index] ?? Liquidation;
  return (
    <svg viewBox="0 0 64 64" aria-hidden="true" focusable="false" className="pictogram">
      <Drawing />
    </svg>
  );
}

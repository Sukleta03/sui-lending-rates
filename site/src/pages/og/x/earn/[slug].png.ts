import type { APIRoute } from 'astro';
import type { ShareCard } from '../../../../core/views/share.ts';
import { ogCardResponse } from '../../../../lib/og-card.ts';
import { coinCardPaths } from '../../../../lib/og-image.ts';

// X's link preview (1200 by 630; og/earn/[slug].png is the card as drawn) of a coin's page: the share card of its best deposit at about $1,000, no
// amounts, drawn at build time. A coin whose card cannot be built gets none here; its page then
// names the site's picture (lib/og-image.ts).
export const getStaticPaths = coinCardPaths;

export const GET: APIRoute<{ card: ShareCard }> = ({ props, site, params }) => ogCardResponse(props.card, site, `/earn/${params.slug}`, 'wide');

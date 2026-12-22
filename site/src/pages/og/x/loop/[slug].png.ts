import type { APIRoute } from 'astro';
import type { ShareCard } from '../../../../core/views/share.ts';
import { ogCardResponse } from '../../../../lib/og-card.ts';
import { loopCardPaths } from '../../../../lib/og-image.ts';

// X's link preview (1200 by 630; og/loop/[slug].png is the card as drawn) of a loop's page: its share card as the page starts (highest leverage, about
// $1,000, no amounts), drawn at build time. A loop whose card cannot be built gets none here; its
// page then names the site's picture (lib/og-image.ts).
export const getStaticPaths = loopCardPaths;

export const GET: APIRoute<{ card: ShareCard }> = ({ props, site, params }) => ogCardResponse(props.card, site, `/loop/${params.slug}`, 'wide');

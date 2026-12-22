import { appOf, noteMarkets } from '../../site/src/core/data/apps.ts';
import { stamp } from '../../site/src/core/data/format.ts';
import { groupBlocksView } from '../../site/src/core/views/home/view.ts';
import { ratedApps } from '../../site/src/core/views/rating/view.ts';

/**
 * The site's own views, read by the social posts so a post says what the site shows: the same
 * best loops, app names and rating. They are plain functions over rates.json and protocols.json.
 */
export { appOf, groupBlocksView, noteMarkets, ratedApps, stamp };

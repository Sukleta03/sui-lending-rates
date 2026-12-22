import { offerAtSize, type SiteCoin, type SiteOffer, type SiteRates } from '../backend.ts';

/**
 * What a deposit of a given size gets. An app's rate is what the next small deposit earns; a large
 * one moves it: more money in the pool lowers the interest, and a bonus is shared by more dollars.
 */

/** The size the tables and the sentences give a second rate for, and how it is written. */
export const LARGE_DEPOSIT_USD = 100_000;
export const LARGE_DEPOSIT_TEXT = '$100K';

/** A second rate is worth saying when it is less than the first by more than this part of it. */
const NOTICEABLE_DROP = 0.1;

/** True when the offer's pool takes a deposit of `usd` dollars whole. */
export function hasRoom(offer: Pick<SiteOffer, 'roomUsd'>, usd: number): boolean {
  return offer.roomUsd === null || offer.roomUsd >= usd;
}

/**
 * The coin's offers as a deposit of `usd` dollars gets them, best first. A pool without room for
 * all of it is given at the part that fits.
 */
export function offersAtSize(rates: Pick<SiteRates, 'legs'>, coin: Pick<SiteCoin, 'coinType' | 'offers'>, usd: number): SiteOffer[] {
  return coin.offers
    .map((offer) => {
      const leg = rates.legs.find((candidate) => candidate.protocol === offer.protocol && candidate.coinType === coin.coinType);
      return leg === undefined ? offer : offerAtSize(leg, offer, offer.roomUsd === null ? usd : Math.min(usd, offer.roomUsd));
    })
    .sort((a, b) => b.totalApr - a.totalApr);
}

/** The best offer for a `LARGE_DEPOSIT_USD` deposit among those with room for it; null when none has. */
export function largeDepositOffer(rates: Pick<SiteRates, 'legs'>, coin: Pick<SiteCoin, 'coinType' | 'offers'>): SiteOffer | null {
  return offersAtSize(rates, coin, LARGE_DEPOSIT_USD).find((offer) => hasRoom(offer, LARGE_DEPOSIT_USD)) ?? null;
}

/**
 * The same where it is worth saying next to the coin's best rate: another place is the best one for
 * the large deposit, or the rate is noticeably lower. Null otherwise.
 */
export function lowerLargeOffer(rates: Pick<SiteRates, 'legs'>, coin: Pick<SiteCoin, 'coinType' | 'offers'>): SiteOffer | null {
  const best = coin.offers[0];
  const large = largeDepositOffer(rates, coin);
  if (best === undefined || large === null) return null;
  return large.protocol !== best.protocol || large.totalApr < best.totalApr * (1 - NOTICEABLE_DROP) ? large : null;
}

/**
 * Does a pin still agree with an outside source?
 *
 * `scripts/coord-reference.json` holds, per place id, the coordinate that
 * Wikidata, Wikipedia or OpenStreetMap gives for that place. The validator
 * compares offline, so a pin that is edited to another town fails at once.
 * `scripts/check-place-coords.mjs` adds references for new places.
 *
 * A place with no reference was not checked. That is reported as a count and is
 * not an error: small shops and restaurants are often in none of the sources.
 */
import { haversineKm } from './trip/travel.ts';

/** `[lat, lng, source]` */
export type CoordReference = [number, number, string];

/** A park has no single point, so sources disagree by kilometres about the same one. */
const LIMIT_KM: Record<string, number> = { nature: 15, viewpoint: 5 };
const DEFAULT_LIMIT_KM = 3;

export function referenceLimitKm(category: string): number {
  return LIMIT_KM[category] ?? DEFAULT_LIMIT_KM;
}

/** Distance from the reference in km when it is over the limit, otherwise null. */
export function coordDriftKm(
  place: { lat: number; lng: number; category: string },
  [lat, lng]: CoordReference,
): number | null {
  const km = haversineKm(place, { lat, lng });
  return km > referenceLimitKm(place.category) ? km : null;
}

/** Groups of two or more places that share one exact coordinate. */
export function sharedCoords(places: { id: string; lat: number; lng: number }[]): string[][] {
  const byPoint = new Map<string, string[]>();
  for (const p of places) {
    const key = `${p.lat},${p.lng}`;
    byPoint.set(key, [...(byPoint.get(key) ?? []), p.id]);
  }
  return [...byPoint.values()].filter((ids) => ids.length > 1);
}

import { isKosher } from './categories';
import type { Place } from './types';

/** One large card and four around it, or one and two when a city has fewer photos. */
const SIZES = [5, 3];

/**
 * The places a city page opens with: must-sees that have a photo, then other places with
 * one. Kosher places have a section of their own. Empty when there are too few photos.
 */
export function cityHighlights(places: Place[]): Place[] {
  const pictured = places.filter((p) => p.photo && !isKosher(p.category));
  const ranked = [...pictured.filter((p) => p.mustSee), ...pictured.filter((p) => !p.mustSee)];
  const size = SIZES.find((n) => ranked.length >= n) ?? 0;
  return ranked.slice(0, size);
}

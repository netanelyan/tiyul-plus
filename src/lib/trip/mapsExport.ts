/**
 * Exporting a trip day to Google Maps navigation.
 *
 * ## Why this is a file and not one line
 *
 * The previous version built `https://www.google.com/maps/dir/lat,lng/lat,lng/...`
 * inside the component. That works for a small day and breaks silently in
 * two real cases:
 *
 * 1. **The number of stops.** The documented form (`?api=1`) accepts an
 *    origin, a destination and up to **nine** waypoints. A day with 12
 *    stops simply loses the excess, without anyone knowing - and a traveler
 *    setting out with a missing route is the worst outcome there is.
 *    Therefore the day is split into consecutive legs, and the UI **says**
 *    it was split.
 * 2. **The travel mode.** Without `travelmode` Google guesses driving, and
 *    that is wrong for a walking day in a city center. A traveler who said
 *    they have a car (`preferences.booking.car`, the same field that drives
 *    the inter-city travel legs) gets driving; for everybody else the
 *    distances between the day's stops decide - see `dayTravel`.
 *
 * What is not done: we do not send place names. We have verified
 * coordinates in the catalog, and a name ("Café Central") may resolve at
 * Google to a different place in a different city. Navigating to the wrong
 * place is worse than a less pretty URL.
 */

import { haversineKm } from './travel';

/** A navigation point - only what is needed, so both a pin and a place can be passed */
export interface NavPoint {
  name: string;
  lat: number;
  lng: number;
}

/**
 * Google accepts up to nine waypoints between the origin and the
 * destination, i.e. 11 points per leg. This number comes from the Maps URLs
 * documentation, not from experimentation.
 */
export const MAX_WAYPOINTS = 9;
export const MAX_POINTS_PER_LEG = MAX_WAYPOINTS + 2;

export type TravelMode = 'walking' | 'driving' | 'transit';

const coord = (p: NavPoint) => `${p.lat.toFixed(6)},${p.lng.toFixed(6)}`;

/**
 * A point that can actually be navigated to - a finite number within
 * Earth's range. The exact same definition as `isUsableCoord` in
 * `lib/outbound.ts`, because "valid enough to navigate to" is the same
 * criterion in both places. Exported so that `DayNavExport` can honestly
 * report dropped points, instead of them vanishing silently inside
 * `googleMapsLegs`'s filter.
 */
export const isValidNavPoint = (p: NavPoint): boolean =>
  Number.isFinite(p.lat) && Number.isFinite(p.lng) && Math.abs(p.lat) <= 90 && Math.abs(p.lng) <= 180;

/** One navigation link for a sequence of points. Returns null if there is nowhere to navigate. */
export function googleMapsUrl(points: NavPoint[], mode: TravelMode = 'walking'): string | null {
  const valid = points.filter(isValidNavPoint);
  if (valid.length < 2) return null;
  const capped = valid.slice(0, MAX_POINTS_PER_LEG);
  const origin = capped[0];
  const destination = capped[capped.length - 1];
  const waypoints = capped.slice(1, -1);
  const params = new URLSearchParams({
    api: '1',
    origin: coord(origin),
    destination: coord(destination),
    travelmode: mode,
  });
  if (waypoints.length > 0) params.set('waypoints', waypoints.map(coord).join('|'));
  return `https://www.google.com/maps/dir/?${params.toString()}`;
}

export interface NavLeg {
  url: string;
  /** The number of points in this leg, including the origin and the destination */
  count: number;
  from: string;
  to: string;
}

/**
 * Splits a day into consecutive navigation legs. The split overlaps by one
 * point: the next leg starts where the previous one ended, otherwise there
 * is a hole in the route.
 */
export function googleMapsLegs(points: NavPoint[], mode: TravelMode = 'walking'): NavLeg[] {
  const valid = points.filter(isValidNavPoint);
  if (valid.length < 2) return [];
  const legs: NavLeg[] = [];
  let start = 0;
  while (start < valid.length - 1) {
    const chunk = valid.slice(start, start + MAX_POINTS_PER_LEG);
    const url = googleMapsUrl(chunk, mode);
    if (url) legs.push({ url, count: chunk.length, from: chunk[0].name, to: chunk[chunk.length - 1].name });
    if (chunk.length < MAX_POINTS_PER_LEG) break;
    start += MAX_POINTS_PER_LEG - 1; // one-point overlap
  }
  return legs;
}

/**
 * The travel mode from the preferences. `car: 'have' | 'need'` means the
 * plan involves a car - the same field that decides the inter-city travel
 * legs. 'walking' here only means "no car was mentioned"; whether the day can
 * really be walked is decided from its stops, in `dayTravel`.
 */
export function travelModeFor(car: string | undefined): TravelMode {
  return car === 'have' || car === 'need' ? 'driving' : 'walking';
}

/**
 * How far a day may stretch and still be called a walking day. Both are
 * straight-line kilometers, so the real walk is longer (roughly a quarter more
 * in a city).
 *
 * - **3 km between two consecutive stops** - about 45-50 minutes on foot, the
 *   most anybody would call a walk between two sights.
 * - **8 km over the whole day** - several hops just under the first limit add
 *   up to a day nobody walks.
 *
 * Checked against the catalog's own routes: old-town days in Rome, Prague and
 * Vienna stay on foot, and every day of the Crete route (43-96 km between
 * stops) becomes a drive.
 */
export const WALK_MAX_HOP_KM = 3;
export const WALK_MAX_DAY_KM = 8;

export interface DayTravel {
  mode: TravelMode;
  /**
   * Set only when the distances, and not the traveler's stated car, are what
   * made this a driving day - so the screen can say why. `km` is rounded down:
   * a straight line is a lower bound on the road, so "at least" stays true.
   */
  because?: { kind: 'hop' | 'day'; km: number };
}

/**
 * The travel mode for one day. A stated car wins; otherwise one stop too far to
 * walk to makes the whole day a drive, because one Google Maps link has one
 * mode, and walking directions to a beach 40 km away are the worse mistake.
 *
 * Not transit: Google's transit directions do not take waypoints, so a day of
 * several stops cannot be exported that way.
 */
export function dayTravel(points: NavPoint[], stated: TravelMode): DayTravel {
  if (stated !== 'walking') return { mode: stated };
  const valid = points.filter(isValidNavPoint);
  let longest = 0;
  let total = 0;
  for (let i = 1; i < valid.length; i++) {
    const km = haversineKm(valid[i - 1], valid[i]);
    longest = Math.max(longest, km);
    total += km;
  }
  if (longest > WALK_MAX_HOP_KM)
    return { mode: 'driving', because: { kind: 'hop', km: Math.floor(longest) } };
  if (total > WALK_MAX_DAY_KM)
    return { mode: 'driving', because: { kind: 'day', km: Math.floor(total) } };
  return { mode: 'walking' };
}

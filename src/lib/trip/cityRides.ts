import { haversineKm } from './travel';

/**
 * The cities where nobody needs a car for a stop that is too far to walk to,
 * and what people take there instead.
 *
 * Distance alone cannot tell them apart: 6 km across Paris and 6 km between two
 * Dolomite valleys look the same, and only one of them is a metro ride. So this
 * is a list, taken from what each destination's own `gettingAround` text in the
 * catalog says - 'transit' where it describes a network that covers the city,
 * 'taxi' where it sends the traveler to taxis or ride apps.
 *
 * `km` is how far from the center that stays true, in a straight line. It is
 * kept tight on purpose: a day that leaves the circle (Karlštejn from Prague,
 * the outlets outside Rome) falls back to driving. A city that is not listed
 * does too, so a missing entry costs a less precise label and nothing else.
 *
 * Every transit hop the catalog's routes produce was opened in Google Maps on
 * 2026-12-27 and returned a route; Almaty returned none, so it is 'taxi'.
 */
export type CityRide = 'transit' | 'taxi';

interface RideCity {
  slug: string;
  lat: number;
  lng: number;
  km: number;
  ride: CityRide;
}

const city = (slug: string, lat: number, lng: number, km: number, ride: CityRide = 'transit'): RideCity => ({
  slug,
  lat,
  lng,
  km,
  ride,
});

export const RIDE_CITIES: RideCity[] = [
  city('vienna', 48.208, 16.372, 11),
  city('bratislava', 48.144, 17.11, 11),
  city('prague', 50.088, 14.421, 9),
  city('budapest', 47.498, 19.04, 9),
  city('rome', 41.897, 12.482, 9),
  city('athens', 37.976, 23.735, 8),
  city('madrid', 40.417, -3.704, 9),
  city('barcelona', 41.387, 2.169, 9),
  city('berlin', 52.52, 13.405, 14),
  city('bangkok', 13.756, 100.502, 13),
  city('dubai', 25.205, 55.271, 14),
  city('tbilisi', 41.694, 44.802, 8),
  city('baku', 40.375, 49.84, 7),
  city('almaty', 43.24, 76.94, 8, 'taxi'),
  city('munich', 48.137, 11.575, 9),
  // Venice has no cars at all; the circle reaches the lagoon islands
  city('venice', 45.437, 12.333, 19),
  city('florence', 43.77, 11.256, 5),
  city('tokyo', 35.681, 139.767, 13),
  city('new-york', 40.755, -73.984, 18),
  city('kyoto', 35.005, 135.765, 15),
  city('lisbon', 38.722, -9.139, 9),
  city('warsaw', 52.237, 21.011, 10),
  city('krakow', 50.062, 19.937, 7),
  city('amsterdam', 52.368, 4.89, 7),
  city('bucharest', 44.44, 26.096, 9),
  city('sofia', 42.698, 23.322, 9),
  city('stockholm', 59.325, 18.07, 9),
  city('vilnius', 54.685, 25.28, 9),
  city('tallinn', 59.437, 24.753, 10),
  city('riga', 56.949, 24.106, 8),
  city('gdansk-pomerania', 54.36, 18.646, 14),
  city('south-holland', 52.078, 4.3, 6),
  city('seoul-dmz', 37.566, 126.978, 14),
  city('buenos-aires', -34.604, -58.382, 9),
  city('rio-de-janeiro', -22.95, -43.2, 10),
  city('nice-riviera', 43.7, 7.27, 5),
  city('paris', 48.857, 2.352, 10),
  city('edinburgh', 55.951, -3.19, 11),
  city('london', 51.507, -0.128, 17),
  city('singapore', 1.32, 103.84, 13),
  city('brussels-flanders', 50.85, 4.35, 11),
  city('jerusalem', 31.777, 35.21, 8),
  city('tel-aviv', 32.085, 34.782, 10),
  city('haifa-carmel', 32.805, 34.985, 6),
  city('abu-dhabi', 24.48, 54.37, 9, 'taxi'),
  city('halong', 21.03, 105.85, 8, 'taxi'), // Hanoi
  city('kathmandu', 27.71, 85.32, 8, 'taxi'),
  city('phnom-penh-coast', 11.56, 104.92, 6, 'taxi'),
  city('cape-town', -33.93, 18.42, 7, 'taxi'),
  city('marrakesh', 31.626, -7.989, 6, 'taxi'),
  city('cartagena', 10.42, -75.55, 5, 'taxi'),
];

/** What people ride between these points, or null when they are not all inside one listed city. */
export function rideWithinCity(points: { lat: number; lng: number }[]): CityRide | null {
  if (points.length === 0) return null;
  const home = RIDE_CITIES.find((c) => points.every((p) => haversineKm(c, p) <= c.km));
  return home?.ride ?? null;
}

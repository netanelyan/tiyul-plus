import { adapterFor, type GearCatalog, type GearItem, type GearKind } from '@/data/gear';
import { countryPower } from '@/data/plugs';
import { daysHe } from '@/lib/duration';
import { hePrefix } from '@/lib/hebrew';
import { parseISODate } from '@/lib/trip/dates';
import type { PlaceCategory } from '@/lib/types';
import type { TripPreferences } from '@/lib/trip/types';

/**
 * Which gear a particular trip is shown, and why.
 *
 * Plain rules over what the trip already says: its countries, dates, length,
 * stops and who is going. No model, no network and nothing about the traveller
 * is stored, so the same trip always gets the same answer.
 *
 * **Nothing here knows what a product pays.** The affiliate page promises that,
 * so commission is not in the data this reads (gear.test.ts holds it).
 */

export interface GearCity {
  /** Hebrew name, for the reason */
  name: string;
  slug: string;
  countrySlug: string;
  center: { lat: number; lng: number };
}

export interface GearTrip {
  /** Cities abroad, in trip order. A trip inside Israel has none. */
  cities: GearCity[];
  days: number;
  startDate?: string;
  party?: TripPreferences['party'];
  /** The stops that are really in the plan */
  stops: { name: string; category: PlaceCategory; citySlug: string }[];
}

export interface GearPick {
  item: GearItem;
  /** One Hebrew sentence about this trip, or null when the general text says it better */
  reason: string | null;
}

/** How many fit in the trip panel without it turning into a shop */
export const MAX_PICKS = 5;

/* ---------- Is there time to order? ---------- */

export type OrderTiming = 'no-date' | 'enough' | 'tight' | 'late';

/** AliExpress to Israel usually takes a few weeks, and nobody promises a date. */
const LATE_DAYS = 10;
const TIGHT_DAYS = 30;

export function daysUntil(startDate: string | undefined, today: Date): number | null {
  const start = startDate ? parseISODate(startDate) : null;
  if (!start) return null;
  const noon = new Date(today.getFullYear(), today.getMonth(), today.getDate(), 12);
  return Math.round((start.getTime() - noon.getTime()) / 86_400_000);
}

export function orderTiming(startDate: string | undefined, today: Date): OrderTiming {
  const days = daysUntil(startDate, today);
  if (days === null) return 'no-date';
  if (days < LATE_DAYS) return 'late';
  return days < TIGHT_DAYS ? 'tight' : 'enough';
}

/* ---------- The weather, from the map and the month ---------- */

/**
 * Further south than the line below and still freezing on winter nights:
 * mountains, or a continental climate.
 */
const COLD_WINTER = new Set([
  'northern-bulgaria', 'sofia', 'rila-pirin', 'mostar-sarajevo', 'western-serbia', 'kazbegi-mtskheta',
  'lori-tavush', 'yerevan', 'cappadocia', 'almaty', 'turkestan-south-kazakhstan', 'tian-shan-issyk-kul',
  'new-york', 'new-england', 'seoul-dmz', 'japanese-alps',
]);

/** Cold and wet rather than snowy: a coat is enough, ski gloves are not advice. */
const MILD_WINTER = new Set(['united-kingdom', 'ireland', 'netherlands', 'belgium', 'france']);

/** Where snow on the ground is an ordinary part of winter */
const isSnowy = (city: GearCity, month: number | null): boolean =>
  isCold(city, month) && !MILD_WINTER.has(city.countrySlug) && (Math.abs(city.center.lat) >= 46 || COLD_WINTER.has(city.slug));

const monthOf = (startDate?: string): number | null => {
  const d = startDate ? parseISODate(startDate) : null;
  return d ? d.getMonth() + 1 : null;
};

/** Only with a date: without one the season is a guess. */
export function isCold(city: GearCity, month: number | null): boolean {
  if (month === null) return false;
  const { lat } = city.center;
  if (lat >= 54) return month >= 11 || month <= 3;
  if (lat >= 44 || COLD_WINTER.has(city.slug)) return month === 12 || month <= 2;
  if (lat <= -44) return month >= 6 && month <= 8;
  return false;
}

/** Warm enough to go into the sea. Without a date, only where it is warm for a good part of the year. */
export function isSwimSeason(city: GearCity, month: number | null): boolean {
  const { lat } = city.center;
  if (Math.abs(lat) <= 23) return true;
  if (Math.abs(lat) > 44) return false;
  if (month === null) return true;
  return lat > 0 ? month >= 5 && month <= 10 : month >= 11 || month <= 3;
}

/** A beach in the name of a nature stop, with the prefixes Hebrew puts on it */
const BEACH = /(^|[\s"(־-])[הבלמ]?(חוף|חופי)(?=$|[\s,")־-])/;

/* ---------- The flight ---------- */

const TLV = { lat: 32.0, lng: 34.87 };
/** From here on it is about six hours in the air, or a connection */
const LONG_FLIGHT_KM = 4200;

export function kmFromTelAviv({ lat, lng }: { lat: number; lng: number }): number {
  const rad = Math.PI / 180;
  const h =
    Math.sin(((lat - TLV.lat) * rad) / 2) ** 2 +
    Math.cos(lat * rad) * Math.cos(TLV.lat * rad) * Math.sin(((lng - TLV.lng) * rad) / 2) ** 2;
  return 12_742 * Math.asin(Math.sqrt(h));
}

/* ---------- The choice ---------- */

export function pickGear(trip: GearTrip, catalog: GearCatalog, max = MAX_PICKS): GearPick[] {
  if (trip.cities.length === 0) return [];
  const month = monthOf(trip.startDate);
  const inCity = (c: GearCity) => hePrefix('ב', c.name);
  const wanted = new Map<GearKind, { score: number; reason: string | null }>();
  const want = (kind: GearKind, score: number, reason: string | null = null) => {
    if ((wanted.get(kind)?.score ?? -1) < score) wanted.set(kind, { score, reason });
  };

  // What fits any trip. The rules below lift some of it above the rest.
  want('power-bank', 55);
  want('charger', 30);
  want('packing-cubes', 25);
  want('luggage-scale', 20);
  want('travel-bottles', 18);
  want('sling-bag', 15);
  want('tripod', 10);

  // The adapter: the only thing here a trip can really get stuck without.
  const needing = trip.cities.filter((c) => adapterFor(c.countrySlug));
  const kinds = new Set(needing.map((c) => adapterFor(c.countrySlug)));
  if (needing.length > 0) {
    const city = needing.find((c) => countryPower[c.countrySlug]?.fit === 'adapter') ?? needing[0];
    const never = countryPower[city.countrySlug]?.fit === 'adapter';
    const reason = never
      ? `המטען הישראלי לא נכנס לשקעים ${inCity(city)}.`
      : `חלק מהשקעים ${inCity(city)} לא מתאימים למטען הישראלי.`;
    // Two kinds of foreign socket on one trip: the universal one covers both
    want(kinds.has('adapter-universal') ? 'adapter-universal' : 'adapter-G', 100, reason);
  }

  const cold = trip.cities.find((c) => isCold(c, month));
  if (cold) {
    want('thermal', 80, `קר ${inCity(cold)} בתאריכים שלכם. שכבה דקה מתחת לבגדים מחממת, ותופסת פחות מקום מעוד סוודר.`);
  }
  const snowy = trip.cities.find((c) => isSnowy(c, month));
  if (snowy) {
    want('gloves', 70, `לשלג ולגשם ${inCity(snowy)}. הן עמידות למים, ושווה לבדוק את טבלת המידות.`);
  }

  const beach = trip.stops.find((s) => {
    if (s.category !== 'nature' || !BEACH.test(s.name)) return false;
    const city = trip.cities.find((c) => c.slug === s.citySlug);
    return city !== undefined && !isCold(city, month) && isSwimSeason(city, month);
  });
  if (beach) {
    want('phone-pouch', 75, `יש לכם במסלול את ${beach.name}. נרתיק אטום על הצוואר, והטלפון לא נשאר לבד על המגבת.`);
  }

  // The first stop is where the flight from Israel lands
  if (kmFromTelAviv(trip.cities[0].center) >= LONG_FLIGHT_KM) {
    want('neck-pillow', 65, `הטיסה ${hePrefix('ל', trip.cities[0].name)} ארוכה, וכרית שמחזיקה את הצוואר עוזרת להירדם בה.`);
  }

  if (trip.days > 0 && trip.days <= 4) {
    want('backpack', 60, `לטיול של ${daysHe(trip.days)} אפשר להסתדר עם תיק אחד ולא לשלם על מזוודה. הוא במידות 40x30x20 ס״מ, ושווה לבדוק מול חברת התעופה.`);
    want('travel-bottles', 50);
  }
  if (trip.days >= 7) {
    want('packing-cubes', 45, `${daysHe(trip.days)} של בגדים במזוודה אחת. ככה מוצאים כל דבר בלי להוציא הכול.`);
    want('luggage-scale', 40);
  }

  if (trip.party === 'family' || trip.party === 'friends') {
    want('charger', 48, 'כמה אנשים וכמה טלפונים בחדר אחד, וכולם נטענים משקע אחד. בוחרים את הגרסה עם תקע EU.');
  }
  if (trip.party === 'solo' || trip.party === 'couple') {
    want('tripod', 42, 'כדי להצטלם בלי לבקש מאנשים ברחוב. הוא מתחבר לטלפון במגנט (MagSafe), ולטלפון אחר צריך טבעת מגנטית.');
  } else if (trip.stops.filter((s) => s.category === 'viewpoint').length >= 3) {
    want('tripod', 38);
  }

  return [...wanted.entries()]
    .sort((a, b) => b[1].score - a[1].score)
    .flatMap(([kind, { reason }]) => {
      const item = catalog.items.find((g) => g.kind === kind);
      return item ? [{ item, reason }] : [];
    })
    .slice(0, max);
}

import type { Destination, Place, PlaceCategory } from '@/lib/types';
import type { ExploredDestination } from './resolver';

/**
 * A bridge between the Explorer and the trip domain: an explored destination becomes a full
 * Destination (a slug prefixed explored-) so that every trip layer - canvas, map, print, the
 * agent - works on it with no special cases. The fields we do not have are stated honestly
 * ("explored automatically - not checked"), not invented.
 *
 * sanitizeExploredDestinations validates what the client sends back to the server
 * (destinations explored in earlier turns and stored on their side) - the server does not
 * trust the shape of the input.
 */

export const EXPLORED_PREFIX = 'explored-';
export const isExploredSlug = (slug: string) => slug.startsWith(EXPLORED_PREFIX);

const UNVERIFIED = 'יעד שנחקר אוטומטית ממקורות ציבוריים - לא נבדק על ידי הצוות';

/** Shown by code wherever a trip uses such a place: in the chat before it, and on the trip */
export const exploredNotice = (name: string): string =>
  `${name} לא נמצא במאגר שלנו. את המקומות אספנו אוטומטית מוויקיפדיה, ואף אחד מאיתנו לא בדק אותם. כדאי לוודא הכול, כולל אזהרות מסע וכללי כניסה, לפני שמזמינים.`;

export function exploredToDestination(x: ExploredDestination): Destination {
  return {
    slug: x.slug,
    name: x.name,
    nameLocal: x.nameLocal,
    countrySlug: 'explored',
    flag: '🧭',
    center: { lat: x.lat, lng: x.lng },
    zoom: 12,
    tagline: UNVERIFIED,
    summary: x.summary,
    countryCodes: x.countryCodes,
    bestSeason: '',
    places: x.places,
    itinerary: [],
    practical: {
      flights: 'לא נבדק - היעד נחקר אוטומטית. בדקו טיסות מול חברות התעופה.',
      gettingAround: '',
      kosherOverview: 'אין לנו מידע כשרות על היעד הזה.',
    },
  };
}

/* ---------- Validating client input ---------- */

const CATEGORIES: PlaceCategory[] = [
  'attraction',
  'historic',
  'museum',
  'nature',
  'viewpoint',
  'cafe',
  'shopping',
  'kosher-food',
  'kosher-market',
];

const str = (v: unknown, max: number): string | null =>
  typeof v === 'string' && v.trim().length > 0 && v.length <= max ? v : null;
const num = (v: unknown): number | null =>
  typeof v === 'number' && Number.isFinite(v) ? v : null;
/*
  **The character class matters as much as the scheme.** This used to be
  /^https:\/\/.{5,300}$/ - which accepts a quote, and that was a live XSS: an explored
  place's photo reaches MapInner, which builds a Leaflet icon as an HTML string, so a
  URL of `https://evil.test/a.jpg" onerror="alert(1)" x="` closed the src attribute and
  injected a handler.

  The sink now escapes too (lib/html.ts) and either layer alone would stop it. Both are
  here because this validator's whole job is deciding what a URL may contain, and a
  validator that admits quotes is wrong regardless of who is downstream today.

  Allowed: the characters that legitimately appear in an http URL. Deliberately absent:
  quotes, angle brackets, backslash, backtick, spaces and control characters.
*/
const httpsUrl = (v: unknown): string | undefined =>
  typeof v === 'string' && /^https:\/\/[A-Za-z0-9\-._~:/?#[\]@!$&'()*+,;=%]{5,300}$/.test(v)
    ? v
    : undefined;

function sanitizePlace(raw: unknown): Place | null {
  const p = (raw ?? {}) as Record<string, unknown>;
  const id = typeof p.id === 'string' && /^xp-\d{1,12}$/.test(p.id) ? p.id : null;
  const name = str(p.name, 120);
  const lat = num(p.lat);
  const lng = num(p.lng);
  if (!id || !name || lat === null || lng === null) return null;
  const category = CATEGORIES.includes(p.category as PlaceCategory)
    ? (p.category as PlaceCategory)
    : 'attraction';
  return {
    id,
    name,
    nameLocal: str(p.nameLocal, 120) ?? name,
    category,
    lat,
    lng,
    description: (typeof p.description === 'string' ? p.description : '').slice(0, 500),
    externalUrl: httpsUrl(p.externalUrl),
    photo: httpsUrl(p.photo),
  };
}

/**
 * Up to 6 destinations, up to 40 places each (an explore returns up to 12; an import from a
 * My Maps map up to 40); anything that fails validation is dropped silently.
 */
export function sanitizeExploredDestinations(raw: unknown): Destination[] {
  if (!Array.isArray(raw)) return [];
  const out: Destination[] = [];
  for (const item of raw.slice(0, 6)) {
    const d = (item ?? {}) as Record<string, unknown>;
    const slug =
      typeof d.slug === 'string' && /^explored-[a-z0-9-]{1,50}$/.test(d.slug) ? d.slug : null;
    const name = str(d.name, 80);
    const center = (d.center ?? {}) as Record<string, unknown>;
    const lat = num(center.lat);
    const lng = num(center.lng);
    if (!slug || !name || lat === null || lng === null) continue;
    const places = (Array.isArray(d.places) ? d.places : [])
      .slice(0, 40)
      .map(sanitizePlace)
      .filter((p): p is Place => p !== null);
    if (places.length === 0) continue;
    out.push({
      slug,
      name,
      nameLocal: str(d.nameLocal, 80) ?? name,
      countrySlug: 'explored',
      flag: '🧭',
      center: { lat, lng },
      zoom: 12,
      tagline: UNVERIFIED,
      summary: (typeof d.summary === 'string' ? d.summary : '').slice(0, 600),
      countryCodes: (Array.isArray(d.countryCodes) ? d.countryCodes : [])
        .filter((c): c is string => typeof c === 'string' && /^[A-Z]{2}$/.test(c))
        .slice(0, 3),
      bestSeason: '',
      places,
      itinerary: [],
      practical: {
        flights: 'לא נבדק - היעד נחקר אוטומטית. בדקו טיסות מול חברות התעופה.',
        gettingAround: '',
        kosherOverview: 'אין לנו מידע כשרות על היעד הזה.',
      },
    });
  }
  return out;
}

import { destinations } from '@/data/destinations';
import { countries } from '@/data/countries';
import { HUBS, hubMembers } from '@/lib/seo/hubs';
import { promotedMembers } from '@/lib/seo/hubData';
import { dayColor } from '@/lib/trip/dayColors';
import { SAMPLE_TRIPS, buildSampleTrip } from '@/lib/trip/sampleTrips';
import { ROME_PREVIEW_MAP, routeOnFrame, type MapFrame } from '@/lib/trip/staticRoute';

/**
 * The data behind the homepage sections - server-only, because every function
 * here walks the whole catalog, and the catalog must never ship to the browser
 * (see the bundle work in the 2026-07-29 (ff)/(hh) session-log entries).
 *
 * **Every number rendered on the homepage comes from here, and none of them is
 * hand-written.** "33 places" on a Vienna tile is counted from Vienna's places
 * array, so a data session that adds ten places updates the homepage by itself.
 * The test next to this file asserts that against the real catalog.
 */

/**
 * The flagship cities: a **pinned** list rather than a computed one, and
 * deliberately not the previous random shuffle.
 *
 * The shuffle gave every one of 166 destinations an equal chance, which is
 * fair to the catalog and wrong for the homepage - it put a Finnish road and a
 * Lithuanian cathedral in the hero band as often as Rome. The hot grid on a
 * storefront is picked, not drawn. These eight are the cities Israelis
 * actually fly to (the flight-frequency data in the session log), and they
 * are the ones with enough places, photos and kosher coverage that a "33
 * places" tile is a real promise. Swapping one is a one-line edit.
 */
export const FLAGSHIP_SLUGS = [
  'vienna',
  'rome',
  'prague',
  'budapest',
  'athens',
  'bangkok',
  'dubai',
  'new-york',
] as const;

/** The hero's photograph. The page serves its own crops of it, so it is named here for the credit. */
export const HERO_PHOTO =
  'https://upload.wikimedia.org/wikipedia/commons/thumb/3/37/Oia_sunset_-_panoramio_%282%29.jpg/500px-Oia_sunset_-_panoramio_%282%29.jpg';

/**
 * Cities whose landmark photo does not survive a card crop: the Burj Khalifa one is
 * nearly black and the Statue of Liberty one loses its head. These use the city photo.
 */
const USE_CITY_PHOTO = new Set(['dubai', 'new-york']);

export interface FlagshipCard {
  slug: string;
  name: string;
  country: string;
  photo?: string;
  places: number;
  days: number;
  kosher: number;
  score?: number;
}

export function flagshipCards(): FlagshipCard[] {
  const out: FlagshipCard[] = [];
  for (const slug of FLAGSHIP_SLUGS) {
    const d = destinations.find((x) => x.slug === slug);
    if (!d) continue; // a renamed slug drops the tile rather than crashing the homepage
    const country = countries.find((c) => c.slug === d.countrySlug);
    out.push({
      slug: d.slug,
      name: d.name,
      country: country?.name ?? '',
      photo: USE_CITY_PHOTO.has(slug) ? d.photo : (d.iconicLandmark?.photo ?? d.photo),
      places: d.places.length,
      days: d.itinerary.length,
      kosher: d.places.filter((p) => p.category.startsWith('kosher')).length,
      score: d.editorialRating?.score,
    });
  }
  return out;
}

export interface CountryTile {
  slug: string;
  name: string;
  flag: string;
  destinations: number;
  places: number;
}

/** How many country tiles the homepage shows - two rows of five on desktop. */
export const HOME_COUNTRY_TILES = 10;

/**
 * Countries ranked by how much we actually have on them (places, then
 * destinations) - the tiles say "5 destinations · 81 places", so ranking by
 * anything else would put a thin country above a rich one and make the number
 * on the tile look like a mistake.
 */
export function popularCountries(limit = HOME_COUNTRY_TILES): CountryTile[] {
  return countries
    .map((c) => {
      const ds = destinations.filter((d) => d.countrySlug === c.slug);
      return {
        slug: c.slug,
        name: c.name,
        flag: c.flag,
        destinations: ds.length,
        places: ds.reduce((n, d) => n + d.places.length, 0),
      };
    })
    .filter((c) => c.destinations > 0)
    .sort((a, b) => b.places - a.places || b.destinations - a.destinations || a.slug.localeCompare(b.slug))
    .slice(0, limit);
}

export interface CollectionTile {
  slug: string;
  title: string;
  emoji: string;
  count: number;
  /** A photo from one of the hub's destinations, never the same as another tile's. */
  photo?: string;
  /** The first few destination names in the hub, shown under the tile title joined by a middle dot. */
  sample: string[];
}

/**
 * The collection hubs with their member counts. The count is computed exactly
 * the way `/collections` computes it - against the promoted set - so the
 * number on the homepage tile equals the number on the hub page it opens.
 */
export function collectionTiles(): CollectionTile[] {
  const members = promotedMembers();
  // Photo tiles since 2026-12-09 (the text list read as plain): each hub takes
  // the first member photo no earlier hub has used, so no two tiles repeat.
  const used = new Set<string>();
  return HUBS.map((hub) => {
    const mine = hubMembers(hub, members);
    const photos = mine.map((m) => m.dest.iconicLandmark?.photo ?? m.dest.photo).filter((x): x is string => Boolean(x));
    const photo = photos.find((x) => !used.has(x)) ?? photos[0];
    if (photo) used.add(photo);
    return {
      slug: hub.slug,
      title: hub.title,
      emoji: hub.emoji,
      count: mine.length,
      photo,
      sample: mine.slice(0, 3).map((m) => m.dest.name),
    };
  }).filter((t) => t.count > 0);
}

/**
 * The four trip types the homepage shows, each with a photo from one of its own
 * destinations. All of the hubs used to be here, and their first members are the
 * flagship cities, so the same few photos came round again. `/collections` has the rest.
 */
export const HOME_COLLECTIONS: { slug: string; photoFrom: string }[] = [
  { slug: 'family', photoFrom: 'mallorca' },
  { slug: 'kosher', photoFrom: 'london' },
  { slug: 'nature', photoFrom: 'dolomites' },
  { slug: 'romantic', photoFrom: 'florence' },
];

export function homeCollections(): CollectionTile[] {
  const tiles = collectionTiles();
  return HOME_COLLECTIONS.flatMap(({ slug, photoFrom }) => {
    const tile = tiles.find((t) => t.slug === slug);
    const photo = destinations.find((d) => d.slug === photoFrom)?.photo;
    return tile ? [{ ...tile, photo }] : [];
  });
}

/** The stop behind the shared-trip mock, which shows a day in Rome. */
export function sharedTripPhoto(): string | undefined {
  return destinations.find((d) => d.slug === 'rome')?.places.find((p) => p.id === 'rom-campo')?.photo;
}

/** Every catalog photo the homepage draws, except the hero, which has crops of its own. */
export function homePagePhotos(): string[] {
  return [
    samplePreview()?.photo.url,
    sharedTripPhoto(),
    ...[...flagshipCards(), ...homeCollections()].map((c) => c.photo),
  ].filter((p): p is string => Boolean(p));
}

/**
 * The sample trip the hero shows as a preview, and the stop whose photo leads it.
 *
 * Pinned, like the flagships. The photo is one of the trip's own stops rather than
 * the city's landmark, because the Colosseum already appears twice further down the
 * page (the Rome tile and the shared-trip block).
 */
export const PREVIEW_SAMPLE_KEY = 'rome-4';
export const PREVIEW_PHOTO_PLACE_ID = 'rom-trevi';

/** How many days the preview spells out, and how many stops it names in each. */
const PREVIEW_DAYS = 3;
const PREVIEW_STOPS = 3;

export interface SamplePreview {
  /** The `SAMPLE_TRIPS` key - pressing the preview opens exactly this sample. */
  key: string;
  title: string;
  country: string;
  days: number;
  stops: number;
  photo: { url: string; alt: string };
  /** The first days only. */
  outline: { color: string; stops: string[]; more: number }[];
  map: Pick<MapFrame, 'src' | 'width' | 'height'>;
  /** Every day of the trip, in the colours the trip screen uses for them. */
  route: { color: string; points: [number, number][] }[];
}

/**
 * The hero's trip preview, read off the trip the button opens.
 *
 * It runs `buildSampleTrip` - the same function the press runs in the browser - and
 * describes the result, so the card cannot promise a stop, a day or a count that the
 * opened trip does not have. Null when the sample cannot be built or its photo stop
 * is gone; the hero then falls back to the plain sample buttons.
 */
export function samplePreview(): SamplePreview | null {
  const sample = SAMPLE_TRIPS.find((s) => s.key === PREVIEW_SAMPLE_KEY);
  if (!sample) return null;
  const cities = destinations.filter((d) => sample.citySlugs.includes(d.slug));
  const trip = buildSampleTrip(sample, cities);
  if (!trip) return null;

  const places = new Map(cities.flatMap((c) => c.places).map((p) => [p.id, p]));
  const days = trip.days.map((d) => d.placeIds.flatMap((id) => places.get(id) ?? []));
  const lead = days.flat().find((p) => p.id === PREVIEW_PHOTO_PLACE_ID);
  if (!lead?.photo) return null;

  return {
    key: sample.key,
    title: trip.name,
    country: countries.find((c) => c.slug === cities[0].countrySlug)?.name ?? '',
    days: days.length,
    stops: days.flat().length,
    photo: { url: lead.photo, alt: lead.name },
    outline: days.slice(0, PREVIEW_DAYS).map((stops, i) => ({
      color: dayColor(i),
      stops: stops.slice(0, PREVIEW_STOPS).map((p) => p.name),
      more: Math.max(0, stops.length - PREVIEW_STOPS),
    })),
    map: { src: ROME_PREVIEW_MAP.src, width: ROME_PREVIEW_MAP.width, height: ROME_PREVIEW_MAP.height },
    route: routeOnFrame(days, ROME_PREVIEW_MAP).map((points, i) => ({
      color: dayColor(i),
      points,
    })),
  };
}

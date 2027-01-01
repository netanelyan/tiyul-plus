import { countries } from '@/data/countries';
import { destinations } from '@/data/destinations';
import { citySearchNames, normalizeQuery } from '@/lib/citySearch';

/**
 * Server only - the videos we posted, newest first, each with the page of its place.
 *
 * The list is written by the program that posts them (tiyul-social, src/video/siteFeed.js) every quarter of
 * an hour. When it cannot be read the page still stands, with the destinations instead of the videos.
 */
const BASE = 'https://cards.tiyulplus.com/cards';

export interface PostedVideo {
  id: string;
  title: string;
  /** The place as the video names it, or null for a video about flying, packing and the like. */
  place: string | null;
  poster: string | null;
  href: string;
}

/** With or without "the": a video says "the Dolomites" as one word and so does the catalog, but not always both. */
const plain = (s: string) => normalizeQuery(s).replace(/^ה(?=.{4})/, '');

/** Places the videos spell, or cut, differently from the catalog. */
const ALSO: Record<string, string> = {
  'שוויץ': '/countries/switzerland',
  'טוקיו': '/destinations/tokyo',
};

/** The page of a place: a city first, then a country. A place we do not have opens the trip form. */
export function placeHref(place: string | null): string {
  if (!place) return '/planner';
  if (ALSO[place]) return ALSO[place];
  const want = plain(place);
  const city = destinations.find((d) => citySearchNames(d).some((n) => plain(n) === want));
  if (city) return `/destinations/${city.slug}`;
  const country = countries.find((c) => plain(c.name) === want);
  return country ? `/countries/${country.slug}` : '/planner';
}

/** Takes what the file says and keeps only what has the right shape. */
export function parseVideoFeed(raw: unknown): PostedVideo[] {
  const rows = (raw as { videos?: unknown })?.videos;
  if (!Array.isArray(rows)) return [];
  return rows.flatMap((r: Record<string, unknown>) => {
    const { id, title, place, poster } = r ?? {};
    if (typeof id !== 'string' || !/^[a-z0-9-]{2,42}$/.test(id) || typeof title !== 'string' || !title.trim()) return [];
    const where = typeof place === 'string' && place.trim() ? place.trim().slice(0, 40) : null;
    return [
      {
        id,
        title: title.trim().slice(0, 120),
        place: where,
        poster: typeof poster === 'string' && /^video-[a-z0-9-]+\.jpg$/.test(poster) ? `${BASE}/${poster}` : null,
        href: placeHref(where),
      },
    ];
  });
}

export async function readVideoFeed(): Promise<PostedVideo[]> {
  try {
    const res = await fetch(process.env.VIDEO_FEED_URL || `${BASE}/videos.json`, {
      next: { revalidate: 600 },
      signal: AbortSignal.timeout(4000),
    });
    return res.ok ? parseVideoFeed(await res.json()) : [];
  } catch {
    return [];
  }
}

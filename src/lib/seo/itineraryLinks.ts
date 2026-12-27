/**
 * Internal links to the itinerary landing pages.
 *
 * ## The defect this closes
 *
 * The itinerary pages were in the sitemap and nowhere else. The only link to one was
 * the "other lengths of the same city" block on the itinerary page itself, and the
 * rollout deliberately ships one length per city (see `rolledOutItineraryPages`), so
 * that block had nothing to list on any live page and never rendered. No visitor could
 * reach the pages from the site, and Google asks for at least one crawlable link to
 * every page that matters.
 *
 * Every list here is derived from the same rollout function that builds the pages, so a
 * link can never point at a length that is not live, and raising
 * `ITINERARY_ROLLOUT_LIMIT` links the new pages with no other edit.
 *
 * **Server only**: it imports the whole catalog.
 */
import { destinations } from '@/data/destinations';
import { countries } from '@/data/countries';
import { rolledOutItineraryPages, toDestLike } from './itineraries';
import { itineraryLead, itineraryStops } from './snippets';

export interface ItineraryLink {
  href: string;
  slug: string;
  days: number;
  countrySlug: string;
  /** The city name alone, for a list that already sits under its country. */
  city: string;
  /** "Trip to X, N days" - the query shape the page's own title opens with. */
  label: string;
  stops: number;
}

export interface ItineraryCountryGroup {
  slug: string;
  name: string;
  flag: string;
  links: ItineraryLink[];
}

const BY_SLUG = new Map(destinations.map((d) => [d.slug, d]));

/** Every live itinerary page, in rollout order. */
export const itineraryLinks: readonly ItineraryLink[] = rolledOutItineraryPages(
  destinations.map(toDestLike),
).map(({ slug, days }) => {
  const dest = BY_SLUG.get(slug)!;
  return {
    href: `/itinerary/${slug}/${days}`,
    slug,
    days,
    countrySlug: dest.countrySlug,
    city: dest.name,
    label: itineraryLead(dest, days),
    stops: itineraryStops(dest, days),
  };
});

const shortestFirst = (a: ItineraryLink, b: ItineraryLink) => a.days - b.days;

/** The live itineraries of one city, for its destination page. */
export function itinerariesForDestination(slug: string): ItineraryLink[] {
  return itineraryLinks.filter((l) => l.slug === slug).sort(shortestFirst);
}

/** The live itineraries of one country, for its country page. */
export function itinerariesForCountry(countrySlug: string): ItineraryLink[] {
  return itineraryLinks.filter((l) => l.countrySlug === countrySlug);
}

/** How many related itineraries one itinerary page offers. */
export const MAX_RELATED = 6;

/** Where to go from an itinerary: other lengths of the same city, then the same country. */
export function relatedItineraries(slug: string, days: number): ItineraryLink[] {
  const countrySlug = BY_SLUG.get(slug)?.countrySlug;
  const sameCity = itinerariesForDestination(slug).filter((l) => l.days !== days);
  const sameCountry = itineraryLinks.filter((l) => l.countrySlug === countrySlug && l.slug !== slug);
  return [...sameCity, ...sameCountry].slice(0, MAX_RELATED);
}

/** The whole set grouped by country, in rollout order, for the index on /collections. */
export function itineraryIndex(): ItineraryCountryGroup[] {
  const groups = new Map<string, ItineraryCountryGroup>();
  for (const link of itineraryLinks) {
    let group = groups.get(link.countrySlug);
    if (!group) {
      const country = countries.find((c) => c.slug === link.countrySlug)!;
      group = { slug: country.slug, name: country.name, flag: country.flag, links: [] };
      groups.set(link.countrySlug, group);
    }
    group.links.push(link);
  }
  return [...groups.values()];
}

/** The index is a section of the collections page, not a page of its own. */
export const ITINERARY_INDEX_HREF = '/collections#itineraries';

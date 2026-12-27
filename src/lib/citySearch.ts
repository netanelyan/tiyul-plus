import type { Country, Destination, DestinationSummary } from '@/lib/types';

/**
 * City search shared by all city pickers on the site (the planning wizard,
 * adding a day to a trip). Searches on the Hebrew name, the local name, the
 * slug, the country name and common aliases - the same approach that
 * already exists in the kosher search, in one place so it does not fork.
 */

export interface CityOption {
  slug: string;
  name: string;
  nameLocal: string;
  flag: string;
  country: string;
  /** All the search fields normalized and joined - for fast comparison */
  haystack: string;
}

// Hebrew aliases that do not appear in name/nameLocal - misspellings and rarer variants,
// searched but never shown. A second spelling that is genuinely common goes in the
// destination's own `altSpellings`, which the page also displays.
const ALIASES: Record<string, string[]> = {
  vienna: ['וינא'],
  prague: ["פראג'"],
  rome: ['רום'],
  bangkok: ['באנגקוק'],
  krakow: ['קראקוב'],
  marrakesh: ['מראקש'],
  tallinn: ['טלין'],
  'ohrid-skopje': ['אוכריד'],
};

export const normalizeQuery = (s: string) => s.trim().toLowerCase().replace(/['׳״]/g, '');

type CityNames = Pick<Destination, 'slug' | 'name' | 'nameLocal' | 'altSpellings'>;
type CitySource = CityNames & Pick<Destination, 'flag'>;

/**
 * Every name a city can be searched by. All the search boxes on the site build on this
 * one list - two of them used to keep their own, and only one of the two had aliases.
 */
export function citySearchNames(d: CityNames): string[] {
  return [d.name, d.nameLocal, d.slug, ...(d.altSpellings ?? []), ...(ALIASES[d.slug] ?? [])];
}

function toOption(d: CitySource, country: string): CityOption {
  return {
    slug: d.slug,
    name: d.name,
    nameLocal: d.nameLocal,
    flag: d.flag,
    country,
    haystack: [...citySearchNames(d), country]
      .map(normalizeQuery)
      .join(' | '),
  };
}

export function buildCityOptions(destinations: Destination[], countries: Country[]): CityOption[] {
  const countryName = new Map(countries.map((c) => [c.slug, c.name]));
  return destinations.map((d) => toOption(d, countryName.get(d.countrySlug) ?? ''));
}

/**
 * The same options from a DestinationSummary - the shape server pages get
 * from the provider (the country name is already resolved inside it, no
 * need for the country list).
 */
export function buildCityOptionsFromSummaries(summaries: DestinationSummary[]): CityOption[] {
  return summaries.map((d) => toOption(d, d.country));
}

export function filterCities(options: CityOption[], query: string): CityOption[] {
  const q = normalizeQuery(query);
  if (!q) return options;
  return options.filter((o) => o.haystack.includes(q));
}

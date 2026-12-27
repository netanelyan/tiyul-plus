import { countries } from '@/data/countries';
import { destinations } from '@/data/destinations';
import type { Country, Destination } from '@/lib/types';

/**
 * What an Israeli traveller reads before the plan: a travel warning or an entry limit.
 *
 * The words are our own reviewed texts, found by what they say, so correcting a text
 * corrects the notice and there is no second list to forget. Written by code and shown
 * by code: in the chat before the trip appears, and on the trip itself.
 *
 * It knows only what our texts say. There is no live feed of warnings here, so a place
 * with no notice is a place we wrote nothing about, not a place known to be safe.
 */

const NO_RELATIONS = /אין (?:[^.]{0,40})יחסים דיפלומטיים/;
/** Our text itself calls the warning severe: quoted, not paraphrased */
const SEVERE = /אזהרה חמורה/;
const HEADQUARTERS = /אזהר(?:ת|ות) ה?מסע|ה?מטה לבי?טחון לאומי/;
/** A warning about a part of the country that the route does not enter */
const ELSEWHERE = /אינם חלק/;

export const CHECK_WARNINGS =
  'לפני שמזמינים משהו, בדקו באתר המטה לביטחון לאומי מה אזהרת המסע העדכנית.';

const sentencesOf = (practical: object | undefined): string[] =>
  Object.values(practical ?? {})
    .filter((v): v is string => typeof v === 'string')
    .flatMap((v) => v.split(/(?<=\.)\s/))
    .filter((s) => (NO_RELATIONS.test(s) || HEADQUARTERS.test(s)) && !ELSEWHERE.test(s));

const cache = new Map<string, string | null>();

function build(d: Destination, c: Country | undefined): string | null {
  const own = [...sentencesOf(d.practical), ...sentencesOf({ summary: d.summary })];
  const national = sentencesOf(c?.practical);
  // One city's text can carry the warning about its whole country (Jordan, Turkey)
  const sibling = destinations.some(
    (x) => x.countrySlug === d.countrySlug && sentencesOf(x.practical).length > 0,
  );
  if (own.length === 0 && national.length === 0 && !sibling) return null;
  const quoted = [...national, ...own].find((s) => NO_RELATIONS.test(s) || SEVERE.test(s));
  const place = c?.name ?? d.name;
  return [`${place}:`, (quoted ?? '').replace(/^חשוב מאוד: /, ''), quoted && SEVERE.test(quoted) ? '' : CHECK_WARNINGS].filter(Boolean).join(' ');
}

export function travelNotice(slug: string): string | null {
  if (!cache.has(slug)) {
    const d = destinations.find((x) => x.slug === slug);
    cache.set(slug, d ? build(d, countries.find((c) => c.slug === d.countrySlug)) : null);
  }
  return cache.get(slug) ?? null;
}

/**
 * Countries an Israeli may not enter without a permit under Israeli law. An explored
 * place there is not turned into a trip. Read from the encyclopedia's own opening
 * sentences, which name the country; one that also names Israel is a place on our side
 * of the border.
 */
const BARRED = /לבנון|סוריה|עיראק|איראן|תימן|רצועת עזה|Lebanon|Syria|Iraq|Iran\b|Yemen|Gaza Strip/;

export const isBarred = (d: { name: string; summary: string }): boolean => {
  const text = `${d.name} ${d.summary}`;
  return BARRED.test(text) && !/ישראל|Israel/.test(text);
};

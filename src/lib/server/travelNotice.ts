import { countries } from '@/data/countries';
import { destinations } from '@/data/destinations';
import official from '@/data/travelWarnings.json' with { type: 'json' };
import type { Country, Destination } from '@/lib/types';

/**
 * What an Israeli traveller reads before the plan: a travel warning or an entry limit.
 *
 * The levels are the official ones, copied into `data/travelWarnings.json` from the table
 * of the National Security Council and the notices of the Foreign Ministry, with the
 * source and the day they were read. Only levels 3 and 4 are in the file: the table
 * covers the whole world, so a country that is missing from it had a lower level that day.
 * Entry limits that are not a warning (no diplomatic relations) are quoted from our own
 * reviewed texts. All of it is shown by code: in the chat before the trip appears, on the
 * trip, in the planner and on a shared link.
 */

interface NscEntry {
  name: string;
  level: number[];
  text: string;
}
interface MinistryEntry {
  name: string;
  updated: string;
  url: string;
  text: string;
}
const NSC: Record<string, NscEntry> = official.nsc.countries;
const MINISTRY: Record<string, MinistryEntry> = official.foreignMinistry.avoid;

/* ---------- How old is the copy? ---------- */

/** The same limit the slideshows use for their copy of the table */
export const MAX_WARNING_AGE_DAYS = 30;

const ageDays = (date: string, now: Date): number => (now.getTime() - Date.parse(date)) / 86_400_000;

/**
 * Past the limit no explored trip is built at all: a country may have become dangerous
 * since, and nobody would know. Refresh the file with `scripts/fetch-travel-warnings.mjs`.
 */
export const warningsAreStale = (now = new Date()): boolean => ageDays(official.checked, now) > MAX_WARNING_AGE_DAYS;

/** Days until our copy passes the limit; negative once it has */
export const warningDaysLeft = (now = new Date()): number =>
  Math.ceil(MAX_WARNING_AGE_DAYS - ageDays(official.checked, now));

const dayHe = (iso: string): string => iso.split('-').map(Number).reverse().join('.');
const CHECKED = `נבדק ב-${dayHe(official.checked)}`;

/* ---------- Warnings about a part of a country ---------- */

type Point = { lat: number; lng: number };
/** south, north, west, east */
type Box = [number, number, number, number];

/**
 * Where the official text limits level 4 to a part of the country, these boxes say
 * whether a point is in that part. They are drawn by us and generously, so a place just
 * outside is refused rather than one inside let through. A country whose level 4 covers a
 * part and that has no box here is refused as a whole. The official text says "parts of
 * Java" without saying which, so all of Java counts.
 */
const LEVEL_4_PARTS: Record<string, Box[]> = {
  IN: [[32.5, 35.5, 73, 76.9]],
  TH: [[5.5, 7.4, 99.7, 102.3]],
  PH: [[4.5, 9, 119, 127], [9, 9.3, 124.4, 127], [9.3, 10.5, 125.2, 127]],
  ID: [[-6.2, 6.2, 94.8, 106.9], [-9, -5.5, 105, 114.42], [-7.5, 2, 118.7, 125.5], [-9.5, 1.1, 129.3, 141.1]],
  UZ: [[37, 37.7, 66.4, 68.5]],
};

const inPart = (iso: string, p: Point): boolean =>
  (LEVEL_4_PARTS[iso] ?? []).some(([s, n, w, e]) => p.lat >= s && p.lat <= n && p.lng >= w && p.lng <= e);

/** Is this point under the most severe official level? */
export function isLevel4(iso: string, at: Point): boolean {
  const entry = NSC[iso];
  if (!entry || Math.max(...entry.level) < 4) return false;
  return entry.level.length === 1 || !LEVEL_4_PARTS[iso] || inPart(iso, at);
}

/* ---------- The notice on a catalog trip ---------- */

const NO_RELATIONS = /אין (?:[^.]{0,40})יחסים דיפלומטיים/;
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

/** A flag emoji is the ISO code spelled in regional letters */
export const isoOfFlag = (flag: string): string =>
  [...flag].map((ch) => String.fromCharCode((ch.codePointAt(0) ?? 0) - 0x1f1e6 + 65)).join('');

const quote = (text: string): string => `"${text.trim().replace(/\.$/, '')}"`;

/** The official level, in the official words */
function officialLine(iso: string, at: Point): string {
  const entry = NSC[iso];
  if (!entry) return '';
  // "Parts of Java" does not say that this route is in them, so the whole text is quoted
  if (isLevel4(iso, at) && iso !== 'ID') {
    return `לפי המטה לביטחון לאומי זו אזהרת מסע ברמה 4, הרמה הגבוהה ביותר: ${quote(entry.text)}. ${CHECKED}.`;
  }
  // The rest of a country with a severe part: said only when it has a warning of its own
  if (entry.level.length > 1 && !entry.level.includes(3)) return '';
  if (entry.level.includes(4) && entry.level.length > 1 && iso !== 'ID') return '';
  // A small part of Peru that no route here enters
  if (iso === 'PE') return '';
  return `לפי המטה לביטחון לאומי זו אזהרת מסע ברמה ${entry.level.length === 1 ? entry.level[0] : entry.level.join('/')}: ${quote(entry.text)}. ${CHECKED}.`;
}

const cache = new Map<string, string | null>();

function build(d: Destination, c: Country | undefined): string | null {
  const own = [...sentencesOf(d.practical), ...sentencesOf({ summary: d.summary })];
  const national = sentencesOf(c?.practical);
  // One city's text can carry the warning about its whole country
  const sibling = destinations.some(
    (x) => x.countrySlug === d.countrySlug && sentencesOf(x.practical).length > 0,
  );
  const line = officialLine(isoOfFlag(d.flag), d.center);
  if (!line && own.length === 0 && national.length === 0 && !sibling) return null;
  // Our own texts give no level here: the official one above is the dated one
  const relations = [...national, ...own].find((s) => NO_RELATIONS.test(s));
  return [`${c?.name ?? d.name}:`, line, (relations ?? '').replace(/^חשוב מאוד: /, ''), CHECK_WARNINGS]
    .filter(Boolean)
    .join(' ');
}

/** Past the limit the warning stays on screen, with its date and a word about its age */
export const OUTDATED =
  'עברו יותר מ-30 ימים מהבדיקה, וייתכן שהאזהרה השתנתה מאז.';
const withAge = (notice: string, now: Date): string =>
  warningsAreStale(now) && notice.includes(CHECKED) ? `${notice} ${OUTDATED}` : notice;

export function travelNotice(slug: string, now = new Date()): string | null {
  if (!cache.has(slug)) {
    const d = destinations.find((x) => x.slug === slug);
    cache.set(slug, d ? build(d, countries.find((c) => c.slug === d.countrySlug)) : null);
  }
  const notice = cache.get(slug);
  return notice ? withAge(notice, now) : null;
}

/** The notices of a whole trip, each once: two cities in one country share theirs */
export const tripNotices = (slugs: string[]): string[] => [
  ...new Set(slugs.flatMap((s) => travelNotice(s) ?? [])),
];

/** The notice as it was first shown, whatever its age is now */
export const noticeWithoutAge = (slug: string): string | null => travelNotice(slug, new Date(official.checked));

/** The level 4 warning of a country that is known only by its code (an imported map) */
export const level4Notice = (iso: string): string =>
  `${NSC[iso].name}: לפי המטה לביטחון לאומי יש כאן אזהרת מסע ברמה 4, הרמה הגבוהה ביותר: ${quote(NSC[iso].text)}. ${CHECKED}. ${CHECK_WARNINGS}${warningsAreStale() ? ` ${OUTDATED}` : ''}`;

/* ---------- Which places may not be explored into a trip ---------- */

/** Israeli law, which is not a warning level: entry without a permit is an offence */
const BY_LAW = new Set(['LB', 'SY', 'IQ', 'IR', 'YE']);
/** Not in the table, which is about foreign countries */
const GAZA = /רצועת עזה|Gaza Strip/;

/**
 * For a place whose country code is not known (one the browser stored before the code was
 * kept): the country names, in the opening sentence only.
 */
const EN_NAMES: Record<string, string> = {
  AF: 'Afghanistan', DZ: 'Algeria', BD: 'Bangladesh', BF: 'Burkina Faso', BH: 'Bahrain', CF: 'Central African Republic',
  EG: 'Egypt', IQ: 'Iraq', IR: 'Iran', JO: 'Jordan', KP: 'North Korea', KW: 'Kuwait', LB: 'Lebanon', LY: 'Libya',
  ML: 'Mali', MM: 'Myanmar', MR: 'Mauritania', MY: 'Malaysia', OM: 'Oman', PK: 'Pakistan', QA: 'Qatar', RU: 'Russia',
  SD: 'Sudan', SO: 'Somalia', SS: 'South Sudan', SY: 'Syria', TN: 'Tunisia', TR: 'Turkey', UA: 'Ukraine', VE: 'Venezuela',
  YE: 'Yemen',
};
const HE_SPELLINGS: Record<string, string> = { TR: 'טורקיה', PK: 'פקיסטן' };

function countryFromText(text: string): string | null {
  const opening = text.split(/(?<=\.)\s/)[0];
  if (/ישראל|Israel/.test(opening)) return 'IL';
  for (const [iso, en] of Object.entries(EN_NAMES)) {
    const names = [NSC[iso]?.name, MINISTRY[iso]?.name, HE_SPELLINGS[iso]].filter((n): n is string => Boolean(n));
    if (new RegExp(`\\b${en}\\b`).test(opening) || names.some((n) => opening.includes(n))) return iso;
  }
  return null;
}

export interface ExploredPlace {
  name: string;
  summary: string;
  center: Point;
  /** ISO codes from the encyclopedia; empty when it did not say */
  countryCodes?: string[];
}

/**
 * Why no trip may be built automatically to a place outside our catalog, as the sentence
 * the visitor reads, or null when it may.
 *
 * Refused: the most severe official warning, a Foreign Ministry call not to travel, a
 * country at war, a country closed by law - and, since silence would be a guess, a place
 * whose country is unknown and any place at all once our copy of the table is too old.
 */
export function exploreRefusal(d: ExploredPlace, now = new Date()): string | null {
  const known = d.countryCodes?.length ? d.countryCodes : [countryFromText(`${d.name} ${d.summary}`)].flatMap((c) => c ?? []);
  const no = `לא אבנה מסלול ${d.name ? `ליעד הזה (${d.name})` : 'ליעד הזה'}.`;
  if (known.some((c) => BY_LAW.has(c))) {
    return `${no} לפי החוק, ישראלים צריכים היתר מיוחד כדי להיכנס לשם.`;
  }
  if (known.includes('PS') || (!known.includes('IL') && GAZA.test(`${d.name} ${d.summary}`))) {
    return `${no} הכניסה של ישראלים לשם מוגבלת.`;
  }
  for (const iso of known) {
    if (isLevel4(iso, d.center)) {
      return `${no} לפי המטה לביטחון לאומי יש שם אזהרת מסע ברמה 4, הרמה הגבוהה ביותר (${CHECKED}).`;
    }
    const m = MINISTRY[iso];
    if (m) return `${no} כך כתוב באתר משרד החוץ: ${quote(m.text)} (${CHECKED}).`;
    // Level 3 with an outright ban in the text
    if (/חל איסור/.test(NSC[iso]?.text ?? '')) {
      return `${no} לפי המטה לביטחון לאומי ${quote(NSC[iso].text)} (${CHECKED}).`;
    }
  }
  if (warningsAreStale(now)) {
    console.warn('[warnings] data/travelWarnings.json is too old, so no place outside the catalog is explored');
    return `${no} הוא לא במאגר שלנו, ואין לי כרגע מידע עדכני על אזהרות מסע.`;
  }
  if (known.length === 0) return `${no} הוא לא במאגר שלנו, ולא הצלחתי לבדוק אם יש שם אזהרת מסע.`;
  return null;
}

import { countries } from '@/data/countries';
import { isKosher } from '@/lib/categories';
import { hePrefix, inHe } from '@/lib/hebrew';
import { destinations } from '@/data/destinations';
import { WORLD_COUNTRIES } from '@/data/worldCountries';
import { nameForms, normalizeName, resolveMessage } from '@/lib/server/placeResolve';
import type { Destination, Place, PlaceCategory } from '@/lib/types';
import {
  conversationStates,
  mentionsSmallChildren,
  statedPace,
  statesInterests,
  statesPace,
  statesParty,
  statesTripLength,
} from '@/lib/server/tripBrief';
import { MAX_TRIP_DAYS, allKnown, isKnownWord, lengthOf, rangeNote, rawTokensOf, requestedDays, tokensOf } from '@/lib/server/plainText';
import type { VisitorSaid } from '@/lib/trip/dayOptions';
import type { Trip } from '@/lib/trip/types';

/**
 * ---------- A first draft at once, the question afterwards (2026-12-27) ----------
 *
 * From 2026-08-18 the agent refused to build until it knew how long the trip was
 * and who was coming. That was a deliberate decision of Netanel's, made after a
 * 4-day trip nobody had asked for. The owner has now reversed it: a
 * visitor who typed "3 days in Rome" got a question where a trip should have been.
 *
 * What was wrong with those four days was that they were **silent**. So the draft
 * is built on defaults, and the defaults are said out loud, right under the answer,
 * with one question whose buttons change the same trip.
 *
 * The parts that must be right are written here and not by the model: how many
 * days to use, which assumptions were made, the question, its buttons. The model
 * picks the places. That also makes a plain request one model call: the reply is
 * `draftSummary`, and nothing is left for a second one to say.
 *
 * Kashrut and Shabbat are not mentioned anywhere in this file, on purpose: they are
 * the traveller's own toggles, never an assumption and never a question.
 */

type Message = { role: string; content: string };

const citySlugsBySlug = new Map(destinations.map((d) => [d.slug, d]));

/* ------------------------------------------------------------------ *
 * Which destinations did the traveller name?
 * ------------------------------------------------------------------ */

export interface NamedPlaces {
  cities: string[];
  /** Countries named without any of their cities */
  countries: string[];
  /** The countries came from the name of a region, so not all of them belong in one trip */
  region?: true;
}

/** Regions small enough for one trip, as the countries we cover in them */
const REGIONS: Record<string, string[]> = {
  'בלקן': ['croatia', 'slovenia', 'bosnia', 'montenegro', 'albania', 'serbia', 'north-macedonia', 'bulgaria', 'romania'],
  'סקנדינביה': ['norway', 'sweden', 'denmark', 'finland'],
  'בלטיות': ['lithuania', 'latvia', 'estonia'],
  'קווקז': ['georgia', 'armenia', 'azerbaijan'],
  'קוקז': ['georgia', 'armenia', 'azerbaijan'],
  'בנלוקס': ['belgium', 'netherlands'],
  'מרכז אסיה': ['kazakhstan', 'uzbekistan', 'kyrgyzstan'],
};

/** What people call a place, where the catalog calls it something else */
const ALIASES: Record<string, { city?: string; country?: string }> = {
  'ארהב': { country: 'usa' },
  'אנגליה': { country: 'united-kingdom' },
  'סקוטלנד': { city: 'edinburgh' },
  'טוסקנה': { city: 'florence' },
  'תל אביב': { city: 'tel-aviv' },
  'ים המלח': { city: 'dead-sea' },
  'קפריסינ': { country: 'cyprus' },
};

/**
 * Words inside a compound catalog name ("the Tatra mountains", "north Albania")
 * that say nothing about which place it is. Without this list "a trip up north"
 * would be a trip to Albania.
 */
const GENERIC = new Set(
  [
    'הרי', 'עמק', 'עמקי', 'צפון', 'דרום', 'מערב', 'מזרח', 'מרכז', 'המרכז', 'אגם', 'אגמים', 'האגמים',
    'האי', 'האיים', 'ואיי', 'חוף', 'החוף', 'וחוף', 'אזור', 'והאזור', 'קניון', 'וקניון', 'מפרץ', 'ומפרץ',
    'מדבר', 'ומדבר', 'ומדברי', 'ארץ', 'כביש', 'חצי', 'רכס', 'ורכס', 'מישור', 'ומישור', 'הצפוני', 'הדרומי',
    'הדרומית', 'המזרח', 'הגדול', 'הגבוהים', 'הקטנים', 'האדום', 'הענן', 'ויערות', 'יערות', 'הגעש', 'הקפת',
    'המשולש', 'התרבותי', 'המפורז', 'הערבה', 'והערבה', 'שמעבר', 'התעלה', 'רמת', 'פארקי', 'הארקטי', 'ארצות',
    'הברית', 'איחוד', 'אפריקה', 'חדש', 'אוויר', 'זילנד', 'אינגלנד', 'והריביירה', 'קוסטה', 'גראנד', 'הגרנד',
    'המערב', 'והאלפים', 'האלפים', 'והרי', 'השוודית', 'הפינית', 'המלזית', 'היפניים', 'האלבניים', 'הקנדיים',
    'הסקסונית', 'הליקי', 'התה', 'הגן',
  ].map(normalizeName),
);

const wordsOf = tokensOf;

interface Phrase {
  words: string[];
  /** A word that opens a compound name ("Tokyo and Mount Fuji"), and not one from inside it */
  head?: true;
  city?: string;
  country?: string;
}

let phraseCache: { whole: Phrase[]; partial: Map<string, Phrase[]> } | null = null;

function phrases() {
  if (phraseCache) return phraseCache;
  const whole: Phrase[] = [];
  const partial = new Map<string, Phrase[]>();
  const add = (raw: string, target: Omit<Phrase, 'words'>, compound: boolean) => {
    const words = wordsOf(raw);
    if (words.length === 0 || words.join('').length < 3) return;
    whole.push({ words, ...target });
    if (!compound || words.length < 2) return;
    for (const [i, w] of words.entries()) {
      // "and Krabi" inside a name is how the traveller's "Krabi" is written there
      const bare = /^[וה]/.test(w) && w.length >= 5 ? [w, w.slice(1)] : [w];
      for (const form of bare) {
        // Nor a word that means something by itself: "in the spring" is not the second half of Tel Aviv
        if (form.length < 4 || [w, form, form.replace(/^ה/, '')].some((x) => GENERIC.has(x)) || isKnownWord(form)) continue;
        partial.set(form, [...(partial.get(form) ?? []), { words: [form], ...target, ...(i === 0 ? { head: true as const } : {}) }]);
      }
    }
  };
  for (const [name, target] of Object.entries(ALIASES)) add(name, target, false);
  for (const c of countries) {
    add(c.name, { country: c.slug }, true);
    for (const part of (c.nameLocal ?? '').split('/')) add(part, { country: c.slug }, false);
  }
  for (const d of destinations) {
    add(d.name, { city: d.slug }, true);
    for (const part of (d.nameLocal ?? '').split('/')) add(part, { city: d.slug }, false);
    add(d.slug, { city: d.slug }, false);
  }
  // Longest first, so "South Holland" the region is not read as Holland the country
  whole.sort((a, b) => b.words.length - a.words.length);
  phraseCache = { whole, partial };
  return phraseCache;
}

interface Hit {
  at: number;
  length: number;
  city?: string;
  country?: string;
  /** What is written before the name: "to", "in", "and", "from", or nothing */
  prefix: string;
  /** Matched only a word from inside a longer name */
  weak: boolean;
}

/** Every name in a message, with what is needed to tell how sure the reading is */
function readPlaces(text: string): { named: NamedPlaces; hits: Hit[]; words: string[]; used: Set<number> } {
  const words = wordsOf(text);
  const tokens = words.map((w) => nameForms(w));
  const used = new Set<number>();
  const hits: Hit[] = [];
  const { whole, partial } = phrases();
  const prefixOf = (i: number, name: string) => words[i].slice(0, Math.max(0, words[i].length - name.length));

  for (const p of whole) {
    for (let i = 0; i + p.words.length <= tokens.length; i++) {
      const fits = p.words.every(
        (w, k) =>
          // "To Tel Aviv" is written with a first word of three letters, too short for nameForms
          (k === 0 ? tokens[i].includes(w) || (p.words.length > 1 && /^[לב]/.test(words[i]) && words[i].slice(1) === w) : tokens[i + k][0] === w) &&
          !used.has(i + k),
      );
      if (!fits) continue;
      // A city-state is a city: Singapore, Malta
      const twin = whole.filter((q) => q.words.join(' ') === p.words.join(' '));
      const best = twin.find((q) => q.city) ?? p;
      hits.push({
        at: i,
        length: p.words.length,
        city: best.city,
        country: best.city ? undefined : best.country,
        prefix: prefixOf(i, p.words[0]),
        weak: false,
      });
      p.words.forEach((_, k) => used.add(i + k));
    }
  }
  // Before the parts of compound names: "the Balkans" is not the one Bulgarian range we cover
  const regions = Object.entries(REGIONS).flatMap(([name, list]) => {
    const regionWords = wordsOf(name);
    const at = tokens.findIndex((_, i) => regionWords.every((w, k) => !used.has(i + k) && tokens[i + k]?.includes(w)));
    if (at < 0) return [];
    regionWords.forEach((_, k) => used.add(at + k));
    hits.push({ at, length: regionWords.length, prefix: prefixOf(at, regionWords[0]), weak: false });
    return list;
  });
  tokens.forEach((forms, i) => {
    if (used.has(i)) return;
    const found = forms.flatMap((f) => partial.get(f) ?? []);
    if (found.length === 0) return;
    used.add(i);
    const country = found.find((f) => f.country);
    const form = forms.find((f) => partial.has(f)) ?? forms[0];
    const chosen = country ? [country] : found;
    for (const f of chosen) {
      hits.push({
        at: i,
        length: 1,
        city: f.city,
        country: f.country,
        prefix: prefixOf(i, form),
        weak: !f.head || chosen.length > 1,
      });
    }
  });

  hits.sort((a, b) => a.at - b.at);
  const cities = [...new Set(hits.flatMap((h) => (h.city ? [h.city] : [])))];
  const covered = new Set(cities.map((s) => citySlugsBySlug.get(s)?.countrySlug));
  const named = [...new Set(hits.flatMap((h) => (h.country ? [h.country] : [])))].filter(
    (c) => !covered.has(c),
  );
  // A country or city named beside its region says more than the region does
  if (regions.length > 0 && cities.length === 0 && named.length === 0) {
    return { named: { cities, countries: regions, region: true }, hits, words, used };
  }
  return { named: { cities, countries: named }, hits, words, used };
}

/** The catalog destinations named in one message, in the order they were written */
export const namedPlaces = (text: string): NamedPlaces => readPlaces(text).named;

/** Words of wanting or of oneself, beside which a bare name may be a person: "I'm Sofia, I want a trip" */
const PERSONAL = new Set(
  'אני אנחנו רוצה רוצים רוצות בא לי לנו אשמח נשמח שלי שלנו היי הי שלום אהלן תודה חבר חברה'.split(' ').map(normalizeName),
);

const wordSet = (list: string) => new Set(list.split(' ').map(normalizeName));
/** Words that make a message a request for a trip, and not news about somebody */
const REQUEST = wordSet(
  'טיול טיולים מסלול חופשה חופש נופש רוצה רוצים רוצות בא תבנה תבני תבנו בנה בני בנו לבנות תכנן תכנני תכננו לתכנן תכין תכיני תכינו מחפש מחפשת מחפשים מתכנן מתכננת מתכננים לטוס לנסוע לטייל לצאת אפשר בבקשה אשמח נשמח סופש',
);
const SPEAKER = wordSet('אני אנחנו');
const PEOPLE = wordSet('אשתי בעלי אמא אבא הורים סבא סבתא חבר חברה חברים חברות ילד ילדה ילדים ילדות משפחה בן בת שלי שלנו שנינו שלושתנו כולנו');
const LIKES = wordSet('אוהב אוהבת אוהבים');
/** "Greece is beautiful" is an opinion */
const OPINION = wordSet('יפה טוב טובות רומנטי רומנטית כיף כיפי כיפית זול גדול גדולים קטן קטנה');
const bare = (w: string) => w.replace(/^ו?ה?/, '');
const isOne = (set: Set<string>, w: string | undefined) => w !== undefined && (set.has(w) || set.has(bare(w)));

/**
 * Does the sentence tell where somebody is, or what they like, more than ask for a trip?
 * "We are in London" and "she loves Greece" are made only of words the server knows.
 */
function tellsAboutSomeone(text: string): boolean {
  const { hits, words, used } = readPlaces(text);
  const others = words.filter((_, i) => !used.has(i));
  const asks = others.some((w) => isOne(REQUEST, w));
  const raw = rawTokensOf(text);
  return hits.some(({ at, prefix }) => {
    const before = words.slice(0, at);
    const last = before[before.length - 1];
    if (last === normalizeName('את') || last === normalizeName('של')) return true;
    if (!/[לב]/.test(prefix)) {
      if (before.slice(-2).some((w) => isOne(LIKES, w))) return true;
      const rest = others.filter((w) => !/^\d+$/.test(w));
      return !asks && lengthOf(text) === null && rest.length > 0 && rest.every((w) => isOne(OPINION, w));
    }
    if (!prefix.includes('ב')) return false;
    // "My wife in London", unless she is who they travel with
    if (isOne(PEOPLE, last) && !before.some((w) => w === normalizeName('עם') || w === normalizeName('ועם'))) return true;
    const speaker = before.findLastIndex((w) => isOne(SPEAKER, w));
    if (speaker < 0) return false;
    const between = before.slice(speaker + 1);
    return !between.some((w) => isOne(REQUEST, w)) && lengthOf(raw.slice(speaker + 1, at).join(' ')) === null;
  });
}

/**
 * Is it beyond doubt that this message asks for a trip to the places in it?
 *
 * Every other word must be one the server knows (`plainText.ts`), the name must be a
 * whole name, and it must be written the way a destination is: "to Rome", "in Rome", or a
 * bare "Rome 4 days" with nobody speaking about themselves next to it. Anything else, and
 * it is the model that reads the sentence.
 */
export function unmistakable(text: string): boolean {
  const length = lengthOf(text);
  // "We have 5 days" states a length. "I have a friend in Rome" keeps its unknown word.
  const plain = (length?.rest ?? text).replace(/(?<![א-ת])יש ל(?:נו|י)(?![א-ת])/, length ? ' ' : '$&');
  const { hits, words, used } = readPlaces(plain);
  if (hits.length === 0 || hits.length > 3 || hits.some((h) => h.weak)) return false;
  if (statesTripLength(text) && !length) return false;
  const others = words.filter((_, i) => !used.has(i));
  if (!allKnown(others)) return false;
  const first = hits[0];
  const direction = /^ו?[לב]$/.test(first.prefix) || ['to', 'in'].includes(words[first.at - 1]);
  if (hits.some((h) => !/^ו?[לבה]?$/.test(h.prefix)) || tellsAboutSomeone(text)) return false;
  if (direction) return true;
  const latin = /^[a-z]/.test(words[first.at]);
  return !others.some((w) => PERSONAL.has(w) || (latin && !/^\d+$/.test(w)));
}

const statesLength = (text: string): boolean => statesTripLength(text) || lengthOf(text) !== null;

/** What the server does with a conversation that has no trip yet */
export type DraftDecision = 'order' | 'model' | 'none';

/**
 * `order`: build this. `model`: names were seen, and the model decides what they mean.
 * `none`: no catalog name at all.
 */
export function draftDecision(messages: Message[]): DraftDecision {
  const last = messages.length - 1;
  for (let i = last; i >= 0; i--) {
    if (messages[i].role !== 'user' || isEmpty(namedPlaces(messages[i].content))) continue;
    if (!unmistakable(messages[i].content)) return 'model';
    // Named earlier, so what they write now must be just as clear
    const now = messages[last].content;
    if (i < last && !allKnown(wordsOf(lengthOf(now)?.rest ?? now), true)) return 'model';
    return 'order';
  }
  return 'none';
}

/**
 * Words that may be a misspelled destination.
 *
 * Kept apart from `namedPlaces` because the resolver is generous: run over our own
 * texts it reads "pool" as Riga, "near" as Krakow and "in the country" as Vienna.
 * That is harmless where it only checks a city the model chose, but here it would
 * order a trip to Riga for somebody who asked for a hotel pool. So the model is
 * told what the word might be, and decides whether it is a place at all.
 */
function possiblePlaces(text: string): { typed: string; label: string; slug: string; named: NamedPlaces }[] {
  return resolveMessage(text).flatMap((v) => {
    if (v.kind !== 'one') return [];
    const { slug, label } = v.options[0];
    return [{ typed: v.typed, label, slug, named: namedPlaces(label) }];
  });
}

const isEmpty = (n: NamedPlaces) => n.cities.length === 0 && n.countries.length === 0;

/** The most recent destination the traveller named - their messages only */
export function conversationPlaces(messages: Message[]): NamedPlaces {
  for (let i = messages.length - 1; i >= 0; i--) {
    if (messages[i].role !== 'user') continue;
    const named = namedPlaces(messages[i].content);
    if (!isEmpty(named)) return named;
  }
  return { cities: [], countries: [] };
}

/* ------------------------------------------------------------------ *
 * How long, when nobody said
 * ------------------------------------------------------------------ */

/** Outside Europe, but a flight Israelis do take for a few days */
const SHORT_FLIGHT = new Set([
  'israel', 'jordan', 'egypt', 'cyprus', 'uae', 'oman', 'georgia', 'azerbaijan', 'armenia', 'turkey',
  'north-macedonia',
]);

const isFar = (countrySlug: string): boolean => {
  if (SHORT_FLIGHT.has(countrySlug)) return false;
  const name = countries.find((c) => c.slug === countrySlug)?.name;
  return WORLD_COUNTRIES.find((c) => c.name === name)?.continent !== 'אירופה';
};

const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(max, n));

/**
 * The length of a draft when the traveller gave none.
 *
 * One city: as many days as our own written itinerary fills, but no more than a
 * short break (4) for a nearby one and a week for a far one - nobody flies to
 * New York for a weekend. A country gets a week nearby and ten days far away.
 */
export function defaultTripDays(named: NamedPlaces): number {
  const { cities } = named;
  if (named.countries.length > 0) {
    const base = named.countries.some(isFar) ? 10 : 7;
    if (named.region) return 10;
    return clamp(base + (named.countries.length - 1 + cities.length) * 3, 7, 12);
  }
  const written = (slug: string) => citySlugsBySlug.get(slug)?.itinerary.length ?? 3;
  if (cities.length === 1) {
    const far = isFar(citySlugsBySlug.get(cities[0])?.countrySlug ?? '');
    return clamp(written(cities[0]), 3, far ? 7 : 4);
  }
  return clamp(
    cities.reduce((n, s) => n + Math.min(3, written(s)), 0),
    4,
    10,
  );
}

/* ------------------------------------------------------------------ *
 * What the model is told before it answers
 * ------------------------------------------------------------------ */

/** Practical subjects: asked about, not travelled to - unless a trip is mentioned too */
const PRACTICAL = /ויזה|דרכון|מזג ה?אוויר|טיסות|מלון|מלונות|מטבע|מחיר|עולה|עולים|תחבורה|eSIM/i;
const TRIP_WORDS = /טיול|מסלול|חופשה|ימים|יומיים|לילות|שבוע|סופ/;
const QUESTION_WORD = /(?:^|\s)(?:מה|איפה|לאן|מתי|איך|האם|למה|איזה|איזו|אילו|כדאי|שווה|מומלץ)(?=\s|\?|$)/;
const BUILD_WORDS = /תבנ|(?:^|\s)בנ[הוי] לי|תכנ|לבנות|לתכנן|תכינ|תעש|תסדר|אפשר טיול|אפשר מסלול|build|plan/i;
const HANDS_OFF = /אל תבנ|בלי לבנות|רק תראה|רק להתייעץ|רק לשאול|בלי לשמור/;

/** A request for information, or an explicit "don't build". Everything else that names a place is a trip. */
export function asksOnly(text: string): boolean {
  const t = text ?? '';
  if (HANDS_OFF.test(t)) return true;
  if (BUILD_WORDS.test(t)) return false;
  if (QUESTION_WORD.test(t)) return true;
  return (t.includes('?') || PRACTICAL.test(t)) && !TRIP_WORDS.test(t);
}

const ACCEPTS = /^\s*(?:כן|בטח|סבבה|קדימה|מעולה|אחלה|בשמחה|לגמרי|יאללה|נשמע טוב)(?![א-ת])/;

/**
 * Is this the message to build on? It names a catalog destination, or it adds to
 * one named earlier ("5 days", "with the kids", "yes, build it"). A bare "thanks"
 * after an answer about Rome is not a request for a trip to Rome.
 */
export function wantsDraft(messages: Message[]): boolean {
  const last = messages[messages.length - 1]?.content ?? '';
  if (asksOnly(last) || isEmpty(conversationPlaces(messages))) return false;
  return (
    !isEmpty(namedPlaces(last)) ||
    BUILD_WORDS.test(last) ||
    ACCEPTS.test(last) ||
    [statesLength, statesParty, statesPace, statesInterests].some((states) => states(last))
  );
}

/**
 * On `/ask` a named place is not yet a request. That page says, in so many words,
 * that a trip is built only when the visitor wants one, so there it takes a build
 * verb, a yes, or the word "trip" itself.
 */
export function asksForTrip(messages: Message[]): boolean {
  const last = messages[messages.length - 1]?.content ?? '';
  return !asksOnly(last) && (BUILD_WORDS.test(last) || ACCEPTS.test(last) || /טיול|מסלול|חופשה/.test(last));
}

export const FREE_CHAT_INSTRUCTION =
  'FREE CONVERSATION PAGE - the page promises that no trip is opened until the visitor asks for one, and this message does not ask. ' +
  'THE FIRST TRIP: DRAFT FIRST does not apply. Answer about the place in a few sentences and create nothing. ' +
  'If you have not offered yet in this conversation, end with the short offer to build it, with its two quick replies.';

export interface StatedBrief {
  length: boolean;
  party: boolean;
  pace: boolean;
  interests: boolean;
}

/** What is known without assuming anything: the traveller's own words, or the trip itself */
export function statedBrief(messages: Message[], trip: Trip | null): StatedBrief {
  const p = trip?.preferences;
  return {
    length: Boolean(trip?.startDate && trip?.endDate) || conversationStates(messages, statesLength),
    party: Boolean(p?.party) || conversationStates(messages, statesParty),
    pace: Boolean(p?.pace) || conversationStates(messages, statesPace),
    interests: (p?.interests?.length ?? 0) > 0 || conversationStates(messages, statesInterests),
  };
}

/* ------------------------------------------------------------------ *
 * What the traveller said that the plan itself must obey
 * ------------------------------------------------------------------ */

type Told = { role: string; content: string };
const userTexts = (messages: Told[]): string[] => messages.filter((m) => m.role === 'user').map((m) => m.content);

/**
 * Should the days be light? The last pace they asked for decides. When they asked for
 * none, a baby or a small child does: a family with a stroller got the ordinary pace and
 * had to ask for less.
 */
export function wantsRelaxed(messages: Told[], trip: Trip | null = null): boolean {
  const said = userTexts(messages).map(statedPace).filter(Boolean).at(-1);
  if (said) return said === 'relaxed';
  if (trip?.preferences?.pace) return trip.preferences.pace === 'relaxed';
  return userTexts(messages).some(mentionsSmallChildren);
}

/** Things people say no to that are a category of ours, and how to tell a place is one */
const REFUSABLE: { said: string; category: PlaceCategory; label: string; name: RegExp }[] = [
  { said: 'מוזיאו?נ', category: 'museum', label: 'מוזיאונים', name: /מוזיאון|museum/i },
  { said: 'קניות|שופינג|קניונ', category: 'shopping', label: 'קניות', name: /קניון ה?קניות/ },
];

export function refusedKinds(messages: Told[]) {
  return REFUSABLE.filter((r) =>
    userTexts(messages).some((t) =>
      new RegExp(`(?:בלי|ללא|לא רוצ(?:ה|ים|ות)|לא אוהב(?:ת|ים|ות)?|לא מעוניינ(?:ים|ת|ות)?|שונא(?:ת|ים|ות)?|(?<![א-ת])לא) (?:הרבה |שום |ל)?(?:${r.said})`).test(t),
    ),
  );
}

export const isRefused = (p: Place, kinds: ReturnType<typeof refusedKinds>): boolean =>
  kinds.some((k) => p.category === k.category || k.name.test(p.name));

const RELAXED_STOPS = 3;

/**
 * The plan as the traveller asked for it, whatever the model scheduled: no place of a
 * kind they refused, and no more than three stops on a relaxed day. Kosher places do not
 * count towards the three. A day that lost a refused place gets another from the same
 * city when it would be left with fewer than two.
 */
export function tidyDraft(trip: Trip, messages: Told[], explored: Destination[] = []): Trip {
  const kinds = refusedKinds(messages);
  const relaxed = wantsRelaxed(messages, trip);
  if (kinds.length === 0 && !relaxed) return trip;
  const cityOf = (slug: string) => citySlugsBySlug.get(slug) ?? explored.find((d) => d.slug === slug);
  const used = new Set(trip.days.flatMap((d) => d.placeIds));
  let changed = false;
  const days = trip.days.map((day) => {
    const places = cityOf(day.citySlug)?.places ?? [];
    const find = (id: string) => places.find((p) => p.id === id);
    let ids = day.placeIds.filter((id) => {
      const p = find(id);
      return !p || !isRefused(p, kinds);
    });
    if (ids.length < day.placeIds.length && ids.length < 2) {
      const spare = places
        .filter((p) => !used.has(p.id) && !isKosher(p.category) && !isRefused(p, kinds))
        .sort((a, b) => Number(Boolean(b.mustSee)) - Number(Boolean(a.mustSee)));
      for (const p of spare.slice(0, 2 - ids.length)) {
        used.add(p.id);
        ids = [...ids, p.id];
      }
    }
    if (relaxed) {
      const counted = () => ids.filter((id) => !isKosher(find(id)?.category ?? 'attraction'));
      while (counted().length > RELAXED_STOPS) {
        const list = counted();
        // The last one that is not a must-see, or simply the last
        const out = [...list].reverse().find((id) => !find(id)?.mustSee) ?? list[list.length - 1];
        ids = ids.filter((id) => id !== out);
      }
    }
    if (ids.length === day.placeIds.length && ids.every((id, i) => id === day.placeIds[i])) return day;
    changed = true;
    return { ...day, placeIds: ids };
  });
  return changed ? { ...trip, days } : trip;
}

const placeLabel = (named: NamedPlaces): string =>
  [
    ...named.cities.map((s) => `${citySlugsBySlug.get(s)?.name} (${s})`),
    ...named.countries.map((s) => `${countries.find((c) => c.slug === s)?.name} (country)`),
  ].join(', ');

/**
 * The block that rides in the server context while there is no trip yet. It is in
 * the traveller's current message and not in `system`, so it costs the shared
 * cache nothing.
 */
export function firstDraftBlock(messages: Message[], trip: Trip | null): string {
  const last = messages[messages.length - 1]?.content ?? '';
  const named = conversationPlaces(messages);
  if (asksOnly(last)) return '';
  if (isEmpty(named)) {
    const typos = possiblePlaces(last).map(
      (p) =>
        `- "${p.typed}" may be a misspelling of ${p.label}. If a place is what they meant, build it now with create_trip_full${statesTripLength(last) ? '' : ` (${defaultTripDays(p.named)} days)`}, for a couple at ${wantsRelaxed(messages) ? 'a relaxed' : 'a medium'} pace unless they said otherwise. If it is an ordinary word, ignore any name match for it.`,
    );
    return [
      'FIRST DRAFT - computed by the server. There is no trip yet, and no destination from the catalog was recognised in the traveller\'s own words.',
      '- If they did name a place or a region, follow GROUNDING: covered by the DATA - build it now; not covered - the usual honest handling.',
      ...typos,
      '- If they are accepting a destination you offered earlier, build that now.',
      '- Otherwise do NOT build, and never choose a destination for them. Ask one short question about where to go. When their message gives you something to go on, offer two or three concrete destinations from the DATA that fit it. Either way call suggest_quick_replies with destination names in this same response. Do not ask how long or who is travelling.',
    ].join('\n');
  }
  if (!wantsDraft(messages)) return '';
  const sure = draftDecision(messages) === 'order';
  const asked = messages.filter((m) => m.role === 'user').map((m) => requestedDays(m.content)).findLast((n) => n !== null) ?? null;
  const stated = statedBrief(messages, trip);
  const relaxed = wantsRelaxed(messages, trip);
  const pace = relaxed ? 'a relaxed pace, because of the small children' : 'a medium pace (3-4 stops a day)';
  const assumed = [stated.party ? '' : 'a couple', stated.pace ? '' : pace].filter(Boolean);
  const refused = refusedKinds(messages).map((k) => k.category);
  return [
    ...(sure
      ? [
          `FIRST DRAFT - computed by the server. There is no trip yet, and the traveller named ${placeLabel(named)}.`,
          '- Unless this message only asks for information, call create_trip_full NOW, in this response. Ask nothing first, and write no text with it.',
        ]
      : [
          `FIRST DRAFT - computed by the server. There is no trip yet. Catalog names that appear in the traveller's words: ${placeLabel(named)}.`,
          '- The server does not know what these names mean here. One may be where they want to go, a place they ruled out, have already been to, live in or leave from, the name of a person, or an ordinary word. Read their own words and decide.',
          '- When it is clear where they want to go: call create_trip_full NOW, in this response, for that place and no other, by the lines below. Ask nothing first, and write no text with it. A place they asked for that is not in the DATA goes in notIncluded.',
          '- When it is not clear, or they only said where NOT to go: do not build. Ask one short question about where to go, offer two or three concrete destinations from the DATA that fit what they wrote, and call suggest_quick_replies with those names in this same response. Do not ask how long or who is travelling.',
        ]),
    named.region ? '- That is a region. A route through two or three neighbouring countries of it is enough.' : '',
    stated.length
      ? asked !== null && asked > MAX_TRIP_DAYS
        ? `- Length: they asked for ${asked} days. One trip holds ${MAX_TRIP_DAYS} at most, so build ${MAX_TRIP_DAYS}, or as many full days as the places allow. The app tells them.`
        : asked !== null
          ? `- Length: the traveller stated it. Build exactly ${asked} days.`
          : '- Length: the traveller stated it. Use exactly that.'
      : `- Length: not stated. Build ${defaultTripDays(named)} days.`,
    assumed.length > 0
      ? `- Not stated, so plan for ${assumed.join(' and ')}. These are working assumptions: do not store them with set_preferences.`
      : '',
    relaxed ? '- Relaxed means 2-3 stops a day, never more.' : '',
    refused.length > 0 ? `- They refused a kind of place. Schedule nothing of category: ${refused.join(', ')}.` : '',
    '- What they did state about themselves: one set_preferences call in the SAME response, after create_trip_full.',
    '- The app writes the reply, the assumptions and one question with buttons. Do not call suggest_quick_replies.',
  ]
    .filter(Boolean)
    .join('\n');
}

/* ------------------------------------------------------------------ *
 * The destination gate
 * ------------------------------------------------------------------ */

/**
 * "Never invent a destination", where it does not depend on the model reading it.
 *
 * Every city of a first trip has to come from the conversation: named by the traveller
 * or by an earlier reply they are answering, or in the same country or region as one
 * that was. There is no second chance in the turn. A name the catalog does not know
 * ("Atlantis", "Kyiv") therefore cannot turn into a trip to some other place.
 *
 * Explored places pass here, because exploring checks the name itself (`isAbout`) and
 * the trip carries a notice that nobody reviewed it.
 */
export function destinationGiven(messages: Message[], chosen: string[]): boolean {
  const named = messages.map((m) => namedPlaces(m.content));
  for (const m of messages) {
    if (m.role === 'user') named.push(...possiblePlaces(m.content).map((p) => p.named));
  }
  const cities = new Set(named.flatMap((n) => n.cities));
  const inCountry = new Set([
    ...named.flatMap((n) => n.countries),
    ...[...cities].map((s) => citySlugsBySlug.get(s)?.countrySlug ?? ''),
  ]);
  return chosen.every((s) => {
    const d = citySlugsBySlug.get(s);
    return !d || cities.has(s) || inCountry.has(d.countrySlug);
  });
}

export const DESTINATION_GATE_MESSAGE =
  'לא בוצע. לפחות אחת הערים שבחרת לא נמצאת במקום שהמטייל כתב, ואסור לבחור יעד במקומו. ' +
  'אם הוא כתב גם יעד שקיים ב-DATA - בנה רק אותו, ואת השם שלא נמצא העבר ב-notIncluded. ' +
  'אם הוא כתב רק מקום שאינו ב-DATA - פעל לפי GROUNDING: explore_destination פעם אחת, ואם זה נכשל אמור שאין לנו מידע עליו ואל תבנה. ' +
  'אם לא כתב מקום - שאל בשאלה קצרה אחת לאן, או הצע שניים-שלושה יעדים מהקטלוג, וקרא ל-suggest_quick_replies עם השמות.';

/* ------------------------------------------------------------------ *
 * What goes under the answer
 * ------------------------------------------------------------------ */

/** "2" is a word of its own in Hebrew, and "1 days" is not Hebrew at all */
export function daysText(n: number): string {
  if (n === 1) return 'יום אחד';
  if (n === 2) return 'יומיים';
  return `${n} ימים`;
}

/** The questions, as constants: the next turn recognises an answer by finding one of them */
export const DRAFT_QUESTIONS = {
  length: 'כמה ימים יש לכם?',
  party: 'מי נוסע?',
  interests: 'מה הכי חשוב לכם בטיול?',
  pace: 'הקצב מתאים לכם?',
} as const;

/** "a, b and c" as Hebrew writes it: no comma before the last one */
export const listHe = (parts: string[]): string =>
  parts.length > 1 ? `${parts.slice(0, -1).join(', ')} ${hePrefix('ו', parts[parts.length - 1])}` : (parts[0] ?? '');

export interface DraftFollowUp {
  /** One sentence naming what was assumed. Empty when nothing was. */
  assumptions: string;
  question: string;
  replies: string[];
}

/**
 * The sentence and the single question under a first draft, or null when the
 * traveller said everything we would have asked.
 *
 * The question is about the assumption most likely to be wrong, in the order it
 * changes the plan: how long, who, then taste. The buttons are only answers that
 * change something - "yes, a couple" would pay for a turn that does nothing.
 */
export function draftFollowUp(
  stated: StatedBrief,
  days: number,
  relaxed = false,
  works: (reply: string) => boolean = () => true,
): DraftFollowUp | null {
  const parts = [
    stated.length ? '' : daysText(days),
    stated.party ? '' : 'זוג',
    stated.pace ? '' : relaxed ? 'קצב רגוע' : 'קצב בינוני',
  ].filter(Boolean);
  const list = parts.length > 0 ? listHe(parts) : '';
  const assumptions = list ? `בינתיים הלכתי על ${list}.` : '';

  // Every button was tried on this trip first; one that would change nothing is not shown
  const ask = (question: string, options: string[]): DraftFollowUp | null => {
    const replies = options.filter(works).slice(0, 3);
    return replies.length > 0 ? { assumptions, question, replies } : null;
  };
  const calmer = stated.pace || relaxed ? [] : ['קצב רגוע יותר'];
  // One lonely button under a question looks broken, so the first question with a real choice wins
  const questions = [
    stated.length
      ? null
      : ask(DRAFT_QUESTIONS.length, [days - 1, days + 1, days + 3].filter((n) => n >= 2 && n <= 21).map(daysText)),
    stated.party ? null : ask(DRAFT_QUESTIONS.party, ['משפחה עם ילדים', 'כמה חברים', 'נוסעים לבד']),
    stated.interests ? null : ask(DRAFT_QUESTIONS.interests, ['אוכל טוב', 'היסטוריה ואמנות', ...calmer, 'טבע ונופים']),
    stated.pace ? null : ask(DRAFT_QUESTIONS.pace, ['יותר רגוע', 'יותר עמוס']),
  ].filter((q): q is DraftFollowUp => q !== null);
  const next = questions.find((q) => q.replies.length > 1) ?? questions[0];
  return next ?? (assumptions ? { assumptions, question: '', replies: [] } : null);
}

/** Appended to the result of the build when the model does get a second round */
export const DRAFT_RESULT_NOTE =
  ' זו טיוטה ראשונה. כתוב משפט אחד או שניים על מה שבנית ועל מה שנשאלת ועוד לא נענה. אל תכתוב מה הנחת, אל תשאל שאלה ואל תקרא ל-suggest_quick_replies: האפליקציה מוסיפה את אלה מתחת לתשובה. אזהרת מסע או הערה על יעד שלא נבדק כבר מוצגות למטייל לפני הטיול, אל תחזור עליהן.';

/* ------------------------------------------------------------------ *
 * The reply to a plain first build
 * ------------------------------------------------------------------ */

/**
 * Did the message ask for anything beyond the trip? Then the model answers it in a
 * second call. When it did not, that call would resend the whole prompt for one
 * sentence about a plan that is already on the screen.
 */
export function asksForMore(text: string): boolean {
  const t = text ?? '';
  return (
    t.length > 300 ||
    QUESTION_WORD.test(t) ||
    PRACTICAL.test(t) ||
    /כשר|שבת/.test(t) ||
    (t.includes('?') && !BUILD_WORDS.test(t))
  );
}

/** Only names the traveller really wrote: this is printed as a fact about their message */
function namesFromMessages(raw: unknown, messages: Message[]): string[] {
  if (!Array.isArray(raw)) return [];
  const said = messages.filter((m) => m.role === 'user').map((m) => m.content).join('\n');
  return raw
    .filter((n): n is string => typeof n === 'string' && n.trim().length >= 2 && n.length <= 40 && said.includes(n.trim()))
    .map((n) => n.trim())
    .slice(0, 3);
}

/**
 * Recognises a sentence of a day's note that came from the visitor: it shares a word with
 * their messages that is not one of the ordinary trip words, or two that are.
 */
export function visitorSaid(messages: Message[]): VisitorSaid {
  /** Each word as written, and without a letter that may be a prefix */
  const words = (text: string) =>
    rawTokensOf(text)
      .filter((w) => w.length >= 3 && !/^(?:ימים|יום|לילות|לילה|יומיים|שבוע|טיול|מסלול|היום)$/.test(w))
      .map((w) => [normalizeName(w), normalizeName(w.replace(/^[ובלהמשכ](?=.{3})/, ''))]);
  const theirs = new Set(messages.filter((m) => m.role === 'user').flatMap((m) => words(m.content).flat()));
  return (sentence, names) => {
    const ignore = new Set(words(names).flat());
    const shared = words(sentence).filter((forms) => forms.some((f) => theirs.has(f)) && !forms.some((f) => ignore.has(f)));
    return shared.some((forms) => !forms.some(isKnownWord)) || new Set(shared.map((forms) => forms[1])).size >= 2;
  };
}

/** Fewer days than they asked for is said, with the reason. Empty when the length is right. */
export function lengthNote(trip: Trip, messages: Message[]): string {
  const from = messages.filter((m) => m.role === 'user').findLast((m) => requestedDays(m.content) !== null);
  const asked = from ? requestedDays(from.content) : null;
  if (!from || !asked) return '';
  // They gave two numbers, so it says which one this is
  const range = lengthOf(from.content)?.range;
  if (range && trip.days.length >= range[0] && trip.days.length <= range[1]) return rangeNote(from.content, trip.days.length);
  if (asked <= trip.days.length) return '';
  return trip.days.length >= MAX_TRIP_DAYS
    ? `ביקשתם ${daysText(asked)}. טיול אחד אצלי הוא עד ${MAX_TRIP_DAYS} ימים, אז בניתי ${MAX_TRIP_DAYS}.`
    : `ביקשתם ${daysText(asked)}, אבל אין לי במאגר מספיק מקומות ליותר מ-${trip.days.length}.`;
}

/**
 * The whole reply to a plain build, from the trip itself. Every part is a fact the
 * server holds, so there is nothing here to get wrong and no model call to pay for.
 */
export function draftSummary(trip: Trip, messages: Message[], notIncluded: unknown): string {
  const last = messages[messages.length - 1]?.content ?? '';
  const cities = [...new Set(trip.days.map((d) => d.citySlug))].flatMap((s) => citySlugsBySlug.get(s) ?? []);
  const nameOf = (id: string | undefined) => cities.flatMap((c) => c.places).find((p) => p.id === id)?.name;
  const stops = trip.days.flatMap((d) => d.placeIds);
  const [first, final] = [nameOf(stops[0]), nameOf(stops[stops.length - 1])];
  const where =
    cities.length > 3
      ? `${cities.slice(0, 2).map((c) => inHe(c.name)).join(', ')} ועוד ${cities.length - 2} יעדים`
      : listHe(cities.map((c) => inHe(c.name)));
  const typo = isEmpty(namedPlaces(last))
    ? possiblePlaces(last).find((p) => trip.citySlugs.includes(p.slug))
    : undefined;
  const missing = namesFromMessages(notIncluded, messages);
  const short = lengthNote(trip, messages);
  const placed = cities.flatMap((c) => c.places).filter((p) => stops.includes(p.id));
  // Said only when it is true of every place in the trip
  const without = refusedKinds(messages).filter((k) => !placed.some((p) => isRefused(p, [k])));
  return [
    typo ? `הבנתי שהתכוונתם ${hePrefix('ל', typo.label)}.` : '',
    `הנה טיוטה: ${daysText(trip.days.length)} ${where}, ${stops.length} עצירות.`,
    short,
    without.length > 0 ? `בלי ${without.map((k) => k.label).join(' ובלי ')}, כמו שביקשתם.` : '',
    first && final && first !== final ? `פותחים עם ${first} ומסיימים עם ${final}.` : '',
    missing.length > 0 ? `ביקשתם גם ${missing.join(', ')}. את זה לא מצאתי במאגר שלנו, אז זה לא בטיול.` : '',
    trip.preferences?.kosher && cities.some((c) => c.places.some((p) => stops.includes(p.id) && isKosher(p.category)))
      ? 'לפני שהולכים למסעדה כשרה, ודאו מולה שהתעודה בתוקף.'
      : '',
  ]
    .filter(Boolean)
    .join(' ');
}

/* ------------------------------------------------------------------ *
 * The answer to that question
 * ------------------------------------------------------------------ */

/**
 * Is this message the answer to the question under a draft?
 *
 * It decides whether a rebuild replaces the open trip, so it is narrow: the last
 * reply carried one of our own questions, the message is short, it says something
 * the question was about, and it does not name a destination the trip lacks.
 */
export function answersDraft(messages: Message[], trip: Trip | null): boolean {
  if (!trip || trip.days.length === 0) return false;
  const last = messages[messages.length - 1];
  const prev = messages[messages.length - 2];
  if (last?.role !== 'user' || prev?.role !== 'assistant') return false;
  if (!Object.values(DRAFT_QUESTIONS).some((q) => prev.content.includes(q))) return false;
  const text = last.content.trim();
  if (text.length > 80 || asksOnly(text)) return false;
  const named = namedPlaces(text);
  if (named.cities.some((s) => !trip.citySlugs.includes(s)) || named.countries.length > 0) return false;
  return statesTripLength(text) || lengthOf(text) !== null || statesParty(text) || statesPace(text) || statesInterests(text);
}

export const DRAFT_ANSWER_INSTRUCTION =
  'DRAFT ANSWER - the traveller is answering the question the app put under the first draft. ' +
  'Call create_trip_full ONCE, with ALL the days of the updated plan: here it replaces the open trip. ' +
  'Keep the stops that still fit and change only what the answer calls for. Same cities, and the same number of days unless the answer is a number of days. ' +
  'In the same response, set_preferences for what they said, and set_trip_dates if they gave dates. No other tool: there is no second round, and small edits one by one are lost. ' +
  'Write no text: the app writes the reply. No question.';

/** The same answer in words the server does not fully understand: the model carries it out */
export const DRAFT_ANSWER_FREE =
  'DRAFT ANSWER - the traveller is answering, in their own words, the question the app put under the first draft. ' +
  'Do everything they wrote, including what they do NOT want. create_trip_full replaces the open trip here and never adds a second one; send the whole updated plan in one call when more than one day changes. ' +
  'Store with set_preferences only what they said they do want. Then one or two short sentences on what changed. If something cannot be done, say so. No question unless you cannot go on without the answer.';

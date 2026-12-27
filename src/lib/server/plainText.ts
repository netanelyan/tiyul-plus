import { normalizeName } from '@/lib/server/placeResolve';
import { rangeDays, toISODate } from '@/lib/trip/dates';

/**
 * ---------- Does the server understand every word of this message? ----------
 *
 * The server may order a destination, or change a trip by itself, only when a message is
 * unmistakable. It used to look for signs of trouble instead ("not", "already been"),
 * and each new sentence needed a new exception: "a trip in the spring" went to Tel Aviv,
 * "Europe, not Paris" went to Paris. So this is the other way round: a short list of
 * words whose meaning is known here. A message with any other word in it goes to the
 * model, which reads the sentence. A word missing from the list costs nothing but that.
 *
 * Never add a negation, a word about the past, "from", "or", or a comparison.
 */

type Entry = string;
const KNOWN = new Set(
  `טיול טיולים מסלול חופשה חופש נופש
   רוצה רוצים רוצות בא לי לנו לכם אני אנחנו תבנה תבני תבנו בנה בני בנו לבנות תכנן תכנני תכננו לתכנן תכין תכיני תכינו
   מחפש מחפשת מחפשים מתכנן מתכננת מתכננים נוסע נוסעת נוסעים טס טסה טסים לטוס לנסוע לטייל לצאת
   אפשר בבקשה אשמח נשמח היי הי שלום אהלן תודה צריך צריכה צריכים
   עם את של ל ב ו גם וגם ואז אז עד כמה בערך
   זוג זוגי זוגית זוגתי רומנטי רומנטית משפחה משפחתי משפחתית ילד ילדה ילדים ילדות תינוק תינוקת פעוט פעוטה
   חבר חברה חברים חברות לבד סולו הורים אמא אבא סבא סבתא אשתי בעלי בן בת בני בנות שנינו שלושתנו כולנו
   קטן קטנה קטנים קטנות גדול גדולים קבוצה אנשים נפשות מבוגרים גיל גילאי גילאים שלי שלנו ירח דבש
   אוכל טוב טובות קולינריה קולינרי מסעדות יין יקבים שוק שווקים היסטוריה מוזיאון מוזיאונים אמנות תרבות
   טבע נוף נופים הרים הליכות טרק טרקים חוף חופים ים שנורקל שופינג קניות ברים מסיבות ספורט אתגרי אקסטרים
   בים לים הים ועם ואת
   אדריכלות צילום קפה פארקים אטרקציות אוהב אוהבת אוהבים
   רגוע רגועה נינוח נינוחה עמוס עמוסה אינטנסיבי קצב בנחת יותר בינוני
   בזול זול תקציב נמוך מפנק מפנקת כיף כיפי כיפית יפה
   ינואר פברואר מרץ אפריל מאי יוני יולי אוגוסט ספטמבר אוקטובר נובמבר דצמבר
   קיץ חורף אביב סתיו פסח סוכות חנוכה פורים שבועות הבא הבאה הקרוב הקרובה חודש שנה
   אחד אחת שני שתי שניים שלושה שלוש ארבעה ארבע חמישה חמש שישה שש
   trip to in for with a an the and i we want my kids family friends couple solo plan please of`
    .split(/\s+/)
    .map(normalizeName),
);
/** Yes to something that was offered. Known only in the message after the destination. */
const YES = new Set(
  'כן בטח סבבה קדימה מעולה אחלה בשמחה לגמרי יאללה נשמע טוב בכל זאת אוקיי אוקי בסדר מאשר מאשרת מאשרים זה אותו'
    .split(' ')
    .map(normalizeName),
);

/** The words as they were written, one for each of `tokensOf` */
export const rawTokensOf = (text: string): string[] =>
  (text ?? '')
    .replace(/[-–—,/().:;!?\n]/g, ' ')
    .split(/\s+/)
    .filter((w) => normalizeName(w));

export const tokensOf = (text: string): string[] => rawTokensOf(text).map(normalizeName);

/** The word, and the word without one or two prepositions. "From" is never taken off. */
function knownWord(token: string, extra?: Set<Entry>): boolean {
  if (/^\d{1,2}$/.test(token)) return true;
  for (let i = 0; i <= 2 && i < token.length; i++) {
    if (i > 0 && !/^[ולבה]$/.test(token[i - 1])) return false;
    const form = token.slice(i);
    // "Without" is spelled like "in" + "me": a short word counts only as it stands in the list
    if (i > 0 && form.length < 3) return false;
    if (KNOWN.has(form) || extra?.has(form)) return true;
  }
  return false;
}

/** A season or a direction is an ordinary word, also when it is a part of some city's name */
export const isKnownWord = (token: string): boolean => !/^\d/.test(token) && knownWord(token);

/** Are all these words ones the server understands? */
export const allKnown = (tokens: string[], acceptsToo = false): boolean =>
  tokens.every((t) => knownWord(t, acceptsToo ? YES : undefined));

/* ------------------------------------------------------------------ *
 * How many days
 * ------------------------------------------------------------------ */

/** One trip holds this many days; `create_trip_full` refuses more */
export const MAX_TRIP_DAYS = 21;

const NUMBER_WORDS: [string, number][] = [
  ['אחד עשר', 11], ['אחת עשרה', 11], ['שנים עשר', 12], ['שניים עשר', 12], ['שתים עשרה', 12], ['שתיים עשרה', 12],
  ['שלושה עשר', 13], ['ארבעה עשר', 14], ['חמישה עשר', 15], ['שישה עשר', 16], ['שבעה עשר', 17], ['שמונה עשר', 18],
  ['תשעה עשר', 19], ['עשרים ואחד', 21], ['עשרים', 20], ['שלושים', 30],
  ['שלושה', 3], ['שלשה', 3], ['שלושת', 3], ['שלוש', 3], ['ארבעה', 4], ['ארבעת', 4], ['ארבע', 4], ['חמישה', 5], ['חמשה', 5], ['חמש', 5],
  ['שישה', 6], ['ששה', 6], ['שש', 6], ['שבעה', 7], ['שבע', 7], ['שמונה', 8], ['תשעה', 9], ['תשע', 9], ['עשרה', 10], ['עשר', 10],
  ['שניים', 2], ['שתיים', 2], ['שני', 2], ['שתי', 2], ['two', 2], ['three', 3], ['four', 4], ['five', 5],
];
const VALUE = new Map(NUMBER_WORDS);
const valueOf = (n: string) => VALUE.get(n.toLowerCase()) ?? Number(n);
const WORDS = NUMBER_WORDS.map(([w]) => w).join('|');
const NUM = `(?<![א-ת\\d])(?:\\d{1,3}|(?:${WORDS})(?![א-ת]))`;
const MONTHS = 'ינואר|פברואר|מרץ|אפריל|מאי|יוני|יולי|אוגוסט|ספטמבר|אוקטובר|נובמבר|דצמבר';
const COUNTED = 'ימים|יום(?!\\s+[א-ת])|לילות|לילה|שבועות|חודשים|days?|nights?|weeks?';
const NEXT = '(?!\\s*(?:ה?בא|ה?קרוב|שעבר|אחרי)(?![א-ת]))(?![א-ת])';
const isNight = (unit: string) => /^(?:ליל|night)/i.test(unit);
const sizeOf = (unit: string) => (/^(?:שבוע|week)/i.test(unit) ? 7 : /^חודש/.test(unit) ? 30 : 1);
const UNITS = new RegExp(
  `(?<![א-ת\\d])(?:ו-?)?(\\d{1,3}|(?:${WORDS})(?![א-ת]))\\s*(${COUNTED})(?![א-תa-z])` +
    `|(?<![א-ת])[ולב]?(יומיים|שבועיים|חודשיים|יום אחד|לילה אחד|סוף\\s?שבוע|סופ["״\']{0,2}ש)(?![א-ת])` +
    `|(?<![א-ת])[ולכ]?(שבוע|חודש)${NEXT}|\\b(weekend|a week)\\b`,
  'gi',
);
const WORD_DAYS: Record<string, number> = {
  'יומיים': 2, 'שבועיים': 14, 'חודשיים': 60, 'יום אחד': 1, 'שבוע': 7, 'חודש': 30, 'a week': 7,
};

/* A range: "3-4 days", "three four days", "two days three", "a week or ten days" */
const JOIN = '\\s*(?:-|–|/|או|עד|ועד)\\s*';
const NUMBER_RANGE = new RegExp(
  `(?:(?<![א-ת])(?:בין|מ)\\s*-?\\s*)?(${NUM})(?:(${JOIN})|(\\s*,?\\s*ל\\s?-?\\s*)|(\\s*,?\\s+))(\\d{1,3}|(?:${WORDS})(?![א-ת]))\\s*(${COUNTED})(?![א-תa-z])`,
  'gi',
);
const SINGLE = 'יומיים|שבועיים|חודשיים|שבוע|חודש|יום|לילה';
const WORD_RANGE = new RegExp(
  `(?<![א-ת])[לכ]?(${SINGLE})(?![א-ת])(${JOIN}|\\s+)(?:(יומיים|שבועיים|חודשיים|שבוע|חודש)(?![א-ת])|(\\d{1,3}|(?:${WORDS})(?![א-ת]))(?:\\s*(${COUNTED})(?![א-תa-z])|(?=\\s*(?:$|[,.!?)]|[בל][א-ת]))))`,
  'gi',
);
const SINGLE_DAYS: Record<string, number> = { 'יום': 1, 'לילה': 1, 'יומיים': 2, 'שבוע': 7, 'שבועיים': 14, 'חודש': 30, 'חודשיים': 60 };

interface Range {
  low: number;
  high: number;
  nights: boolean;
  at: number;
  length: number;
}

/** The first range in the text, 'odd' for one that runs backwards, or null */
function rangeIn(t: string): Range | 'odd' | null {
  for (const m of t.matchAll(NUMBER_RANGE)) {
    const [low, high] = [valueOf(m[1]), valueOf(m[5])];
    // "From 5 to 7" needs its "from"; "ages 4 5 days" is two facts, "three four days" is one
    if (m[3] && !/^(?:בין|מ)/.test(m[0])) continue;
    if (m[4] && (/^\d/.test(m[1]) || /^\d/.test(m[5]) || high !== low + 1)) continue;
    const size = sizeOf(m[6]);
    if (high <= low) return 'odd';
    return { low: low * size, high: high * size, nights: isNight(m[6]), at: m.index, length: m[0].length };
  }
  for (const m of t.matchAll(WORD_RANGE)) {
    // "A weekend" ends in the word "week", and "one day" is not a range
    if (/סוף\s*$/.test(t.slice(0, m.index))) continue;
    // "Day 2" and "Monday" are days with a name, and not a range
    if (m[4] && (/^(?:יום|לילה)$/.test(m[1]) || (/^\d/.test(m[4]) && !m[5] && !m[2].trim()))) continue;
    const low = SINGLE_DAYS[m[1]];
    const size = m[5] ? sizeOf(m[5]) : /^שבועיים/.test(m[1]) ? 7 : /^חודשיים/.test(m[1]) ? 30 : 1;
    const high = m[3] ? SINGLE_DAYS[m[3]] : valueOf(m[4]) * size;
    // "Two days, 3 nights" are two counts of one trip
    if (m[5] && isNight(m[5]) !== isNight(m[1])) continue;
    if (high <= low) return 'odd';
    return { low, high, nights: isNight(m[1]), at: m.index, length: m[0].length };
  }
  return null;
}

const MORE = /(?<![א-ת])(?:עוד|תוסיפו|תוסיפי|תוסיף|להוסיף|נוסיף|יותר)(?![א-ת])/g;
const LESS = /(?<![א-ת])(?:פחות|תורידו|תורידי|תוריד|להוריד|נוריד|לקצר|תקצרו|תקצר)(?![א-ת])/g;
const has = (re: RegExp, t: string) => t.search(re) >= 0;

export interface Length {
  /** A whole length, or a change of the one there is */
  total?: number;
  add?: number;
  /** They gave two numbers. The longer one is used, since a day is easier to drop than to add. */
  range?: [number, number];
  /** The message without the words that said it */
  rest: string;
}

/**
 * The length a message states, or null when it states none or is not clear ("a week and a
 * half", "more than 5 days"): then the model reads it.
 *
 * Days and nights are two counts of the same trip and are never added: "4 days 3 nights"
 * is 4. Nights alone are one less than the days. Of a range the longer end is used, and
 * the reply says so.
 */
export function lengthOf(text: string): Length | null {
  const t = (text ?? '').trim();
  const bare = /^(\d{1,3})[\s.!]*$/.exec(t);
  if (bare) return Number(bare[1]) > 0 ? { total: Number(bare[1]), rest: '' } : null;
  if (/(?:יותר|פחות) מ/.test(t) || /וחצי/.test(t)) return null;

  let rest = t;
  /** Where the words about days are, to see whether "more" or "less" is about them */
  const spots: [number, number][] = [];
  const cut = (at: number, length: number) => {
    spots.push([at, at + length]);
    rest = rest.slice(0, at) + ' '.repeat(length) + rest.slice(at + length);
  };
  const days: number[] = [];
  const nights: number[] = [];
  let range: [number, number] | undefined;

  let nightRange: [number, number] | undefined;
  for (let r = rangeIn(rest); r; r = rangeIn(rest)) {
    // "3-4 days, 2-3 nights" is one trip; two ranges of days are not
    if (r === 'odd' || (r.nights ? nightRange : range)) return null;
    if (r.nights) nightRange = [r.low + 1, r.high + 1];
    else range = [r.low, r.high];
    (r.nights ? nights : days).push(r.high);
    cut(r.at, r.length);
  }

  /* Dates: "12-18/8", "28/8 - 3/9", "from 5 to 9 in August" */
  const SEP = '\\s*(?:-|–|ועד|עד|ל-?)\\s*';
  const dates: number[] = [];
  const full = new RegExp(`(?:מ\\s*-?\\s*)?(\\d{1,2})[./](\\d{1,2})(?:[./]\\d{2,4})?${SEP}(\\d{1,2})[./](\\d{1,2})(?:[./]\\d{2,4})?`).exec(rest);
  const short = full
    ? null
    : (new RegExp(`(?:מ\\s*-?\\s*|ב-?)?(?<!\\d)(\\d{1,2})${SEP}(\\d{1,2})\\s*(?:[./]\\d{1,2}(?:[./]\\d{2,4})?|ב?ל?(?:${MONTHS}))(?![א-ת\\d])`).exec(rest) ??
      /מ\s*-?\s*(\d{1,2})\s*(?:ועד|עד)\s*(\d{1,2})(?!\d)/.exec(rest));
  if (full) {
    const at = (day: string, month: string) => Date.UTC(2027, Number(month) - 1, Number(day)) / 86_400_000;
    const span = at(full[3], full[4]) - at(full[1], full[2]);
    dates.push((span < 0 ? span + 365 : span) + 1);
    cut(full.index, full[0].length);
  } else if (short) {
    const span = Number(short[2]) - Number(short[1]) + 1;
    if (span < 1) return null;
    dates.push(span);
    cut(short.index, short[0].length);
  }

  /* Units: "five days", "10 nights", "a week and two days" */
  let weekend = false;
  let lastEnd = -1;
  let unclear = false;
  for (const m of [...rest.matchAll(UNITS)]) {
    const word = (m[3] ?? m[4] ?? m[5] ?? '').toLowerCase().replace(/\s+/g, ' ');
    const before = lastEnd < 0 ? null : t.slice(lastEnd, m.index).trim();
    lastEnd = m.index + m[0].length;
    if (m[2] && isNight(m[2])) nights.push(valueOf(m[1]) * 1);
    else if (word === 'לילה אחד') nights.push(1);
    else if (m[1] ? false : WORD_DAYS[word] === undefined) weekend = true;
    else {
      // Two counts of days are one length only when "and" joins them
      const joined = before !== null && (/^ו?-?$/.test(before) && (before !== '' || /^ו/.test(m[0])));
      if (days.length > 0 && !joined) unclear = true;
      days.push(m[1] ? valueOf(m[1]) * sizeOf(m[2]) : WORD_DAYS[word]);
    }
    cut(m.index, m[0].length);
  }
  const more = has(MORE, rest);
  const less = has(LESS, rest);
  const oneDay = /(?<![א-ת])יום(?![א-ת])/;
  if (spots.length === 0 && (more || less) && oneDay.test(rest)) {
    return { add: less ? -1 : 1, rest: rest.replace(oneDay, ' ').replace(MORE, ' ').replace(LESS, ' ') };
  }
  if (unclear || new Set(nights).size > 1) return null;
  if (days.length === 0) range = nightRange;
  const sum = days.reduce((a, b) => a + b, 0);
  // "A week and 3 nights" may be ten days or seven
  if (days.some((d) => d % 7 === 0) && nights.length > 0 && Math.abs(sum - nights[0]) > 1) return null;

  const dayWords = spots.length > dates.length;
  // "More relaxed" beside a length is about the pace; next to the unit it is about the days
  const [start, end] = [Math.min(...spots.map((s) => s[0])), Math.max(...spots.map((s) => s[1]))];
  const relative =
    dayWords && dates.length === 0 &&
    (/(?:עוד|וסיפו?י?|נוסיף)\s*[^,]{0,12}$/.test(t.slice(0, start)) || /^\s*(?:יותר|נוספים)\s*$/.test(t.slice(end)));
  const fewer = dayWords && less;
  if (relative || fewer) {
    const change = sum || nights[0] || (weekend ? 2 : 0);
    if (!change) return null;
    return { add: fewer ? -change : change, ...(range ? { range: [change - (range[1] - range[0]), change] } : {}), rest: rest.replace(MORE, ' ').replace(LESS, ' ').replace(/נוספים/, ' ') };
  }
  const said = sum || (nights.length > 0 ? nights[0] + 1 : weekend ? 2 : 0);
  const found = [...new Set([...dates, ...(said ? [said] : [])])];
  if (found.length !== 1 || found[0] < 1) return null;
  // "Two days and a night": the night adds nothing
  return { total: found[0], ...(range ? { range } : {}), rest: days.length > 0 ? rest.replace(/(?<![א-ת])ו?לילה(?![א-ת])/, ' ') : rest };
}

/** "They said 3 to 4 days, so it is 4." Empty when they gave one number. */
export function rangeNote(text: string, built: number): string {
  const l = lengthOf(text);
  if (!l?.range) return '';
  const [low, high] = l.range;
  const more = l.add !== undefined ? 'להוסיף ' : '';
  const done = l.add !== undefined ? `ועכשיו הטיול הוא ${built} ימים` : `ובחרתי ${built}`;
  return built > 0 ? `כתבתם ${more}${low} עד ${high} ימים, ${done}.` : '';
}

/** The days a message asks for, given how many there are now. Not limited to what one trip can hold. */
export function requestedDays(text: string, now = 0): number | null {
  const l = lengthOf(text);
  if (!l) return null;
  if (l.total !== undefined) return l.total;
  return now > 0 ? Math.max(1, now + (l.add ?? 0)) : null;
}

/** "No museums": a kind of place the plan can leave out by itself (see `refusedKinds`) */
const REFUSAL = /(?<![א-ת])(?:בלי|ללא) (?:מוזיאו(?:ן|נים)|קניות|שופינג|קניו(?:ן|נים))(?![א-ת])/g;
export const withoutRefusals = (text: string): string => text.replace(REFUSAL, ' ');

/**
 * The dates written in a message, only when both ends have a day and a month in digits
 * ("12/8/2027 - 15/8/2027", "12-15/8"). Without a year it is the next time they come.
 */
export function statedDates(text: string, today = new Date()): { startDate: string; endDate: string } | null {
  const YEAR = '(?:[./](\\d{4}|\\d{2}))?(?!\\d)';
  const TO = '\\s*(?:-|–|ועד|עד|ל-?)\\s*';
  const full = new RegExp(`(?<![\\d./])(\\d{1,2})[./](\\d{1,2})${YEAR}${TO}(\\d{1,2})[./](\\d{1,2})${YEAR}`).exec(text);
  const short = full ? null : new RegExp(`(?<![\\d./])(\\d{1,2})${TO}(\\d{1,2})[./](\\d{1,2})${YEAR}`).exec(text);
  const m = full ?? (short && [short[0], short[1], short[3], short[4], short[2], short[3], short[4]]);
  if (!m) return null;
  const [, d1, m1, y1, d2, m2, y2] = m;
  const iso = (y: number, mo: string, d: string) => `${y}-${mo.padStart(2, '0')}-${d.padStart(2, '0')}`;
  const yearOf = (y: string) => Number(y) + (y.length === 2 ? 2000 : 0);
  const overNewYear = Number(m2) < Number(m1) ? 1 : 0;
  const given = y1 ? yearOf(y1) : y2 ? yearOf(y2) - overNewYear : null;
  const now = toISODate(today);
  const thisYear = today.getFullYear();
  const start = given ?? (iso(thisYear, m1, d1) >= now ? thisYear : thisYear + 1);
  const startDate = iso(start, m1, d1);
  const endDate = iso(y2 ? yearOf(y2) : start + overNewYear, m2, d2);
  return startDate >= now && rangeDays(startDate, endDate) !== null ? { startDate, endDate } : null;
}

/**
 * An answer the server can carry out by itself: every word is known, and if it speaks of
 * days, their number is clear.
 */
export function isPlainAnswer(text: string, speaksOfDays: boolean): boolean {
  const length = lengthOf(text);
  if (speaksOfDays && !length) return false;
  const rest = withoutRefusals(length ? length.rest : text).replace(/(?:פחות|לא) (?=עמוס|דחוס|אינטנסיב)/g, '');
  return allKnown(tokensOf(rest));
}

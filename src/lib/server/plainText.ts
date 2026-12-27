import { normalizeName } from '@/lib/server/placeResolve';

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

export const tokensOf = (text: string): string[] =>
  (text ?? '')
    .replace(/[-–—,/().:;!?\n]/g, ' ')
    .split(/\s+/)
    .map(normalizeName)
    .filter(Boolean);

/** The word, and the word without one or two prepositions. "From" (מ) is never taken off. */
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
  ['שני', 2], ['שתי', 2], ['two', 2], ['three', 3], ['four', 4], ['five', 5],
];
const VALUE = new Map(NUMBER_WORDS);
const NUM = `(?<![א-ת\\d])(?:\\d{1,3}|${NUMBER_WORDS.map(([w]) => w).join('|')})`;
const MONTHS = 'ינואר|פברואר|מרץ|אפריל|מאי|יוני|יולי|אוגוסט|ספטמבר|אוקטובר|נובמבר|דצמבר';
const UNIT_DAYS: [RegExp, number][] = [
  [/^(?:ימים|יום|days?)$/i, 1], [/^(?:לילות|nights?)$/i, 1], [/^(?:שבועות|weeks?)$/i, 7], [/^חודשים$/, 30],
];
const NEXT = '(?!\\s*(?:ה?בא|ה?קרוב|שעבר|אחרי)(?![א-ת]))(?![א-ת])';
const UNITS = new RegExp(
  `(${NUM})\\s*(ימים|יום(?!\\s)|לילות|שבועות|חודשים|days?|nights?|weeks?)(?![א-תa-z])` +
    `|(?<![א-ת])[ולב]?(יומיים|שבועיים|חודשיים|יום אחד|לילה אחד|סוף\\s?שבוע|סופ["״']{0,2}ש)(?![א-ת])` +
    `|(?<![א-ת])[ולכ]?(שבוע|חודש)${NEXT}|\\b(weekend|a week)\\b`,
  'gi',
);
const WORD_DAYS: Record<string, number> = {
  'יומיים': 2, 'שבועיים': 14, 'חודשיים': 60, 'יום אחד': 1, 'לילה אחד': 2, 'שבוע': 7, 'חודש': 30, weekend: 2, 'a week': 7,
};
const MORE = /(?<![א-ת])(?:עוד|תוסיפו|תוסיפי|תוסיף|להוסיף|נוסיף|יותר)(?![א-ת])/g;
const LESS = /(?<![א-ת])(?:פחות|תורידו|תורידי|תוריד|להוריד|נוריד|לקצר|תקצרו|תקצר)(?![א-ת])/g;

export interface Length {
  /** A whole length, or a change of the one there is */
  total?: number;
  add?: number;
  /** The message without the words that said it */
  rest: string;
}

/**
 * The length a message states, or null when it states none or can be read in two ways
 * ("5-7 days", "a week and a half", "more than 5 days"): then the model reads it.
 */
export function lengthOf(text: string): Length | null {
  const t = (text ?? '').trim();
  const bare = /^(\d{1,3})[\s.!]*$/.exec(t);
  if (bare) return Number(bare[1]) > 0 ? { total: Number(bare[1]), rest: '' } : null;
  if (/(?:יותר|פחות) מ/.test(t) || /וחצי/.test(t)) return null;
  if (new RegExp(`${NUM}\\s*(?:-|–|או|עד|ל-?)\\s*(?:\\d{1,2}|${NUMBER_WORDS.map(([w]) => w).join('|')})\\s*(?:ימים|לילות|שבועות)`).test(t)) return null;

  let rest = t;
  const found: number[] = [];

  /* Dates: "12-18/8", "28/8 - 3/9", "from 5 to 9 in August" */
  const SEP = '\\s*(?:-|–|ועד|עד|ל-?)\\s*';
  const full = new RegExp(`(?:מ\\s*-?\\s*)?(\\d{1,2})[./](\\d{1,2})(?:[./]\\d{2,4})?${SEP}(\\d{1,2})[./](\\d{1,2})(?:[./]\\d{2,4})?`).exec(rest);
  const short = full
    ? null
    : (new RegExp(`(?:מ\\s*-?\\s*|ב-?)?(?<!\\d)(\\d{1,2})${SEP}(\\d{1,2})\\s*(?:[./]\\d{1,2}(?:[./]\\d{2,4})?|ב?ל?(?:${MONTHS}))(?![א-ת\\d])`).exec(rest) ??
      /מ\s*-?\s*(\d{1,2})\s*(?:ועד|עד)\s*(\d{1,2})(?!\d)/.exec(rest));
  if (full) {
    const at = (day: string, month: string) => Date.UTC(2027, Number(month) - 1, Number(day)) / 86_400_000;
    const span = at(full[3], full[4]) - at(full[1], full[2]);
    found.push((span < 0 ? span + 365 : span) + 1);
    rest = rest.replace(full[0], ' ');
  } else if (short) {
    const span = Number(short[2]) - Number(short[1]) + 1;
    if (span < 1) return null;
    found.push(span);
    rest = rest.replace(short[0], ' ');
  }

  /* Units: "five days", "10 nights", "a week and two days" */
  const units = [...rest.matchAll(UNITS)];
  let sum = 0;
  let nightsOnly = units.length > 0;
  units.forEach((m, i) => {
    const word = (m[3] ?? m[4] ?? m[5] ?? '').toLowerCase().replace(/\s+/g, ' ');
    const days = m[1]
      ? (VALUE.get(m[1]) ?? Number(m[1])) * (UNIT_DAYS.find(([re]) => re.test(m[2]))?.[1] ?? 1)
      : (WORD_DAYS[word] ?? 2);
    if (!m[2] || !/^(?:לילות|nights?)$/i.test(m[2])) nightsOnly = false;
    const between = i === 0 ? 'ו' : rest.slice(units[i - 1].index + units[i - 1][0].length, m.index).trim();
    if (i > 0 && !/^ו?-?$/.test(between)) sum = NaN;
    sum += days;
  });
  const more = MORE.test(rest);
  MORE.lastIndex = 0;
  const less = LESS.test(rest);
  LESS.lastIndex = 0;
  if (units.length === 0 && (more || less) && /(?<![א-ת])יום(?![א-ת])/.test(rest)) {
    return { add: less ? -1 : 1, rest: rest.replace(/(?<![א-ת])יום(?![א-ת])/, ' ').replace(MORE, ' ').replace(LESS, ' ') };
  }
  if (Number.isNaN(sum)) return null;
  if (units.length > 0) found.push(nightsOnly && !more && !less ? sum + 1 : sum);
  if (found.length === 0 || new Set(found).size > 1 || !(found[0] >= 1)) return null;
  rest = rest.replace(UNITS, ' ');
  // "More relaxed" beside a length is about the pace; next to the unit it is about the days
  const relative = units.length > 0 && !full && !short && (/(?:עוד|וסיפו?י?|נוסיף)\s*[^,]{0,12}$/.test(t.slice(0, units[0].index)) || /^\s*(?:יותר|נוספים)\s*$/.test(t.slice(units[0].index + units[0][0].length)));
  const fewer = units.length > 0 && less;
  if (relative || fewer) {
    return { add: fewer ? -found[0] : found[0], rest: rest.replace(MORE, ' ').replace(LESS, ' ').replace(/נוספים/, ' ') };
  }
  return { total: found[0], rest };
}

/** The days a message asks for, given how many there are now. Not limited to what one trip can hold. */
export function requestedDays(text: string, now = 0): number | null {
  const l = lengthOf(text);
  if (!l) return null;
  if (l.total !== undefined) return l.total;
  return now > 0 ? Math.max(1, now + (l.add ?? 0)) : null;
}

/**
 * An answer the server can carry out by itself: every word is known, and if it speaks of
 * days, their number is clear.
 */
export function isPlainAnswer(text: string, speaksOfDays: boolean): boolean {
  const length = lengthOf(text);
  if (speaksOfDays && !length) return false;
  const rest = (length ? length.rest : text).replace(/(?:פחות|לא) (?=עמוס|דחוס|אינטנסיב)/g, '');
  return allKnown(tokensOf(rest));
}

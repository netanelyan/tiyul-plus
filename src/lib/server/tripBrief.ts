/**
 * What did the traveller actually say about the trip - how long, who, how, what for?
 *
 * From 2026-08-18 to 2026-12-27 `/api/chat` refused to build until a length and
 * something about the people had been stated. Netanel reversed that: the first
 * draft is now built on defaults (see `firstDraft.ts`). These readers stayed,
 * with a new job: whatever they do not find is an **assumption**, and the
 * traveller is told about it in so many words.
 *
 * So the bias is unchanged. A missed phrasing means one assumption too many said
 * aloud, which is a small annoyance. A false positive means a guess presented as
 * if the traveller had asked for it.
 */

const PAST =
  /(?<![א-ת])ו?ש?(?:היינו|הייתי|חזרנו|חזרתי|טסנו|טסתי|ביקרנו|ביקרתי|נסענו|נסעתי|בילינו|שהינו|טיילנו|טיילתי|עשינו|עשיתי|בשנה שעברה|בקיץ שעבר|בחורף שעבר)(?![א-ת])(?!\s+(?:רוצ|שמח|מעדיפ|מעוניינ|אמור))/;

/**
 * The parts of a message about a trip that is over, apart from the rest. "We had a week in
 * Greece, now we want Prague" states no length for Prague.
 */
export function withoutPast(text: string): { now: string; past: string } {
  if (!PAST.test(text)) return { now: text, past: '' };
  const parts = text.split(/(?<=[,.!?;\n])|(?=\sאבל\s|\sו(?:עכשיו|רוצ|בא ל|מחפש|מתכננ|הפעם))/);
  return {
    now: parts.filter((p) => !PAST.test(p)).join(''),
    past: parts.filter((p) => PAST.test(p)).join(''),
  };
}

const LENGTH_PATTERNS: RegExp[] = [
  // A digit + days/nights: "5 yamim", "le-10 yamim", "3 leylot"
  /\d{1,2}\s*(?:ימים|לילות)/,
  /*
    A Hebrew count word + days/nights ("shlosha yamim", "hamisha leylot),
    written as one literal rather than assembled with `new RegExp` from a
    template string. That is not a style choice: `\s` inside a template literal
    is not an escape at all, so the pattern silently became `...)s+(?:` and
    matched nothing. It passed tsc, it passed lint, and only the test caught it.
  */
  /(?:שני|שתי|שלוש|שלושה|שלשה|ארבע|ארבעה|חמש|חמישה|שש|שישה|שבע|שבעה|שמונה|תשע|תשעה|עשר|עשרה)\s+(?:ימים|לילות)/,
  // Words that are a length all by themselves
  /יומיים|שבועיים|חודשיים/,
  /סופ["״']?ש|סוף\s?שבוע/,
  /*
    "shavua be-Italia" (a week in Italy) is a length; "ba-shavua ha-ba" (next
    week) and "ha-shavua" (this week) are dates, so those are excluded rather
    than counted - a wrong positive here is the original bug.

    The trailing Hebrew-letter lookahead is load-bearing and was found by the
    test: without it, "shavua be-Italia" was REJECTED, because the word for
    "in Italy" opens with the same two letters as the word for "next" and
    tripped the negative lookahead. JavaScript's `\b` only knows ASCII, so the
    boundary has to be spelled out as a letter range.
  */
  /(?<![בהו])שבוע(?!\s*(?:ה?בא|ה?קרוב|שעבר)(?![א-ת]))/,
  /(?<![בהו])חודש(?!\s*(?:ה?בא|ה?קרוב|שעבר)(?![א-ת]))/,
  // English, for the occasional mixed message
  /\b\d{1,2}\s*(?:days?|nights?|weeks?)\b/i,
  /\bweekend\b|\ba week\b|\btwo weeks\b/i,
  // A date range implies a length: "12-18/8", "3-10 be-August", "from 5 to 9"
  /\d{1,2}\s*[-–]\s*\d{1,2}\s*(?:\/|ב[א-ת])/,
  /מ\s*-?\s*\d{1,2}\s*(?:עד|ועד)\s*\d{1,2}/,
];

/**
 * A message that is nothing but a small number - the answer to "how many
 * days?", typed rather than tapped. It counts only when it is the WHOLE
 * message: a number inside a sentence is already covered by the patterns above,
 * and this narrow form is what keeps "5" from being ignored and the traveller
 * asked twice.
 */
const BARE_NUMBER = /^\s*(\d{1,2})\s*[.!]?\s*$/;

/** Does this single message state a trip length? */
export function statesTripLength(text: string): boolean {
  if (!text) return false;
  const t = withoutPast(text).now.trim();
  const bare = BARE_NUMBER.exec(t);
  if (bare) {
    const n = Number(bare[1]);
    return n >= 1 && n <= 60;
  }
  return LENGTH_PATTERNS.some((re) => re.test(t));
}

/**
 * Did the traveller say it anywhere in the conversation?
 *
 * **User messages only.** The assistant proposing "four days" must never count
 * as the traveller having said so - that is precisely how a guess becomes a
 * fact one turn later. Same rule as the kashrut gate, for the same reason.
 */
export function conversationStates(
  messages: { role: string; content: string }[],
  states: (text: string) => boolean,
): boolean {
  return messages.some((m) => m.role === 'user' && states(m.content));
}

/* ------------------------------------------------------------------ *
 * Who is travelling, how, and what they are after
 * ------------------------------------------------------------------ */

/*
  Hebrew has no word boundary a regex can lean on, so a short token is guarded by
  a letter lookaround. Each guard below is a word that really contained it: "to
  build" ends in "girls", "to check" starts with "alone", "friends" ends in
  "bars", "still" ends in "wine", and "days" ends in "sea" (which is why the sea
  is not listed at all). A plain "we are travelling" says nothing about who.
*/
const PARTY =
  /זוג|רומנט|משפח|ילד|תינוק|הורים|סבא|סבת|חבר'?ה|חברים|חברות|(?<![א-ת])לבד(?![א-ת])|סולו|(?<![א-ת])[הו]?בנות(?![א-ת])|בחורים|קבוצה|\d+\s*(?:אנשים|נוסעים)|רווק|ירח דבש|שנינו|אשתי|(?:עם|ו)\s?בעלי|בעלי ואני|בן זוג|בת זוג/;
const INTERESTS =
  /אוכל|קולינר|מסעד|היסטור|מוזיאונ|מוזיאון|אמנות|תרבות|טבע|(?<![א-ת])[הו]?הרים|הליכ|חופים|חוף |שנורקל|שופינג|קניות|חיי לילה|(?<![א-ת])[הו]?ברים(?![א-ת])|מסיב|ספורט|אתגר|נופש|נופים|צילום|(?<![א-ת])[הו]?יין(?![א-ת])|קפה|אדריכל|ארמונ|כנסי|פסטיבל/;
const PACE = /רגוע|נינוח|בנחת|לאט(?![א-ת])|שקט|אינטנסיב|עמוס|דחוס|צפוף|בלי הרבה הליכה|להספיק/;

/** A baby, a toddler, or a child whose age is given as five or less */
const SMALL_CHILD = /תינוק|פעוט|עגלת|(?:ילד|ילדה|ילדים|ילדות) קטנ|בגן(?![א-ת])|בן חודש|בת חודש|בני? (?:שנה|שנתיים)|בת (?:שנה|שנתיים)/;
/** The list stops before a number that counts something else: "my wife is 35, 4 days" */
const AGES =
  /(?:בגיל(?:אי|אים)?|גיל|(?<![א-ת])ב(?:ן|ת|ני|נות))\s+(\d{1,2}(?!\d)(?:\s*(?:,|-|–|ו-?|עד)\s*\d{1,2}(?!\d|\s*(?:ימים|יום|לילות|שבוע|אנשים|נוסעים|[/.]\d)))*)/g;

export function mentionsSmallChildren(text: string): boolean {
  const t = text ?? '';
  if (SMALL_CHILD.test(t)) return true;
  return [...t.matchAll(AGES)].some((m) => (m[1].match(/\d+/g) ?? []).some((n) => Number(n) <= 5));
}

/** Which pace this message asks for, if any. "Less busy" is a request for calm. */
export function statedPace(text: string): 'relaxed' | 'packed' | null {
  const t = text ?? '';
  if (/רגוע|נינוח|בנחת|לאט(?![א-ת])|שקט|(?:פחות|לא) (?:עמוס|דחוס|צפוף|אינטנסיב)|בלי הרבה הליכה/.test(t)) {
    return /(?:פחות|לא) רגוע/.test(t) ? 'packed' : 'relaxed';
  }
  return /אינטנסיב|עמוס|דחוס|צפוף|להספיק/.test(t) ? 'packed' : null;
}

export const statesParty = (text: string): boolean => PARTY.test(text ?? '');
export const statesInterests = (text: string): boolean => INTERESTS.test(text ?? '');
export const statesPace = (text: string): boolean => PACE.test(text ?? '');

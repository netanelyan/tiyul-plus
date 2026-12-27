/**
 * ---------- The price guard: what the model cannot say, even if it tries ----------
 *
 * ## Why this exists instead of another prompt clause
 *
 * The agent has **no** hotel data in its context: no name, no price, no
 * availability. Therefore any price number it writes is necessarily an
 * invention. The prompt has long forbidden this, and this project's log
 * documents three cases where a prompt ban did not hold - walking distances,
 * city lists, and kashrut that volunteered itself into prose. The conclusion
 * written there is the rule applied here: **when the model ignores a rule,
 * don't phrase the rule harder - move it to a place where it isn't a choice.**
 *
 * This filter runs on **every** reply, on the server, after the model and
 * before the user. It is deterministic, unit-tested, and cannot be persuaded.
 *
 * ## The single principle: a number is allowed only if the traveler said it
 *
 * Instead of deciding what is "reasonable", the whitelist is **what the user
 * themselves wrote**. A traveler who said "my budget is 400 shekels a night"
 * can get 400 back; a number not spoken in the conversation cannot leave it.
 * Same for names: a hotel name is allowed only if it is already a pin on the
 * trip or the traveler typed it.
 *
 * ## What this explicitly does **not** catch
 *
 * A made-up hotel name in Hebrew script with no anchor word at all (a
 * fabricated Hebrew-named "Jerusalem hotel"). There is no way to distinguish
 * that from ordinary prose without a second model, and that would not be
 * deterministic. Three other layers cover this risk: it has no hotel data to
 * invent from, the prompt forbids it, and every lodging answer arrives with a
 * real search card the traveler clicks.
 */

import { HE_LETTER, heWord } from './hebrewMatch';
import { cleanLine } from './logSafe';
import { PREMIUM_PRICE_ILS } from './plans';

/** The wording that replaces a cut claim. Must pass the filter itself - there's a test. */
export const NO_PRICE_LINE =
  'אני לא יכול לבדוק מחירים או זמינות בעצמי, ולכן לא אנקוב במספרים. החיפוש שמצורף כאן מראה את המצב האמיתי אצל הספק.';

/** Same, when there is no search card in this turn */
export const NO_PRICE_LINE_BARE =
  'אני לא יכול לבדוק מחירים או זמינות בעצמי, ולכן לא אנקוב במספרים. חיפוש אצל הספק יראה את המצב האמיתי.';

/**
 * The replacement for a claim about an event or a closure. **Must be separate
 * from the price one**: a sentence about a festival replaced with "I can't
 * check prices" reads like a malfunction, not like an honest answer.
 */
export const NO_EVENT_LINE =
  'אין לי מידע רשום על אירועים או סגירות בתאריכים האלה, ואני מעדיף לא לנחש. כדאי לבדוק מקומית לקראת הנסיעה.';

/**
 * The replacement for a kashrut claim not backed by anything in our catalog -
 * see `KOSHER_WORD`/`KOSHER_ASSERTION` below. **This is not another prompt
 * rule but structure**: even if the model wrote such a sentence, it does not
 * leave the agent, for exactly the same reason a made-up price does not.
 */
export const NO_KOSHER_LINE =
  'לגבי כשרות אני יכול להתייחס רק למקומות שמאומתים אצלנו בקטלוג, ואין לי נתון כזה כרגע. כדאי לוודא מול המקום עצמו, או לשאול על עיר אחרת שכן מכוסה אצלנו.';

/**
 * The replacement for an hours/admission-price/existence claim not attached to
 * a citation - see `LOOKUP_ANCHOR`. Phrased as the inverse of what it used to
 * be ("I have no way to check") because now there is one: if the model did not
 * actually search (or forgot to cite), this is the honest offer - not a
 * permanent refusal.
 */
export const NO_LOOKUP_LINE =
  'לא בדקתי את זה בפועל בתור הזה, ולכן לא אכתוב שעות, מחיר כניסה או אם המקום עדיין קיים מהזיכרון שלי. אפשר לבקש שאבדוק את זה עכשיו.';

/**
 * The replacement when the model rules on a kashrut standard.
 *
 * Deliberately NOT the "I have no data" line: here we usually DO have the
 * data, and the problem is the verdict rather than the fact. Saying "I have no
 * information" would be false, and replacing a real certification name with a
 * refusal would lose the traveler the one thing they need. So this line hands
 * the decision back and points at what we can say.
 */
export const NO_KASHRUT_VERDICT_LINE =
  'אני מדווח מי הגוף המשגיח ומתי בדקנו, אבל ההחלטה אם להסתמך על השגחה מסוימת היא אישית ותלויה במנהג שלכם. אשמח לומר בדיוק מה רשום אצלנו ומאיזה מקור.';

/**
 * The replacement when the agent states how much of the world we cover and the
 * number is not one we can actually count to.
 *
 * Deliberately carries **no number of its own.** The obvious wording quotes the
 * two global totals as consolation, and that sentence would then have to be
 * exempted from the very rule it is replacing - a filter whose replacement text
 * needs a special case is one nobody can reason about. There is a test that
 * every replacement line here survives its own filter.
 */
export const NO_COVERAGE_LINE =
  'אני מעדיף לא לנקוב במספר שלא ספרתי בפועל. אם תשאלו על יבשת או על סוג טיול מסוים, אגיד בדיוק מה רשום בקטלוג שלנו.';

/**
 * The replacement for a claim that there are, or are not, direct flights somewhere.
 *
 * Routes open and close within weeks, and our texts about them carry neither a source nor
 * a date. Seen live (2026-12-27): asked about Italy, the agent told people which cities
 * have a direct flight and which do not.
 */
export const NO_FLIGHT_LINE =
  'אין לי מידע עדכני על טיסות ישירות, אז כדאי לבדוק אצל חברות התעופה.';

/**
 * The replacement categories. `kashrut-verdict` is its own category rather
 * than folding into `kosher`, because the two say opposite things: the kosher
 * line says we have no verified data, while this one says we DO have the data
 * and it is not our place to grade it.
 */
export type GuardCategory = 'price' | 'event' | 'kosher' | 'lookup' | 'kashrut-verdict' | 'coverage' | 'flight' | 'hint';

/**
 * Words that put a sentence in kashrut territory for the purposes of the
 * verdict rule.
 *
 * Wider than `KOSHER_WORD` on purpose. The sentence that got through the first
 * version was a comparison between two named bodies - one beth din said to be
 * stricter than a rabbinate - and it contains no word for "kosher" at all. The
 * body words themselves are the context, so they are matched here.
 */
const KASHRUT_BODY_WORD = new RegExp(
  heWord('רבנות', 'בית הדין', 'בית דין', 'בד["״\'׳]?ץ', 'הכשר', 'כשרות', 'השגחה'),
);

/**
 * Ruling on a kashrut standard - the wording that is **unmistakably** about
 * supervision and cannot mean anything else. This half fires on a certifying
 * body named in this turn's data even with no Hebrew kashrut word beside it.
 */
const KASHRUT_VERDICT_SPECIFIC =
  /(מחמיר(ה)?\s*(יותר|פחות)?|מקל(ה)?|רמת\s*הכשרות|סומכים\s*עליו|אפשר\s*לסמוך|לא\s*הייתי\s*סומך|נחשב(ת)?\s*ל?(מחמיר|אמין))/;

/**
 * Ruling in words that are **also ordinary Hebrew**. "There is enough time in
 * Vienna" is not a kashrut verdict, and `kosherNames` carries city names - so
 * this half is allowed to fire only when the sentence actually carries kashrut
 * vocabulary, never on a bare name from the allowlist.
 */
const KASHRUT_VERDICT_GENERIC =
  /(מספיק(ה)?|אמין(ה)?|קפדנ(י|ית)|רמה\s*(גבוהה|נמוכה)|עדיף(ה)?|טוב(ה)?\s*יותר|פחות\s*טוב(ה)?|הכי\s*(טוב|מחמיר|אמין)|ברמה\s*של)/;

/** Which replacement line each rule belongs to */
const CATEGORY: Record<string, GuardCategory> = {
  superlative: 'price',
  availability: 'price',
  'room-type': 'price',
  stars: 'price',
  'per-unit-price': 'price',
  'currency-amount': 'price',
  'price-claim': 'price',
  'property-name': 'price',
  'event-claim': 'event',
  'closure-claim': 'event',
  'kosher-claim': 'kosher',
  'kashrut-verdict': 'kashrut-verdict',
  'hours-claim': 'lookup',
  'existence-claim': 'lookup',
  'coverage-count': 'coverage',
  'direct-flight': 'flight',
  'hint-leak': 'hint',
};

export interface GuardReplacements {
  price?: string;
  event?: string;
  kosher?: string;
  lookup?: string;
  'kashrut-verdict'?: string;
  coverage?: string;
  flight?: string;
}

/**
 * Currencies. On their own they are entirely legitimate ("the currency is the
 * euro") - a number next to them is not.
 *
 * The Hebrew half goes through `heWord`, which is what stops the word for
 * Europe (it opens with the word for euro) and the word for weight (it contains
 * the word for shekel) from reading as currency. That was the reported bug.
 */
const CURRENCY = new RegExp(
  `(₪|€|\\$|£|\\bILS\\b|\\bEUR\\b|\\bUSD\\b|${heWord(
    'שקלים',
    'שקל',
    'ש["״]ח',
    'אירו',
    'יורו',
    'דולרים',
    'דולר',
  )})`,
);

/**
 * Strong price words. The Hebrew verb for "costs" is deliberately excluded - it
 * also means "climbs" ("the trail climbs 300 meters"), and for the same reason
 * the word for "cost" is bounded: without that, "35 degrees in August" reads as
 * a price claim, because the Hebrew for degrees contains the Hebrew for cost.
 */
const MONEY_WORD = new RegExp(
  heWord(
    // Hebrew construct forms ("prices of the hotels") end in a letter the
    // boundary would otherwise cut against, so each one is listed.
    'מחירים',
    'מחירי',
    'מחיר',
    'עלויות',
    'עלות',
    'תעריפים',
    'תעריפי',
    'תעריף',
    'דמי ה?כניסה',
    'כמה עולה',
    'יעלה לכם',
    'בתקציב של',
  ),
);

/** A number attached to a pricing unit. Catches "400 per night" and not "3 nights". */
const PER_UNIT =
  /\d[\d.,]*\s*(?:₪|€|\$|£|ש"ח|ש״ח|שקל\w*|אירו|יורו|דולר\w*)?\s*(ללילה|לאדם|לזוג|לחדר|לאורח|בלילה|לכניסה)/;

/** Star ratings - we have no hotels in the data, so every star is an invention */
const STARS = /(\d\s*כוכבים|חמישה כוכבים|ארבעה כוכבים|שלושה כוכבים|5 כוכבים|4 כוכבים)/;

/** Room types and meal plans - a claim about inventory we don't have */
const ROOM_TYPE =
  /(סוויטה|סוויטות|חדר זוגי|חדר כפול|חדר משפחתי|חדר טווין|חצי פנסיון|פנסיון מלא|ארוחת בוקר כלולה|כולל ארוחת בוקר|הכל כלול|all[- ]inclusive)/i;

/**
 * Availability. **Deliberately phrased narrowly**: "a free day" in a plan is a
 * valid and common sentence, so the matcher requires the word room/place/
 * booking next to it.
 *
 * "Sold out" used to sit here as a bare word, and the bare word is exactly how
 * Basel is spelled in Hebrew - so a sentence about the city was answered with
 * "I can't check prices or availability". A prefix boundary cannot fix that one
 * (the city really is the preposition plus the word), so it now requires the
 * thing that ran out to be named.
 */
const AVAILABILITY =
  /(חדרים פנויים|חדר פנוי|יש זמינות|אין זמינות|נותרו \d|נותר חדר|מקומות אחרונים|חדרים אחרונים|זמין להזמנה|תפוס בתאריכים|אזל(ו|ה)?\s+(ה)?(מלאי|כרטיסים|מקומות|חדרים|כרטיס))/;

/**
 * "The cheapest" and its friends. Forbidden **always** and with no whitelist:
 * we do not scan all providers and cannot claim this, not even as an answer to
 * a direct question. A sentence cut here is replaced with the honest message,
 * which says exactly what is true.
 */
const SUPERLATIVE =
  /(הזול ביותר|הזולה ביותר|הזולים ביותר|הזולות ביותר|הכי זול|הכי זולה|המחיר הטוב ביותר|המשתלם ביותר|המשתלמת ביותר|העסקה הטובה ביותר|cheapest|best price|lowest price)/i;

/* ---------- Events and dates ---------- */

/**
 * Words that signal an event is being discussed. Bounded, because unbounded
 * they reach into unrelated words: the Hebrew for "fair" opens the Hebrew for
 * "a drop (in prices)", and the Hebrew for "ceremony" opens the word for
 * "text".
 */
const EVENT_WORD = new RegExp(
  heWord(
    'פסטיבלים',
    'פסטיבל',
    'קרנבלים',
    'קרנבל',
    'ביאנלה',
    'אוקטוברפסט',
    'מצעדים',
    'מצעד',
    'תהלוכות',
    'תהלוכה',
    'ירידים',
    'יריד',
    'קונצרטים',
    'קונצרט',
    'הופעות',
    'הופעה',
    'מופעים',
    'מופע',
    'תערוכות',
    'תערוכה',
    'מרתון',
    'חגיגות',
    'טקסים',
    'טקס',
    'אירועים',
    'אירוע',
  ),
);

/**
 * Words that signal a closure claim. Bounded for the same reason: the Hebrew
 * for "on strike" sits inside the word for "the answer of".
 */
const CLOSURE_WORD = new RegExp(
  heWord(
    'סגורות',
    'סגורים',
    'סגורה',
    'סגור',
    'סגירות',
    'סגירה',
    'ייסגר',
    'תיסגר',
    'נסגרים',
    'נסגרת',
    'נסגר',
    'שובתים',
    'שובת',
    'שביתה',
  ),
);

/**
 * A **specific** date: a month name, a year, or a numeric date.
 *
 * Deliberately, "this year" or "in the summer" alone are not here. "The city
 * has many events throughout the year" is a perfectly valid sentence, and
 * blocking it would turn the guard into noise somebody would switch off within
 * a week. "This year" only counts when attached to an occurrence verb.
 *
 * Month names are bounded, which is what stops "from Italy" from reading as
 * "May" - the two share their first three letters. One ambiguity survives the
 * boundary and is accepted knowingly: with the "in" prefix, "in May" and "film
 * director" are the same word in Hebrew, so a sentence naming a director next
 * to a festival can still be cut. Rare, and the safe direction.
 */
const SPECIFIC_TIME = new RegExp(
  `(${heWord(
    'ינואר',
    'פברואר',
    'מרץ',
    'אפריל',
    'מאי',
    'יוני',
    'יולי',
    'אוגוסט',
    'ספטמבר',
    'אוקטובר',
    'נובמבר',
    'דצמבר',
  )}|20\\d{2}|\\d{1,2}[./]\\d{1,2})`,
);

/** "Takes place this year" / "will be held on" - a claim about the occurrence itself */
const HAPPENING =
  /(מתקיים|מתקיימת|מתקיימים|יתקיים|יתקיימו|נערך|ייערך|חוזר)\s*(השנה|ב-?\d|בתאריך)|השנה\s*(מתקיים|יתקיים|נערך)/;

/** Anchor words that are followed by a hotel name */
const STAY_WORD = /(מלון|המלון|הוסטל|אכסניה|אכסניית|וילה|ריזורט|בית הארחה)/;

/** A Latin run carrying a hotel word - the common form of a property name */
const LATIN_PROPERTY =
  /\b[A-Z][\w&'.-]*(?:\s+[A-Z][\w&'.-]*)*\s*\b(Hotel|Hostel|Hostal|Inn|Resort|Suites?|Apartments?|Guesthouse|Motel|Riad|Ryokan|Palace|Plaza)\b|\b(Hotel|Hostel|Resort|Inn)\s+[A-Z][\w&'.-]*(?:\s+[A-Z][\w&'.-]*)*/;

/** Anchor word + a Latin name or a quoted name: the Hebrew word for hotel followed by "Devin" or a quoted Hebrew name */
const NAMED_STAY = new RegExp(
  `${STAY_WORD.source}\\s+(?:[A-Z][\\w&'.-]*|["״'][^"״']{2,40}["״'])`,
);

/* ---------- Kashrut: not from memory, not from search - only from the catalog ---------- */

/**
 * Kashrut words. **The same list** as `KOSHER_ASK` in `grounding.ts` - see
 * `kosherIntentText` there, which is the shared version. Defined here again
 * rather than imported, in the same style in which this file already defines
 * all of its patterns locally; the Hebrew half is bounded here, which the
 * shared one is not, because the Hebrew for "kosher" opens the word for
 * "talent" and an unbounded match turned "there is real local talent" into a
 * kashrut claim.
 */
const KOSHER_WORD = new RegExp(
  `(${heWord(
    'כשרויות',
    'כשרות',
    'כשרים',
    'כשרה',
    'כשרי',
    'כשר',
    'מהדרין',
    'גלאט',
    'בד["״\'׳]?ץ',
    'הכשרים',
    'הכשר',
    'השגחה',
    'חב["״\'׳]?ד',
    'בית חב',
  )}|kosher|chabad|glatt|hechsher)`,
  'i',
);

/**
 * **Assertion** words - not every sentence that mentions kashrut is a claim
 * that must be blocked. "It's worth verifying kashrut with the venue" is a
 * valid warning with no anchor at all; "there is a large Jewish community and
 * kosher restaurants there" is a claim about reality that needs backing.
 * Without these words - the gate does not close, and the honest reminder has
 * room to remain.
 */
const KOSHER_ASSERTION =
  /(יש\s|ישנ(ם|ה)|נמצא(ת|ים)?|ממוקמ(ת|ים)?|קיימ(ת|ים)|מציע(ה)?|מגיש(ה)?|מומלץ|ידוע(ה)?\s*(כ|בתור)|מרכז|רובע|שכונה|קהילה|בית כנסת|מסעדה כשר|חנות כשר|אין\s*(שם\s*)?(כשרות|מסעד|חנויות))/;

/* ---------- Live lookup: hours/admission-price/existence, only with an attached citation ---------- */

/**
 * **The citation must be in the same sentence** - because streaming is
 * sentence-by-sentence (`GuardedTextStream`), and "waiting for the next
 * sentence" is impossible mid-stream. The prompt teaches the model to write
 * fact+citation as one sentence; anything that fails this is cut, and that is
 * the safe direction - better to lose a backed fact than show an unbacked one.
 */
export const LOOKUP_ANCHOR =
  /נבדק ב-?\s*\d{1,2}[./]\d{1,2}([./]\d{2,4})?|נבדק היום|checked\s+(on|today)/i;

/**
 * Opening hours - Hebrew "opening hours are", "open between/from", "closes at".
 *
 * A bare time ("9:00") is deliberately not a claim on its own: the plan says
 * "day 2 starts at 9:00" all the time. It used to be listed here, and never
 * fired in practice only because the sentence splitter cut every "9:00" in half
 * at the colon - the same cut that stripped every cited lookup. With the splitter
 * fixed (see `sentenceEnds`), keeping it would have started redacting plan times.
 */
const HOURS_CLAIM =
  /שעות\s*ה?(פתיחה|פעילות)\s*(הן|הם)?|פתוח(ה)?\s*(בין|מ-?\d)|נסגר(ת)?\s*ב-?\d{1,2}(:\d{2})?/;

const NO_STOP = '(?:ישיר(?:ה|ות|ים|)|בלי עצירה|ללא עצירה|בלי קונקשן|ללא קונקשן)(?![א-ת])';
/**
 * A direct flight, in the ways Hebrew says it. Whole words only: "Colosseum" and "Krakow"
 * contain the letters of "line", and a true sentence about walking straight to the Forum
 * was replaced by one about flights.
 */
const DIRECT_FLIGHT = new RegExp(
  `${heWord('טיסה', 'טיסות', 'טיסת', 'טיסותיה', 'נחיתה', 'נחיתות', 'לטוס', 'טסים', 'טסות', 'טס', 'נוחתים')}[^.!?\\n]{0,25}${NO_STOP}|direct flights?|non-?stop flights?`,
  'i',
);
/** "There is a direct line to Florence" is about flights too, unless it names what runs on the ground */
const DIRECT_LINE = new RegExp(`${heWord('יש', 'אין')} ${heWord('קווים', 'קו')} ${NO_STOP}`);
const ON_THE_GROUND = /מטרו|רכבת|אוטובוס|חשמלית|טראם|תחנ|מעבורת|מהמלון|רכבל/;

/** Sending the traveller to check, or admitting we do not know, is not a claim */
const FLIGHT_HONEST = /לבדוק|בדקו|תבדקו|לוודא|ודאו|אין לי (מידע|נתונים)|לא (יודע|בדקתי)|אם יש|האם/;

/** Talk about what the traveller did not mean: our internal spelling hints, out loud */
const HINT_TALK = /לא (ה)?תכוו?נת|לא מתכוו?נ|לא (אני )?מתייחס|התאמה|דומה ל|קרוב לשם/;

/** Whether a specific place still exists/is open, or closed permanently */
const EXISTENCE_CLAIM =
  /(עדיין\s*(פתוח|קיים|פועל|קיימת|פועלת)|נסגר(ה)?\s*לצמיתות|כבר לא (קיים|פועל)|is\s+(still\s+)?(open|closed)|has closed permanently|no longer exists)/i;

/**
 * Admission-fee context - narrow and deliberate, so it does not interfere with
 * lodging prices. The optional Hebrew definite-article prefix before "entry":
 * "the entry fee" with the article is entirely standard Hebrew, not just the
 * bare form.
 */
const TICKET_CONTEXT =
  /(דמי\s*ה?כניסה|כרטיס\s*ה?כניסה|מחיר\s*ה?כניסה|עלות\s*ה?כניסה|entrance fee|admission (fee|price)|ticket price)/i;

/**
 * ---------- How many destinations we cover ----------
 *
 * The reported failure: asked how many nature destinations we have in Europe,
 * the agent answered "66 destinations in Europe characterised by nature", in
 * bold. Europe holds 84 and 30 of them are nature; 66 is the sum of Asia's
 * lists. See the long note in `server/coverageFacts.ts` for why a prompt rule
 * is not the fix.
 *
 * ## Only a number that is quantifying a coverage noun is checked
 *
 * The first version checked every digit run in the sentence, and that is wrong
 * in a way worth recording: "I have 166 destinations, and a 7-day route in
 * Vienna" would have been cut over the **7**, which quantifies days and has
 * nothing to do with coverage. So the pattern captures the number together with
 * the noun it counts, and days, stops and hours never reach the comparison.
 *
 * Hebrew puts the numeral before the noun, and the noun frequently carries the
 * definite article or a preposition-with-dash in front of the numeral
 * ("in-83 countries", "166 the-destinations"), so both are allowed for.
 */
const COVERAGE_NOUN = '(?:יעדים|יעדי|יעד|ערים|עיר|מדינות|מדינה)';

const COVERAGE_QUANT = new RegExp(
  `(\\d[\\d,]*)\\s*(?:-\\s*)?(?:ה)?${COVERAGE_NOUN}(?![${HE_LETTER}])`,
  'g',
);

/**
 * How far past "N destinations" we still consider a scope name to be attached to
 * that number, and what ends the window.
 *
 * **The comma is the whole safety of this.** Without it, "I have 166
 * destinations, and I recommend Italy" reads as a claim that Italy has 166 and a
 * good sentence gets cut. With it, only an uninterrupted phrase counts - which
 * is exactly the phrase that is unambiguous in Hebrew, because the preposition
 * binds the number to the scope. A scope appearing BEFORE the number is
 * deliberately not matched; see the note on `coverageByScope`.
 */
const SCOPE_WINDOW = 28;
/**
 * A dash ends the window as firmly as a comma does, because in Hebrew prose it
 * introduces the apposition that follows: "25 countries in Europe - Austria,
 * Slovakia, Czechia…". Without it the window reached into the list, and the
 * first item of the list got read as the scope. See `scopeAfter`.
 */
const SCOPE_WINDOW_END = /[.,!?:;()\n\-–—]/;

/**
 * What makes a count a claim about **us** rather than about the world.
 *
 * This condition is why "there are 44 countries in Europe" is not touched. That
 * is a general-knowledge answer with a real answer of its own, and a guard
 * built from our catalog has no business ruling on it - cutting it would be the
 * `airopa`/euro false positive all over again, just one level up.
 *
 * A character word counts as ownership on its own: in this product "nature
 * destinations" with a number in front is a statement about the catalog,
 * whoever phrased it.
 */
const COVERAGE_OWNED = new RegExp(
  `(${heWord(
    'יש לי',
    'יש לנו',
    'שלי',
    'שלנו',
    'אצלנו',
    'בקטלוג',
    'הקטלוג',
    'מכסה',
    'מכסים',
    'מכוסים',
    'מכוסות',
  )}|${heWord(
    'טבע',
    'היסטוריים',
    'היסטוריות',
    'היסטורי',
    'היסטוריה',
    'אמנות',
    'מוזיאונים',
    'קולינרי',
    'קולינריים',
    'שופינג',
    'קניות',
  )})`,
);

export interface GuardAllowlist {
  /** Texts the traveler themselves wrote in the conversation (including descriptions of images they attached) */
  userText?: string;
  /** Names of pins already saved on the trip - the traveler provided them */
  pinNames?: string[];
  /**
   * Names of the events and closure periods **returned from the data in this
   * turn** (`city_date_notes`). This is the whitelist for claims about events
   * and dates.
   *
   * The rule derived from this: a sentence discussing an event or closure with
   * a specific date is allowed only if it **names the record**. This is not
   * just a guard - it also pushes attribution: "Ferragosto on August 15"
   * passes, "on August 15 lots of things are closed" does not, and that is the
   * better answer anyway. When the list is empty - i.e. nothing was returned
   * from the data - no such claim passes.
   */
  eventNames?: string[];
  /**
   * Names that a kashrut claim may be backed by: names of kosher places and
   * names of cities **that were actually sent in this turn** - built in
   * `kosherAllowedNames` in grounding.ts and updated on every iteration,
   * because `set_preferences` can switch kosher on mid-turn. Empty = no
   * kashrut claim passes, even if the general gate is open.
   */
  kosherNames?: string[];
  /**
   * Every number a claim about how many destinations we cover may contain -
   * `coverageNumbers()` in `server/coverageFacts.ts`, which counts them from the
   * catalog. A closed set of true numbers, not a plausibility range: 66 is a
   * perfectly plausible figure for this catalog and is simply not the answer to
   * the question that was asked.
   *
   * **Absent means the rule does not run**, which is the opposite of how
   * `kosherNames` behaves and is a deliberate difference. An empty kosher list
   * means we hold no verified data and a claim must not pass; an absent number
   * set means the caller never wired the facts, and these facts are always
   * computable. Firing then would strip legitimate text from callers that have
   * nothing to do with coverage - `stripClaims` on a day note, for one. A test
   * asserts the chat route really does wire it, so "never wired" cannot happen
   * quietly in the place that matters.
   */
  coverageNumbers?: number[];
  /**
   * Scope name -> the numbers that scope may legitimately be said to have, from
   * `coverageByScope()`. Catches a **true** number wearing the wrong label,
   * which the flat set above cannot: 166 is our worldwide total, so "166
   * destinations in Italy" passes the set and is still false. Only the
   * "N destinations in <scope>" form is checked against this - see
   * `SCOPE_WINDOW`.
   */
  coverageByScope?: Record<string, number[]>;
  /** Places the server suggested as a possible misspelling. The suggestion is internal. */
  hintNames?: string[];
}

export interface GuardResult {
  text: string;
  /** What was cut, for logging and tests. Empty = nothing was cut. */
  redactions: string[];
  /** Which replacement lines were injected in this call (see `alreadyReplaced`) */
  replaced: Set<GuardCategory>;
}

/** Every digit run in the text */
const digitRuns = (s: string): string[] => s.match(/\d[\d.,]*/g)?.map((n) => n.replace(/[.,]$/, '')) ?? [];

/**
 * The numbers that may be echoed back: what the traveler typed, plus the
 * premium price - a real number stored on our side, and there is no reason the
 * agent cannot answer about it.
 */
function allowedNumbers(allow: GuardAllowlist): Set<string> {
  const set = new Set<string>(digitRuns(allow.userText ?? ''));
  // **Only the exact forms.** The first version also added the rounded price,
  // and that quietly whitelisted the number "20" in every reply on the site -
  // a test on a day note containing "about 20 euros for entry" is what
  // caught it.
  for (const form of [
    String(PREMIUM_PRICE_ILS),
    String(PREMIUM_PRICE_ILS).replace('.', ','),
    PREMIUM_PRICE_ILS.toFixed(2),
    PREMIUM_PRICE_ILS.toFixed(2).replace('.', ','),
  ]) {
    set.add(form);
  }
  return set;
}

const norm = (s: string) => s.toLowerCase().replace(/[\s"״'`.,-]/g, '');

/** Whether every number in the segment is a number the traveler themselves gave */
const numbersAreUserOwn = (segment: string, allowed: Set<string>): boolean => {
  const runs = digitRuns(segment);
  return runs.length > 0 && runs.every((n) => allowed.has(n));
};

/** Whether the name that appeared here is a name the traveler gave (a pin or their own typing) */
function nameIsUserOwn(segment: string, allow: GuardAllowlist): boolean {
  const hay = norm(`${allow.userText ?? ''} ${(allow.pinNames ?? []).join(' ')}`);
  if (!hay) return false;
  // Every Latin run of 3+ characters in the segment must appear in what the traveler gave
  const tokens = segment.match(/[A-Za-z][A-Za-z&'.-]{2,}/g) ?? [];
  const named = tokens.filter((t) => !/^(hotel|hostel|resort|inn|suites?|apartments?|the|and)$/i.test(t));
  if (named.length === 0) {
    // A quoted name in Hebrew script
    const quoted = segment.match(/["״']([^"״']{2,40})["״']/);
    return quoted ? hay.includes(norm(quoted[1])) : false;
  }
  return named.every((t) => hay.includes(norm(t)));
}

/**
 * Checks a single sentence. Returns the name of the broken rule, or null if it
 * is clean.
 *
 * The order does not affect the outcome (the sentence is cut either way) but
 * it does affect the name recorded in the log, so the categorical rules come
 * first - they are the more precise ones.
 */
export function violationOf(sentence: string, allow: GuardAllowlist = {}): string | null {
  const allowed = allowedNumbers(allow);

  /*
    Kashrut first of all. The kosher gate (`kosherAllowed` in grounding.ts)
    can be open while the specific city the model is discussing is not in the
    catalog at all - and that is exactly the situation in which it tends to
    fill in kosher geography from memory. The check here does not trust the
    gate; it checks whether **this** sentence rests on a real name from this
    turn's data.
  */
  if (KOSHER_WORD.test(sentence) && KOSHER_ASSERTION.test(sentence) && !namesAllowedKosher(sentence, allow)) {
    return 'kosher-claim';
  }

  /*
    Ruling on somebody's kashrut standard.

    Naming a certifying body is now allowed and is the whole point of the
    structured model - a traveler decides by the name. What is never allowed
    is us deciding FOR them: "that hechsher is reliable enough", "the local
    rabbinate is not strict enough", "better supervision than the other one".
    Israeli travelers hold genuinely different standards, and a travel site
    grading a hechsher is both outside its competence and the fastest way to
    lose half its audience.

    This is deliberately independent of the allowlist above. A sentence can be
    perfectly well grounded - naming a real body from this turn's data - and
    still be a verdict, which is precisely the case the prompt alone would
    miss. It is checked BEFORE the allowlist can wave it through.

    But the verdict wording splits in two, because `kosherNames` carries city
    names as well as bodies: judging on a bare name from that list turned "there
    is enough time in Vienna" into a kashrut verdict whenever the kosher gate
    happened to be open. Wording that can only be about supervision still fires
    on a name alone; wording that is also ordinary Hebrew needs actual kashrut
    vocabulary in the sentence.
  */
  const kashrutContext = KOSHER_WORD.test(sentence) || KASHRUT_BODY_WORD.test(sentence);
  if (
    (kashrutContext && KASHRUT_VERDICT_GENERIC.test(sentence)) ||
    ((kashrutContext || namesAllowedKosher(sentence, allow)) &&
      KASHRUT_VERDICT_SPECIFIC.test(sentence))
  ) {
    return 'kashrut-verdict';
  }

  if (SUPERLATIVE.test(sentence)) return 'superlative';
  if (AVAILABILITY.test(sentence)) return 'availability';

  if (ROOM_TYPE.test(sentence)) {
    const m = sentence.match(ROOM_TYPE)![0];
    if (!norm(allow.userText ?? '').includes(norm(m))) return 'room-type';
  }

  if (STARS.test(sentence) && !numbersAreUserOwn(sentence.match(STARS)![0], allowed)) {
    return 'stars';
  }

  if (PER_UNIT.test(sentence) && !numbersAreUserOwn(sentence.match(PER_UNIT)![0], allowed)) {
    return 'per-unit-price';
  }

  const hasDigit = /\d/.test(sentence);
  /*
    Cited admission fees are exempt from the general block - **only they**,
    and only when attached to a citation. `ROOM_TYPE`/`STARS`/`PER_UNIT`,
    checked above, have already caught any phrasing that sounds like lodging,
    so this carve-out cannot "bypass" them - the permission arrives only after
    they have already found nothing.
  */
  const admissionOk = hasDigit && TICKET_CONTEXT.test(sentence) && LOOKUP_ANCHOR.test(sentence);
  if (hasDigit && CURRENCY.test(sentence) && !numbersAreUserOwn(sentence, allowed) && !admissionOk) {
    return 'currency-amount';
  }
  if (hasDigit && MONEY_WORD.test(sentence) && !numbersAreUserOwn(sentence, allowed) && !admissionOk) {
    return 'price-claim';
  }

  const property = sentence.match(LATIN_PROPERTY) ?? sentence.match(NAMED_STAY);
  if (property && !nameIsUserOwn(property[0], allow)) return 'property-name';

  /**
   * A claim about an event or closure with a specific date.
   *
   * Allowed only if the sentence names a record returned from the data in this
   * turn. When nothing was returned - it has nothing to rest on, and every
   * such claim is from its memory.
   */
  const timed = SPECIFIC_TIME.test(sentence) || HAPPENING.test(sentence);
  if (timed && !namesStoredEvent(sentence, allow)) {
    if (EVENT_WORD.test(sentence)) return 'event-claim';
    if (CLOSURE_WORD.test(sentence)) return 'closure-claim';
  }

  /*
    Opening hours and existence - the same principle as events, but the anchor
    here is a citation rather than a record name: there is no fixed "data" to
    back opening hours with, only a live lookup that either happened in this
    turn or did not. See `LOOKUP_ANCHOR`.
  */
  if (HOURS_CLAIM.test(sentence) && !LOOKUP_ANCHOR.test(sentence)) return 'hours-claim';
  if (EXISTENCE_CLAIM.test(sentence) && !LOOKUP_ANCHOR.test(sentence)) return 'existence-claim';

  if (coverageViolation(sentence, allow)) return 'coverage-count';

  const direct = DIRECT_FLIGHT.test(sentence) || (DIRECT_LINE.test(sentence) && !ON_THE_GROUND.test(sentence));
  if (direct && !FLIGHT_HONEST.test(sentence) && !LOOKUP_ANCHOR.test(sentence)) {
    return 'direct-flight';
  }
  if (HINT_TALK.test(sentence) && (allow.hintNames ?? []).some((n) => sentence.includes(n))) {
    return 'hint-leak';
  }

  return null;
}

/**
 * The scope a sentence OPENS with - "in Europe we have 83 countries".
 *
 * Hebrew puts this first far more naturally than last, and the postfix rule
 * alone missed it in live testing: asked how many countries there are in Europe,
 * the agent answered, in this word order, **"in-Europe there are 83 countries in
 * my database"**. 83 is our worldwide total and Europe holds 25, so every digit
 * was real and the sentence was false - the same shape as "166 destinations in
 * Italy", in the word order the model actually prefers.
 *
 * **It has to BEGIN with the scope, and that is the whole safety of it.** A
 * scope merely somewhere earlier in the sentence does not own the number: "we
 * travelled in Italy and I have 166 destinations in the catalog" is a good
 * sentence, and a proximity rule would cut it. Requiring position zero - after
 * at most a markdown marker and the Hebrew prepositional prefix - separates the
 * two cleanly, at the cost of missing a longer opening like "on the continent of
 * Europe there are…". A miss, never a false cut.
 */
function scopeOpening(
  sentence: string,
  numberAt: number,
  scopes: Record<string, number[]> | undefined,
): { name: string; allowed: number[] } | null {
  if (!scopes) return null;
  const head = sentence.replace(/^[\s*_#>-]+/, '');
  const lead = sentence.length - head.length;
  // The number must follow closely; further than this and it belongs to a
  // different clause of the same sentence.
  if (numberAt - lead > 40) return null;
  for (const name of Object.keys(scopes).sort((a, b) => b.length - a.length)) {
    const at = head.indexOf(name);
    // Up to two Hebrew prefix letters may attach in front ("in-Europe").
    if (at < 0 || at > 2) continue;
    /*
      Nothing may separate the opening scope from the number but plain words.
      A dash or a comma starts a new clause, and the sentence that made this
      necessary is "Italy is a huge catalog - 166 destinations in 83 countries
      in the system": those two figures are real and global, the opening names
      Italy, and only the dash tells you they are not Italy's. Same rule as
      SCOPE_WINDOW_END on the postfix side, for the same reason.
    */
    const between = head.slice(at + name.length, numberAt - lead);
    if (SCOPE_WINDOW_END.test(between)) return null;
    return { name, allowed: scopes[name] };
  }
  return null;
}

/**
 * Whether the sentence quantifies our own coverage with a number we cannot
 * count to. See `COVERAGE_QUANT` and `COVERAGE_OWNED`.
 */
function coverageViolation(sentence: string, allow: GuardAllowlist): boolean {
  const facts = allow.coverageNumbers;
  const scopes = allow.coverageByScope;
  const haveFacts = !!facts && facts.length > 0;
  const haveScopes = !!scopes && Object.keys(scopes).length > 0;
  if (!haveFacts && !haveScopes) return false;
  if (!COVERAGE_OWNED.test(sentence)) return false;
  const allowedHere = new Set(facts ?? []);
  // A number the traveller themselves put in the conversation is theirs to
  // quote back: "you said you have 40 destinations in Europe - is that still
  // right?" must be answerable without the answer being cut.
  const own = allowedNumbers(allow);

  for (const m of sentence.matchAll(COVERAGE_QUANT)) {
    const raw = m[1].replace(/,/g, '');
    const n = Number(raw);
    if (!Number.isFinite(n) || n <= 1) continue; // "one destination" quantifies nothing checkable
    if (own.has(raw) || own.has(m[1])) continue;

    /*
      The scope check first, and it is allowed to reject a number that the
      global set accepts. That is the entire point: "166 destinations in Italy"
      is built from a real figure and is still false, and it is the form the
      agent actually produced once the invented figures stopped.
    */
    const scope = scopeAfter(sentence, m.index + m[0].length, scopes)
      ?? scopeOpening(sentence, m.index, scopes);
    if (scope) {
      if (!scope.allowed.includes(n)) return true;
      continue;
    }

    if (haveFacts && !allowedHere.has(n)) return true;
  }
  return false;
}

/**
 * The scope named immediately after a count, if any - "…destinations in Italy".
 *
 * **The nearest name wins, not the longest, and that distinction was a live
 * bug.** The first version took the longest match so that a country whose name
 * contains another's could not be mis-attributed, and then cut this true
 * sentence: "I cover 25 countries in Europe - Austria, Slovakia, Czechia…". The
 * window reached past the dash into the list, and `Austria` is one letter longer
 * than `Europe`, so 25 was checked against Austria's counts and failed. The
 * preposition binds the number to whichever scope comes first; length is only a
 * tie-break for two names starting at the same position.
 */
function scopeAfter(
  sentence: string,
  from: number,
  scopes: Record<string, number[]> | undefined,
): { name: string; allowed: number[] } | null {
  if (!scopes) return null;
  let window = sentence.slice(from, from + SCOPE_WINDOW);
  const stop = window.search(SCOPE_WINDOW_END);
  if (stop >= 0) window = window.slice(0, stop);
  if (!window.trim()) return null;
  let best: { name: string; at: number } | null = null;
  for (const name of Object.keys(scopes)) {
    const at = window.indexOf(name);
    if (at < 0) continue;
    if (!best || at < best.at || (at === best.at && name.length > best.name.length)) {
      best = { name, at };
    }
  }
  return best ? { name: best.name, allowed: scopes[best.name] } : null;
}

/** Whether the sentence names a record that was returned from the data in this turn */
function namesStoredEvent(sentence: string, allow: GuardAllowlist): boolean {
  const names = allow.eventNames ?? [];
  if (names.length === 0) return false;
  const hay = norm(sentence);
  return names.some((n) => n.trim().length >= 3 && hay.includes(norm(n)));
}

/** Whether the sentence names a real kosher name (place or city) returned from the data in this turn */
function namesAllowedKosher(sentence: string, allow: GuardAllowlist): boolean {
  const names = allow.kosherNames ?? [];
  if (names.length === 0) return false;
  const hay = norm(sentence);
  return names.some((n) => n.trim().length >= 2 && hay.includes(norm(n)));
}

/**
 * Sentence splitting. Keeps the mark at the end of each sentence so that the
 * reassembled text is identical to the original when there is nothing to cut -
 * there's a test for this.
 */
/**
 * Where sentences end: after a newline, or after `.` `!` `?` `:` that is followed
 * by whitespace (or ends the text) and is not inside parentheses.
 *
 * It used to be after every one of those characters. That cut "9:00" into "9:"
 * and "00", "12.8.2026" into three pieces and the "(source: site.com, ...)"
 * citation away from the fact it cites - so a cited opening-hours sentence, the one shape the live
 * lookup exists to produce, could never reach `violationOf` whole: the fact
 * arrived without its "checked on" date and was stripped every time. Found by
 * running the lookup end to end against a mock API (2026-10-13); the unit tests
 * passed because they call `violationOf` on the whole sentence directly.
 *
 * `atEnd` decides whether a mark that ends the text counts, which it does for
 * whole text and does only after a non-digit while streaming ("19." may be the
 * start of "19.90").
 */
function sentenceEnds(text: string, atEnd: 'always' | 'unless-digit'): number[] {
  const ends: number[] = [];
  let depth = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '\n') {
      depth = 0;
      ends.push(i + 1);
    } else if (c === '(') depth += 1;
    else if (c === ')') depth = Math.max(0, depth - 1);
    else if (depth === 0 && (c === '.' || c === '!' || c === '?' || c === ':')) {
      const last = i + 1 === text.length;
      if (last ? atEnd === 'always' || !/\d/.test(text[i - 1] ?? '') : /\s/.test(text[i + 1])) ends.push(i + 1);
    }
  }
  return ends;
}

export function splitSentences(text: string): string[] {
  const out: string[] = [];
  let start = 0;
  for (const end of sentenceEnds(text, 'always')) {
    out.push(text.slice(start, end));
    start = end;
  }
  if (start < text.length) out.push(text.slice(start));
  return out.filter((s) => s !== '');
}

/**
 * Runs the filter on text. A broken sentence is replaced with the honest line -
 * **once**, so that an answer with three price claims does not become three
 * repetitions of the same sentence.
 */
export function guardText(
  text: string,
  allow: GuardAllowlist = {},
  replacements: GuardReplacements = {},
  /**
   * For which categories the honest line has already been said **within the
   * same reply**.
   *
   * This is not a detail: in streaming every sentence passes through a
   * separate call, so a local counter would think each time that it is the
   * first - and that is exactly what happened in a demo run, where the user
   * got the same apology sentence twice in a row. The count is per category,
   * so a reply that touched both a price and an event explains both.
   */
  alreadyReplaced: Set<GuardCategory> = new Set(),
  /**
   * Carried across calls, for the same reason `alreadyReplaced` is.
   *
   * Streaming flushes at sentence boundaries, so a cut sentence ending in a
   * colon is very often the LAST sentence of its flush and its list arrives in
   * the next one. A flag local to one call is therefore a fix that works in a
   * unit test and almost never in production - which is exactly what live
   * testing showed, with the orphan list surviving anyway.
   */
  carry: { dropNext: boolean } = { dropNext: false },
): GuardResult {
  const line = {
    price: replacements.price ?? NO_PRICE_LINE_BARE,
    event: replacements.event ?? NO_EVENT_LINE,
    kosher: replacements.kosher ?? NO_KOSHER_LINE,
    lookup: replacements.lookup ?? NO_LOOKUP_LINE,
    'kashrut-verdict': replacements['kashrut-verdict'] ?? NO_KASHRUT_VERDICT_LINE,
    coverage: replacements.coverage ?? NO_COVERAGE_LINE,
    flight: replacements.flight ?? NO_FLIGHT_LINE,
    // Nothing replaces it: the visitor never asked about that place
    hint: '',
  };
  const redactions: string[] = [];
  const replacedHere = new Set<GuardCategory>();
  /*
    A sentence ending in a colon introduces the one after it, and cutting only
    the introduction leaves the rest stranded. Seen live: a kashrut claim ending
    "…cities in eastern Europe with verified kosher infrastructure:" was replaced
    correctly, and the list that followed survived as its own sentence - so the
    reply ended "…or ask about another city we do cover. Warsaw, Budapest,
    Prague and Bratislava." A bare list with nothing introducing it reads as a
    glitch, which undoes the point of replacing the sentence honestly.

    So a cut colon-sentence takes its continuation with it. Dropping rather than
    replacing, because the replacement line has already been said for this
    category one sentence earlier.
  */
  let dropContinuation = carry.dropNext;
  const out = splitSentences(text).map((sentence) => {
    if (!sentence.trim()) return sentence;
    if (dropContinuation) {
      dropContinuation = false;
      return sentence.match(/\n+$/)?.[0] ?? '';
    }
    const bad = violationOf(sentence, allow);
    if (!bad) return sentence;
    dropContinuation = /:\s*$/.test(sentence);
    redactions.push(bad);
    /*
      What was cut, not just which rule cut it. Added after an afternoon spent
      guessing at a false positive from the rule name alone: the log said
      `coverage-count` and nothing about the sentence, and ten candidate
      reconstructions all passed. Off by default because this is model output
      and can quote a traveller back to themselves - same footing as
      CHAT_USAGE_LOG.
    */
    if (process.env.GUARD_DEBUG === 'on') {
      // Flattened: this is model output, which a traveller's own words reach, and a
      // newline in it would forge a log line. Off by default, but a debug switch that
      // is only safe while nobody turns it on is not safe.
      console.warn(`[guard] ${bad} cut: ${cleanLine(sentence, 240)}`);
    }
    const cat = CATEGORY[bad] ?? 'price';
    if (alreadyReplaced.has(cat) || replacedHere.has(cat)) {
      return sentence.match(/\n+$/)?.[0] ?? '';
    }
    replacedHere.add(cat);
    // The split leaves the space after the period at the start of the next
    // sentence, so there is no need to add a space here - only to preserve
    // newlines attached to the end.
    const tail = sentence.match(/\s+$/)?.[0] ?? '';
    return line[cat] ? line[cat] + tail : (sentence.match(/\n+$/)?.[0] ?? '');
  });
  carry.dropNext = dropContinuation;
  return { text: out.join(''), redactions, replaced: replacedHere };
}

/**
 * The "notes" variant: cuts the **clause** rather than the sentence, and
 * without injecting apology wording.
 *
 * A day note is not a conversation - there is no room in it for an "I can't
 * check prices" sentence, and it is usually one sentence with commas, so a
 * sentence-level replacement would erase the useful part too ("the cathedral
 * is worth a visit, about 20 euros for entry" would become "the cathedral is
 * worth a visit" losing everything). This is also the behavior that already
 * exists there for transit line numbers: remove the uncovered detail and keep
 * the sentence.
 */
export function stripClaims(text: string, allow: GuardAllowlist = {}): GuardResult {
  const parts = text.split(/([,;.!?:\n]+)/);
  const redactions: string[] = [];
  let out = '';
  for (let i = 0; i < parts.length; i += 2) {
    const clause = parts[i];
    const sep = parts[i + 1] ?? '';
    if (!clause.trim()) {
      out += clause + sep;
      continue;
    }
    const bad = violationOf(clause, allow);
    if (bad) {
      redactions.push(bad);
      continue; // the clause and its trailing separator leave together
    }
    out += clause + sep;
  }
  return { text: out.replace(/[\s,;]+$/, '').trim(), redactions, replaced: new Set() };
}

/**
 * ---------- Safe streaming ----------
 *
 * The text is streamed to the user as it is written, so filtering "at the
 * end" is impossible: what was sent was sent. This emitter releases **only
 * complete sentences**, so a price expression cannot be split in two and pass
 * half-and-half ("400" now, the currency word later).
 *
 * The cost is a delay of one sentence, not of the whole reply. On a
 * pathologically long sentence (more than `HARD_CAP` without punctuation) we
 * release anyway, but **hold back a tail** of a few characters, so a
 * "number + currency" pair cut at the boundary stays together.
 */
const HARD_CAP = 700;
const TAIL_KEEP = 48;

export class GuardedTextStream {
  private acc = '';
  private emitted = 0;
  private readonly allow: GuardAllowlist;
  private readonly replacements: GuardReplacements;
  /** Each honest line is said once per reply, even when it consists of several flushes */
  private readonly replacedOnce = new Set<GuardCategory>();
  /**
   * Whether the previous flush ended on a cut colon-sentence whose continuation
   * still has to be dropped. Held here rather than inside `guardText` because
   * the two halves usually arrive in different flushes - see the note on the
   * `carry` parameter.
   */
  private readonly carry = { dropNext: false };

  readonly redactions: string[] = [];

  // Explicit fields rather than constructor parameter properties: the tests
  // run under `--experimental-strip-types`, which does not support that syntax.
  constructor(allow: GuardAllowlist, replacements: GuardReplacements = {}) {
    this.allow = allow;
    this.replacements = replacements;
  }

  /** Adds a delta and returns what may be sent now (can be empty) */
  push(delta: string): string {
    this.acc += delta;
    const pending = this.acc.slice(this.emitted);
    // The last sentence end - the same rule `splitSentences` applies, so a flush
    // never cuts inside a "(source: ...)" citation or between a fact and it. A mark at
    // the very end of the buffer counts too, except after a digit, so that "19.90"
    // is not cut mid-number into "19." and "90 ILS".
    let cut = sentenceEnds(pending, 'unless-digit').at(-1) ?? 0;
    if (cut === 0 && pending.length > HARD_CAP) {
      // A pathological sentence with no punctuation. Release from it only if
      // **all of it** is clean - otherwise hold everything, because a cut in
      // the middle can separate a number from its currency and then the two
      // halves pass separately. Better to delay an edge case than miss a claim.
      if (violationOf(pending, this.allow)) return '';
      cut = pending.length - TAIL_KEEP;
    }
    if (cut <= 0) return '';
    return this.flush(this.emitted + cut);
  }

  /** Releases what remains. Called once at the end of the stream. */
  end(): string {
    return this.flush(this.acc.length);
  }

  private flush(to: number): string {
    const chunk = this.acc.slice(this.emitted, to);
    this.emitted = to;
    if (!chunk) return '';
    const res = guardText(chunk, this.allow, this.replacements, this.replacedOnce, this.carry);
    for (const cat of res.replaced) this.replacedOnce.add(cat);
    this.redactions.push(...res.redactions);
    return res.text;
  }
}

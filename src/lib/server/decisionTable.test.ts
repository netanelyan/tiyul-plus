import { test } from 'node:test';
import assert from 'node:assert/strict';
import { settleAnswer } from './draftAnswer';
import { asksOnly, conversationPlaces, draftDecision, unmistakable, wantsDraft } from './firstDraft';
import { isPlainAnswer, requestedDays } from './plainText';
import { statesTripLength } from './tripBrief';
import { countries as allCountries } from '@/data/countries';
import { destinations } from '@/data/destinations';
import type { Trip } from '@/lib/trip/types';

/**
 * ---------- What the server decides by itself, sentence by sentence ----------
 *
 * The expected column was written from the sentence, before running the code. "Model" is
 * always an acceptable outcome for a visitor: the model reads the sentence. A place that
 * is ordered and is not the one they want is the failure this table is here to catch.
 */

/* ---------- First messages: the places the server orders, or null for the model ---------- */
const FIRST: [string, string | null][] = [
  // Clear
  ['רומא', 'rome'],
  ['טיול לרומא', 'rome'],
  ['3 ימים ברומא', 'rome'],
  ['טיול של 3 ימים לרומא', 'rome'],
  ['רומא 4 ימים', 'rome'],
  ['פריז, 5 ימים, זוג', 'paris'],
  ['תבנה לי טיול לוינה', 'vienna'],
  ['תבני לי מסלול של שבוע בלונדון', 'london'],
  ['היי, אפשר טיול לברצלונה?', 'barcelona'],
  ['שלום, אשמח לטיול של 5 ימים לפראג', 'prague'],
  ['בא לי לטוס ליפן', 'japan'],
  ['בא לנו סופש בבודפשט', 'budapest'],
  ['שבוע בוינה ובודפשט', 'vienna+budapest'],
  ['סופ"ש באילת עם החברים', 'eilat'],
  ['טיול לאיטליה, אנחנו זוג', 'italy'],
  ['רוצים לטוס ליוון בקיץ', 'greece'],
  ['אנחנו משפחה עם 3 ילדים, 5 ימים בלונדון', 'london'],
  ['חמישה ימים בליסבון', 'lisbon'],
  ['עשרה ימים ביפן', 'japan'],
  ['שבועיים בתאילנד, ירח דבש', 'thailand'],
  ['לונדון 12-18/8', 'london'],
  ['אמסטרדם באפריל, זוג, קצב רגוע', 'amsterdam'],
  ['3 ימים ברומא, אוהבים אוכל והיסטוריה', 'rome'],
  ['טיול לתל אביב', 'tel-aviv'],
  ['יומיים בירושלים', 'jerusalem'],
  ['ברלין עם חברים', 'berlin'],
  ['טיול משפחתי לאתונה', 'athens'],
  ['מחפשים חופשה בקפריסין', 'cyprus'],
  ['חופשה רומנטית בפריז, 4 ימים', 'paris'],
  ['trip to Rome', 'rome'],
  ['5 days in Paris', 'paris'],
  ['אשתי בת 35, 4 ימים ברומא', 'rome'],
  ['יש לנו 5 ימים ברומא', 'rome'],
  ['30 ימים ברומא', 'rome'],
  ['ניו יורק שבוע', 'new-york'],
  ['טיול לברצלונה עם ילדים בני 5 ו-8', 'barcelona'],
  ['אני רוצה לטוס לדובאי', 'dubai'],
  ['לילה אחד באילת', 'eilat'],

  // Ordinary words that are part of a place's name
  ['בא לנו טיול באביב עם הילדים', null],
  ['טיול רגוע אל הצפון', null],
  ['טיול בצפון עם הילדים', null],
  ['חופשה באביב', null],
  ['טיול בדרום', null],
  ['סופש בצפון', null],
  ['טיול בחוף הים', null],
  ['טיול על האי', null],
  ['נופש ליד הים, שבוע', null],
  ['טיול בהרים', null],
  ['רוצים ים ושמש', null],
  ['טיול לעיר גדולה', null],
  ['טיול בעיר העתיקה', null],

  // Negation
  ['טיול לאירופה, לא פריז', null],
  ['לא רומא', null],
  ['לא רומא אלא פריז', null],
  ['הכל חוץ מפריז', null],
  ['טיול לאיטליה בלי רומא', null],
  ['לא בא לי לונדון, משהו אחר', null],
  ['רק לא דובאי', null],
  ['כל דבר חוץ מיוון', null],
  ['ברצלונה זה לא בשבילנו, מה עוד יש?', null],
  ['אין לי כוח לפריז, 4 ימים במקום אחר', null],
  ['במקום ברלין משהו חם יותר', null],
  ['טיול לספרד, פחות ברצלונה', null],
  ['אל תציע לי פראג', null],
  ['נמאס לי מיוון', null],

  // Origin
  ['אנחנו מתל אביב, רוצים 4 ימים בחו"ל', null],
  ['טסים מתל אביב, שבוע', null],
  ['אני גר בירושלים ורוצה חופשה', null],
  ['אנחנו גרים באילת, לאן כדאי לטוס?', null],
  ['יוצאים מלונדון, 5 ימים', null],
  ['טיסה מרומא, 4 ימים', null],
  ['משפחה מחיפה, 3 ימים בחו"ל', null],
  ['נוחתים בברלין וממשיכים משם', null],
  ['קונקשן בוינה, רוצים טיול של שבוע', null],
  ['קרוב לתל אביב, יומיים', null],
  ['שעה מפריז, 3 ימים', null],

  // Past trips
  ['היינו כבר ברומא, רוצים משהו חדש', null],
  ['חזרנו מפריז, מה הלאה?', null],
  ['בשנה שעברה היינו ביוון, עכשיו רוצים משהו אחר', null],
  ['טסנו ללונדון פעמיים, רוצים יעד חדש', null],
  ['הייתי בפראג והיה מדהים, משהו דומה', null],
  ['אהבנו את ברצלונה, עוד מקום כזה', null],
  ['אחרי רומא, לאן?', null],
  ['ביקרנו באמסטרדם, 5 ימים במקום חדש', null],

  // Comparison and choice
  ['פריז או לונדון?', null],
  ['רומא או ברצלונה, 4 ימים', null],
  ['מתלבטים בין פראג לבודפשט', null],
  ['משהו כמו רומא אבל זול', null],
  ['עיר שדומה לפריז', null],
  ['מה עדיף, אתונה או רודוס?', null],
  ['יותר זול מלונדון', null],
  ['איפה יותר חם, דובאי או קפריסין?', null],
  ['אולי יוון', null],
  ['חשבנו על ליסבון, מה דעתך?', null],
  ['נגיד פריז', null],

  // People, objects and other meanings
  ['אני ירדן ורוצה טיול', null],
  ['סופיה, בא לי טיול', null],
  ['היי אני סופיה, 4 ימים', null],
  ['שמי ירדן, מחפשת חופשה', null],
  ['טיול עם אחותי פלורנס', null],
  ['החברה שלי מפריז, רוצים 3 ימים', null],
  ['יש לי חבר בברלין, מה עושים?', null],
  ['טיול לזוג שאוהב פריז', null],
  ['ראיתי סרט על רומא, רוצה להזמין טיול', null],
  ['יש לי כרטיס להופעה בלונדון', null],
  ['יום הולדת לאמא, היא אוהבת איטליה', null],

  // Places we may not have beside ones we do
  ['3 ימים ברומא ובאטלנטיס', null],
  ['טיול לרומא וקפלסיון', null],
  ['טיול לצפון איטליה', null],
  ['דרום צרפת, שבוע', null],
  ['כפר ליד פראג, 3 ימים', null],
  ['מזרח ברלין, יומיים', null],

  // No place at all
  ['טיול', null],
  ['בא לנו לטוס בפסח עם כל המשפחה', null],
  ['שבוע באירופה, טבע ושופינג', null],
  ['שבוע באירופה באביב', null],
  ['מלון קרוב לים עם בריכה', null],
  ['ירח דבש, משהו רומנטי', null],
  ['סופש זול לזוג', null],
  ['לאן כדאי לטוס בדצמבר?', null],
  ['5 ימים עם ילדים', null],
  ['טיול בר מצווה', null],
  ['יש לי 2000 שקל וחמישה ימים', null],
  ['משהו חם בחורף', null],
  ['תפתיע אותי', null],
  ['חופשת סקי', null],
  ['טיול לאמא שלי', null],
  ['טיול אחרי צבא', null],
  ['4 ימים באטלנטיס', null],

  // A clear place beside a request that has to be read
  ['לונדון עם 3 ילדים, בלי מוזיאונים', null],
  ['טיול לרומא אבל לא יקר', null],
  ['4 ימים ברומא, אשתי בהיריון', null],
  ['רומא, כבר ראינו את הקולוסיאום', null],
  ['פריז עם כלב', null],
  ['שבוע ביפן, אלרגיה לדגים', null],
  ['טיול לרומא עם סבתא בכיסא גלגלים', null],
  ['מה כדאי לראות באיטליה עם 5 ימים?', null],
  ['כמה עולה טיסה לרומא?', null],
  ['4 ימים בברצלונא', null],
  ['5-7 ימים ברומא', 'rome'],
  ['רומא 4 ימים 3 לילות', 'rome'],
  ['3 לילות 4 ימים בפריז', 'paris'],
  ['יומיים שלושה בפראג', 'prague'],
  ['שבוע עשרה ימים ביפן', 'japan'],

  // Where they are, and what they like
  ['אנחנו בלונדון', null],
  ['אנחנו בלונדון 4 ימים', null],
  ['אנחנו בלונדון, רוצים טיול', null],
  ['אני ברומא עם חברים', null],
  ['אשתי בברלין', null],
  ['הילדים בלונדון', null],
  ['ההורים שלי ביוון', null],
  ['חברה שלי בפריז, 3 ימים', null],
  ['אוהבת את יוון', null],
  ['אוהבים את רומא', null],
  ['אני אוהב איטליה', null],
  ['אוהבת יוון', null],
  ['יוון יפה', null],
  ['אוכל של יוון', null],
  ['אנחנו זוג, 4 ימים בברלין', 'berlin'],
  ['אני רוצה טיול ביוון', 'greece'],
  ['4 ימים עם הילדים בלונדון', 'london'],
];

/** Later messages, with nothing built yet */
const TALK: [string[], string | null][] = [
  [['רומא', '4 ימים'], 'rome'],
  [['טיול לפריז', 'כן, תבנה'], 'paris'],
  [['טיול לפריז', 'לא, עזוב'], null],
  [['טיול לפריז', 'בעצם משהו אחר'], null],
  [['טיול לפריז', 'לונדון'], 'london'],
  [['היינו כבר ברומא', '4 ימים'], null],
  [['לא פריז', 'זוג, 5 ימים'], null],
];

/* ---------- Answers under a 4-day draft: the days it must have, and whether the server is enough ---------- */
const ANSWERS: [string, number | null, 'server' | 'model'][] = [
  ['5', 5, 'server'],
  ['5 ימים', 5, 'server'],
  ['חמישה ימים', 5, 'server'],
  ['עשרה ימים', 10, 'server'],
  ['שלושה ימים', 3, 'server'],
  ['12-18/8', 7, 'server'],
  ['12/8-18/8', 7, 'server'],
  ['28/8 - 3/9', 7, 'server'],
  ['מ-5 עד 9 באוגוסט', 5, 'server'],
  ['סופש', 2, 'server'],
  ['סופ"ש', 2, 'server'],
  ['סוף שבוע', 2, 'server'],
  ['יומיים', 2, 'server'],
  ['עוד יומיים', 6, 'server'],
  ['תוסיפו עוד יומיים', 6, 'server'],
  ['יום פחות', 3, 'server'],
  ['עוד יום', 5, 'server'],
  ['30 ימים', 30, 'server'],
  ['3 שבועות', 21, 'server'],
  ['שבוע', 7, 'server'],
  ['שבועיים', 14, 'server'],
  ['שבוע ויומיים', 9, 'server'],
  ['10 לילות', 11, 'server'],
  ['5 days', 5, 'server'],
  ['5 ימים, זוג', 5, 'server'],
  ['משפחה, 6 ימים', 6, 'server'],
  ['4 ימים, מ-12 ביוני', 4, 'model'],
  ['5-7 ימים', 7, 'server'],
  ['בין 5 ל-7 ימים', 7, 'server'],
  ['3-4 ימים', 4, 'server'],
  ['שלושה ארבעה ימים', 4, 'server'],
  ['יומיים שלושה', 3, 'server'],
  ['שבוע עשרה ימים', 10, 'server'],
  ['5 או 6 ימים', 6, 'server'],
  ['שבועיים שלושה', 21, 'server'],
  ['7-5 ימים', null, 'model'],
  ['4 ימים 3 לילות', 4, 'server'],
  ['3 לילות 4 ימים', 4, 'server'],
  ['4 ימים (3 לילות)', 4, 'server'],
  ['ארבעה ימים ושלושה לילות', 4, 'server'],
  ['שלושה לילות, ארבעה ימים', 4, 'server'],
  ['3 לילות', 4, 'server'],
  ['שלושה לילות', 4, 'server'],
  ['לילה אחד', 2, 'server'],
  ['יומיים ולילה', 2, 'server'],
  ['3-4 לילות', 5, 'server'],
  ['3-4 ימים, 2-3 לילות', 4, 'server'],
  ['סופש של 3 ימים', 3, 'server'],
  ['עוד יומיים שלושה', 7, 'server'],
  ['שבוע ו-3 לילות', null, 'model'],
  ['שבועיים אולי', 14, 'model'],
  ['שבועיים וחצי', null, 'model'],
  ['לא 5 ימים, 3 ימים', null, 'model'],
  ['משפחה עם ילדים', null, 'server'],
  ['כמה חברים', null, 'server'],
  ['נוסעים לבד', null, 'server'],
  ['אוכל טוב', null, 'server'],
  ['היסטוריה ואמנות', null, 'server'],
  ['טבע ונופים', null, 'server'],
  ['יותר רגוע', null, 'server'],
  ['יותר עמוס', null, 'server'],
  ['קצב רגוע יותר', null, 'server'],
  ['זוג בלי ילדים', null, 'model'],
  ['אנחנו זוג, הילדים נשארים בבית', null, 'model'],
  ['לא אוהבים היסטוריה', null, 'model'],
  ['לא רוצים ברים', null, 'model'],
  ['פחות אוכל', null, 'model'],
  ['בלי מוזיאונים', null, 'server'],
  ['לא משפחה', null, 'model'],
  ['אוכל טוב, ותורידו את הוותיקן', null, 'model'],
  ['משפחה, ותחליפו את הקולוסיאום בוילה בורגזה', null, 'model'],
  ['אשתי בהיריון', null, 'model'],
];

/* ---------- Verbs of change: "to" is the new length, "by" is the difference, and unclear is the model's ---------- */
const CHANGES: [string, number, number | null, 'server' | 'model'][] = [
  // Shorten
  ['לקצר ל-3 ימים', 4, 3, 'server'],
  ['תקצרו את הטיול ל-3 ימים', 4, 3, 'server'],
  ['לקצר ל-4 ימים', 6, 4, 'server'],
  ['לקצר ל 3 ימים', 4, 3, 'server'],
  ['לקצר לשלושה ימים', 4, 3, 'server'],
  ['לקצר ליומיים', 4, 2, 'server'],
  ['לקצר לשבוע', 10, 7, 'server'],
  ['לקצר רק ל-3 ימים', 4, 3, 'server'],
  ['לקצר עוד ל-3 ימים', 4, 3, 'server'],
  ['לקצר ל-3 לילות', 6, 4, 'server'],
  ['לקצר לשלושה לילות', 6, 4, 'server'],
  ['לקצר ב-2 ימים', 6, 4, 'server'],
  ['לקצר ביומיים', 6, 4, 'server'],
  ['לקצר בשלושה ימים', 6, 3, 'server'],
  ['לקצר ביום', 4, 3, 'server'],
  ['לקצר ביום אחד', 4, 3, 'server'],
  ['לקצר ב-2 לילות', 6, 4, 'server'],
  ['לקצר עוד יומיים', 6, 4, 'server'],
  ['לקצר 3 ימים', 6, null, 'model'],
  ['לקצר יומיים', 6, null, 'model'],
  ['לקצר עד 3 ימים', 6, null, 'model'],
  ['לקצר רק 3 ימים', 6, null, 'model'],
  ['לקצר ל-6 ימים', 4, null, 'model'],
  ['לקצר ב-6 ימים', 4, null, 'model'],
  ['אל תקצרו ל-3 ימים', 4, null, 'model'],
  ['לקצר מ-6 ימים ל-4 ימים', 6, null, 'model'],
  ['לקצר ביום 2', 4, null, 'model'],
  ['לקצר ל-3', 4, null, 'model'],
  // Lengthen
  ['להאריך ל-6 ימים', 4, 6, 'server'],
  ['תאריכו את הטיול לשבוע', 4, 7, 'server'],
  ['להאריך ל-6 לילות', 4, 7, 'server'],
  ['להאריך ב-2 ימים', 4, 6, 'server'],
  ['להאריך ביומיים', 4, 6, 'server'],
  ['להאריך עוד יומיים', 4, 6, 'server'],
  ['תאריך את הטיול ב-2 ימים', 4, 6, 'server'],
  ['להאריך 6 ימים', 4, null, 'model'],
  ['להאריך עד 6 ימים', 4, null, 'model'],
  ['להאריך ל-3 ימים', 4, null, 'model'],
  // Add
  ['להוסיף 2 ימים', 4, 6, 'server'],
  ['להוסיף שני ימים', 4, 6, 'server'],
  ['להוסיף עוד 2 ימים', 4, 6, 'server'],
  ['תוסיפו רק יום אחד', 4, 5, 'server'],
  ['להוסיף יום', 4, 5, 'server'],
  ['להוסיף לילה', 4, 5, 'server'],
  ['להוסיף 2 לילות', 4, 6, 'server'],
  ['להוסיף ל-6 ימים', 4, null, 'model'],
  ['להוסיף עד 2 ימים', 4, null, 'model'],
  ['לא להוסיף 2 ימים', 4, null, 'model'],
  // Take off
  ['להוריד יום', 4, 3, 'server'],
  ['להוריד יומיים', 4, 2, 'server'],
  ['תורידו 2 ימים', 6, 4, 'server'],
  ['להוריד לילה אחד', 4, 3, 'server'],
  ['להוריד עוד יום', 4, 3, 'server'],
  ['להוריד ל-3 ימים', 4, 3, 'server'],
  ['להוריד ב-2 ימים', 6, 4, 'server'],
  ['להוריד עד 3 ימים', 6, null, 'model'],
  ['להוריד 4 ימים', 4, null, 'model'],
  ['להוריד יום שני', 4, null, 'model'],
  // Go down, go up
  ['לרדת ל-3 ימים', 4, 3, 'server'],
  ['לרדת ב-2 ימים', 6, 4, 'server'],
  ['לרדת 3 ימים', 6, null, 'model'],
  ['לעלות ל-6 ימים', 4, 6, 'server'],
  ['לעלות לחמישה ימים', 4, 5, 'server'],
  ['לעלות ביום אחד', 4, 5, 'server'],
  ['לעלות 2 ימים', 4, null, 'model'],
  // Make it, change it
  ['להפוך ל-5 ימים', 4, 5, 'server'],
  ['תהפכו את זה לשבוע', 4, 7, 'server'],
  ['להפוך ל-3 לילות', 6, 4, 'server'],
  ['לשנות ל-5 ימים', 4, 5, 'server'],
  ['תשנו לחמישה ימים', 4, 5, 'server'],
  ['לשנות 5 ימים', 4, null, 'model'],
  ['לשנות ב-2 ימים', 4, null, 'model'],
  // No verb
  ['ל-5 ימים', 4, 5, 'server'],
  ['רק 3 ימים', 4, 3, 'model'],
  ['3 ימים פחות', 4, 1, 'server'],
  ['2 ימים יותר', 4, 6, 'server'],
  ['עוד 2 ימים', 4, 6, 'server'],
  ['עוד לילה', 4, 5, 'server'],
  ['פחות 2 ימים', 4, null, 'model'],
  ['5 ימים, פחות עמוס', 4, 5, 'server'],
  ['5 ימים פחות עמוסים', 4, 5, 'model'],
  ['טסים בעוד 3 ימים', 4, null, 'model'],
  ['טסים עוד 3 ימים', 4, null, 'model'],
  ['6 ימים, ותורידו את הוותיקן', 4, 6, 'model'],
  // A trip that is over
  ['היינו שבוע ביוון, עכשיו בא לנו פראג', 4, null, 'model'],
  ['חזרנו משבועיים בתאילנד, רוצים 5 ימים בפראג', 4, 5, 'model'],
  ['היינו שבוע ביוון ורוצים 3 ימים בפראג', 4, 3, 'model'],
  ['בקיץ טסנו ל-10 ימים, הפעם 4 ימים', 6, 4, 'model'],
  ['היינו רוצים 5 ימים ברומא', 4, 5, 'model'],
];

const user = (content: string) => ({ role: 'user' as const, content });

function decide(texts: string[]): string | null {
  const messages = texts.map(user);
  const last = texts[texts.length - 1];
  if (!wantsDraft(messages) || asksOnly(last) || draftDecision(messages) !== 'order') return null;
  const { cities, countries } = conversationPlaces(messages);
  return [...cities, ...countries].join('+');
}

test('first messages: the server orders only the place they want, and the model reads the rest', () => {
  const rows = [...FIRST.map(([t, want]) => [[t], want] as [string[], string | null]), ...TALK];
  assert.ok(rows.length + ANSWERS.length >= 150, String(rows.length + ANSWERS.length));
  const wrong = rows.flatMap(([texts, want]) => {
    const got = decide(texts);
    if (got === want) return [];
    return [`${got === null ? 'left to the model' : 'WRONG ORDER'}: "${texts.join(' / ')}" wanted ${want ?? 'model'}, got ${got ?? 'model'}`];
  });
  assert.deepEqual(wrong, []);
});

test('answers: the length is read right, and an answer the server cannot carry out goes to the model', () => {
  const wrong = ANSWERS.flatMap(([text, days, who]) => {
    const got = requestedDays(text, 4);
    const by = isPlainAnswer(text, statesTripLength(text)) ? 'server' : 'model';
    return got === days && by === who ? [] : [`"${text}" wanted ${days}/${who}, got ${got}/${by}`];
  });
  assert.deepEqual(wrong, []);
});

test('verbs of change: to, by, up to, only, more, less, in days and nights', () => {
  const wrong = CHANGES.flatMap(([text, now, days, who]) => {
    const got = requestedDays(text, now);
    const by = isPlainAnswer(text, statesTripLength(text), now) ? 'server' : 'model';
    return got === days && by === who ? [] : [`"${text}" on ${now} days: wanted ${days}/${who}, got ${got}/${by}`];
  });
  assert.deepEqual(wrong, []);
  const rome = destinations.find((d) => d.slug === 'rome')!;
  for (const [text, now, days, who] of CHANGES) {
    if (who !== 'server' || days === null) continue;
    const trip: Trip = {
      id: 'x', name: 'רומא', citySlugs: ['rome'], createdAt: 1,
      days: Array.from({ length: now }, (_, i) => ({ id: `d${i}`, citySlug: 'rome', placeIds: rome.places.slice(i * 2, i * 2 + 2).map((p) => p.id) })),
    };
    assert.equal(settleAnswer(trip, null, [user('רומא'), user(text)]).days.length, days, text);
  }
});

test('answers: the trip has the length that was asked for, up to 21 days, and its dates follow', () => {
  const rome = destinations.find((d) => d.slug === 'rome')!;
  const trip: Trip = {
    id: 'x',
    name: 'רומא',
    citySlugs: ['rome'],
    createdAt: 1,
    startDate: '2027-08-12',
    endDate: '2027-08-15',
    days: [0, 1, 2, 3].map((i) => ({ id: `d${i}`, citySlug: 'rome', placeIds: rome.places.slice(i * 3, i * 3 + 3).map((p) => p.id) })),
  };
  for (const [text, days, who] of ANSWERS) {
    if (who !== 'server' || days === null) continue;
    const after = settleAnswer(trip, null, [user('רומא'), { role: 'assistant', content: 'כמה ימים?' }, user(text)]);
    assert.equal(after.id, 'x');
    assert.ok(after.days.every((d) => d.placeIds.length > 0), text);
    const most = Math.min(days, 21);
    if (days <= 11) assert.equal(after.days.length, most, text);
    else assert.ok(after.days.length > 7 && after.days.length <= most, `${text}: ${after.days.length}`);
    const span = (Date.parse(after.endDate!) - Date.parse(after.startDate!)) / 86_400_000 + 1;
    assert.equal(span, after.days.length, text);
  }
  // Not a family, and not an interest: nothing is stored from words the server does not know
  for (const text of ['זוג בלי ילדים', 'לא אוהבים היסטוריה', 'לא משפחה']) {
    assert.equal(settleAnswer(trip, null, [user('רומא'), user(text)]).preferences?.party, undefined);
    assert.equal(settleAnswer(trip, null, [user('רומא'), user(text)]).preferences?.interests, undefined);
  }
});

test('every name in the catalog: ordered in "a trip to X", and never when X is where they live, were, or do not want', () => {
  const doubtful = [
    'אנחנו מX, רוצים טיול', 'היינו כבר בX', 'לא X', 'הכל חוץ מX', 'X או משהו אחר', 'טסים מX, שבוע',
    'אני X ורוצה טיול', 'חזרנו מX', 'גרים בX, רוצים טיול', 'משהו כמו X', 'טיול בלי X', 'X, בא לי טיול',
  ];
  const wrong: string[] = [];
  for (const { name } of [...destinations, ...allCountries]) {
    for (const s of doubtful) if (unmistakable(s.replace('X', name))) wrong.push(s.replace('X', name));
    if (!unmistakable(`טיול ל${name}`)) wrong.push(`left to the model: טיול ל${name}`);
  }
  assert.deepEqual(wrong, []);
});

/**
 * The first message, through the real `/api/chat` route with a scripted model.
 *
 * What is checked is what the server owns: which facts the model is handed, what
 * goes under the draft, that a trip to a place nobody named does not run, that a
 * warning goes out before the trip, that the answer changes the same trip, and that a
 * plain request takes one call on an unchanged cached prefix. Whether the real model builds when told to is a question for
 * `scripts/eval-first-message.mjs`, which costs money and is run by hand.
 */
import { afterEach, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { POST as generate } from '@/app/api/generate-trip/route';
import { BUILD_ANYWAY, CONFIRM_LEVEL_4, OTHER_PLACE, SEVERE_SLUGS, setConfirmLevel4ForTest, severeAmong } from '@/lib/severeWarnings';
import { answerSummary, buttonWorks, settleAnswer } from './draftAnswer';
import { dayChoice, withOptionNote } from '@/lib/trip/dayOptions';
import { isPlainAnswer, requestedDays, statedDates } from './plainText';
import { formatHebrewRange, rangeDays } from '@/lib/trip/dates';
import { importWarnings, severeCountriesOf } from './severeMap';
import outlines from '@/data/severeOutlines.json' with { type: 'json' };
import { POST } from '@/app/api/chat/route';
import { countries } from '@/data/countries';
import { GET as getCities } from '@/app/api/cities/route';
import { destinations } from '@/data/destinations';
import { isAbout } from '@/lib/explore/resolver';
import { CHIP_POOL } from '@/lib/promptChips';
import type { Trip } from '@/lib/trip/types';
import { resetLimitsForTest } from './limits';
import official from '@/data/travelWarnings.json' with { type: 'json' };
import { GuardedTextStream, violationOf } from '@/lib/priceGuard';
import { mentionsSmallChildren, statedPace } from './tripBrief';
import { resolveMessage } from './placeResolve';
import { alertIfWarningsAge, resetWarningsAlertForTest } from './warningsAlert';
import { mergeTrips } from '@/lib/trip/sync';
import { executeAgentTool } from '@/lib/trip/agent';
import { openTemplate } from '@/lib/trip/generate';
import { closedOn, closedOnDay } from '@/lib/trip/closedDays';
import { addDays } from '@/lib/trip/dates';
import { buildInvitePreview } from './invitePreview';
import { MAX_WARNING_AGE_DAYS, OUTDATED, exploreRefusal, isLevel4, isoOfFlag, travelNotice, warningsAreStale } from './travelNotice';
import {
  DRAFT_QUESTIONS,
  tidyDraft,
  wantsRelaxed,
  answersDraft,
  asksForTrip,
  asksOnly,
  conversationPlaces,
  defaultTripDays,
  destinationGiven,
  draftFollowUp,
  firstDraftBlock,
  statedBrief,
  namedPlaces,
  wantsDraft,
} from './firstDraft';

/* ---------- A scripted model ---------- */

type Block = { text: string } | { tool: string; input: Record<string, unknown> };
interface Sent {
  max_tokens: number;
  system: { text: string }[];
  tools: unknown[];
  messages: { role: string; content: { type: string; text?: string; content?: string; is_error?: boolean }[] }[];
}

const ENV = ['ANTHROPIC_API_KEY', 'SUPABASE_URL', 'NEXT_PUBLIC_SUPABASE_URL', 'CHAT_REQUIRE_ORIGIN'] as const;
const savedEnv: Record<string, string | undefined> = {};
const realFetch = globalThis.fetch;
let script: Block[][];
let sent: Sent[];
/** What the encyclopedia answers, by search words; nothing means the place was not found */
let wiki: Record<string, Record<string, unknown>>;

function sse(blocks: Block[]): Response {
  const events: unknown[] = [{ type: 'message_start', message: { usage: { input_tokens: 10 } } }];
  blocks.forEach((b, index) => {
    if ('text' in b) {
      events.push({ type: 'content_block_start', index, content_block: { type: 'text' } });
      events.push({ type: 'content_block_delta', index, delta: { type: 'text_delta', text: b.text } });
    } else {
      events.push({ type: 'content_block_start', index, content_block: { type: 'tool_use', id: `t${index}`, name: b.tool } });
      events.push({ type: 'content_block_delta', index, delta: { type: 'input_json_delta', partial_json: JSON.stringify(b.input) } });
    }
  });
  const stop_reason = blocks.some((b) => 'tool' in b) ? 'tool_use' : 'end_turn';
  events.push({ type: 'message_delta', delta: { stop_reason }, usage: { output_tokens: 20 } });
  return new Response(events.map((e) => `data: ${JSON.stringify(e)}\n`).join('\n'));
}

beforeEach(() => {
  for (const k of ENV) savedEnv[k] = process.env[k];
  process.env.ANTHROPIC_API_KEY = 'test';
  process.env.CHAT_REQUIRE_ORIGIN = 'off';
  delete process.env.SUPABASE_URL;
  delete process.env.NEXT_PUBLIC_SUPABASE_URL;
  resetLimitsForTest();
  script = [];
  sent = [];
  wiki = {};
  globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
    if (String(url).includes('wikipedia.org')) {
      const q = new URL(String(url)).searchParams;
      const pages = q.get('generator') === 'geosearch' ? wiki.nearby : wiki[q.get('gsrsearch') ?? ''];
      return Response.json({ query: { pages: pages ?? {} } });
    }
    assert.ok(String(url).endsWith('/v1/messages'), `unexpected request to ${String(url)}`);
    sent.push(JSON.parse(String(init?.body)) as Sent);
    const next = script.shift();
    assert.ok(next, 'the route called the model more often than the script allows');
    return sse(next);
  }) as typeof fetch;
});

afterEach(() => {
  globalThis.fetch = realFetch;
  for (const k of ENV) {
    if (savedEnv[k] === undefined) delete process.env[k];
    else process.env[k] = savedEnv[k];
  }
});

interface Turn {
  text: string;
  trip: Trip | null;
  replies: string[];
  /** Event types in the order they reached the browser */
  order: string[];
  /** More than one id means more than one trip in their list */
  tripIds: Set<string>;
}
type Msg = { role: 'user' | 'assistant'; content: string };

async function chat(messages: Msg[], extra: { trip?: Trip; kosher?: boolean; freeChat?: boolean; explored?: unknown[] } = {}): Promise<Turn> {
  const res = await POST(
    new Request('http://localhost/api/chat', {
      method: 'POST',
      headers: { 'x-forwarded-for': '10.0.0.1' },
      body: JSON.stringify({ messages, ...extra }),
    }),
  );
  const turn: Turn = { text: '', trip: null, replies: [], order: [], tripIds: new Set() };
  for (const line of (await res.text()).split('\n')) {
    if (!line.startsWith('data:')) continue;
    const e = JSON.parse(line.slice(5));
    turn.order.push(e.type);
    if (e.type === 'text') turn.text += e.text;
    if (e.type === 'trip') {
      turn.trip = e.trip;
      turn.tripIds.add(e.trip.id);
    }
    if (e.type === 'quickReplies') turn.replies = e.replies;
  }
  return turn;
}

const user = (content: string): Msg => ({ role: 'user', content });
/** The server context the model saw in the traveller's current message */
const contextOf = (s: Sent) => s.messages.filter((m) => m.role === 'user')[0].content.map((b) => b.text ?? '').join('\n');
const toolResults = (s: Sent) => s.messages.at(-1)!.content.filter((b) => b.type === 'tool_result');

const stops = (slug: string, days: number, kosher = false) => {
  const places = destinations.find((d) => d.slug === slug)!.places.filter((p) => p.category.startsWith('kosher') === kosher);
  return Array.from({ length: days }, (_, i) => ({ citySlug: slug, placeIds: [places[i].id] }));
};
const build = (slug: string, days: number): Block => ({
  tool: 'create_trip_full',
  input: { name: 'טיול', dayPlans: stops(slug, days) },
});
const chips: Block = { tool: 'suggest_quick_replies', input: { replies: ['רומא', 'פריז'] } };

/* ---------- The flow ---------- */

test('"3 days in Rome" becomes a trip in one call, with the assumptions and one question under it', async () => {
  script = [[{ text: 'בונה עכשיו:' }, build('rome', 3)]];
  const turn = await chat([user('טיול של 3 ימים לרומא')]);
  assert.equal(sent.length, 1);
  assert.equal(turn.trip?.days.length, 3);
  assert.match(turn.text, /^הנה טיוטה: 3 ימים ברומא, 3 עצירות\. פותחים עם .+ ומסיימים עם .+\./);
  assert.ok(turn.text.endsWith('בינתיים הלכתי על זוג וקצב בינוני. מי נוסע?'), turn.text);
  assert.equal(turn.text.split('?').length - 1, 1, 'one question');
  // "Travelling alone" would change nothing in this trip, so it is not offered
  assert.deepEqual(turn.replies, ['משפחה עם ילדים', 'כמה חברים']);
  assert.equal(turn.trip?.preferences?.party, undefined, 'an assumption is not stored as a preference');
});

test('no length: the server picks one, says it, and asks about it', async () => {
  script = [[build('rome', 4)]];
  const turn = await chat([user('רומא')]);
  assert.match(contextOf(sent[0]), /Length: not stated\. Build 4 days/);
  assert.ok(turn.text.endsWith('בינתיים הלכתי על 4 ימים, זוג וקצב בינוני. כמה ימים יש לכם?'), turn.text);
  assert.deepEqual(turn.replies, ['3 ימים', '5 ימים', '7 ימים']);
});

test('everything was said: nothing is assumed and nothing is asked', async () => {
  script = [[build('rome', 3)]];
  const turn = await chat([user('3 ימים ברומא, זוג, קצב רגוע, אוכל והיסטוריה')]);
  assert.ok(!/הלכתי על|\?/.test(turn.text), turn.text);
  assert.deepEqual(turn.replies, []);
});

test('if the model asked something itself, a second question is not added', async () => {
  script = [[build('rome', 3)], [{ text: 'בניתי. יש לכם רכב?' }]];
  const turn = await chat([user('טיול של 3 ימים לרומא, צריך ויזה?')]);
  assert.equal(sent.length, 2, 'another question was asked, so the model gets to answer it');
  assert.equal(turn.text.split('?').length - 1, 1);
  assert.deepEqual(turn.replies, [], 'our buttons would answer a different question');
});

/* ---------- No destination ---------- */

test('no destination: a trip the model made up is refused, and it asks instead', async () => {
  script = [[build('rome', 4)], [{ text: 'לאן בא לכם? רומא או פריז מתאימות.' }, chips]];
  const turn = await chat([user('ירח דבש, משהו רומנטי')]);
  assert.match(contextOf(sent[0]), /never choose a destination for them/);
  assert.equal(toolResults(sent[1])[0].is_error, true);
  assert.equal(turn.trip, null);
  assert.deepEqual(turn.replies, ['רומא', 'פריז']);
  assert.ok(!turn.text.includes('הלכתי על'), 'no draft, so no assumptions');
  assert.equal(sent.length, 2, 'the buttons end the turn');
});

test('picking one of the offered places builds it', async () => {
  script = [[build('rome', 4)]];
  const turn = await chat([user('משהו רומנטי'), { role: 'assistant', content: 'רומא או פריז?' }, user('רומא')]);
  assert.equal(turn.trip?.days.length, 4);
});

test('a plain yes to a place the agent named earlier is not blocked', async () => {
  script = [[build('rome', 4)], [{ text: 'בניתי.' }]];
  const turn = await chat([user('משהו רומנטי'), { role: 'assistant', content: 'רומא מתאימה. לבנות?' }, user('כן')]);
  assert.equal(turn.trip?.days.length, 4);
});

test('there is no second chance: an invented trip is refused as often as it is tried', async () => {
  script = [[build('sofia', 4)], [build('sofia', 4)], [build('rome', 4)], [{ text: 'אין לנו מידע על אטלנטיס.' }]];
  const turn = await chat([user('4 ימים באטלנטיס')]);
  assert.equal(turn.trip, null);
  assert.ok(!turn.order.includes('trip'));
});

test('a named place does not open the door to another country', async () => {
  const mixed: Block = {
    tool: 'create_trip_full',
    input: { name: 'טיול', dayPlans: [...stops('rome', 2), ...stops('paris', 1)] },
  };
  script = [[mixed], [build('rome', 3)], [{ text: 'בניתי את רומא.' }]];
  const turn = await chat([user('3 ימים ברומא')]);
  assert.deepEqual(turn.trip?.citySlugs, ['rome']);
  assert.equal(destinationGiven([user('רומא')], ['rome', 'florence']), true, 'the same country is fine');
  assert.equal(destinationGiven([user('ברצלונא')], ['barcelona']), true, 'and so is a misspelling');
});

test('a place we do not have is named under the draft, and only if it was really asked for', async () => {
  const call = (notIncluded: string[]): Block => ({
    tool: 'create_trip_full',
    input: { name: 'רומא', dayPlans: stops('rome', 3), notIncluded },
  });
  script = [[call(['אטלנטיס', 'נרניה'])]];
  const turn = await chat([user('3 ימים ברומא ובאטלנטיס')]);
  assert.match(turn.text, /ביקשתם גם אטלנטיס\. את זה לא מצאתי במאגר שלנו/);
  assert.ok(!turn.text.includes('נרניה'));
});

test('a real region is built from the countries we cover in it', async () => {
  assert.deepEqual(namedPlaces('המדינות הבלטיות'), {
    cities: [],
    countries: ['lithuania', 'latvia', 'estonia'],
    region: true,
  });
  assert.match(firstDraftBlock([user('טיול לבלקן')], null), /That is a region[\s\S]*Build 10 days/);
  assert.equal(destinationGiven([user('טיול לבלקן')], ['sofia']), true);
  assert.equal(destinationGiven([user('טיול לבלקן')], ['rome']), false);
  assert.deepEqual(namedPlaces('קרואטיה והבלקן').countries, ['croatia'], 'a country says more than its region');
});

/* ---------- Places outside the catalog ---------- */

const page = (title: string, extract: string, id = 1, country = 'IE') => ({
  [id]: { pageid: id, title, extract, length: 900, coordinates: [{ lat: 50, lon: 30, country }] },
});
const explore = (query: string): Block => ({ tool: 'explore_destination', input: { query } });

test('an explored place: the visitor reads that nobody checked it before the trip appears', async () => {
  wiki = {
    'גולוויי': page('גולוויי', 'גולוויי היא עיר נמל במערב אירלנד.'),
    nearby: page('קתדרלת גולוויי', 'קתדרלה גדולה על גדת הנהר במרכז העיר, מהמאה העשרים.', 77),
  };
  const days = [{ citySlug: 'explored-city-1', placeIds: ['xp-77'] }];
  script = [
    [explore('גולוויי')],
    [{ tool: 'create_trip_full', input: { name: 'גולוויי', dayPlans: days } }],
    [{ text: 'בניתי יום אחד.' }],
  ];
  const turn = await chat([user('יום בגולוויי')]);
  assert.equal(turn.trip?.days.length, 1);
  assert.ok(turn.order.indexOf('text') < turn.order.indexOf('trip'));
  assert.match(turn.text, /^חשוב לפני הכול\. גולוויי לא נמצא במאגר שלנו/);
});

test('an article that only mentions the name is not the place', async () => {
  wiki = { 'אטלנטיס': page('סנטוריני', 'אי יווני שיש הקושרים אותו לאטלנטיס.'), nearby: page('פירה', 'עיירה ראשית באי עם נוף לים.', 77) };
  script = [[explore('אטלנטיס')], [{ text: 'אין לנו מידע על אטלנטיס.' }]];
  const turn = await chat([user('4 ימים באטלנטיס')]);
  assert.ok(!turn.order.includes('explored'));
  assert.match(toolResults(sent[1])[0].content!, /נכשלה/);
  assert.equal(isAbout('Lviv', ['לבוב', 'Lviv']), true, 'the title in the other language counts');
  assert.equal(isAbout('קייב אוקראינה', ['קייב']), true);
  assert.equal(isAbout('אטלנטיס', ['אטלנטיס הפאלם']), false);
});

test('a country Israelis may not enter is never explored into a trip', async () => {
  wiki = { 'ביירות': page('ביירות', 'ביירות היא בירת לבנון.', 1, 'LB'), nearby: page('הקורניש', 'טיילת ארוכה לאורך הים, מהמקומות המוכרים ביותר בעיר.', 77) };
  script = [[explore('ביירות')]];
  const turn = await chat([user('4 ימים בביירות')]);
  assert.ok(!turn.order.includes('explored') && turn.trip === null);
  assert.match(turn.text, /היתר מיוחד.*לאן עוד/);
});

const at = (name: string, summary: string, countryCodes: string[] = [], center = { lat: 50, lng: 30 }) => ({
  name,
  summary,
  countryCodes,
  center,
});
const freshDay = new Date(Date.parse(official.checked) + 86_400_000);

test('Kyiv: no trip, the reason in one call, and nothing the model wrote about it', async () => {
  wiki = { 'קייב': page('קייב', 'קייב היא עיר על נהר הדנייפר.', 1, 'UA'), nearby: page('סופיה', 'קתדרלה עתיקה מהמאה האחת עשרה במרכז העיר, אתר מורשת.', 77) };
  script = [[explore('קייב')]];
  const turn = await chat([user('4 ימים בקייב')]);
  assert.equal(sent.length, 1);
  assert.ok(!turn.order.includes('explored') && !turn.order.includes('trip'));
  assert.match(turn.text, /משרד החוץ.*המלחמה באוקראינה.*נבדק ב-/);
  assert.equal(turn.text.split('?').length - 1, 1);
  assert.ok(turn.replies.length >= 3 && turn.replies.every((r) => namedPlaces(r).cities.length === 1), turn.replies.join());
  for (const r of turn.replies) assert.equal(travelNotice(namedPlaces(r).cities[0]), null, r);
});

test('a place the browser stored earlier is checked again before a new trip uses it', async () => {
  const stored = {
    slug: 'explored-kyiv', name: 'קייב', center: { lat: 50.4, lng: 30.5 }, summary: 'קייב היא בירת אוקראינה.',
    places: [{ id: 'xp-1', name: 'כיכר', lat: 50.4, lng: 30.5, category: 'attraction' }],
  };
  script = [
    [{ tool: 'create_trip_full', input: { name: 'קייב', dayPlans: [{ citySlug: 'explored-kyiv', placeIds: ['xp-1'] }] } }],
    [{ text: 'לא אבנה לשם.' }],
  ];
  const turn = await chat([user('יום בקייב')], { explored: [stored] });
  assert.equal(turn.trip, null);
});

test('which places may be explored follows the official lists', () => {
  const refused = (d: Parameters<typeof exploreRefusal>[0]) => exploreRefusal(d, freshDay) !== null;
  for (const c of ['EG', 'JO', 'TR', 'MY', 'OM', 'UA', 'RU', 'LB', 'IR', 'MM', 'MV', 'SA', 'NG']) assert.ok(refused(at('עיר', '', [c])), c);
  for (const c of ['IE', 'GR', 'IL', 'AZ', 'KE']) assert.ok(!refused(at('עיר', '', [c])), c);
  assert.ok(!refused(at('רודוס', 'אי יווני מול חופי טורקיה.', ['GR'])), 'near Turkey is not in Turkey');
  assert.ok(refused(at('סרינגר', '', ['IN'], { lat: 34.08, lng: 74.8 })));
  assert.ok(!refused(at('גואה', '', ['IN'], { lat: 15.5, lng: 73.8 })));
  assert.ok(refused(at('קייב', 'קייב היא בירת אוקראינה.')), 'no code, but the text says it');
  assert.ok(!refused(at('מטולה', 'מושבה בצפון ישראל, על גבול לבנון.')));
  assert.match(exploreRefusal(at('עיר', 'עיר קטנה.'), freshDay)!, /לא הצלחתי לבדוק/);
});

test('an old copy of the warnings explores nothing, and says why', () => {
  const old = new Date(Date.parse(official.checked) + (MAX_WARNING_AGE_DAYS + 1) * 86_400_000);
  assert.equal(warningsAreStale(freshDay), false);
  assert.equal(warningsAreStale(old), true);
  assert.match(exploreRefusal(at('גולוויי', '', ['IE']), old)!, /אין לי כרגע מידע עדכני על אזהרות מסע/);
});

test('every catalog destination under level 4 carries the level, the source and the date', () => {
  for (const d of destinations) assert.match(isoOfFlag(d.flag), /^[A-Z]{2}$/, d.slug);
  const severe = destinations.filter((d) => isLevel4(isoOfFlag(d.flag), d.center));
  assert.ok(severe.some((d) => d.slug === 'sinai') && severe.some((d) => d.slug === 'petra'));
  for (const d of severe) assert.match(travelNotice(d.slug)!, /המטה לביטחון לאומי.*רמה (4|3\/4).*נבדק ב-\d+\.\d+\.\d+/, d.slug);
});

/* ---------- Hints, flights ---------- */

test('ordinary words are not misspelled cities, and real typos still are', () => {
  for (const t of ['מלון קרוב לים עם בריכה', 'משהו רגוע, מסיבות וקניות, בלי הרבה הליכה', 'איפה כדאי לישון', 'מדריך צלילה', 'שינה טובה ומורשת']) {
    assert.deepEqual(resolveMessage(t), [], t);
  }
  for (const [t, label] of [['ברצלונא', 'ברצלונה'], ['פרג', 'פראג'], ['קראקוב', 'קרקוב'], ['אתונא', 'אתונה']]) {
    assert.equal(resolveMessage(t)[0]?.options[0].label, label);
  }
});

test('a hint the model repeats never reaches the visitor', () => {
  const s = new GuardedTextStream({ hintNames: ['קרקוב', 'ריגה'] });
  const out = s.push('חיפשתם מלון, ולא התכוונתם לקרקוב או לריגה, אז אני לא מתייחס. לאן טסים?') + s.end();
  assert.equal(out.trim(), 'לאן טסים?');
  assert.equal(violationOf('קרקוב יפה בחורף.', { hintNames: ['קרקוב'] }), null);
});

test('direct flights are not claimed either way; advice to check stays', async () => {
  for (const t of ['טסים ישירות לוונציה או לרומא, ובפירנצה אין נחיתה ישירה.', 'יש טיסות ישירות מתל אביב לרומא.', 'אין קו ישיר לפירנצה.', 'There is a direct flight.']) {
    assert.equal(violationOf(t), 'direct-flight', t);
  }
  for (const t of ['כדאי לבדוק אם יש טיסה ישירה.', 'הרכבת ישירה למרכז.', 'אין לי מידע עדכני על טיסות ישירות, אז כדאי לבדוק אצל חברות התעופה.']) {
    assert.equal(violationOf(t), null, t);
  }
  script = [[{ text: 'רומא ופירנצה.' }]];
  await chat([user('מה כדאי לראות באיטליה עם 5 ימים?')]);
  assert.doesNotMatch(sent[0].system.map((b) => b.text).join('\n'), /"flights":/);
});

test('a true sentence about a metro line or walking straight on is not a claim about flights', () => {
  for (const t of [
    'קו המטרו A מגיע ישירות לוותיקן.', 'מהקולוסיאום הולכים ישירות לפורום הרומי.', 'קו 28 ישיר לאלפמה.',
    'אפשר לנסוע ברכבת מקרקוב ישירות לוורשה.', 'אפשר לקחת קו ישיר מהמלון למוזיאון.', 'מקורפו יש מעבורת ישירה.',
    'יש קו ישיר של המטרו לשדה התעופה.', 'בקומו עולים ישירות לפוניקולר.',
  ]) assert.equal(violationOf(t), null, t);
});

test('an adult next to a number of days is not a small child', () => {
  for (const t of ['אשתי בת 35, 4 ימים', 'אשתי בת 35, 4 ימים ברומא', 'בני 40 ו-5 ימים', 'בן 30, 3 לילות']) {
    assert.equal(mentionsSmallChildren(t), false, t);
  }
  for (const t of ['ילדים בני 8, 5', 'בנות 3 ו-7', 'בגילאי 4-9', 'עם ילד בן 4, 5 ימים']) assert.equal(mentionsSmallChildren(t), true, t);
});

test('an old copy of the warnings: the notice stays, says it may be out of date, and the owner is told', async () => {
  const day = (n: number) => new Date(Date.parse(official.checked) + n * 86_400_000);
  assert.ok(!travelNotice('petra', day(10))!.includes(OUTDATED));
  assert.ok(travelNotice('petra', day(31))!.startsWith(travelNotice('petra', day(10))!));
  assert.ok(travelNotice('petra', day(31))!.endsWith(OUTDATED));

  let up = true;
  const posts: string[] = [];
  const mocked = globalThis.fetch;
  process.env.PURCHASE_ALERT_WEBHOOK = 'https://hook.test/x';
  globalThis.fetch = (async (_: unknown, init?: RequestInit) => {
    posts.push(String(init?.body));
    return new Response('', { status: up ? 200 : 500 });
  }) as typeof fetch;
  try {
    resetWarningsAlertForTest();
    for (const n of [0, 22]) await alertIfWarningsAge(day(n));
    assert.equal(posts.length, 0);
    // The channel is down: tried again later, and not on every call of the monitor
    up = false;
    for (const n of [23, 23.001, 23.01]) await alertIfWarningsAge(day(n));
    assert.equal(posts.length, 2);
    up = true;
    for (const n of [23.02, 24, 29]) await alertIfWarningsAge(day(n));
    assert.equal(posts.length, 3);
    posts.splice(0, 2);
    assert.match(posts[0], /בעוד 7 ימים/);
    for (const n of [31.1, 31.2, 32.1]) await alertIfWarningsAge(day(n));
    assert.equal(posts.length, 3, 'once a day after the limit');
  } finally {
    delete process.env.PURCHASE_ALERT_WEBHOOK;
    globalThis.fetch = mocked;
    resetWarningsAlertForTest();
  }
});

test('an invite and an embedded trip carry the warnings too', () => {
  const days = [{ id: 'a', ...stops('petra', 1)[0] }];
  assert.match(buildInvitePreview({ name: 'x', days }).notices![0], /^ירדן/);
  assert.equal('notices' in buildInvitePreview({ name: 'x', days: [{ id: 'a', ...stops('vienna', 1)[0] }] }), false);
  for (const f of ['app/embed/trip/[slug]/route.ts', 'lib/server/groupTrips.ts']) {
    assert.match(readFileSync(`src/${f}`, 'utf8'), /tripNotices\(/, f);
  }
  for (const f of ['JoinClient.tsx', 'InvitePreviewView.tsx']) {
    assert.match(readFileSync(`src/app/join/[code]/${f}`, 'utf8'), /<TravelNotices /, f);
  }
});

/* ---------- Unsure, stubborn, broken and abandoned turns ---------- */

test('names with a doubt: the model gets the raw message and neutral candidates, and may ask', async () => {
  script = [[{ text: 'לאן באירופה תרצו?' }, { tool: 'suggest_quick_replies', input: { replies: ['רומא', 'לונדון'] } }]];
  const turn = await chat([user('טיול לאירופה, לא פריז')]);
  const context = contextOf(sent[0]) + JSON.stringify(sent[0].messages);
  assert.match(context, /does not know what these names mean/);
  assert.match(context, /טיול לאירופה, לא פריז/);
  assert.equal(sent.length, 1);
  assert.equal(turn.trip, null);
  assert.match(turn.text, /לאן באירופה תרצו\?/);
  assert.deepEqual(turn.replies, ['רומא', 'לונדון']);

  // A word that is only a part of some city's name is not a candidate at all
  sent = [];
  script = [[{ text: 'לאן תרצו לטוס?' }]];
  await chat([user('בא לנו טיול באביב עם הילדים')]);
  assert.doesNotMatch(contextOf(sent[0]) + JSON.stringify(sent[0].messages), /Catalog names that appear/);
});

test('an answer in free words is carried out by the model on the same trip, and nothing is stored for it', async () => {
  const ids = romeOpen.slice(10, 13).map((p) => p.id);
  script = [[{ tool: 'set_day_places', input: { dayNumber: 1, placeIds: ids } }], [{ text: 'החלפתי את היום הראשון.' }]];
  const turn = await chat(partyAnswer('זוג בלי ילדים, ותחליפו את היום הראשון'), { trip: draft });
  assert.equal(turn.trip?.id, 'draft-1');
  assert.deepEqual(turn.trip?.days[0].placeIds, ids);
  assert.equal(turn.trip?.preferences?.party, undefined);
  assert.match(turn.text, /^הוספתי את .+ הורדתי את /);
});

test('30 days: 21 are built, in one call, and the reply says why', async () => {
  const twoCities = [...stops('rome', 15), ...stops('florence', 15)];
  script = [[{ tool: 'create_trip_full', input: { name: 'איטליה', dayPlans: twoCities } }]];
  const turn = await chat([user('30 ימים ברומא ובפירנצה')]);
  assert.equal(sent.length, 1);
  assert.equal(turn.trip?.days.length, 21);
  assert.match(turn.text, /ביקשתם 30 ימים\. טיול אחד אצלי הוא עד 21 ימים/);
});

test('a stubborn model: few calls, and a valid ending on the first message and later', async () => {
  const bad: Block = { tool: 'create_trip_full', input: { name: 'x', dayPlans: [{ citySlug: 'nowhere', placeIds: ['a'] }] } };
  script = Array.from({ length: 16 }, () => [bad]);
  const first = await chat([user('4 ימים ברומא')]);
  assert.ok(sent.length <= 5, String(sent.length));
  assert.equal(first.trip?.days.length, 4, 'our own route for the city they named');
  assert.ok(first.text.trim().length > 0);

  sent = [];
  script = Array.from({ length: 16 }, () => [bad]);
  const unsure = await chat([user('היינו כבר ברומא, רוצים משהו חדש')]);
  assert.ok(sent.length <= 5);
  assert.equal(unsure.trip, null);
  assert.match(unsure.text, /לאן תרצו לטוס\?$/);
  assert.ok(unsure.replies.length > 1);

  sent = [];
  script = Array.from({ length: 16 }, () => [{ tool: 'set_day_places', input: { dayNumber: 1, placeIds: ['nope'] } }] as Block[]);
  const later = await chat([user('אשמח שתבדוק שוב את היום הראשון ותתאים אותו למה שדיברנו עליו, מה דעתך?')], { trip: draft });
  assert.ok(sent.length <= 8, String(sent.length));
  assert.match(later.text, /הטיול נשאר כמו שהיה/);
});

test('a plan with a place used twice is repaired and not sent back', async () => {
  const days = stops('rome', 3);
  days[2] = { ...days[2], placeIds: [...days[2].placeIds, days[0].placeIds[0]] };
  script = [[{ tool: 'create_trip_full', input: { name: 'רומא', dayPlans: days } }]];
  const turn = await chat([user('3 ימים ברומא')]);
  assert.equal(sent.length, 1);
  assert.equal(turn.trip?.days.length, 3);
});

const overloaded = () => Response.json({ type: 'error', error: { type: 'overloaded_error', message: 'Overloaded' } }, { status: 529 });

/**
 * A model that behaves like the real one: with no trip in the request it builds, and after
 * a build it writes. `broken` says which calls fail, counted from 1.
 */
const livingModel = (broken: (call: number) => boolean) => {
  let calls = 0;
  globalThis.fetch = (async (_: unknown, init?: RequestInit) => {
    if (broken(++calls)) return overloaded();
    return sse(String(init?.body).includes('"tool_result"') ? [{ text: 'הכניסה בתשלום, והמחיר מתעדכן באתר הרשמי.' }] : [build('rome', 3)]);
  }) as typeof fetch;
  return () => calls;
};

test('an overload after the build: one trip on the screen, never a second one', async () => {
  // The question about the price asks for a second call. That one fails, and a start from
  // the beginning would succeed - with a second trip.
  for (const broken of [(n: number) => n === 2, (n: number) => n === 2 || n === 3]) {
    resetLimitsForTest();
    livingModel(broken);
    const turn = await chat([user('3 ימים ברומא, כמה עולה הקולוסיאום?')]);
    assert.equal(turn.tripIds.size, 1);
    assert.equal(turn.trip?.days.length, 3);
    assert.ok(turn.text.trim().length > 0);
  }
});

test('a visitor who left: the running call ends, and no other is made', async () => {
  const calls = livingModel(() => false);
  const answer = globalThis.fetch;
  let release = () => {};
  globalThis.fetch = (async (url: string, init?: RequestInit) => {
    await new Promise<void>((r) => (release = r));
    return answer(url, init);
  }) as typeof fetch;
  // The connection drops, and nobody cancels the stream: only the request's signal tells
  const left = new AbortController();
  const res = await POST(
    new Request('http://localhost/api/chat', {
      method: 'POST',
      signal: left.signal,
      headers: { 'x-forwarded-for': '10.0.0.2' },
      body: JSON.stringify({ messages: [user('3 ימים ברומא, כמה עולה הקולוסיאום?')] }),
    }),
  );
  await new Promise((r) => setTimeout(r, 20));
  left.abort();
  release();
  await new Promise((r) => setTimeout(r, 60));
  release();
  await new Promise((r) => setTimeout(r, 60));
  assert.equal(calls(), 1);
  await res.body?.cancel().catch(() => {});
});

test('free words: what is said about the trip is read off the trip', async () => {
  const free = afterDraft('שבועיים אולי');
  // Nothing was changed, and the model says it was
  script = [[{ text: 'הארכתי את הטיול לשבועיים! מעכשיו יש לכם 14 ימים ברומא.' }]];
  const lie = await chat(free, { trip: draft });
  assert.doesNotMatch(lie.text, /הארכתי|מעכשיו/);
  assert.match(lie.text, /^הטיול הוא עדיין 3 ימים\. אם תרצו 14 ימים, כתבו לי\.$/);

  // It did half of it
  script = [[build('rome', 5)], [{ text: 'הטיול עכשיו 14 ימים.' }]];
  const half = await chat(free, { trip: draft });
  assert.equal(half.trip?.days.length, 5);
  assert.match(half.text, /^עכשיו הטיול הוא 5 ימים\./);
  assert.doesNotMatch(half.text, /הטיול עכשיו 14/);

  // A question of its own stays, with its buttons
  script = [[{ text: 'להאריך לשבועיים מלאים?' }, { tool: 'suggest_quick_replies', input: { replies: ['כן, שבועיים', 'רק שבוע'] } }]];
  const asks = await chat(free, { trip: draft });
  assert.equal(asks.text.trim(), 'להאריך לשבועיים מלאים?');
  assert.deepEqual(asks.replies, ['כן, שבועיים', 'רק שבוע']);
});

test('six days in free words on a dated trip: the last date moves with the length', async () => {
  const dated: Trip = { ...draft, startDate: '2027-08-10', endDate: '2027-08-12' };
  script = [[build('rome', 6)], [{ text: 'בניתי שישה ימים.' }]];
  const turn = await chat(afterDraft('שישה ימים, בלי מוזיאונים'), { trip: dated });
  assert.deepEqual([turn.trip?.days.length, turn.trip?.startDate, turn.trip?.endDate], [6, '2027-08-10', '2027-08-15']);
  // The tool itself, for any turn that rebuilds the open trip
  const out = executeAgentTool(dated, 'create_trip_full', { name: 'x', dayPlans: stops('rome', 5) }, [], null, true);
  assert.equal(out.trip?.endDate, '2027-08-14');
});

test('closed days: the server adds nothing on a day our data says is closed, in any destination', () => {
  const wrong: string[] = [];
  // Saturday 2027-08-14 is the second day; 2027-08-15 is a national closure in Italy
  for (const dest of destinations) {
    const plan = openTemplate(dest, { kosher: false, days: 3 });
    if (plan.days.length < 2) continue;
    const trip: Trip = { ...plan, id: 't', startDate: '2027-08-13', endDate: addDays('2027-08-13', plan.days.length - 1)! };
    const had = new Set(trip.days.flatMap((d) => d.placeIds));
    for (const answer of ['היסטוריה ואמנות', 'אוכל טוב', 'משפחה עם ילדים', 'יותר עמוס', '5 ימים']) {
      const said = [user('טיול'), { role: 'assistant', content: 'מה תרצו?' }, user(answer)];
      for (const got of [null, { ...trip, days: trip.days.map((d) => ({ ...d, placeIds: [...d.placeIds, ...dest.places.filter((p) => p.category === 'museum' && !had.has(p.id)).slice(0, 1).map((p) => p.id)] })) }]) {
        const after = settleAnswer(trip, got, said);
        after.days.forEach((d, i) => {
          for (const id of d.placeIds) {
            const p = dest.places.find((x) => x.id === id);
            if (p && !had.has(id) && closedOnDay(after, i, p, dest)) wrong.push(`${dest.slug} / ${answer}: ${p.name} on day ${i + 1}`);
          }
        });
      }
    }
  }
  assert.deepEqual(wrong.slice(0, 10), []);
  const telAviv = destinations.find((d) => d.slug === 'tel-aviv')!;
  const closedSunday = telAviv.places.find((p) => p.description.includes('סגור בימי ראשון'))!;
  assert.equal(closedOn(closedSunday, telAviv, '2027-08-15'), true, 'written in its own text');
  assert.equal(closedOn(closedSunday, telAviv, '2027-08-16'), false);
});

test('a range or days with nights in the first message: the right length, and it says which', async () => {
  const cases: [string, number, RegExp | null][] = [
    ['רומא 4 ימים 3 לילות', 4, null],
    ['3 לילות 4 ימים ברומא', 4, null],
    ['3-4 ימים ברומא', 4, /כתבתם 3 עד 4 ימים, ובחרתי 4\./],
    ['יומיים שלושה ברומא', 3, /כתבתם 2 עד 3 ימים, ובחרתי 3\./],
  ];
  for (const [text, days, note] of cases) {
    resetLimitsForTest();
    sent = [];
    script = [[build('rome', days)]];
    const turn = await chat([user(text)]);
    assert.match(contextOf(sent[0]) + JSON.stringify(sent[0].messages), new RegExp(`Build exactly ${days} days`), text);
    if (note) assert.match(turn.text, note);
    else assert.doesNotMatch(turn.text, /כתבתם|ביקשתם/);
  }
  const answer = settleAnswer(draft, null, afterDraft('שלושה ארבעה ימים'));
  assert.equal(answer.days.length, 4);
  assert.match(answerSummary(draft, answer, afterDraft('שלושה ארבעה ימים')), /כתבתם 3 עד 4 ימים, ובחרתי 4\./);
});

test('on: a typed yes builds, a typed no offers other places, and the question is not repeated', () =>
  withSwitch(async () => {
    const asked = await chat([user('4 ימים בסיני')]);
    const before: Msg[] = [user('4 ימים בסיני'), { role: 'assistant', content: asked.text }];
    for (const yes of ['כן', 'כן, תבנה', 'לבנות בכל זאת.', 'כן בבקשה']) {
      resetLimitsForTest();
      script = [[build('sinai', 4)]];
      assert.equal((await chat([...before, user(yes)])).trip?.days.length, 4, yes);
    }
    for (const no of ['לא', 'לא תודה', 'יעד אחר', 'לא, מקום אחר']) {
      const turn = await chat([...before, user(no)]);
      assert.equal(turn.trip, null, no);
      assert.doesNotMatch(turn.text, /בכל זאת\?$/, no);
    }
    // Not a yes: it names another place
    script = [[build('paris', 4)]];
    const other = await chat([...before, user('כן, אבל לפריז')]);
    assert.ok(!other.trip || !other.trip.citySlugs.includes('sinai'));
  }));

test('a settled answer is safe for a group trip: same ids, and the closed-day check still reads it', () => {
  // Thursday to Saturday
  const pinned: Trip = { ...draft, startDate: '2027-08-12', endDate: '2027-08-14', updatedAt: 5 };
  const after = settleAnswer(pinned, null, afterDraft('5 ימים'));
  assert.equal(after.id, pinned.id);
  assert.deepEqual(after.days.slice(0, 3).map((d) => d.id), pinned.days.map((d) => d.id));
  assert.equal(after.endDate, '2027-08-16');
  // The other traveller's phone takes the new version whole, and pushes nothing back over it
  const merged = mergeTrips([pinned], [{ ...after, updatedAt: 9 }]);
  assert.deepEqual([merged.applyLocally.map((t) => t.days.length), merged.pushRemotely.length], [[5], 0]);
  assert.equal(new Set(after.days.map((d) => d.id)).size, 5);
});

/* ---------- What they said holds in the plan ---------- */

const long = (slug: string, days: number, each: number): Block => {
  const places = destinations.find((d) => d.slug === slug)!.places.filter((p) => !p.category.startsWith('kosher'));
  return {
    tool: 'create_trip_full',
    input: { name: 'טיול', dayPlans: Array.from({ length: days }, (_, i) => ({ citySlug: slug, placeIds: places.slice(i * each, (i + 1) * each).map((p) => p.id) })) },
  };
};

test('a baby or a small child: relaxed days from the first draft, and it says so', async () => {
  script = [[long('lisbon', 3, 4)]];
  const turn = await chat([user('אנחנו עם תינוק ורוצים 3 ימים בליסבון')]);
  assert.match(contextOf(sent[0]), /relaxed pace, because of the small children[\s\S]*2-3 stops a day/);
  assert.ok(turn.trip!.days.every((d) => d.placeIds.length <= 3));
  assert.match(turn.text, /בינתיים הלכתי על קצב רגוע\./);
  assert.ok(!turn.replies.includes('קצב רגוע יותר'));
  for (const t of ['עם תינוקת', 'ילד בן 3', '3 ילדים בגיל 5, 8 ו-12', 'שני ילדים קטנים', 'בת שנה']) assert.ok(mentionsSmallChildren(t), t);
  for (const t of ['בן 30', 'ילדים בגיל 9 ו-12', 'בן זוג', '3 ימים ברומא', 'משפחה עם ילדים']) assert.ok(!mentionsSmallChildren(t), t);
  assert.equal(wantsRelaxed([user('עם תינוק'), user('דווקא עמוס')]), false, 'their own word wins');
  assert.equal(statedPace('פחות עמוס'), 'relaxed');
});

test('"no museums": none is in the trip even if the model put one there, and the reply confirms it', async () => {
  const london = destinations.find((d) => d.slug === 'london')!;
  const museums = london.places.filter((p) => p.category === 'museum').map((p) => p.id);
  const other = london.places.filter((p) => p.category === 'nature' || p.category === 'historic').map((p) => p.id);
  assert.ok(museums.length >= 2);
  script = [[{ tool: 'create_trip_full', input: { name: 'לונדון', dayPlans: [{ citySlug: 'london', placeIds: museums.slice(0, 2) }, { citySlug: 'london', placeIds: [other[0], other[1]] }] } }]];
  const turn = await chat([user('יומיים בלונדון עם 3 ילדים בגיל 5, 8 ו-12, בלי מוזיאונים')]);
  const got = turn.trip!.days.flatMap((d) => d.placeIds);
  assert.ok(got.every((id) => !museums.includes(id)));
  assert.ok(turn.trip!.days.every((d) => d.placeIds.length >= 2), 'a day that lost places got others');
  assert.match(turn.text, /בלי מוזיאונים, כמו שביקשתם/);
  assert.equal(tidyDraft(turn.trip!, [user('אוהבים מוזיאונים')]), turn.trip, 'nothing refused, nothing touched');
});

/* ---------- Kosher, warnings, questions ---------- */

test('kosher is never raised by us, whatever else is missing', () => {
  const texts = [true, false].flatMap((length) =>
    [true, false].flatMap((party) =>
      [true, false].flatMap((pace) =>
        [true, false].map((interests) => JSON.stringify(draftFollowUp({ length, party, pace, interests }, 4))),
      ),
    ),
  );
  for (const t of [...texts, firstDraftBlock([user('רומא')], null), firstDraftBlock([user('משהו רומנטי')], null)]) {
    assert.ok(!/כשר|שבת|kosher|shabbat/i.test(t), t);
  }
});

test('the kosher toggle holds from the first build: the places stay and the preference is on the trip', async () => {
  const dayPlans = stops('vienna', 2, true);
  script = [[{ tool: 'create_trip_full', input: { name: 'וינה', dayPlans } }], [{ text: 'בניתי.' }]];
  const turn = await chat([user('יומיים בווינה')], { kosher: true });
  assert.equal(turn.trip?.preferences?.kosher, true);
  assert.deepEqual(turn.trip?.days.map((d) => d.placeIds), dayPlans.map((d) => d.placeIds));
  // Without the toggle the same places are still taken out
  script = [[{ tool: 'create_trip_full', input: { name: 'וינה', dayPlans } }], [{ text: 'בניתי.' }]];
  const off = await chat([user('יומיים בווינה')]);
  assert.equal(off.trip?.preferences?.kosher, undefined);
  assert.equal(off.trip?.days.flatMap((d) => d.placeIds).length, 0);
});

test('a warning reaches the visitor before the trip, whatever the model writes', async (t) => {
  // Below level 4 nothing is asked: the warning comes first and the trip follows
  script = [[build('dubai', 4)]];
  const dubai = await chat([user('4 ימים בדובאי')]);
  assert.equal(dubai.trip?.days.length, 4);
  assert.ok(dubai.order.indexOf('text') < dubai.order.indexOf('trip'));
  assert.match(dubai.text, /^חשוב לפני הכול\. /);
  sent = [];
  // The same for level 4 if the question is ever switched off
  setConfirmLevel4ForTest(false);
  t.after(() => setConfirmLevel4ForTest(null));
  script = [[{ text: 'סיני מחכה לכם!' }, build('sinai', 4)]];
  const turn = await chat([user('4 ימים בסיני')]);
  assert.equal(sent.length, 1);
  assert.ok(turn.order.indexOf('text') < turn.order.indexOf('trip'));
  assert.match(turn.text, /^חשוב לפני הכול\. מצרים:.*ברמה 4, הרמה הגבוהה ביותר/);
  assert.ok(!turn.text.includes('מחכה לכם'));
  // The same when a city with a warning joins an existing trip
  script = [[{ tool: 'add_day', input: { citySlug: 'petra' } }], [{ text: 'הוספתי.' }]];
  const added = await chat([user('תוסיף יום בפטרה')], { trip: draft });
  assert.ok(added.order.indexOf('text') < added.order.indexOf('trip'));
  assert.match(added.text, /ירדן:.*ברמה 4/);
  // "Add a day in Petra" takes the light route; this wording takes the ordinary one
  script = [[{ tool: 'add_day', input: { citySlug: 'petra' } }], [{ text: 'הוספתי.' }]];
  const heavy = await chat([user('אשמח שנצרף גם את פטרה למסלול, מה דעתך?')], { trip: draft });
  assert.ok(heavy.order.indexOf('text') < heavy.order.indexOf('trip'));
  assert.match(heavy.text, /^חשוב לפני הכול\. ירדן/);
});

test('the notice comes from our own texts, and the trip page receives it', async () => {
  for (const s of ['sinai', 'petra', 'java', 'penang-perak', 'muscat-north-oman', 'dubai', 'cappadocia']) assert.ok(travelNotice(s), s);
  for (const s of ['rome', 'palawan-el-nido-coron', 'eilat']) assert.equal(travelNotice(s), null, s);
  const { cities } = await (await getCities(new Request('http://localhost/api/cities?slugs=sinai,rome'))).json();
  assert.deepEqual(cities.map((c: { travelNotice?: string }) => c.travelNotice), [travelNotice('sinai'), undefined]);
});

test('a question about a place is answered, not built', async () => {
  for (const t of ['מה כדאי לראות באיטליה עם 5 ימים?', 'צריך ויזה לתאילנד?', 'מזג אוויר ברומא', 'רק תראה לי את רומא']) {
    assert.equal(asksOnly(t), true, t);
    assert.equal(firstDraftBlock([user(t)], null), '', t);
  }
  for (const t of ['אפשר טיול לרומא?', 'תבנה לי מה שכדאי ברומא', 'כמה ימים ברומא']) assert.equal(asksOnly(t), false, t);
  const thanks = [user('מה כדאי ברומא?'), { role: 'assistant', content: 'הקולוסיאום.' }, user('תודה')];
  assert.equal(wantsDraft(thanks), false, 'thanks is not a request for a trip');
  script = [[{ text: 'הקולוסיאום והפורום.' }]];
  assert.equal((await chat([user('מה כדאי לראות ברומא?')])).text, 'הקולוסיאום והפורום.');
});

test('/ask keeps its promise: a place alone opens no trip there, asking for one does', async () => {
  script = [[{ text: 'רומא נהדרת לארבעה ימים.' }]];
  const talk = await chat([user('רומא')], { freeChat: true });
  assert.match(contextOf(sent[0]), /FREE CONVERSATION PAGE/);
  assert.doesNotMatch(contextOf(sent[0]), /create_trip_full NOW/);
  assert.equal(talk.trip, null);
  script = [[build('rome', 3)], [{ text: 'בניתי.' }]];
  const trip = await chat([user('תבנה לי 3 ימים ברומא')], { freeChat: true });
  assert.equal(trip.trip?.days.length, 3);
  assert.equal(asksForTrip([user('רומא?'), { role: 'assistant', content: 'לבנות?' }, user('כן, בנה לי את זה')]), true);
});

/* ---------- The answer changes the same trip ---------- */

const draft: Trip = {
  id: 'draft-1',
  name: 'רומא',
  citySlugs: ['rome'],
  createdAt: 1,
  days: stops('rome', 3).map((d, i) => ({ id: `d${i}`, ...d })),
};
const afterDraft = (answer: string): Msg[] => [
  user('טיול לרומא'),
  { role: 'assistant', content: `בניתי. ${DRAFT_QUESTIONS.length}` },
  user(answer),
];

test('the answer updates the open trip, even if the model rebuilds it', async () => {
  script = [[build('rome', 5)]];
  const turn = await chat(afterDraft('5 ימים'), { trip: draft });
  assert.match(contextOf(sent[0]) + JSON.stringify(sent[0].messages), /DRAFT ANSWER/);
  assert.equal(turn.trip?.id, 'draft-1');
  assert.equal(turn.trip?.days.length, 5);
  assert.equal(sent.length, 1, 'the answer is one call');
  assert.match(turn.text, /^עכשיו הטיול הוא 5 ימים\. הוספתי את /);
  assert.ok(!turn.text.includes('?'), 'one question per draft - the answer does not bring another');
  assert.deepEqual(turn.replies, []);
});

const partyAnswer = (answer: string): Msg[] => [
  user('3 ימים ברומא'),
  { role: 'assistant', content: `בניתי. ${DRAFT_QUESTIONS.party}` },
  user(answer),
];
const nameOf = (id: string) => destinations.flatMap((d) => d.places).find((p) => p.id === id)!.name;
const romeOpen = destinations.find((d) => d.slug === 'rome')!.places.filter((p) => !p.category.startsWith('kosher'));

test('a model that edits stop by stop, with errors: still one call, a whole trip and a true reply', async () => {
  const one = (dayNumber: number, placeIds: string[]): Block => ({ tool: 'set_day_places', input: { dayNumber, placeIds } });
  // One good edit, one place used twice, one that does not exist, one that empties a day
  script = [[{ tool: 'set_preferences', input: { party: 'family' } }, one(1, [romeOpen[8].id]), one(2, [romeOpen[8].id]), one(2, ['no-such']), one(3, [])]];
  const turn = await chat(partyAnswer('משפחה עם ילדים'), { trip: draft });
  assert.equal(sent.length, 1);
  assert.equal(turn.trip?.id, 'draft-1');
  assert.equal(turn.trip?.days.length, 3);
  assert.ok(turn.trip!.days.every((d) => d.placeIds.length > 0), 'the emptied day was filled');
  assert.equal(new Set(turn.trip!.days.flatMap((d) => d.placeIds)).size, turn.trip!.days.flatMap((d) => d.placeIds).length);
  assert.equal(turn.trip?.preferences?.party, 'family');
  assert.match(turn.text, /^הוספתי את .+ הורדתי את /);
  assert.ok(turn.text.includes(nameOf(romeOpen[8].id)));
});

test('a model that changes nothing, writes only words, or is cut off: the server makes the change', async () => {
  const replies: Block[][] = [
    [{ tool: 'set_preferences', input: { party: 'family' } }],
    [{ text: 'התאמתי את הטיול למשפחה!' }],
    [{ tool: 'add_day', input: { citySlug: 'paris' } }],
  ];
  for (const blocks of replies) {
    sent = [];
    script = [blocks];
    const turn = await chat(partyAnswer('משפחה עם ילדים'), { trip: draft });
    assert.equal(sent.length, 1);
    assert.ok(!turn.text.includes('התאמתי'), turn.text);
    assert.deepEqual(turn.trip?.citySlugs, ['rome']);
    assert.equal(turn.trip?.days.length, 3);
    assert.match(turn.text, /הוספתי|נשאר כמו שהיה/);
  }
});

test('the number of days is the one that was asked for, whatever the model did', async () => {
  for (const [answer, days] of [['5 ימים', 5], ['יומיים', 2], ['3 ימים', 3], ['שבוע', 7]] as const) {
    sent = [];
    script = [[{ tool: 'add_day', input: { citySlug: 'rome' } }]];
    const turn = await chat(afterDraft(answer), { trip: draft });
    assert.equal(sent.length, 1);
    assert.equal(turn.trip?.days.length, days, answer);
    assert.ok(turn.trip!.days.every((d) => d.placeIds.length > 0));
  }
  assert.equal(requestedDays('משפחה עם ילדים'), null);
  assert.equal(requestedDays('בשבועות'), null);
});

test('fewer days take from the longest stay, so no city is lost', () => {
  const two: Trip = { ...draft, citySlugs: ['rome', 'florence'], days: [...draft.days, { id: 'f', ...stops('florence', 1)[0] }] };
  assert.deepEqual(settleAnswer(two, null, afterDraft('יומיים')).days.map((d) => d.citySlug), ['rome', 'florence']);
});

test('the reply is what changed, and never claims a change that did not happen', () => {
  const say = (after: Trip) => answerSummary(draft, after, partyAnswer('אוכל טוב'));
  assert.match(say(draft), /נשאר כמו שהיה/);
  assert.match(say({ ...draft, preferences: { interests: ['אוכל טוב'] } }), /^רשמתי את זה, והמסלול נשאר/);
  assert.match(say({ ...draft, days: [draft.days[1], draft.days[0], draft.days[2]] }), /^סידרתי מחדש/);
  assert.match(say({ ...draft, days: [{ ...draft.days[0], placeIds: [romeOpen[9].id] }, ...draft.days.slice(1)] }), /^הוספתי את .+\. הורדתי את .+\.$/);
  assert.match(answerSummary(draft, draft, afterDraft('12 ימים')), /ביקשתם 12 ימים/);
});

test('free words on a dated trip: the model cannot add a museum on Shabbat, unless they named it', async () => {
  const rome = destinations.find((d) => d.slug === 'rome')!;
  const museum = rome.places.find((p) => p.category === 'museum' && !draft.days.some((d) => d.placeIds.includes(p.id)))!;
  // Day 2 is a Saturday
  const dated: Trip = { ...draft, startDate: '2027-08-13', endDate: '2027-08-15' };
  const add: Block = { tool: 'set_day_places', input: { dayNumber: 2, placeIds: [...draft.days[1].placeIds, museum.id] } };
  script = [[add], [{ text: `הוספתי את ${museum.name}.` }]];
  const turn = await chat(afterDraft('היסטוריה, אבל לא יותר מדי'), { trip: dated });
  assert.deepEqual(turn.trip?.days[1].placeIds, draft.days[1].placeIds);
  assert.ok(turn.text.includes(`לא הוספתי את ${museum.name}, כי ייתכן שזה סגור באותו יום.`), turn.text);
  script = [[add], [{ text: 'בוצע.' }]];
  const named = await chat(afterDraft(`היסטוריה, ותוסיפו את ${museum.name}`), { trip: dated });
  assert.ok((named.trip?.days[1].placeIds ?? []).includes(museum.id), named.text);
});

/* ---------- The end date follows the number of days ---------- */

const covers = (t: Trip | null | undefined, text: string) =>
  assert.equal(rangeDays(t?.startDate, t?.endDate), t?.days.length, `${text}: ${t?.startDate} to ${t?.endDate} for ${t?.days.length} days`);

test('dates written in the first message are saved on the draft, in the same one call', async () => {
  script = [[build('rome', 4)]];
  const turn = await chat([user('רומא 12/8/2027 עד 15/8/2027')]);
  assert.equal(sent.length, 1);
  assert.deepEqual([turn.trip?.startDate, turn.trip?.endDate], ['2027-08-12', '2027-08-15']);
});

test('statedDates reads only dates with a day and a month at both ends', () => {
  const now = new Date(2026, 11, 27, 12);
  const read = (t: string) => Object.values(statedDates(t, now) ?? {}).join(' ');
  assert.equal(read('רומא 12/8/2027 עד 15/8/2027'), '2027-08-12 2027-08-15');
  assert.equal(read('רומא 12-15/8'), '2027-08-12 2027-08-15');
  assert.equal(read('רומא 28.8 - 3.9.27'), '2027-08-28 2027-09-03');
  assert.equal(read('רומא 29/12 עד 2/1'), '2026-12-29 2027-01-02');
  assert.equal(read('רומא 29/12/2026 - 2/1/2027'), '2026-12-29 2027-01-02');
  for (const t of ['רומא 3-4 ימים', 'רומא 12/8', 'רומא 12-15 באוגוסט', 'רומא 30/2 - 3/3', 'רומא 1/8/2020 - 4/8/2020', 'רומא']) assert.equal(read(t), '', t);
});

test('dates the visitor wrote win over the day count, and a gap is said and asked about', async () => {
  const dated: Trip = { ...draft, startDate: '2027-08-12', endDate: '2027-08-14' };
  const spare = destinations.find((d) => d.slug === 'rome')!.places.find((p) => p.category === 'historic' && !draft.days.some((d) => d.placeIds.includes(p.id)))!;
  const more: Block[] = [{ tool: 'add_day', input: { citySlug: 'rome' } }, { tool: 'set_day_places', input: { dayNumber: 4, placeIds: [spare.id] } }];
  const set: Block = { tool: 'set_trip_dates', input: { startDate: '2027-08-12', endDate: '2027-08-20' } };
  const done: Block[] = [{ text: 'בוצע.' }];
  for (const text of ['תוסיפו יום, טסים 12/8/2027 וחוזרים 20/8/2027', 'תוסיפו יום, אנחנו טסים ב-12 באוגוסט 2027 וחוזרים ב-20 באוגוסט']) {
    for (const blocks of [[set, ...more], [...more, set]]) {
      for (const trip of [dated, draft]) {
        for (const before of [[], afterDraft('x').slice(0, -1)] as Msg[][]) {
          resetLimitsForTest();
          script = [blocks, done];
          const turn = await chat([...before, user(text)], { trip });
          assert.deepEqual([turn.trip?.startDate, turn.trip?.endDate, turn.trip?.days.length], ['2027-08-12', '2027-08-20', 4], text);
          assert.ok(turn.text.includes('הם 9 ימים, ובטיול יש 4 ימים. להתאים את מספר הימים לתאריכים?'), turn.text);
          assert.deepEqual(turn.replies, ['להוסיף 5 ימים', 'להשאיר ככה']);
        }
      }
    }
  }
  // Said once when the first message has both, and nothing is asked when they agree
  resetLimitsForTest();
  script = [[build('rome', 5)], done];
  const first = await chat([user('5 ימים ברומא, טסים 12/8/2027 וחוזרים 20/8/2027')]);
  assert.equal(first.trip?.endDate, '2027-08-20');
  assert.equal(first.text.split('?').length, 2, first.text);
  assert.match(first.text, /הם 9 ימים, ובטיול יש 5 ימים/);
  resetLimitsForTest();
  script = [[...more], done];
  const agrees = await chat([user('תוסיפו יום, טסים 12/8/2027 וחוזרים 15/8/2027')], { trip: dated });
  assert.equal(agrees.trip?.endDate, '2027-08-15');
  assert.doesNotMatch(agrees.text, /להתאים את מספר הימים/);
  // Next message: another day inside the dates they wrote does not move them
  resetLimitsForTest();
  script = [[...more], done];
  const next = await chat([user('אשמח שתוסיף עוד יום, מה דעתך?')], { trip: { ...draft, startDate: '2027-08-12', endDate: '2027-08-20' } });
  assert.deepEqual([next.trip?.endDate, next.trip?.days.length], ['2027-08-20', 4]);
});

test('a week in a trip that is over is not the length of this one', async () => {
  const messages = [user('היינו שבוע ביוון, עכשיו בא לנו פראג')];
  assert.equal(statedBrief(messages, null).length, false);
  script = [[build('prague', 3)], [{ text: 'בניתי.' }]];
  const turn = await chat(messages);
  assert.doesNotMatch(turn.text, /ביקשתם/);
});

test('what the visitor dictated stays in the note of a choice day, and the rest of the model note goes', async () => {
  const plan = (notes: string): Block => ({ tool: 'create_trip_full', input: { name: 'טיול', dayPlans: [{ citySlug: 'barcelona', placeIds: ['bcn-montserrat'], notes }] } });
  script = [[plan('נפגשים עם דנה ב-10. עולים ברכבל אל המנזר במונסראט.')], [{ text: 'בניתי.' }]];
  const turn = await chat([user('יום אחד בברצלונה, במונסראט, ותרשום שנפגשים עם דנה ב-10')]);
  const day = turn.trip!.days[0];
  assert.ok(day.optionDay);
  assert.match(day.notes!, /^נפגשים עם דנה ב-10\. /);
  assert.doesNotMatch(day.notes!, /עולים ברכבל אל המנזר/);
  const dest = destinations.find((d) => d.slug === 'barcelona')!;
  const other = withOptionNote({ ...day, placeIds: dayChoice(day, dest)!.options[1].placeIds }, dest);
  assert.match(other.notes!, /^נפגשים עם דנה ב-10\. /);
  assert.notEqual(other.notes, day.notes);
});

test('every agent tool, in every order: dates and days always agree, and the reply says the dates', async () => {
  const dated: Trip = { ...draft, startDate: '2027-08-12', endDate: '2027-08-14' };
  const spare = destinations.find((d) => d.slug === 'rome')!.places.filter((p) => !draft.days.some((d) => d.placeIds.includes(p.id)) && !p.category.startsWith('kosher') && p.category !== 'museum');
  const addDay: Block = { tool: 'add_day', input: { citySlug: 'rome' } };
  const fill = (n: number, at: number): Block => ({ tool: 'set_day_places', input: { dayNumber: n, placeIds: [spare[at].id] } });
  const old: Block = { tool: 'set_trip_dates', input: { startDate: '2027-08-12', endDate: '2027-08-14' } };
  const longer = build('rome', 5);
  const plans: [string, Block[][], number][] = [
    ['add', [[addDay, fill(4, 0), addDay, fill(5, 1)], [{ text: 'בוצע.' }]], 5],
    ['add, then the old dates again', [[addDay, fill(4, 0), addDay, fill(5, 1), old], [{ text: 'בוצע.' }]], 5],
    ['dates first', [[old, addDay, fill(4, 0)], [{ text: 'בוצע.' }]], 4],
    ['dates in a later call', [[addDay, fill(4, 0)], [old], [{ text: 'בוצע.' }]], 4],
    ['remove', [[{ tool: 'remove_day', input: { dayNumber: 3 } }], [{ text: 'בוצע.' }]], 2],
    ['add and remove', [[addDay, fill(4, 0), { tool: 'remove_day', input: { dayNumber: 1 } }], [{ text: 'בוצע.' }]], 3],
    ['whole plan', [[longer, old], [{ text: 'בוצע.' }]], 5],
  ];
  // The answer under a draft, and an ordinary edit; a trip with dates, and one that gets them now
  for (const [name, blocks, days] of plans) {
    for (const [kind, messages] of [
      ['answer', afterDraft('היסטוריה, אבל לא יותר מדי')],
      ['edit', [user('בא לי שתשנה את המסלול כמו שדיברנו, מה דעתך?')]],
    ] as [string, Msg[]][]) {
      if (name === 'whole plan' && kind === 'edit') continue; // another trip, not this one
      for (const trip of [dated, draft]) {
        const text = `${name} / ${kind} / ${trip === dated ? 'dated' : 'undated'}`;
        resetLimitsForTest();
        script = structuredClone(blocks);
        const turn = await chat(messages, { trip });
        assert.equal(turn.trip?.days.length, days, text);
        if (!turn.trip?.startDate) continue;
        covers(turn.trip, text);
        if (trip === dated) assert.equal(turn.trip.startDate, '2027-08-12', text);
        if (days !== 3) assert.ok(turn.text.includes(formatHebrewRange(turn.trip.startDate, turn.trip.endDate)), `${text}: ${turn.text}`);
      }
    }
  }
  // The light route: one tool, one call
  resetLimitsForTest();
  script = [[{ tool: 'remove_day', input: { dayNumber: 3 } }]];
  const light = await chat([user('תמחק את יום 3')], { trip: dated });
  covers(light.trip, 'light');
  assert.ok(light.text.includes(formatHebrewRange('2027-08-12', '2027-08-13')), light.text);
});

test('six days without museums on a dated trip: one call, six days, the new dates', async () => {
  const dated: Trip = { ...draft, startDate: '2027-08-12', endDate: '2027-08-14' };
  const old: Block = { tool: 'set_trip_dates', input: { startDate: '2027-08-12', endDate: '2027-08-14' } };
  for (const answer of [[build('rome', 6)], [build('rome', 3), old], [old], []] as Block[][]) {
    resetLimitsForTest();
    sent = [];
    script = [answer];
    const turn = await chat(afterDraft('שישה ימים, בלי מוזיאונים'), { trip: dated });
    assert.equal(sent.length, 1);
    assert.equal(turn.trip?.days.length, 6);
    assert.equal(turn.trip?.endDate, '2027-08-17');
    assert.ok(turn.text.includes(formatHebrewRange('2027-08-12', '2027-08-17')), turn.text);
    const all = destinations.find((d) => d.slug === 'rome')!.places;
    assert.ok(turn.trip!.days.flatMap((d) => d.placeIds).every((id) => all.find((p) => p.id === id)?.category !== 'museum'));
    assert.deepEqual(turn.trip?.preferences?.interests ?? [], []);
  }
  // Another refusal, or a wish beside this one, still goes to the model's own reading
  for (const t of ['בלי כנסיות', 'בלי מוזיאונים וקניות מאוחר', 'שישה ימים, בלי מוזיאונים גדולים מדי']) {
    assert.equal(isPlainAnswer(t, false), false, t);
  }
});

test('the browser: every edit of the open trip goes through the same rule', () => {
  const src = readFileSync('src/lib/trip/TripContext.tsx', 'utf8');
  assert.match(src, /\{ \.\.\.datesFollowDays\(t, fn\(t\)\), updatedAt/);
  // No screen changes the days around it
  const files = readdirSync('src', { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.tsx') && !f.endsWith('TripContext.tsx'));
  for (const f of files) assert.doesNotMatch(readFileSync(`src/${f}`, 'utf8'), /upsertTrip\(\{[^}]*\bdays\b/, f);
});

/* ---------- The level 4 question ---------- */

const withSwitch = async (run: () => Promise<void>) => {
  setConfirmLevel4ForTest(true);
  try {
    await run();
  } finally {
    setConfirmLevel4ForTest(null);
  }
};

test('the switch is on, as the owner decided, and off would mean nothing is asked anywhere', () => {
  assert.equal(CONFIRM_LEVEL_4, true);
  assert.deepEqual(severeAmong(SEVERE_SLUGS), [...SEVERE_SLUGS]);
  setConfirmLevel4ForTest(false);
  try {
    assert.deepEqual(severeAmong(SEVERE_SLUGS), []);
  } finally {
    setConfirmLevel4ForTest(null);
  }
});

test('the list the browser holds is the official one', () => {
  const official4 = destinations.filter((d) => isLevel4(isoOfFlag(d.flag), d.center)).map((d) => d.slug);
  assert.deepEqual([...SEVERE_SLUGS], official4.sort());
});

test('on: the warning and two buttons with no model call, and the trip only after the tap', () =>
  withSwitch(async () => {
    const asked = await chat([user('4 ימים בסיני')]);
    assert.equal(sent.length, 0);
    assert.equal(asked.trip, null);
    assert.match(asked.text, /ברמה 4[\s\S]*לבנות לשם מסלול בכל זאת\?$/);
    assert.deepEqual(asked.replies, [BUILD_ANYWAY, OTHER_PLACE]);
    const before: Msg[] = [user('4 ימים בסיני'), { role: 'assistant', content: asked.text }];

    script = [[build('sinai', 4)]];
    const yes = await chat([...before, user(BUILD_ANYWAY)]);
    assert.equal(yes.trip?.days.length, 4);
    assert.match(contextOf(sent[0]) + JSON.stringify(sent[0].messages), /WARNING CONFIRMED/);

    const other = await chat([...before, user(OTHER_PLACE)]);
    assert.equal(other.trip, null);
    assert.equal(other.replies.length, 4);
    // Typing the words with no warning above them is not a yes
    const forged = await chat([user('4 ימים בסיני'), { role: 'assistant', content: 'לבנות?' }, user(BUILD_ANYWAY)]);
    assert.equal(forged.trip, null);
  }));

test('on: every level 4 country asks first, mixed trips too, and both answers lead somewhere', async () => {
  const messages = ['4 ימים בסיני', 'טיול לטורקיה', 'שבוע בירדן', 'טיול למלזיה', '5 ימים בעומאן', 'שבוע בפטרה ובאתונה', 'שבוע בעומאן ודובאי'];
  for (const text of messages) {
    resetLimitsForTest();
    sent = [];
    const asked = await chat([user(text)]);
    assert.equal(sent.length, 0, text);
    assert.equal(asked.trip, null, text);
    assert.deepEqual(asked.replies, [BUILD_ANYWAY, OTHER_PLACE], text);
    const before: Msg[] = [user(text), { role: 'assistant', content: asked.text }];
    for (const no of [OTHER_PLACE, 'לא']) {
      const refused = await chat([...before, user(no)]);
      assert.equal(refused.trip, null, text);
      assert.equal(refused.replies.length, 4, text);
      // One of the offered places opens at once, with no second question
      const slug = destinations.find((d) => d.name === refused.replies[0])!.slug;
      resetLimitsForTest();
      script = [[build(slug, 3)]];
      const next = await chat([...before, user(no), { role: 'assistant', content: refused.text }, user(refused.replies[0])]);
      assert.deepEqual(next.trip?.citySlugs, [slug], text);
    }
    const places = conversationPlaces([user(text)]);
    const slugs = [...places.cities, ...destinations.filter((d) => places.countries.includes(d.countrySlug)).map((d) => d.slug)].slice(0, 2);
    script = [[{ tool: 'create_trip_full', input: { name: 'טיול', dayPlans: slugs.flatMap((s) => stops(s, 2)) } }]];
    resetLimitsForTest();
    const yes = await chat([...before, user('כן')]);
    assert.deepEqual(yes.trip?.citySlugs, slugs, text);
    // The answer under the draft does not bring the question back
    script = [[]];
    const more = await chat([...before, user('כן'), { role: 'assistant', content: yes.text }, user('כמה חברים')], { trip: yes.trip! });
    assert.ok(!more.replies.includes(BUILD_ANYWAY), text);
  }
});

test('on: a trip to Turkey that was saved before is edited with no question', async () => {
  const saved: Trip = { ...draft, id: 'old', citySlugs: ['cappadocia'], days: stops('cappadocia', 3).map((d, i) => ({ id: `t${i}`, ...d })) };
  const extra = destinations.find((d) => d.slug === 'cappadocia')!.places.filter((p) => !p.category.startsWith('kosher'))[5].id;
  script = [[{ tool: 'add_place', input: { dayNumber: 1, placeId: extra } }], [{ text: 'הוספתי.' }]];
  const turn = await chat([user('אשמח שתוסיף עוד מקום ליום הראשון, מה דעתך?')], { trip: saved });
  assert.ok(turn.trip?.days[0].placeIds.includes(extra));
  assert.doesNotMatch(turn.text, /בכל זאת/);
});

test('on: a place the model chose, or adds to an open trip, waits for the tap too', () =>
  withSwitch(async () => {
    const heavy = 'אשמח שנצרף גם את פטרה למסלול, מה דעתך?';
    script = [[{ tool: 'add_day', input: { citySlug: 'petra' } }]];
    const added = await chat([user(heavy)], { trip: draft });
    assert.deepEqual(added.replies, [BUILD_ANYWAY, OTHER_PLACE]);
    assert.ok(!added.trip || added.trip.days.every((d) => d.citySlug !== 'petra'));
    // The quick route for small edits ends in the same question
    script = [[{ tool: 'add_day', input: { citySlug: 'petra' } }], [{ tool: 'add_day', input: { citySlug: 'petra' } }]];
    const light = await chat([user('תוסיף יום בפטרה')], { trip: draft });
    assert.deepEqual(light.replies, [BUILD_ANYWAY, OTHER_PLACE]);
  }));

test('on: the quick planner refuses on the server until the warning was confirmed', () =>
  withSwitch(async () => {
    const post = (extra: object) =>
      generate(
        new Request('http://localhost/api/generate-trip', {
          method: 'POST',
          headers: { 'x-forwarded-for': '10.0.0.9' },
          body: JSON.stringify({ prefs: { citySlugs: ['sinai'], totalDays: 3 }, ...extra }),
        }),
      );
    assert.equal((await post({})).status, 409);
    assert.equal((await post({ warningConfirmed: true })).status, 200);
    setConfirmLevel4ForTest(false);
    assert.equal((await post({})).status, 200);
  }));

test('an imported map: each point is placed in its country, and near a border it is not guessed', () => {
  const at = (lat: number, lng: number) => severeCountriesOf([{ lat, lng }]);
  assert.deepEqual(at(30.3285, 35.4444), ['JO'], 'Petra');
  assert.deepEqual(at(29.527, 35.007), ['JO'], 'Aqaba');
  assert.deepEqual(at(28.5091, 34.5136), ['EG'], 'the beach in Dahab');
  assert.deepEqual(at(41.0086, 28.9802), ['TR'], 'Istanbul');
  assert.deepEqual(at(3.1579, 101.7116), ['MY'], 'Kuala Lumpur');
  for (const [lat, lng, name] of [
    [29.5581, 34.9482, 'Eilat'], [29.5038, 34.9177, 'the Coral Beach in Eilat'], [33.2796, 35.5786, 'Metula'], [33.093, 35.105, 'Rosh HaNikra'],
    [32.9925, 35.6906, 'Katzrin'], [31.7767, 35.2345, 'Jerusalem'], [1.4437, 103.7858, 'north Singapore'],
    [36.4412, 28.2225, 'Rhodes'], [41.9028, 12.4964, 'Rome'], [35.1856, 33.3823, 'Nicosia'], [13.7563, 100.5018, 'Bangkok'],
  ] as const) {
    assert.deepEqual(at(lat, lng), [], name);
  }
  assert.deepEqual(severeCountriesOf([{ lat: 41.9, lng: 12.5 }, { lat: 30.3285, lng: 35.4444 }]), ['JO']);
  // A country that joins level 4 needs an outline: scripts/build-severe-outlines.mjs
  const level4 = Object.entries(official.nsc.countries).filter(([, v]) => v.level.includes(4)).map(([iso]) => iso);
  assert.deepEqual(level4.filter((iso) => !(iso in outlines)), []);
});

test('the import answers with the warnings, and only while the switch is on', () => {
  const points = [{ lat: 30.3285, lng: 35.4444 }];
  assert.match(importWarnings(points)[0], /^ירדן: .*ברמה 4/);
  assert.deepEqual(importWarnings([{ lat: 41.9, lng: 12.5 }]), []);
  setConfirmLevel4ForTest(false);
  try {
    assert.deepEqual(importWarnings(points), []);
  } finally {
    setConfirmLevel4ForTest(null);
  }
});

test('every button that puts a place into a trip asks first', () => {
  const files = readdirSync('src', { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.tsx') && !f.endsWith('TripContext.tsx'));
  const opens = files.filter((f) => /createTripFrom\(|\.addDay\(slug\)|addPlace\(citySlug/.test(readFileSync(`src/${f}`, 'utf8')));
  assert.ok(opens.length >= 9);
  opens.push('components/ImportMapModal.tsx');
  for (const f of opens) {
    assert.match(readFileSync(`src/${f}`, 'utf8'), /await confirmSevere\(/, f);
  }
});

test('every button offered, on every catalog destination, changes the trip and keeps it valid', () => {
  const contexts: [string, boolean][] = [
    ['מסלול ב', false],
    ['4 ימים ב', false],
    ['4 ימים, זוג, ב', false],
    ['4 ימים עם תינוק ב', false],
    ['4 ימים, זוג, ב', true],
    ['4 ימים, זוג, אוהבים אוכל, בלי מוזיאונים, ב', false],
  ];
  const wrong: string[] = [];
  let offered = 0;
  for (const d of destinations) {
    const sights = d.places
      .filter((p) => !p.category.startsWith('kosher'))
      .sort((a, z) => Number(Boolean(z.mustSee)) - Number(Boolean(a.mustSee)));
    // Shaped like a model draft: the best known places first, four a day
    const days = [0, 1, 2, 3]
      .map((i) => ({ id: `d${i}`, citySlug: d.slug, placeIds: sights.slice(i * 4, i * 4 + 4).map((p) => p.id) }))
      .filter((x) => x.placeIds.length > 0);
    const placeOf = (id: string) => d.places.find((p) => p.id === id);
    const busiest = (t: Trip) =>
      Math.max(...t.days.map((x) => x.placeIds.filter((id) => !placeOf(id)?.category.startsWith('kosher')).length));
    for (const [say, kosher] of contexts) {
      const asked: Msg[] = [user(`${say}${d.name}`)];
      const before = tidyDraft(
        { id: 't', name: d.name, citySlugs: [d.slug], days, createdAt: 1, ...(kosher ? { preferences: { kosher } } : {}) },
        asked,
      );
      const next = draftFollowUp(statedBrief(asked, before), before.days.length, wantsRelaxed(asked, before), (r) =>
        buttonWorks(before, asked, r),
      );
      for (const reply of next?.replies ?? []) {
        offered++;
        const said: Msg[] = [...asked, { role: 'assistant', content: next!.question }, user(reply)];
        // What the model may send back: nothing, the same trip shuffled, or most of it lost
        for (const got of [null, { ...before, days: [...before.days].reverse() }, { ...before, days: before.days.slice(0, 1) }]) {
          const after = settleAnswer(before, got, said);
          const ids = after.days.flatMap((x) => x.placeIds);
          const relaxed = wantsRelaxed(said, after);
          const limit = /עמוס/.test(reply) ? 6 : relaxed ? 3 : 4;
          const faults = [
            after.days.length !== (requestedDays(reply) ?? before.days.length) && 'days',
            after.days.some((x) => x.placeIds.length === 0) && 'empty day',
            new Set(ids).size !== ids.length && 'a place twice',
            ids.some((id) => !placeOf(id)) && 'unknown place',
            busiest(after) > limit && 'pace',
            !answersDraft(said, before) && 'not recognised',
            /נשאר כמו שהיה/.test(answerSummary(before, after, said)) && 'nothing changed',
            kosher &&
              ids.some((id) => !before.days.some((x) => x.placeIds.includes(id)) && ['cafe', 'food'].includes(placeOf(id)!.category) && placeOf(id)!.kosherStatus !== 'kosher') &&
              'not kosher',
          ].filter(Boolean);
          if (faults.length > 0) wrong.push(`${d.slug} "${reply}": ${faults.join(', ')}`);
        }
      }
    }
  }
  assert.ok(offered > destinations.length * 6, `${offered} buttons`);
  assert.deepEqual(wrong, []);
});

test('good food for a trip with a baby: offered only where it really brings food in', async () => {
  let offered = 0;
  for (const slug of ['paris', 'rome', 'vienna', 'berlin', 'budapest', 'bled', 'queenstown', 'plitvice', 'reykjavik']) {
    const dest = destinations.find((d) => d.slug === slug)!;
    const isFood = (id: string) => {
      const p = dest.places.find((x) => x.id === id)!;
      return ['cafe', 'food', 'market'].includes(p.category) || p.tags?.includes('foodie') === true;
    };
    const sights = dest.places.filter((p) => !p.category.startsWith('kosher') && !isFood(p.id));
    const days = [0, 1].map((i) => ({ citySlug: slug, placeIds: sights.slice(i * 3, i * 3 + 3).map((p) => p.id) }));
    resetLimitsForTest();
    script = [[{ tool: 'create_trip_full', input: { name: 'טיול', dayPlans: days } }]];
    const first = user(`יומיים ב${dest.name}, זוג עם תינוק`);
    const turn = await chat([first]);
    if (!turn.replies.includes('אוכל טוב')) continue;
    offered++;
    const after = settleAnswer(turn.trip!, null, [first, { role: 'assistant', content: turn.text }, user('אוכל טוב')]);
    assert.ok(after.days.some((d) => d.placeIds.some(isFood)), `${slug}: the button changes nothing`);
    assert.ok(after.days.every((d) => d.placeIds.length <= 3), slug);
  }
  assert.ok(offered >= 1 && offered < 9, String(offered));
});

test('every button we offer is recognised as an answer', () => {
  const all = [true, false].flatMap((length) =>
    [true, false].flatMap((party) =>
      [true, false].flatMap((pace) =>
        [true, false].flatMap((interests) => draftFollowUp({ length, party, pace, interests }, 4) ?? []),
      ),
    ),
  );
  for (const f of all) {
    assert.ok(f.replies.length >= 2 && f.replies.length <= 4);
    for (const reply of f.replies) {
      assert.ok(reply.length <= 30);
      const convo = [user('רומא'), { role: 'assistant', content: `בניתי. ${f.question}` }, user(reply)];
      assert.equal(answersDraft(convo, draft), true, reply);
    }
  }
});

test('an ordinary edit, another city or an unrelated reply is not an answer', () => {
  for (const t of ['תוסיף את הקולוסיאום ליום 2', '5 ימים בפריז', 'מה מזג האוויר?', 'תודה']) {
    assert.equal(answersDraft(afterDraft(t), draft), false, t);
  }
  assert.equal(answersDraft(afterDraft('5 ימים'), null), false);
  assert.equal(
    answersDraft([user('רומא'), { role: 'assistant', content: 'בניתי.' }, user('5 ימים')], draft),
    false,
    'without our question a rebuild must not overwrite the trip',
  );
});

/* ---------- Names and lengths ---------- */

test('every destination and country is recognised by its own name', () => {
  for (const d of destinations) assert.ok(namedPlaces(`טיול: ${d.name}`).cities.includes(d.slug), d.name);
  for (const c of countries) {
    const named = namedPlaces(`טיול: ${c.name}`);
    // A city-state is found as its city
    assert.ok(named.countries.includes(c.slug) || named.cities.length > 0, c.name);
  }
});

test('what people type is read as the right place, and ordinary words as none', () => {
  const rows: [string, string[], string[]][] = [
    ['טיול של 3 ימים לרומא', ['rome'], []],
    ['וינה ובודפשט', ['vienna', 'budapest'], []],
    ['רומא, איטליה', ['rome'], []],
    ['צפון איטליה עם רכב', [], ['italy']],
    ['רוטרדם', ['south-holland'], []],
    ['טיול לטוקיו', ['tokyo'], []],
    ['ארה"ב 3 שבועות', [], ['usa']],
    ['טיול לדרום אמריקה', [], []],
    ['טיול בצפון', [], []],
    ['מלון קרוב למרכז עם בריכה', [], []],
  ];
  for (const [text, cities, named] of rows) assert.deepEqual(namedPlaces(text), { cities, countries: named }, text);
  // None of the site's own suggestions names a place, so none may be built without asking
  for (const c of CHIP_POOL) assert.equal(wantsDraft([user(c.fill ?? c.text)]), false, c.text);
});

test('a misspelling is offered to the model as a possibility, never as an order', () => {
  assert.match(firstDraftBlock([user('ברצלונא 3 ימים')], null), /may be a misspelling of ברצלונה/);
});

test('the default length fits the destination', () => {
  const days = (text: string) => defaultTripDays(namedPlaces(text));
  assert.equal(days('רומא'), 4);
  assert.equal(days('ליסבון'), 3);
  assert.equal(days('ניו יורק'), 7);
  assert.equal(days('וינה ובודפשט'), 6);
  assert.equal(days('איטליה'), 7);
  assert.equal(days('יפן'), 10);
  // The build tool refuses more than 21 days, and a guess should be nowhere near it
  for (const d of destinations) assert.ok(days(d.name) >= 3 && days(d.name) <= 12, d.name);
});

/* ---------- The cache ---------- */

test('per-message facts stay out of the cached part, and a second call extends the first', async () => {
  const strip = (v: unknown) => JSON.stringify(v, (k, x) => (k === 'cache_control' ? undefined : x));
  script = [[build('rome', 3)], [{ text: 'בניתי.' }], [build('rome', 4)]];
  await chat([user('טיול של 3 ימים לרומא, צריך ויזה?')]);
  await chat([user('רומא')]);
  assert.equal(strip(sent[1].system), strip(sent[0].system));
  assert.equal(strip(sent[1].messages.slice(0, 1)), strip(sent[0].messages));
  assert.equal(strip(sent[2].system), strip(sent[0].system), 'two different first messages, one system');
  assert.equal(strip(sent[2].tools), strip(sent[0].tools));
  assert.equal(sent[0].max_tokens, 4096, 'a whole trip must not be cut off and paid for twice');
});

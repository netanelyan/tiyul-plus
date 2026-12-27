/**
 * The first message, through the real `/api/chat` route with a scripted model.
 *
 * What is checked is what the server owns: which facts the model is handed, what
 * goes under the draft, that a trip to a place nobody named does not run, that the
 * answer changes the same trip, and that all of it takes two calls on an unchanged
 * cached prefix. Whether the real model builds when told to is a question for
 * `scripts/eval-first-message.mjs`, which costs money and is run by hand.
 */
import { afterEach, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { POST } from '@/app/api/chat/route';
import { countries } from '@/data/countries';
import { destinations } from '@/data/destinations';
import { CHIP_POOL } from '@/lib/promptChips';
import type { Trip } from '@/lib/trip/types';
import { resetLimitsForTest } from './limits';
import {
  DRAFT_QUESTIONS,
  answersDraft,
  asksForTrip,
  asksOnly,
  defaultTripDays,
  draftFollowUp,
  firstDraftBlock,
  namedPlaces,
  placesWithWarning,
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
  globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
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
}
type Msg = { role: 'user' | 'assistant'; content: string };

async function chat(messages: Msg[], extra: { trip?: Trip; kosher?: boolean; freeChat?: boolean } = {}): Promise<Turn> {
  const res = await POST(
    new Request('http://localhost/api/chat', {
      method: 'POST',
      headers: { 'x-forwarded-for': '10.0.0.1' },
      body: JSON.stringify({ messages, ...extra }),
    }),
  );
  const turn: Turn = { text: '', trip: null, replies: [] };
  for (const line of (await res.text()).split('\n')) {
    if (!line.startsWith('data:')) continue;
    const e = JSON.parse(line.slice(5));
    if (e.type === 'text') turn.text += e.text;
    if (e.type === 'trip') turn.trip = e.trip;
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

test('"3 days in Rome" becomes a trip in two calls, with the assumptions and one question under it', async () => {
  script = [[build('rome', 3)], [{ text: 'בניתי שלושה ימים ברומא, מהמרכז העתיק החוצה.' }]];
  const turn = await chat([user('טיול של 3 ימים לרומא')]);
  assert.equal(sent.length, 2);
  assert.equal(turn.trip?.days.length, 3);
  assert.ok(turn.text.endsWith('בינתיים הלכתי על זוג וקצב בינוני. מי נוסע?'), turn.text);
  assert.equal(turn.text.split('?').length - 1, 1, 'one question');
  assert.deepEqual(turn.replies, ['משפחה עם ילדים', 'כמה חברים', 'נוסעים לבד']);
  assert.equal(turn.trip?.preferences?.party, undefined, 'an assumption is not stored as a preference');
});

test('no length: the server picks one, says it, and asks about it', async () => {
  script = [[build('rome', 4)], [{ text: 'בניתי לכם את רומא.' }]];
  const turn = await chat([user('רומא')]);
  assert.match(contextOf(sent[0]), /Length: not stated\. Build 4 days/);
  assert.ok(turn.text.endsWith('בינתיים הלכתי על 4 ימים, זוג וקצב בינוני. כמה ימים יש לכם?'), turn.text);
  assert.deepEqual(turn.replies, ['3 ימים', '5 ימים', '7 ימים']);
});

test('everything was said: nothing is assumed and nothing is asked', async () => {
  script = [[build('rome', 3)], [{ text: 'בניתי.' }]];
  const turn = await chat([user('3 ימים ברומא, זוג, קצב רגוע, אוכל והיסטוריה')]);
  assert.equal(turn.text, 'בניתי.');
  assert.deepEqual(turn.replies, []);
});

test('if the model asked something itself, a second question is not added', async () => {
  script = [[build('rome', 3)], [{ text: 'בניתי. יש לכם רכב?' }]];
  const turn = await chat([user('טיול של 3 ימים לרומא')]);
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
  script = [[build('rome', 4)], [{ text: 'בניתי.' }]];
  const turn = await chat([user('משהו רומנטי'), { role: 'assistant', content: 'רומא או פריז?' }, user('רומא')]);
  assert.equal(turn.trip?.days.length, 4);
});

test('a plain yes to a place the agent named earlier is not blocked', async () => {
  script = [[build('rome', 4)], [{ text: 'בניתי.' }]];
  const turn = await chat([user('משהו רומנטי'), { role: 'assistant', content: 'רומא מתאימה. לבנות?' }, user('כן')]);
  assert.equal(turn.trip?.days.length, 4);
});

test('a region the catalog does not know by name passes on the second try, in the same turn', async () => {
  script = [[build('sofia', 4)], [build('sofia', 4)], [{ text: 'בניתי.' }]];
  const turn = await chat([user('טיול לבלקן')]);
  assert.equal(turn.trip?.days.length, 4);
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

test('a place with a warning in our data: the model is told to open with it', async () => {
  assert.deepEqual(placesWithWarning(['rome', 'sinai', 'palawan-el-nido-coron']), ['סיני']);
  script = [[build('sinai', 4)], [{ text: 'קראו קודם את אזהרת המסע לסיני. בניתי ארבעה ימים.' }]];
  await chat([user('סיני')]);
  assert.match(toolResults(sent[1])[0].content!, /אזהרת מסע או מגבלת כניסה[^.]*\. זה המשפט הראשון/);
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
  script = [[build('rome', 5)], [{ text: 'הוספתי יומיים.' }]];
  const turn = await chat(afterDraft('5 ימים'), { trip: draft });
  assert.match(contextOf(sent[0]) + JSON.stringify(sent[0].messages), /DRAFT ANSWER/);
  assert.equal(turn.trip?.id, 'draft-1');
  assert.equal(turn.trip?.days.length, 5);
  assert.equal(turn.text, 'הוספתי יומיים.', 'one question per draft - the answer does not bring another');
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
  assert.match(firstDraftBlock([user('בריחה מהחום')], null), /ordinary word, ignore/);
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

test('per-message facts stay out of the cached part, and the second call extends the first', async () => {
  const strip = (v: unknown) => JSON.stringify(v, (k, x) => (k === 'cache_control' ? undefined : x));
  script = [[build('rome', 3)], [{ text: 'בניתי.' }], [build('rome', 4)], [{ text: 'בניתי.' }]];
  await chat([user('טיול של 3 ימים לרומא')]);
  await chat([user('רומא')]);
  assert.equal(strip(sent[1].system), strip(sent[0].system));
  assert.equal(strip(sent[1].messages.slice(0, 1)), strip(sent[0].messages));
  assert.equal(strip(sent[2].system), strip(sent[0].system), 'two different first messages, one system');
  assert.equal(strip(sent[2].tools), strip(sent[0].tools));
  assert.equal(sent[0].max_tokens, 4096, 'a whole trip must not be cut off and paid for twice');
});

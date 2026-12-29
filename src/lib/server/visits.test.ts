/**
 * The visit counter, from the request to what would reach the database.
 *
 * Three promises are held here: the number is honest, nothing personal is
 * written, and a stranger cannot fill the table or break a page.
 */
import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { POST } from '@/app/api/events/route';
import { resetLimitsForTest } from '@/lib/server/limits';
import { DETAIL_DAYS, addressGroup, isBot, readVisits, resetVisitsForTest } from '@/lib/server/visits';
import { SOURCES, pageKey, sourceKey } from '@/lib/visitKeys';
import { addDays, sumSpan } from '@/lib/visitMath';

const ENV = ['SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY', 'CHAT_REQUIRE_ORIGIN'] as const;
const saved: Record<string, string | undefined> = {};
const realFetch = globalThis.fetch;
const realNow = Date.now;
const RealDate = Date;

const PHONE =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 19_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/19.1 Mobile/15E148 Safari/604.1';
const LAPTOP =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36';

interface Call {
  url: string;
  method: string;
  body: Record<string, unknown>;
  raw: string;
}
let calls: Call[] = [];
let respond: () => Promise<Response> = async () => new Response(null, { status: 204 });

beforeEach(() => {
  for (const k of ENV) saved[k] = process.env[k];
  process.env.SUPABASE_URL = 'https://db.example';
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'sb_secret_service';
  delete process.env.CHAT_REQUIRE_ORIGIN;
  calls = [];
  respond = async () => new Response(null, { status: 204 });
  globalThis.fetch = (async (input: string | URL | Request, init: RequestInit = {}) => {
    const raw = String(init.body ?? '');
    calls.push({ url: String(input), method: init.method ?? 'GET', body: raw ? JSON.parse(raw) : {}, raw });
    return respond();
  }) as typeof fetch;
  resetLimitsForTest();
  resetVisitsForTest();
});

afterEach(() => {
  for (const k of ENV) {
    if (saved[k] === undefined) delete process.env[k];
    else process.env[k] = saved[k];
  }
  globalThis.fetch = realFetch;
  globalThis.Date = RealDate;
  Date.now = realNow;
});

interface From {
  ip?: string;
  ua?: string;
  headers?: Record<string, string>;
}

async function send(body: unknown, { ip = '203.0.113.7', ua = PHONE, headers = {} }: From = {}): Promise<Response> {
  const res = await POST(
    new Request('https://www.tiyulplus.com/api/events', {
      method: 'POST',
      headers: {
        origin: 'https://www.tiyulplus.com',
        host: 'www.tiyulplus.com',
        'x-forwarded-for': ip,
        'user-agent': ua,
        ...headers,
      },
      body: typeof body === 'string' ? body : JSON.stringify(body),
    }),
  );
  await new Promise((r) => setImmediate(r));
  return res;
}

const bumps = () => calls.filter((c) => c.url.endsWith('/rpc/bump_visit'));
const total = (kind: string) => bumps().filter((c) => (c.body.p_kinds as string[]).includes(kind)).length;
const arrive = (from?: From, page = '/', source = 'direct') => send({ kind: 'view', page, from: source }, from);

/** Moves the clock, for the code that uses `new Date()` and `Date.now()` */
function travel(ms: number) {
  const now = realNow() + ms;
  globalThis.Date = class extends RealDate {
    constructor(...args: ConstructorParameters<typeof Date> | []) {
      super(...((args.length ? args : [now]) as [number]));
    }
    static now() {
      return now;
    }
  } as DateConstructor;
}

/* ---------- Counting ---------- */

test('one person who opens three pages is one visitor and three page views', async () => {
  await arrive(undefined, '/destinations/rome', 'google');
  await send({ kind: 'view', page: '/chat' });
  await arrive(undefined, '/', 'direct');
  assert.equal(total('visitor'), 1);
  assert.equal(total('page_view'), 3);
  assert.deepEqual(bumps().map((c) => c.body.p_source), ['google', null, null]);
  assert.deepEqual(bumps().map((c) => c.body.p_page), ['/destinations/rome', '/chat', '/']);
});

test('another address or another browser is another visitor', async () => {
  await arrive();
  await arrive({ ip: '203.0.113.8' });
  await arrive({ ua: LAPTOP });
  assert.equal(total('visitor'), 3);
});

test('a restart in the middle of a visit does not make a new visitor', async () => {
  await arrive();
  resetVisitsForTest();
  await send({ kind: 'view', page: '/chat' });
  assert.equal(total('visitor'), 1);
  assert.equal(total('page_view'), 2);
});

test('the next day the same person counts again, under a new random key', async () => {
  const state = () => (globalThis as { __tiyulVisits?: { key: Buffer; seen: Set<string> } }).__tiyulVisits!;
  await arrive();
  const before = state();
  const key = before.key.toString('hex');
  const seen = [...before.seen];
  travel(24 * 60 * 60_000);
  await arrive();
  assert.equal(total('visitor'), 2);
  assert.notEqual(state().key.toString('hex'), key);
  assert.equal(state().seen.size, 1);
  assert.ok(!seen.some((h) => state().seen.has(h)), 'yesterday must not be linkable to today');
});

test('each funnel step counts once a day per visitor, and a built trip was started', async () => {
  await arrive();
  await send({ kind: 'trip_started' });
  await send({ kind: 'trip_started' });
  await send({ kind: 'login_opened' });
  await send({ kind: 'login_opened' });
  await send({ kind: 'trip_created' });
  await send({ kind: 'trip_created' });
  await send({ kind: 'trip_created' }, { ip: '203.0.113.9' });
  assert.equal(total('trip_started'), 2);
  assert.equal(total('trip_built'), 2);
  assert.equal(total('login_opened'), 1);
  // The older counter of trips is untouched: it counts trips, not people
  assert.equal(calls.filter((c) => c.url.endsWith('/rpc/bump_event')).length, 3);
});

test('a click on a product counts once a day per visitor, by product and screen, and is not a page view', async () => {
  const click = (item: unknown, place: unknown, from?: From) => send({ kind: 'gear_click', item, place }, from);
  await click('adapter-G', 'trip');
  await click('adapter-G', 'trip');
  await click('adapter-G', 'gear');
  await click('adapter-G', 'trip', { ip: '203.0.113.9' });
  const names = bumps().map((c) => c.body.p_page as string);
  assert.deepEqual(names, ['/gear/go/trip/adapter-g', '/gear/go/gear/adapter-g', '/gear/go/trip/adapter-g']);
  // The shape the database function accepts; anything else would be stored as 'other'
  for (const n of names) assert.match(n, /^[a-z0-9/_-]{1,80}$/);
  for (const c of bumps()) assert.deepEqual([c.body.p_kinds, c.body.p_source], [[], null]);

  calls = [];
  for (const [item, place] of [['rolex', 'trip'], ['constructor', 'trip'], ['gloves', 'home'], [undefined, undefined]]) {
    await click(item, place);
  }
  // And a page view cannot pretend to be a click
  await send({ kind: 'view', page: '/gear/go/trip/gloves' });
  assert.deepEqual(bumps().map((c) => c.body.p_page), ['/gear']);
});

test('the in-app browser of a social app names the source when the address is missing', async () => {
  await arrive({ ua: `${PHONE} Instagram 400.0.0` });
  assert.equal(bumps()[0].body.p_source, 'instagram');
});

/* ---------- Who is not counted ---------- */

test('bots, previews, monitors and prefetches are not counted', async () => {
  for (const ua of [
    'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)',
    'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/143.0.0.0 Safari/537.36',
    'facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)',
    'WhatsApp/2.24.1.78 A and some more text',
    'Mozilla/5.0+(compatible; UptimeRobot/2.0; http://www.uptimerobot.com/)',
    'curl/8.9.1',
    '',
  ]) {
    await arrive({ ua });
  }
  await arrive({ headers: { 'sec-purpose': 'prefetch;prerender' } });
  assert.equal(calls.length, 0);
});

test('real phones are not mistaken for bots', () => {
  assert.equal(isBot(PHONE), false);
  assert.equal(isBot(LAPTOP), false);
  assert.equal(isBot('Mozilla/5.0 (Linux; Android 14; CUBOT KINGKONG 9) AppleWebKit/537.36 Chrome/143 Mobile'), false);
});

test('our own screens are not counted', async () => {
  await arrive(undefined, '/admin');
  await arrive(undefined, '/tiktok/connect');
  assert.equal(calls.length, 0);
});

test('the browser that opened the admin page reports nothing', () => {
  const src = readFileSync(join(process.cwd(), 'src/lib/events.ts'), 'utf8');
  const fn = src.slice(src.indexOf('function sendVisit'), src.indexOf('function whenSettled'));
  assert.match(fn, /if \(suppressedLocal\(\)/);
});

/* ---------- Privacy ---------- */

test('nothing about the person reaches the database', async () => {
  await send(
    {
      kind: 'view',
      page: '/join/grabcdefghjkmn?token=SECRET#access_token=SECRET',
      from: 'https://mail.example.com/SECRET',
      trip: 'SECRET',
      email: 'secret@example.com',
    },
    { headers: { authorization: 'Bearer SECRET', 'x-client-id': 'secretsecretsecret', cookie: 'a=SECRET' } },
  );
  assert.deepEqual(Object.keys(bumps()[0].body).sort(), ['p_day', 'p_kinds', 'p_page', 'p_source']);
  const { p_day, ...rest } = bumps()[0].body;
  assert.match(String(p_day), /^\d{4}-\d{2}-\d{2}$/);
  assert.deepEqual(rest, { p_kinds: ['page_view', 'visitor'], p_page: '/join', p_source: 'other' });
  // Not even a question to the sign-in service about who this is
  assert.ok(calls.every((c) => !c.url.includes('/auth/')));
  const sent = calls.map((c) => c.url + c.raw).join('\n');
  for (const word of ['203.0.113.7', 'iPhone', 'SECRET', 'secret', 'grabcdefghjkmn']) {
    assert.ok(!sent.replaceAll('sb_secret_service', '').includes(word), `${word} reached the database`);
  }
});

test('the page and source rows are deleted after 90 days, once a day', async () => {
  await arrive();
  await send({ kind: 'view', page: '/chat' });
  const deletes = calls.filter((c) => c.method === 'DELETE');
  assert.equal(deletes.length, 1);
  const cutoff = addDays(new Date().toISOString().slice(0, 10), -DETAIL_DAYS);
  assert.ok(deletes[0].url.endsWith(`/site_visits?kind=in.(page,source)&day=lt.${cutoff}`), deletes[0].url);
});

test('an address is reduced to a page name before it is sent', () => {
  assert.equal(pageKey('/t/abc123'), '/t');
  assert.equal(pageKey('/join/grabcdefghjkmn'), '/join');
  assert.equal(pageKey('/u/6f1c-uuid'), '/u');
  assert.equal(pageKey('/trips/my-trip'), '/trips');
  assert.equal(pageKey('/itinerary/rome/3'), '/itinerary/rome');
  assert.equal(pageKey('/wp-login.php'), 'other');
  assert.equal(pageKey('/chat?q=private'), '/chat');
  assert.equal(pageKey('/admin'), null);
});

test('a referring address is reduced to a name from the list', () => {
  const own = 'www.tiyulplus.com';
  assert.equal(sourceKey('https://www.google.co.il/search?q=private', own), 'google');
  assert.equal(sourceKey('https://l.instagram.com/?u=x', own), 'instagram');
  assert.equal(sourceKey('https://mail.google.com/', own), 'email');
  assert.equal(sourceKey('https://gemini.google.com/app', own), 'gemini');
  assert.equal(sourceKey('https://intranet.somebody.example/private', own), 'other');
  assert.equal(sourceKey('https://notgoogle.com.evil.example/', own), 'other');
  assert.equal(sourceKey('', own), 'direct');
  assert.equal(sourceKey('', own, '?utm_source=whatsapp&q=private'), 'whatsapp');
  assert.equal(sourceKey('', own, '?utm_source=private-name'), 'direct');
  // From inside the site, with or without www, is not an arrival
  assert.equal(sourceKey('https://www.tiyulplus.com/chat', own, '?utm_source=share'), null);
  assert.equal(sourceKey('https://tiyulplus.com/', own), null);
});

/* ---------- Abuse ---------- */

test('made-up pages and sources all land in one row', async () => {
  for (let i = 0; i < 20; i++) await arrive({ ip: `198.51.100.${i}` }, `/destinations/made-up-${i}`, `site-${i}`);
  assert.deepEqual([...new Set(bumps().map((c) => c.body.p_page))], ['other']);
  assert.deepEqual([...new Set(bumps().map((c) => c.body.p_source))], ['other']);
});

test('one address cannot flood the counter or invent a crowd', async () => {
  for (let i = 0; i < 700; i++) await arrive({ ua: `${LAPTOP} v${i}` });
  assert.equal(bumps().length, 300);
  assert.equal(total('visitor'), 50);
  // and somebody else is still counted
  await arrive({ ip: '198.51.100.1' });
  assert.equal(total('visitor'), 51);
});

test('the whole site has a ceiling too', async () => {
  for (let i = 0; i < 700; i++) await arrive({ ip: `10.0.${i >> 8}.${i & 255}` });
  assert.equal(bumps().length, 600);
});

test('foreign, broken and oversized requests get the same quiet answer and count nothing', async () => {
  const answers = [
    await arrive({ headers: { origin: 'https://evil.example' } }),
    await send('not json'),
    await send('null'),
    await send('5'),
    await send({ kind: 'view', page: '/', from: 'direct', pad: 'x'.repeat(5000) }),
    await send({ kind: 'visitor' }),
    await send({ kind: ['view'] }),
  ];
  assert.deepEqual(answers.map((r) => r.status), answers.map(() => 204));
  assert.equal(calls.length, 0);
});

test('a database that hangs does not hold the answer or pile up requests', async () => {
  respond = () => new Promise(() => {});
  for (let i = 0; i < 60; i++) {
    const res = await arrive({ ip: `198.51.100.${i}` });
    assert.equal(res.status, 204);
  }
  assert.equal(bumps().length, 20);
});

test('before the SQL has run nothing breaks, and the admin is told so instead of shown zeros', async () => {
  respond = async () => new Response('{"code":"PGRST202"}', { status: 404 });
  assert.equal((await arrive()).status, 204);
  assert.equal(await readVisits(), null);
  delete process.env.SUPABASE_SERVICE_ROLE_KEY;
  assert.equal((await arrive({ ip: '198.51.100.3' })).status, 204);
});

test('addresses in one home IPv6 network are one group', () => {
  assert.equal(addressGroup('2a00:a040:19a:1::5'), addressGroup('2a00:a040:19a:1:aaaa:bbbb:cccc:dddd'));
  assert.notEqual(addressGroup('2a00:a040:19a:1::5'), addressGroup('2a00:a040:19a:2::5'));
  assert.equal(addressGroup('203.0.113.7'), '203.0.113.7');
});

/* ---------- The SQL and the code agree ---------- */

test('the database function has its own closed list and ceiling, and visitors cannot call it', () => {
  const sql = readFileSync(join(process.cwd(), 'sql/supabase-visits.sql'), 'utf8');
  assert.match(sql, /in \('visitor', 'page_view', 'trip_started', 'trip_built', 'login_opened'\)/);
  assert.match(sql, /then 600 else 40 end/);
  assert.match(sql, /revoke all on table public\.site_visits from public, anon, authenticated/);
  for (const fn of ['bump_visit\\(date, text\\[\\], text, text\\)', 'visit_breakdown\\(date\\)']) {
    assert.match(sql, new RegExp(`revoke all on function public\\.${fn} from public, anon, authenticated`));
  }
  for (const s of SOURCES) assert.match(s, /^[a-z0-9/_-]{1,80}$/);
});

/* ---------- Periods ---------- */

test('today, 7 and 28 days are compared with the same length before them', () => {
  const today = '2026-12-27';
  const rows = [0, 1, 6, 7, 13, 14, 27, 28, 55, 56].map((ago) => ({
    day: addDays(today, -ago),
    kind: 'visitor',
    count: 1,
  }));
  assert.deepEqual(sumSpan(rows, 'visitor', today, 1, '2026-01-01'), { current: 1, previous: 1 });
  assert.deepEqual(sumSpan(rows, 'visitor', today, 7, '2026-01-01'), { current: 3, previous: 2 });
  assert.deepEqual(sumSpan(rows, 'visitor', today, 28, '2026-01-01'), { current: 7, previous: 2 });
  assert.deepEqual(sumSpan(rows, 'page_view', today, 28, '2026-01-01'), { current: 0, previous: 0 });
});

test('no comparison with days the counter did not run', () => {
  const rows = [{ day: '2026-12-26', kind: 'visitor', count: 4 }];
  assert.equal(sumSpan(rows, 'visitor', '2026-12-27', 1, '2026-12-26').previous, null);
  assert.equal(sumSpan(rows, 'visitor', '2026-12-27', 1, '2026-12-25').previous, 4);
  assert.equal(sumSpan(rows, 'visitor', '2026-12-27', 7, '2026-12-20').previous, null);
  assert.equal(sumSpan(rows, 'visitor', '2026-12-27', 7, null).previous, null);
});

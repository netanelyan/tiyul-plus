import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { GET as previewRoute } from '@/app/api/group/preview/route';
import { GET as groupGet, POST as groupPost } from '@/app/api/group/route';
import { INVITE_TTL_DAYS, MAX_MEMBERS, isInviteCode, joinGroup, newInviteCode } from './groupTrips';
import { destinations } from '@/data/destinations';
import { widestThumb } from './photoCredit';
import { resetLimitsForTest } from './limits';
import { DISALLOWED_PATHS } from '@/lib/seo/site';

/**
 * The one part of the group trip that answers without an account. What is
 * protected here: only the listed fields leave the server, everything that
 * writes still needs a sign-in, and a guessed code learns nothing.
 */

const OWNER = 'c80e1062-403d-4bde-87d1-095cf40a6462';
const MEMBER = 'a11e1062-403d-4bde-87d1-095cf40a6462';
const CODE = 'grabcdefghjk';
const SECRET = 'SECRET';

const ENV = ['SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY', 'SUPABASE_ANON_KEY'] as const;
const saved: Record<string, string | undefined> = {};
const realFetch = globalThis.fetch;

let invite: Record<string, unknown>;
let memberIds: string[];
let trip: Record<string, unknown> | null;
let calls: { method: string; url: string }[];

beforeEach(() => {
  for (const k of ENV) saved[k] = process.env[k];
  process.env.SUPABASE_URL = 'https://example.supabase.co';
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'sb_secret_service';
  process.env.SUPABASE_ANON_KEY = 'anon';
  resetLimitsForTest();
  calls = [];
  memberIds = [MEMBER];
  invite = {
    code: CODE,
    owner_id: OWNER,
    trip_id: `trip-${SECRET}`,
    expires_at: new Date(Date.now() + 86_400_000).toISOString(),
    date_options: ['2027-03-01'],
  };
  // A stored trip with every private field the model has, each carrying the marker
  trip = {
    id: `trip-${SECRET}`,
    name: 'החברים בווינה',
    citySlugs: ['vienna'],
    createdAt: 1,
    updatedAt: 2,
    startDate: '2027-03-01',
    endDate: '2027-03-02',
    source: { ref: 'share', code: SECRET },
    preferences: {
      party: 'friends',
      budget: 'low',
      kosher: true,
      shabbatAware: true,
      interests: [SECRET],
      booking: { flights: 'have' },
      bookingByCity: { stay: { vienna: 'have' } },
    },
    pins: [{ id: 'p', kind: 'stay', name: SECRET, address: SECRET, note: SECRET, lat: 48, lng: 16 }],
    ownerEmail: `${SECRET}@example.com`,
    days: [
      { id: SECRET, citySlug: 'vienna', placeIds: ['vie-schonbrunn', SECRET], notes: SECRET },
      { id: 'd2', citySlug: SECRET, placeIds: [], notes: SECRET },
    ],
  };
  globalThis.fetch = (async (input: string | URL | Request, init: RequestInit = {}) => {
    const url = String(input);
    calls.push({ method: init.method ?? 'GET', url });
    const json = (rows: unknown) => new Response(JSON.stringify(rows), { status: 200 });
    if (url.includes('/user_trips')) return json(trip ? [{ data: trip }] : []);
    if (url.includes('/trip_group_invites')) return json(url.includes(`code=eq.${CODE}`) ? [invite] : []);
    if (url.includes('/trip_group_members')) return json(memberIds.map((member_id) => ({ member_id })));
    return new Response('{}', { status: 401 });
  }) as typeof fetch;
});

afterEach(() => {
  for (const k of ENV) {
    if (saved[k] === undefined) delete process.env[k];
    else process.env[k] = saved[k];
  }
  globalThis.fetch = realFetch;
});

const preview = (code: string, headers: Record<string, string> = {}) =>
  previewRoute(
    new Request(`https://x.test/api/group/preview?code=${encodeURIComponent(code)}`, {
      headers: { 'x-forwarded-for': '203.0.113.7', ...headers },
    }),
  );

test('a signed-out visitor gets exactly the allowed fields', async () => {
  const res = await preview(CODE);
  assert.equal(res.status, 200);
  const text = await res.text();
  // deepEqual on the whole body: a new field anywhere fails this test
  assert.deepEqual(JSON.parse(text), {
    preview: {
      title: 'החברים בווינה',
      destinations: ['וינה'],
      photo: widestThumb(destinations.find((d) => d.slug === 'vienna')?.photo),
      startDate: '2027-03-01',
      endDate: '2027-03-02',
      dayCount: 2,
      days: [
        { dayNumber: 1, cityName: 'וינה', stops: ['ארמון שנברון'] },
        { dayNumber: 2, cityName: '', stops: [] },
      ],
    },
  });
  assert.ok(!text.includes(SECRET), 'private content reached the preview');
  assert.ok(!text.includes(OWNER) && !text.includes(MEMBER), 'a person id reached the preview');
});

test('the preview reads only the invite, the trip and the member count, and writes nothing', async () => {
  await preview(CODE);
  assert.ok(calls.every((c) => c.method === 'GET'));
  const tables = calls.map((c) => /\/rest\/v1\/(\w+)/.exec(c.url)?.[1]).sort();
  assert.deepEqual(tables, ['trip_group_invites', 'trip_group_members', 'user_trips']);
});

test('the preview is never cached or indexed', async () => {
  for (const res of [await preview(CODE), await preview('nope')]) {
    assert.match(res.headers.get('cache-control') ?? '', /no-store/);
    assert.equal(res.headers.get('x-robots-tag'), 'noindex');
  }
  assert.ok(DISALLOWED_PATHS.includes('/join/'));
  const page = readFileSync(join(process.cwd(), 'src', 'app', 'join', '[code]', 'page.tsx'), 'utf8');
  assert.match(page, /robots: \{ index: false/);
});

test('malformed, unknown and deleted-trip codes are indistinguishable', async () => {
  const answers = [await preview('nope'), await preview(''), await preview('grzzzzzzzzzz')];
  trip = null;
  answers.push(await preview(CODE));
  for (const res of answers) {
    assert.equal(res.status, 404);
    assert.equal(await res.text(), '{"error":"not-found"}');
  }
});

test('expired and full invites say so and carry no trip data', async () => {
  memberIds = Array.from({ length: MAX_MEMBERS }, (_, i) => `m${i}`);
  const full = await preview(CODE);
  assert.equal(full.status, 409);
  assert.equal(await full.text(), '{"error":"full"}');

  invite.expires_at = new Date(Date.now() - 1000).toISOString();
  const expired = await preview(CODE);
  assert.equal(expired.status, 410);
  assert.equal(await expired.text(), '{"error":"expired"}');
});

test('lookups are limited per address, and a rotating x-client-id does not help', async () => {
  for (let i = 0; i < 60; i++) {
    const res = await preview('grzzzzzzzzzz', { 'x-client-id': `client${String(i).padStart(16, '0')}` });
    assert.equal(res.status, 404);
  }
  calls = [];
  const blocked = await preview(CODE, { 'x-client-id': 'fresh00000000000000' });
  assert.equal(blocked.status, 429);
  assert.ok(Number(blocked.headers.get('retry-after')) > 0);
  assert.equal(calls.length, 0, 'a blocked lookup must not reach the database');
  // Somebody else is not affected
  assert.equal((await preview(CODE, { 'x-forwarded-for': '203.0.113.8' })).status, 200);
});

test('signed out: the member view and every action are refused, with no database write', async () => {
  const get = await groupGet(new Request(`https://x.test/api/group?code=${CODE}`));
  assert.equal(get.status, 401);
  const actions = [
    'invite', 'join', 'vote', 'comment', 'uncomment', 'suggest', 'decide', 'dates', 'available', 'rsvp',
  ];
  for (const action of actions) {
    for (const headers of [undefined, { authorization: 'Bearer forged' }]) {
      const res = await groupPost(
        new Request('https://x.test/api/group', {
          method: 'POST',
          headers,
          body: JSON.stringify({ action, code: CODE, tripId: 't', placeId: 'vie-schonbrunn', vote: 1 }),
        }),
      );
      assert.equal(res.status, 401, action);
    }
  }
  assert.ok(calls.every((c) => !c.url.includes('/rest/v1/')), 'an unsigned request reached the database');
});

test('whoever joined before the link expired still gets in; a newcomer does not', async () => {
  invite.expires_at = new Date(Date.now() - 1000).toISOString();
  assert.equal(await joinGroup(CODE, MEMBER), 'already');
  assert.equal(await joinGroup(CODE, 'b22e1062-403d-4bde-87d1-095cf40a6462'), 'expired');
});

test('codes are long, valid and not built on Math.random', () => {
  const realRandom = Math.random;
  Math.random = () => 0;
  try {
    const codes = new Set(Array.from({ length: 500 }, newInviteCode));
    assert.equal(codes.size, 500);
    for (const c of codes) {
      assert.ok(isInviteCode(c));
      assert.equal(c.length, 14);
    }
  } finally {
    Math.random = realRandom;
  }
});

test('the numbers in the invite messages match the real limits', () => {
  const view = readFileSync(
    join(process.cwd(), 'src', 'app', 'join', '[code]', 'InvitePreviewView.tsx'),
    'utf8',
  );
  assert.ok(view.includes(`תקף ל-${INVITE_TTL_DAYS} יום`));
  assert.ok(view.includes(`עד ${MAX_MEMBERS} חברים`));
});

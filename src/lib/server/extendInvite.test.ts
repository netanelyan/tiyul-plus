import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { GET, POST } from '@/app/api/group/route';
import { GET as previewRoute } from '@/app/api/group/preview/route';
import { INVITE_TTL_DAYS, isStrongCode } from './groupTrips';
import { resetIdentityForTest } from './identity';
import { resetLimitsForTest } from './limits';
import type { InviteStatus } from '@/lib/trip/groupClient';

/**
 * Extending an invite, through the real route against an in-memory database:
 * who may, what it does to a strong and to an old code, and that nobody who
 * already joined loses the trip.
 */

const OWNER = 'c80e1062-403d-4bde-87d1-095cf40a6462';
const MEMBER = 'a11e1062-403d-4bde-87d1-095cf40a6462';
const STRANGER = 'b22e1062-403d-4bde-87d1-095cf40a6462';
const STRONG = 'grabcdefghjkmn';
const OLD = 'grabcdefghjk';
const DAY = 86_400_000;

type Row = Record<string, unknown>;
let db: Record<string, Row[]>;
/** Tables the database does not have (SQL not run yet). */
let missing: Set<string>;

const ENV = ['SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY', 'SUPABASE_ANON_KEY'] as const;
const saved: Record<string, string | undefined> = {};
const realFetch = globalThis.fetch;

/** Just enough PostgREST: eq filters, insert with ignore-duplicates, patch, delete. */
beforeEach(() => {
  for (const k of ENV) saved[k] = process.env[k];
  process.env.SUPABASE_URL = 'https://example.supabase.co';
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'sb_secret_service';
  process.env.SUPABASE_ANON_KEY = 'anon';
  resetLimitsForTest();
  resetIdentityForTest();
  missing = new Set();
  const trip = {
    id: 't1',
    name: 'טיול',
    citySlugs: ['vienna'],
    createdAt: 1,
    days: [{ id: 'd', citySlug: 'vienna', placeIds: ['vie-schonbrunn'] }],
  };
  db = {
    user_trips: [{ user_id: OWNER, id: 't1', data: trip }],
    profiles: [],
    trip_group_invites: [],
    trip_group_members: [{ owner_id: OWNER, trip_id: 't1', member_id: MEMBER }],
    trip_group_old_codes: [],
  };
  globalThis.fetch = (async (input: string | URL | Request, init: RequestInit = {}) => {
    const url = new URL(String(input));
    const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
    if (url.pathname === '/auth/v1/user') {
      const id = new Headers(init.headers).get('authorization')?.slice(7);
      return id === 'forged' ? json({}, 401) : json({ id });
    }
    const table = url.pathname.split('/').pop()!;
    if (missing.has(table)) return json({ code: 'PGRST205' }, 404);
    const rows = (db[table] ??= []);
    const hit = rows.filter((r) =>
      [...url.searchParams].every(([k, v]) => !v.startsWith('eq.') || String(r[k]) === v.slice(3)),
    );
    if (init.method === 'POST') {
      const row = JSON.parse(String(init.body)) as Row;
      const key = table === 'trip_group_members' ? 'member_id' : 'code';
      if (rows.some((r) => r[key] === row[key])) return json([]);
      rows.push(row);
      return json([row]);
    }
    if (init.method === 'PATCH') {
      for (const r of hit) Object.assign(r, JSON.parse(String(init.body)));
    }
    return json(hit);
  }) as typeof fetch;
});

afterEach(() => {
  for (const k of ENV) {
    if (saved[k] === undefined) delete process.env[k];
    else process.env[k] = saved[k];
  }
  globalThis.fetch = realFetch;
});

const setInvite = (code: string, daysLeft: number) => {
  db.trip_group_invites = [
    {
      code,
      owner_id: OWNER,
      trip_id: 't1',
      expires_at: new Date(Date.now() + daysLeft * DAY).toISOString(),
      date_options: ['2027-03-01'],
    },
  ];
};

const as = (user: string | null) => (user ? { authorization: `Bearer ${user}` } : undefined);

async function post(user: string | null, body: Row) {
  const res = await POST(
    new Request('https://x.test/api/group', {
      method: 'POST',
      headers: as(user),
      body: JSON.stringify(body),
    }),
  );
  const data = (await res.json()) as { error?: string; replaced?: boolean; invite?: InviteStatus };
  return { status: res.status, ...data };
}
const get = (user: string, query: string) =>
  GET(new Request(`https://x.test/api/group?${query}`, { headers: as(user) }));

const extend = { action: 'extend', tripId: 't1' };
const daysLeft = (iso: string) => Math.round((Date.parse(iso) - Date.now()) / DAY);

test('only the organizer may extend, whichever way the trip is named', async () => {
  setInvite(STRONG, -1);
  const before = structuredClone(db);
  assert.equal((await post(null, extend)).status, 401);
  assert.equal((await post('forged', extend)).status, 401);
  assert.equal((await post(MEMBER, extend)).status, 404);
  assert.equal((await post(MEMBER, { action: 'extend', code: STRONG })).status, 403);
  assert.equal((await post(STRANGER, { action: 'extend', code: STRONG })).status, 404);
  assert.deepEqual(db, before, 'a refused request changed something');
});

test('a strong link keeps its code and gets a full lifetime from now', async () => {
  for (const left of [-40, 3]) {
    setInvite(STRONG, left);
    const res = await post(OWNER, extend);
    assert.equal(res.status, 200);
    assert.equal(res.replaced, false);
    assert.equal(res.invite?.code, STRONG);
    assert.equal(res.invite?.state, 'active');
    assert.equal(daysLeft(res.invite!.expiresAt), INVITE_TTL_DAYS);
  }
  assert.deepEqual(db.trip_group_old_codes, []);
  // The link friends already have accepts new people again
  assert.equal((await post(STRANGER, { action: 'join', code: STRONG })).status, 200);
});

test('an old code is replaced: members keep access, nobody new gets in with it', async () => {
  setInvite(OLD, 3);
  const res = await post(OWNER, extend);
  assert.equal(res.status, 200);
  assert.equal(res.replaced, true);
  const fresh = res.invite!.code;
  assert.ok(isStrongCode(fresh));
  assert.deepEqual(db.trip_group_invites[0].date_options, ['2027-03-01'], 'the date poll was lost');

  // The member's old link: join says yes, the trip opens, and it does not reveal the new code
  assert.equal((await post(MEMBER, { action: 'join', code: OLD })).status, 200);
  const view = await get(MEMBER, `code=${OLD}`);
  assert.equal(view.status, 200);
  assert.ok(!(await view.text()).includes(fresh));

  // Somebody new: refused on the old link, signed in or not, and accepted on the new one
  const refused = await post(STRANGER, { action: 'join', code: OLD });
  assert.deepEqual([refused.status, refused.error], [409, 'expired']);
  assert.equal((await get(STRANGER, `code=${OLD}`)).status, 404);
  const guest = await previewRoute(new Request(`https://x.test/api/group/preview?code=${OLD}`));
  assert.equal(await guest.text(), '{"error":"expired"}');
  assert.equal(db.trip_group_members.length, 1);
  assert.equal((await post(STRANGER, { action: 'join', code: fresh })).status, 200);
});

test('before the SQL has run, an old code is not replaced while the trip has members', async () => {
  missing.add('trip_group_old_codes');
  setInvite(OLD, 3);
  assert.equal((await post(OWNER, extend)).status, 503);
  assert.equal(db.trip_group_invites[0].code, OLD);
  assert.equal((await get(MEMBER, `code=${OLD}`)).status, 200);

  // Nobody to lock out: replacing is safe. And a strong code never needs the table.
  db.trip_group_members = [];
  assert.equal((await post(OWNER, extend)).replaced, true);
  setInvite(STRONG, -1);
  assert.equal((await post(OWNER, extend)).status, 200);
});

test('creating a link never overwrites the one the trip already has', async () => {
  setInvite(OLD, -5);
  const res = (await post(OWNER, { action: 'invite', tripId: 't1' })) as Row;
  assert.equal(res.created, false);
  assert.equal((res.invite as InviteStatus).state, 'expired');
  assert.equal(db.trip_group_invites[0].code, OLD);
});

test('the organizer is told the state of the link; members are not sent it', async () => {
  for (const [left, state] of [[20, 'active'], [6, 'ending'], [-1, 'expired']] as const) {
    setInvite(STRONG, left);
    const body = (await (await get(OWNER, 'tripId=t1')).json()) as { invite: InviteStatus };
    assert.equal(body.invite.state, state);
  }
  const member = (await (await get(MEMBER, `code=${STRONG}`)).json()) as Row;
  assert.ok(!('invite' in member));
});

test('a trip that was deleted cannot be extended, and extending is rate limited', async () => {
  setInvite(STRONG, 3);
  const trips = db.user_trips;
  db.user_trips = [];
  assert.equal((await post(OWNER, extend)).status, 404);
  db.user_trips = trips;
  for (let i = 0; i < 9; i++) assert.equal((await post(OWNER, extend)).status, 200);
  assert.equal((await post(OWNER, extend)).status, 429);
});

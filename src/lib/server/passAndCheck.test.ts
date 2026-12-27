/**
 * The pass and the pre-departure check live in one `purchases` table and share a trip id.
 * Until 2026-12-27 the lookup ignored the product, so the trip a pass was bought from
 * read as "check already bought" and the check the pass includes could not be taken.
 *
 * The mock below is a small PostgREST: it applies the filters it is sent, so a missing
 * filter fails here the way it fails in the database.
 */
import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';

type Row = Record<string, unknown>;
const ENV = [
  'SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY', 'PAYPAL_MODE', 'PAYPAL_API_BASE',
  'PAYPAL_CLIENT_ID_SANDBOX', 'PAYPAL_CLIENT_SECRET_SANDBOX', 'PAYPAL_WEBHOOK_ID_SANDBOX',
] as const;
const saved: Record<string, string | undefined> = {};
const realFetch = globalThis.fetch;
const USER = '9f1c4a2e-5b6d-4e7f-8a90-1b2c3d4e5f60';

let rows: Row[];
/** Orders PayPal was asked to capture, i.e. the times money could move. */
let captured: string[];
let captureReply: (order: string) => Response;
let dbDown: boolean;
let clock = 0;

const row = (over: Row): Row => ({
  id: `p${rows.length + 1}`, user_id: USER, trip_id: 't1', product: 'predeparture-check', amount: 29.9,
  currency: 'ILS', status: 'pending', source: 'paypal', mode: 'sandbox', paypal_order_id: `O${rows.length + 1}`,
  report: null, note: null, paid_at: null,
  created_at: new Date(Date.now() - 60_000 + ++clock).toISOString(),
  updated_at: new Date(Date.now() - 60_000 + clock).toISOString(),
  ...over,
});
const add = (over: Row = {}) => { const r = row(over); rows.push(r); return r; };

beforeEach(() => {
  for (const k of ENV) saved[k] = process.env[k];
  Object.assign(process.env, {
    SUPABASE_URL: 'https://example.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'k', PAYPAL_API_BASE: 'https://mock.paypal.test',
    PAYPAL_CLIENT_ID_SANDBOX: 'c', PAYPAL_CLIENT_SECRET_SANDBOX: 's', PAYPAL_WEBHOOK_ID_SANDBOX: 'wh',
  });
  delete process.env.PAYPAL_MODE;
  rows = []; captured = []; dbDown = false;
  captureReply = () => new Response(JSON.stringify({
    purchase_units: [{ payments: { captures: [{ id: 'C', status: 'COMPLETED', amount: { value: '29.90', currency_code: 'ILS' } }] } }],
  }), { status: 201 });

  globalThis.fetch = (async (input: string | URL | Request, init: RequestInit = {}) => {
    const url = new URL(String(input));
    if (url.pathname.endsWith('/oauth2/token')) return Response.json({ access_token: 'T', expires_in: 3600 });
    if (url.pathname.endsWith('/capture')) {
      const order = url.pathname.split('/').at(-2)!;
      captured.push(order);
      return captureReply(order);
    }
    if (url.pathname.includes('/v2/checkout/orders/')) return new Response('{}', { status: 503 });
    if (dbDown) return new Response('{}', { status: 500 });
    await new Promise((r) => setTimeout(r, Math.random() * 4)); // let two requests interleave
    if (init.method === 'POST') {
      const body = JSON.parse(String(init.body)) as Row;
      if (body.id && rows.some((r) => r.id === body.id)) {
        const ignore = String((init.headers as Record<string, string>).Prefer).includes('ignore-duplicates');
        return ignore ? Response.json([]) : new Response('{}', { status: 409 });
      }
      const r = row(body); rows.push(r);
      return Response.json([{ ...r }], { status: 201 });
    }
    if (url.pathname.endsWith('/profiles')) return Response.json([]);
    const hit = rows.filter((r) => [...url.searchParams].every(([k, v]) =>
      ['select', 'order', 'limit'].includes(k) ? true
      : v.startsWith('in.') ? v.slice(4, -1).split(',').map((x) => x.replace(/"/g, '')).includes(String(r[k]))
      : `eq.${String(r[k])}` === v));
    if (init.method === 'PATCH') hit.forEach((r) => Object.assign(r, JSON.parse(String(init.body))));
    return Response.json(hit.map((r) => ({ ...r })).reverse());
  }) as typeof fetch;
});
afterEach(() => {
  for (const k of ENV) { if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k]; }
  globalThis.fetch = realFetch;
});

const db = () => import('./purchases.ts');

test('a paid pass on a trip is not a check on that trip', async () => {
  add({ product: 'trip-pass', status: 'paid', amount: 49 });
  const { findForUserTrip } = await db();
  assert.equal(await findForUserTrip(USER, 't1'), null);
});

test('revoking a check leaves the pass bought from the same trip alone', async () => {
  const pass = add({ product: 'trip-pass', status: 'paid', amount: 49 });
  const check = add({ status: 'paid' });
  const { adminRevoke } = await db();
  await adminRevoke({ userId: USER, tripId: 't1', grantedBy: USER, note: '' });
  assert.deepEqual([pass.status, check.status], ['paid', 'revoked']);
});

const pay = async (id: string) => (await import('./capturePurchase.ts')).capturePurchase(USER, id);
const REPORT = { generatedAt: 'x' } as never;

test('two approved orders for one check, captured together: never more than one charge', async () => {
  for (let i = 0; i < 25; i++) {
    rows = []; captured = [];
    const [a, b] = [add(), add()];
    await Promise.all([pay(a.id as string), pay(b.id as string), pay(a.id as string)]);
    assert.ok(new Set(captured).size <= 1, `round ${i}: charged ${captured}`);
    // When both stood down, trying again works, and still charges once.
    await pay(a.id as string); await pay(b.id as string);
    assert.equal(new Set(captured).size, 1, `round ${i}: ${captured}`);
  }
});

test('a check already taken, or paid but not yet confirmed, stops a second payment', async () => {
  add({ status: 'paid', source: 'premium_included', mode: 'production' });
  const late = add();
  assert.deepEqual(await pay(late.id as string), { ok: false, error: 'already-purchased' });
  assert.equal(late.status, 'failed');

  rows = [];
  add({ note: 'capturing', updated_at: new Date().toISOString() });
  const second = add();
  assert.deepEqual(await pay(second.id as string), { ok: false, error: 'in-progress' });
  assert.equal(second.note, null, 'the losing claim is released');
  assert.deepEqual(captured, []);
});

test('a pass from the same trip does not stop paying for a check, nor the other way round', async () => {
  add({ product: 'trip-pass', status: 'paid', paid_at: new Date().toISOString() });
  assert.equal((await pay(add().id as string)).ok, true);
  assert.equal((await pay(add({ product: 'trip-pass', trip_id: 't2', created_at: new Date(Date.now() + 1000).toISOString() }).id as string)).ok, true);
});

test('a pass order left open in another tab is not charged after the first pass was paid', async () => {
  const old = add({ product: 'trip-pass', trip_id: 't2' });
  add({ product: 'trip-pass', status: 'paid', paid_at: new Date().toISOString() });
  assert.deepEqual(await pay(old.id as string), { ok: false, error: 'already-purchased' });
  assert.deepEqual(captured, []);
});

test('retries: an order PayPal already captured is a success, and an unclear answer keeps the claim', async () => {
  const p = add();
  captureReply = () => new Response('{}', { status: 503 });
  assert.deepEqual(await pay(p.id as string), { ok: false, error: 'unclear' });
  assert.deepEqual([p.status, p.note], ['pending', 'capturing']);
  assert.deepEqual(await pay(add().id as string), { ok: false, error: 'in-progress' });
  captureReply = () => Response.json({ details: [{ issue: 'ORDER_ALREADY_CAPTURED' }] }, { status: 422 });
  assert.equal((await pay(p.id as string)).ok, true);
  assert.equal(p.status, 'pending', 'left for the webhook, not marked failed');
});

test('nothing is captured when the other purchases cannot be read, or for another user', async () => {
  const p = add({ user_id: '00000000-0000-4000-8000-000000000000' });
  assert.deepEqual(await pay(p.id as string), { ok: false, error: 'not-found' });
  dbDown = true;
  assert.equal((await pay(p.id as string)).ok, false);
  assert.deepEqual(captured, []);
});

test('a double click on the included check saves one, and a revoked one can be taken again', async () => {
  add({ product: 'trip-pass', status: 'paid' });
  const { grantPremiumIncluded } = await db();
  const input = { userId: USER, tripId: 't1', report: REPORT };
  assert.deepEqual(await Promise.all([grantPremiumIncluded(input), grantPremiumIncluded(input)]), [true, true]);
  const checks = () => rows.filter((r) => r.product === 'predeparture-check');
  assert.equal(checks().length, 1);
  assert.match(String(checks()[0].id), /^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-8[0-9a-f]{3}-[0-9a-f]{12}$/);
  checks()[0].status = 'revoked';
  await grantPremiumIncluded({ ...input, revoked: 1 });
  assert.equal(checks().length, 2);
  dbDown = true;
  assert.equal(await grantPremiumIncluded(input), false);
});

test('a check order that was opened and left does not count as a payment under way', async () => {
  const { claimed } = await db();
  const { stillBlocks } = await import('./capturePurchase.ts');
  assert.equal(claimed({ status: 'pending', note: null }), false);
  assert.equal(claimed({ status: 'failed', note: 'capturing' }), false);
  for (const [note, age, want] of [[null, 0, false], ['capturing', 0, true], ['claim:x', 0, true], ['claim:x', 180_000, false]] as const)
    assert.equal(await stillBlocks(add({ note, updated_at: new Date(Date.now() - age).toISOString() }) as never), want, `${note} ${age}`);
});

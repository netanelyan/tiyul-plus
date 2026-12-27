/**
 * What happens to somebody's money when something breaks in the middle: the database is
 * down, the server stops between two writes, PayPal does not answer, or the payment is
 * taken back. Written before the fix: 20 of these failed on the code of 2026-12-27, the rest guard
 * what already worked.
 *
 * The mock is a small PostgREST over real tables: it applies the filters it is sent, and
 * `failOn` breaks chosen calls the way an outage does. With `indexed` it also enforces the
 * unique index of sql/supabase-purchase-claims.sql, so both states of the database run.
 */
import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import type { WebhookHeaders } from './paypal.ts';

type Row = Record<string, unknown>;
const ENV = [
  'SUPABASE_URL', 'SUPABASE_ANON_KEY', 'SUPABASE_SERVICE_ROLE_KEY', 'RESEND_API_KEY', 'PAYPAL_MODE', 'PAYPAL_API_BASE',
  'PAYPAL_CLIENT_ID_SANDBOX', 'PAYPAL_CLIENT_SECRET_SANDBOX', 'PAYPAL_WEBHOOK_ID_SANDBOX',
  'MAIL_PER_RECIPIENT_HOUR', 'MAIL_PER_RECIPIENT_DAY', 'MAIL_PER_HOUR', 'MAIL_PER_DAY',
] as const;
const saved: Record<string, string | undefined> = {};
const realFetch = globalThis.fetch;
const USER = '9f1c4a2e-5b6d-4e7f-8a90-1b2c3d4e5f60';
const DAY = 86_400_000;
const HEADERS: WebhookHeaders = { authAlgo: 'a', certUrl: 'c', transmissionId: 'i', transmissionSig: 's', transmissionTime: 't' };

let db: Record<string, Row[]>;
let failOn: ((table: string, method: string, body: Row | null) => boolean) | null;
/** The write lands and the answer is lost, as in a timeout. */
let loseReplyOn: ((table: string, method: string) => boolean) | null;
let indexed: boolean;
let sent: string[];
let captureReply: () => Response | Promise<Response>;
let order: (id: string) => Response;
let mails: number;

const at = (days: number) => new Date(Date.now() + days * DAY).toISOString();
const ago = (ms: number) => new Date(Date.now() - ms).toISOString();
const claimed = (r: Row) => r.status === 'pending' && (r.note === 'capturing' || String(r.note).startsWith('claim:'));

let n = 0;
function purchase(over: Row = {}): Row {
  n += 1;
  const r: Row = {
    id: `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`, user_id: USER, trip_id: 't1', product: 'predeparture-check', amount: 29.9, currency: 'ILS',
    status: 'pending', source: 'paypal', mode: 'sandbox', paypal_order_id: `O${n}`, paypal_capture_id: null, report: null,
    raw_webhook: null, note: null, granted_by: null, paid_at: null, created_at: ago(60_000 - n), updated_at: ago(60_000 - n),
    ...over,
  };
  db.purchases.push(r);
  return r;
}
const pass = (over: Row = {}) => purchase({ product: 'trip-pass', amount: 49, ...over });
const profile = (over: Row = {}) => { const r = { user_id: USER, plan: 'free', plan_until: null, plan_source: null, ...over }; db.profiles = [r]; return r; };
const me = () => db.profiles[0];
const daysLeft = () => (me()?.plan_until ? (Date.parse(String(me().plan_until)) - Date.now()) / DAY : null);
const near = (got: number | null, want: number, msg = '') => assert.ok(got !== null && Math.abs(got - want) < 0.01, `${msg} got ${got}, want ${want}`);

beforeEach(() => {
  for (const k of ENV) saved[k] = process.env[k];
  Object.assign(process.env, {
    SUPABASE_URL: 'https://example.supabase.co', SUPABASE_ANON_KEY: 'anon', SUPABASE_SERVICE_ROLE_KEY: 'k', RESEND_API_KEY: 're',
    PAYPAL_API_BASE: 'https://mock.paypal.test', PAYPAL_CLIENT_ID_SANDBOX: 'c', PAYPAL_CLIENT_SECRET_SANDBOX: 's', PAYPAL_WEBHOOK_ID_SANDBOX: 'wh',
    MAIL_PER_RECIPIENT_HOUR: '9999', MAIL_PER_RECIPIENT_DAY: '9999', MAIL_PER_HOUR: '9999', MAIL_PER_DAY: '9999',
  });
  delete process.env.PAYPAL_MODE;
  db = {
    purchases: [], profiles: [], app_flags: [],
    user_trips: [{ user_id: USER, id: 't1', data: { id: 't1', name: 'T', citySlugs: ['vienna'], days: [] } }],
  };
  failOn = null; loseReplyOn = null; indexed = false; sent = []; mails = 0;
  captureReply = () => Response.json({ purchase_units: [{ payments: { captures: [capture('COMPLETED')] } }] }, { status: 201 });
  order = () => Response.json({ status: 'APPROVED' });

  globalThis.fetch = (async (input: string | URL | Request, init: RequestInit = {}) => {
    const url = new URL(String(input));
    const method = init.method ?? 'GET';
    const p = url.pathname;
    if (url.host === 'api.resend.com') { mails += 1; return Response.json({ id: 'm' }); }
    if (p.endsWith('/oauth2/token')) return Response.json({ access_token: 'T', expires_in: 3600 });
    if (p.endsWith('/verify-webhook-signature')) return Response.json({ verification_status: 'SUCCESS' });
    if (p.endsWith('/capture')) { sent.push(p.split('/').at(-2)!); return captureReply(); }
    if (p.includes('/v2/checkout/orders/')) return order(p.split('/').at(-1)!);
    if (p.endsWith('/auth/v1/user')) return Response.json({ id: USER });
    if (p.includes('/auth/v1/admin/users/')) return Response.json({ email: `buyer${n}@example.com` });
    const table = p.split('/').at(-1)!;
    const body = init.body ? (JSON.parse(String(init.body)) as Row) : null;
    if (failOn?.(table, method, body)) return Response.json({ code: '57P01' }, { status: 503 });
    const rows = (db[table] ??= []);
    await new Promise((r) => setTimeout(r, Math.random() * 3)); // let two requests interleave
    const reply = (x: Row[]) => (loseReplyOn?.(table, method) ? Promise.reject(new Error('timeout')) : Response.json(x.map((r) => ({ ...r }))));
    if (method === 'POST') {
      const clash = table === 'profiles' && rows.find((r) => r.user_id === body!.user_id);
      if (clash) {
        const prefer = String((init.headers as Record<string, string>).Prefer);
        if (prefer.includes('ignore-duplicates')) return reply([]);
        if (!prefer.includes('merge')) return Response.json({ code: '23505' }, { status: 409 });
        Object.assign(clash, body);
        return reply([clash]);
      }
      rows.push({ ...body });
      return reply([rows.at(-1)!]);
    }
    const hit = rows.filter((r) => [...url.searchParams].every(([k, v]) =>
      ['select', 'order', 'limit'].includes(k) ? true
      : v === 'is.null' ? r[k] == null
      : v.startsWith('in.') ? v.slice(4, -1).split(',').includes(String(r[k]))
      : r[k] != null && `eq.${String(r[k])}` === v));
    if (method === 'PATCH') {
      if (indexed && table === 'purchases')
        for (const r of hit) {
          const next = { ...r, ...body };
          if (claimed(next) && rows.some((o) => o !== r && claimed(o) && o.product === next.product && (o.product === 'trip-pass' || o.trip_id === next.trip_id)))
            return Response.json({ code: '23505' }, { status: 409 });
        }
      hit.forEach((r) => Object.assign(r, body));
    }
    return reply(hit);
  }) as typeof fetch;
});
afterEach(() => {
  for (const k of ENV) { if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k]; }
  globalThis.fetch = realFetch;
});

const capture = (status: string, id = 'C1') => ({ id, status, amount: { value: '29.90', currency_code: 'ILS' } });
const orderWith = (status: string) => () => Response.json({ status: 'COMPLETED', purchase_units: [{ payments: { captures: [capture(status)] } }] });
const pay = async (r: Row) => (await import('./capturePurchase.ts')).capturePurchase(USER, String(r.id));
const hook = async (type: string, resource: Row) =>
  (await import('./processCheckWebhook.ts')).processCheckWebhook(JSON.stringify({ event_type: type, resource }), HEADERS);
const completed = (r: Row) =>
  hook('PAYMENT.CAPTURE.COMPLETED', {
    id: `C-${r.id}`, status: 'COMPLETED', amount: { value: Number(r.amount).toFixed(2), currency_code: 'ILS' }, custom_id: r.id,
    supplementary_data: { related_ids: { order_id: r.paypal_order_id } },
  });
let refundNo = 0;
const refund = (r: Row, value: number, over: Row = {}, type = 'PAYMENT.CAPTURE.REFUNDED') =>
  hook(type, {
    id: `R${(refundNo += 1)}`, status: 'COMPLETED', amount: { value: value.toFixed(2), currency_code: 'ILS' }, custom_id: r.id,
    links: [{ rel: 'up', href: `https://api.paypal.com/v2/payments/captures/C-${r.id}` }],
    ...over,
  });
const caller = async () =>
  (await import('./identity.ts')).resolveCaller(new Request('https://x.test', { headers: { authorization: `Bearer ${Math.random()}` } }));
const resetPlans = async () => (await import('./identity.ts')).resetIdentityForTest();

/* ---------- 1. A pass that ended has ended ---------- */

test('1: an expired pass is free, and premium with no end date stays premium', async () => {
  for (const [row, want] of [
    [{ plan: 'premium', plan_until: ago(DAY), plan_source: 'trip_pass' }, 'free'],
    [{ plan: 'pro', plan_until: ago(1000), plan_source: 'promo' }, 'free'],
    [{ plan: 'premium', plan_until: at(1), plan_source: 'trip_pass' }, 'premium'],
    [{ plan: 'premium', plan_until: null, plan_source: 'grant' }, 'premium'],
    [{ plan: 'pro', plan_until: null, plan_source: 'paypal' }, 'pro'],
  ] as const) {
    await resetPlans();
    profile(row);
    assert.equal((await caller()).plan, want, JSON.stringify(row));
  }
});

test('1: a database blip neither grants an expired plan nor sticks a paying user on free', async () => {
  await resetPlans();
  profile({ plan: 'premium', plan_until: ago(DAY), plan_source: 'trip_pass' });
  let calls = 0;
  failOn = (t) => t === 'profiles' && ++calls === 1;
  assert.equal((await caller()).plan, 'free');

  await resetPlans();
  profile({ plan: 'premium', plan_until: null, plan_source: 'grant' });
  failOn = (t) => t === 'profiles';
  await caller();
  failOn = null;
  assert.equal((await caller()).plan, 'premium', 'the failed read must not be cached');
});

test('1: a subscription bought after a pass ended is not read as expired', async () => {
  await resetPlans();
  profile({ plan: 'premium', plan_until: ago(DAY), plan_source: 'trip_pass' });
  await (await import('./billing.ts')).setUserPlan(USER, 'premium');
  assert.equal((await caller()).plan, 'premium');
});

/* ---------- 2. A claim never blocks buying forever ---------- */

for (const withIndex of [false, true]) {
  const db2 = withIndex ? ' (index applied)' : ' (before the SQL)';

  test(`2: a capture that never happened stops blocking after two minutes${db2}`, async () => {
    indexed = withIndex;
    for (const note of ['capturing', 'claim:gone']) {
      db.purchases = []; sent = [];
      const stuck = purchase({ note, updated_at: ago(3 * 60_000) });
      const next = purchase();
      assert.equal((await pay(next)).ok, true, note);
      assert.deepEqual(sent, [next.paypal_order_id]);
      assert.equal(stuck.note, null);
    }
  });

  test(`2: a claim PayPal did charge for keeps blocking, however old${db2}`, async () => {
    indexed = withIndex;
    for (const status of ['COMPLETED', 'PENDING']) {
      db.purchases = []; sent = [];
      order = orderWith(status);
      purchase({ note: 'capturing', updated_at: ago(DAY) });
      assert.deepEqual(await pay(purchase()), { ok: false, error: 'in-progress' }, status);
    }
    order = () => new Response('{}', { status: 503 });
    assert.deepEqual(await pay(purchase()), { ok: false, error: 'in-progress' }, 'PayPal unreachable is not a no');
    assert.deepEqual(sent, []);
  });

  test(`6: two orders paid together are charged once${db2}`, async () => {
    indexed = withIndex;
    for (let i = 0; i < 20; i++) {
      db.purchases = []; sent = [];
      const [a, b] = [purchase(), purchase()];
      await Promise.all([pay(a), pay(b)]);
      await pay(a); await pay(b);
      assert.equal(new Set(sent).size, 1, `round ${i}: ${sent}`);
    }
  });
}

test('2: an unclear answer is settled by asking PayPal for the order', async () => {
  captureReply = () => new Response('{}', { status: 503 });
  order = orderWith('COMPLETED');
  assert.equal((await pay(purchase())).ok, true);

  db.purchases = [];
  order = orderWith('DECLINED');
  const p = purchase();
  assert.deepEqual(await pay(p), { ok: false, error: 'declined' });
  assert.equal(p.status, 'failed');

  db.purchases = [];
  order = () => Response.json({ status: 'APPROVED' });
  const q = purchase();
  assert.equal((await pay(q)).ok, false);
  assert.deepEqual([q.status, q.note], ['pending', 'capturing']);
});

test('2: a 422 that is not a refusal does not close the purchase', async () => {
  for (const issue of ['PREVIOUS_REQUEST_IN_PROGRESS', 'SOMETHING_NEW']) {
    db.purchases = [];
    captureReply = () => Response.json({ details: [{ issue }] }, { status: 422 });
    const p = purchase();
    await pay(p);
    assert.equal(p.status, 'pending', issue);
  }
  captureReply = () => Response.json({ details: [{ issue: 'INSTRUMENT_DECLINED' }] }, { status: 422 });
  db.purchases = [];
  assert.deepEqual(await pay(purchase()), { ok: false, error: 'declined' });
});

test('2: DECLINED and DENIED free the buyer, and a later COMPLETED still counts', async () => {
  for (const type of ['PAYMENT.CAPTURE.DECLINED', 'PAYMENT.CAPTURE.DENIED']) {
    db.purchases = [];
    const p = purchase({ note: 'capturing' });
    const res = await hook(type, { id: 'C9', status: 'DECLINED', custom_id: p.id, supplementary_data: { related_ids: { order_id: p.paypal_order_id } } });
    assert.equal(res.status, 200);
    assert.equal(p.status, 'failed', type);
    assert.equal((await pay(purchase())).ok, true, 'a new order goes through');
  }
  db.purchases = [];
  const p = purchase({ status: 'failed', note: 'declined at paypal' });
  await completed(p);
  assert.equal(p.status, 'paid', 'PayPal took the money after all');
});

test('6: a claim that stalled for two minutes is never sent to PayPal', async () => {
  const realNow = Date.now;
  const p = purchase();
  try {
    // The clock jumps right after the claim is won, as when a server is suspended.
    const jump = { by: 0 };
    Date.now = () => realNow() + jump.by;
    const inner = globalThis.fetch;
    globalThis.fetch = (async (u: string, i: RequestInit = {}) => {
      const r = await inner(u, i);
      if (i.method === 'PATCH' && String(i.body).includes('"capturing"')) jump.by = 150_000;
      return r;
    }) as typeof fetch;
    assert.equal((await pay(p)).ok, false);
  } finally {
    Date.now = realNow;
  }
  assert.deepEqual(sent, []);
});

test('6: every database call has a time limit', async () => {
  const seen: boolean[] = [];
  const inner = globalThis.fetch;
  globalThis.fetch = (async (u: string, i: RequestInit = {}) => { seen.push(Boolean(i.signal)); return inner(u, i); }) as typeof fetch;
  const a = await import('./supabaseAdmin.ts');
  await a.adminSelect('purchases', ''); await a.adminUpdate('purchases', 'id=eq.x', {}); await a.adminInsert('app_flags', {});
  await a.adminRpc('f', {}); await a.adminDelete('app_flags', 'id=eq.x');
  assert.deepEqual(seen, [true, true, true, true, true]);
});

/* ---------- 3. Never charge for a check the pass includes ---------- */

test('3: a check order is not charged once the plan includes it, or while a pass is being paid', async () => {
  profile({ plan: 'premium', plan_until: at(60), plan_source: 'trip_pass' });
  const p = purchase();
  assert.deepEqual(await pay(p), { ok: false, error: 'included' });
  assert.equal(p.status, 'failed');

  profile();
  pass({ note: 'capturing', updated_at: ago(1000) });
  assert.deepEqual(await pay(purchase()), { ok: false, error: 'in-progress' });
  db.purchases = [];
  failOn = (t) => t === 'profiles';
  assert.deepEqual(await pay(purchase()), { ok: false, error: 'retry' });
  assert.deepEqual(sent, []);
});

test('3: the webhook refreshes the plan the server remembers', async () => {
  await resetPlans();
  profile();
  assert.equal((await caller()).plan, 'free');
  await completed(pass());
  assert.equal((await caller()).plan, 'premium');
});

/* ---------- 4. An outage in the webhook loses nothing and doubles nothing ---------- */

test('4: any single database failure or lost answer: PayPal is asked to retry, and the pass is granted once', async () => {
  for (const before of [null, { plan: 'premium', plan_until: at(20), plan_source: 'trip_pass' }] as const)
    for (const lost of [false, true])
      for (let k = 1; k <= 8; k++) {
        db.purchases = []; db.profiles = []; mails = 0;
        if (before) profile(before);
        const p = pass();
        let i = 0;
        const hit = (t: string) => (t === 'purchases' || t === 'profiles') && ++i === k;
        if (lost) loseReplyOn = hit; else failOn = hit;
        const first = await completed(p);
        const broke = i >= k;
        failOn = null; loseReplyOn = null;
        const where = `before=${Boolean(before)} lost=${lost} call=${k}`;
        if (broke && daysLeft() === null) assert.ok(first.status >= 500, `${where}: ${JSON.stringify(first)}`);
        for (let again = 0; again < 3; again++) await completed(p);
        assert.equal(p.status, 'paid', where);
        near(daysLeft(), before ? 80 : 60, where);
        await new Promise((r) => setTimeout(r, 15));
        assert.equal(mails, 1, `${where}: one receipt`);
      }
});

test('4: two deliveries at the same moment grant one pass', async () => {
  for (let i = 0; i < 15; i++) {
    db.purchases = []; db.profiles = [];
    const p = pass();
    await Promise.all([completed(p), completed(p), completed(p)]);
    await completed(p);
    near(daysLeft(), 60);
  }
});

test('4 and 5: two passes paid, or refunded, at the same moment are both counted', async () => {
  for (let i = 0; i < 15; i++) {
    db.purchases = []; db.profiles = [];
    const [a, b] = [pass(), pass()];
    await Promise.all([completed(a), completed(b)]);
    await completed(a); await completed(b);
    near(daysLeft(), 120, `round ${i}`);
    const [x, y] = [{ id: `RA${i}` }, { id: `RB${i}` }];
    await Promise.all([refund(a, 49, x), refund(b, 49, y)]);
    await refund(a, 49, x); await refund(b, 49, y);
    assert.deepEqual([a.status, b.status, me().plan], ['revoked', 'revoked', 'free'], `round ${i}`);
  }
});

test('4: a check is not closed while the database is down, and a subscription is retried', async () => {
  for (const [table, method] of [['purchases', 'GET'], ['purchases', 'PATCH'], ['user_trips', 'GET']] as const) {
    db.purchases = [];
    const p = purchase();
    failOn = (t, m) => t === table && m === method;
    assert.ok((await completed(p)).status >= 500, `${table} ${method}`);
    failOn = null;
    assert.equal((await completed(p)).status, 200);
    assert.equal(p.status, 'paid');
  }
  failOn = (t) => t === 'profiles';
  for (const type of ['ACTIVATED', 'CANCELLED'])
    assert.ok((await hook(`BILLING.SUBSCRIPTION.${type}`, { id: 'I-1', custom_id: USER })).status >= 500, type);
});

test('4: a pass paid before this version, already granted, is not granted again', async () => {
  profile({ plan: 'premium', plan_until: at(30), plan_source: 'trip_pass' });
  await completed(pass({ status: 'paid', paid_at: ago(30 * DAY) }));
  near(daysLeft(), 30);
});

/* ---------- 5. Money that goes back takes back what it bought, and nothing else ---------- */

test('5: a full refund or a reversal ends the pass and its included check, once', async () => {
  for (const type of ['PAYMENT.CAPTURE.REFUNDED', 'PAYMENT.CAPTURE.REVERSED']) {
    db.purchases = []; db.profiles = [];
    const p = pass();
    await completed(p);
    const bought = purchase({ trip_id: 't2', status: 'paid', paid_at: at(0) });
    const included = purchase({ trip_id: 't3', status: 'paid', source: 'premium_included', amount: 0, paypal_order_id: null, paid_at: at(0) });
    const id = { id: 'R-same' };
    assert.equal((await refund(p, 49, id, type)).status, 200);
    await refund(p, 49, id, type);
    assert.deepEqual([p.status, bought.status, included.status], ['revoked', 'paid', 'revoked'], type);
    assert.equal(me().plan, 'free');
    await completed(p);
    assert.equal(me().plan, 'free', 'a late COMPLETED does not bring it back');
  }
});

test('5: refunding one of two passes leaves the other one whole', async () => {
  for (const which of [0, 1]) {
    db.purchases = []; db.profiles = [];
    const both = [pass(), pass()];
    for (const p of both) await completed(p);
    near(daysLeft(), 120);
    await refund(both[which], 49);
    near(daysLeft(), 60, `refunded ${which}`);
    await refund(both[1 - which], 49);
    assert.equal(me().plan, 'free');
  }
});

test('5: a pass keeps its full 60 days after an earlier one was taken back', async () => {
  const { passTime } = await import('./planLedger.ts');
  const day = (d: number) => new Date(d * DAY).toISOString();
  const row = (id: string, from: number, at: number, removal?: object) => ({
    id, status: removal ? 'revoked' : 'paid', paid_at: day(at),
    note: JSON.stringify({ grant: { state: 'done', at: day(at), base: day(from), next: { plan_until: day(from + 60) } }, removal }),
  });
  // Bought on days 0, 1 and 2. The first was refunded on day 10, with 50 days unused.
  const rows = [row('a', 0, 0, { state: 'done', at: day(10), removedMs: 50 * DAY }), row('b', 60, 1), row('c', 120, 2)] as never[];
  assert.deepEqual(passTime(rows, 'b'), { from: 10 * DAY, to: 70 * DAY });
  assert.deepEqual(passTime(rows, 'c'), { from: 70 * DAY, to: 130 * DAY });
  // Two passes from before this record existed: the second follows the first
  const old = [{ id: 'x', status: 'paid', paid_at: day(0), note: null }, { id: 'y', status: 'paid', paid_at: day(20), note: null }] as never[];
  assert.deepEqual(passTime(old, 'y'), { from: 60 * DAY, to: 120 * DAY });
});

test('5: a refund does not touch a subscription or an owner grant that replaced the pass', async () => {
  for (const row of [
    { plan: 'pro', plan_until: null, plan_source: 'paypal' },
    { plan: 'premium', plan_until: null, plan_source: 'grant' },
    { plan: 'premium', plan_until: at(200), plan_source: 'grant' },
  ]) {
    db.purchases = []; db.profiles = [];
    const p = pass();
    await completed(p);
    Object.assign(me(), row);
    await refund(p, 49);
    assert.equal(p.status, 'revoked');
    assert.deepEqual([me().plan, me().plan_until], [row.plan, row.plan_until]);
  }
});

test('5: a refund survives an outage at any point and is applied once', async () => {
  for (const lost of [false, true])
    for (let k = 1; k <= 12; k++) {
      db.purchases = []; db.profiles = [];
      const [a, b] = [pass(), pass()];
      await completed(a); await completed(b);
      let i = 0;
      const hit = (t: string) => (t === 'purchases' || t === 'profiles') && ++i === k;
      if (lost) loseReplyOn = hit; else failOn = hit;
      const id = { id: 'R-outage' };
      await refund(b, 49, id);
      failOn = null; loseReplyOn = null;
      await refund(b, 49, id); await refund(b, 49, id);
      assert.equal(b.status, 'revoked', `lost=${lost} call=${k}`);
      near(daysLeft(), 60, `lost=${lost} call=${k}`);
    }
});

test('5: partial refunds: the 49 minus 29.90 rule ends the pass and keeps the check, anything else keeps access', async () => {
  const p = pass();
  await completed(p);
  const included = purchase({ trip_id: 't3', status: 'paid', source: 'premium_included', amount: 0, paypal_order_id: null, paid_at: at(0) });
  await refund(p, 10);
  assert.equal(p.status, 'paid');
  near(daysLeft(), 60);
  assert.match(String(p.note), /10/, 'recorded');
  await refund(p, 9.1); // 19.10 in all
  assert.deepEqual([p.status, included.status, me().plan], ['revoked', 'paid', 'free']);

  const check = purchase();
  await completed(check);
  await refund(check, 5);
  assert.equal(check.status, 'paid');
  await refund(check, 24.9);
  assert.equal(check.status, 'revoked', 'two partial refunds that add up to the whole price');
});

test('5: a refund that arrives before the payment is retried, and one that did not go through changes nothing', async () => {
  const p = pass();
  assert.ok((await refund(p, 49)).status >= 500);
  await completed(p);
  await refund(p, 49, { status: 'FAILED' });
  assert.equal(p.status, 'paid');
});

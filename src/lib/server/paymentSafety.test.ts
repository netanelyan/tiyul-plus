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
import { AsyncLocalStorage } from 'node:async_hooks';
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
let alerts: string[];
let subscription: () => Response;
/** Set by `everyOrder`: holds each database call until the test lets it through. */
let gate: (() => Promise<void>) | null = null;

const at = (days: number) => new Date(Date.now() + days * DAY).toISOString();
const ago = (ms: number) => new Date(Date.now() - ms).toISOString();
const claimed = (r: Row) => r.status === 'pending' && (r.note === 'capturing' || String(r.note).startsWith('claim:'));

/** The same rules as the function in sql/supabase-plan-change.sql: all of it, or none of it. */
function commitPlanChange(a: Row): 'done' | 'changed' {
  const sameTime = (x: unknown, y: unknown) => (x == null || y == null ? (x ?? null) === (y ?? null) : Date.parse(String(x)) === Date.parse(String(y)));
  const p = a.p_purchase ? db.purchases.find((r) => r.id === a.p_purchase) : null;
  if (a.p_purchase && (!p || !sameTime(p.updated_at, a.p_seen))) return 'changed';
  const user = p ? p.user_id : a.p_user;
  const r = db.profiles.find((x) => x.user_id === user);
  const was = a.p_was as Row;
  if ((r?.plan ?? 'free') !== was.plan || !sameTime(r?.plan_until, was.plan_until)) return 'changed';
  for (const k of ['plan_source', 'pass_hold', 'paypal_subscription_id'])
    if (JSON.stringify(r?.[k] ?? null) !== JSON.stringify(was[k] ?? null)) return 'changed';
  if (a.p_next) {
    if (r) Object.assign(r, a.p_next); else db.profiles.push({ user_id: user, ...(a.p_next as Row) });
  }
  if (p) Object.assign(p, { note: a.p_note, status: a.p_status, updated_at: new Date(Math.max(Date.now(), Date.parse(String(p.updated_at)) + 1)).toISOString() });
  return 'done';
}

/**
 * Runs the tasks in every order of their database calls that has up to four switches from one
 * task to another in the middle. One call is let through at a time, so each run is one
 * interleaving. EVERY_ORDER=all removes the limit, which takes minutes.
 */
const SWITCHES = process.env.EVERY_ORDER === 'all' ? Infinity : 4;
async function everyOrder(setup: () => Promise<{ tasks: (() => Promise<unknown>)[]; check: (order: string) => Promise<void> }>): Promise<number> {
  const who = new AsyncLocalStorage<number>();
  const path: number[] = [];
  for (let runs = 1; ; runs++) {
    gate = () => Promise.resolve();
    const { tasks, check } = await setup();
    const waiting = tasks.map((): (() => void)[] => []);
    const ready = () => waiting.flatMap((w, i) => (w.length ? [i] : []));
    let done = 0;
    gate = () => new Promise<void>((go) => { waiting[who.getStore()!].push(go); });
    const all = tasks.map((t, i) => who.run(i, () => t().finally(() => { done += 1; })));
    const sizes: number[] = [];
    const order: number[] = [];
    let switches = 0;
    for (;;) {
      while (ready().length + done < tasks.length) await new Promise((r) => setImmediate(r));
      const last = order.at(-1);
      let can = ready();
      if (can.length === 0) break;
      // The task that ran last goes first, so choice 0 is never a switch
      if (last !== undefined && can.includes(last)) can = switches >= SWITCHES ? [last] : [last, ...can.filter((i) => i !== last)];
      const step = sizes.length;
      sizes.push(can.length);
      if (path.length === step) path.push(0);
      const next = can[path[step]];
      if (next !== last && last !== undefined && can[0] === last) switches += 1;
      order.push(next);
      waiting[next].shift()!();
    }
    await Promise.all(all);
    gate = () => Promise.resolve();
    await check(order.join(''));
    path.length = sizes.length;
    while (path.length && path.at(-1)! + 1 >= sizes[path.length - 1]) path.pop();
    if (!path.length) {
      gate = null;
      return runs;
    }
    path[path.length - 1] += 1;
  }
}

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
  failOn = null; loseReplyOn = null; indexed = false; sent = []; mails = 0; alerts = []; gate = null;
  process.env.PURCHASE_ALERT_WEBHOOK = 'https://alerts.test/x';
  subscription = () => Response.json({ status: 'ACTIVE' });
  captureReply = () => Response.json({ purchase_units: [{ payments: { captures: [capture('COMPLETED')] } }] }, { status: 201 });
  order = () => Response.json({ status: 'APPROVED' });

  globalThis.fetch = (async (input: string | URL | Request, init: RequestInit = {}) => {
    const url = new URL(String(input));
    const method = init.method ?? 'GET';
    const p = url.pathname;
    if (url.host === 'api.resend.com') { mails += 1; return Response.json({ id: 'm' }); }
    if (url.host === 'alerts.test') { alerts.push(JSON.parse(String(init.body)).text); return Response.json({}); }
    if (p.includes('/v1/billing/subscriptions/')) return subscription();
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
    if (gate && ['purchases', 'profiles', 'commit_plan_change', 'redeem_promo_plan'].includes(table)) await gate();
    else if (!gate) await new Promise((r) => setTimeout(r, Math.random() * 3)); // let two requests interleave
    if (table === 'redeem_promo_plan') {
      const b = body!;
      const c = (db.promo_codes ??= []).find((r) => r.code === b.p_code);
      const used = (db.promo_redemptions ??= []);
      const said = !c || Number(c.redeemed) >= Number(c.max_redemptions) ? 'invalid_code'
        : used.some((r) => r.code === b.p_code && r.user_id === b.p_user) ? 'already_redeemed'
        : c.days !== b.p_days ? 'changed'
        : commitPlanChange(b);
      if (said === 'done') { c!.redeemed = Number(c!.redeemed) + 1; used.push({ code: b.p_code, user_id: b.p_user }); }
      return loseReplyOn?.(table, method) ? Promise.reject(new Error('timeout')) : Response.json(said);
    }
    if (table === 'commit_plan_change') {
      const said = commitPlanChange(body!);
      return loseReplyOn?.(table, method) ? Promise.reject(new Error('timeout')) : Response.json(said);
    }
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
      : v === 'neq.null' ? r[k] != null
      : v.startsWith('lte.') ? r[k] != null && Date.parse(String(r[k])) <= Date.parse(v.slice(4))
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
        const hit = (t: string) => ['purchases', 'profiles', 'commit_plan_change'].includes(t) && ++i === k;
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

test('5: a full refund or a reversal ends the pass once, and the checks taken with it stay', async () => {
  for (const type of ['PAYMENT.CAPTURE.REFUNDED', 'PAYMENT.CAPTURE.REVERSED']) {
    db.purchases = []; db.profiles = [];
    const p = pass();
    await completed(p);
    const bought = purchase({ trip_id: 't2', status: 'paid', paid_at: at(0) });
    const included = purchase({ trip_id: 't3', status: 'paid', source: 'premium_included', amount: 0, paypal_order_id: null, paid_at: at(0) });
    const id = { id: 'R-same' };
    assert.equal((await refund(p, 49, id, type)).status, 200);
    await refund(p, 49, id, type);
    assert.deepEqual([p.status, bought.status, included.status], ['revoked', 'paid', 'paid'], type);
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
    note: JSON.stringify({ grant: { state: 'done', at: day(at), base: day(from), until: day(from + 60) }, removal }),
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
      const hit = (t: string) => ['purchases', 'profiles', 'commit_plan_change'].includes(t) && ++i === k;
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

/* ---------- 7. Exactly once, in every order the database can see ---------- */

test('7: two deliveries of one payment, in every order: 60 days', async () => {
  const runs = await everyOrder(async () => {
    db.purchases = []; db.profiles = [];
    const p = pass();
    return {
      tasks: [() => completed(p), () => completed(p)],
      check: async (order) => { await completed(p); near(daysLeft(), 60, order); },
    };
  });
  assert.ok(runs > 20, `only ${runs} orders were tried`);
});

test('7: two passes paid together, in every order: 120 days', async () => {
  await everyOrder(async () => {
    db.purchases = []; db.profiles = [];
    const [a, b] = [pass(), pass()];
    return {
      tasks: [() => completed(a), () => completed(b)],
      check: async (order) => { await completed(a); await completed(b); near(daysLeft(), 120, order); },
    };
  });
});

test('7: one refund delivered twice, in every order, leaves the other pass whole', async () => {
  for (const which of [0, 1])
    await everyOrder(async () => {
      db.purchases = []; db.profiles = [];
      const both = [pass(), pass()];
      for (const p of both) await completed(p);
      const go = () => refund(both[which], 49, { id: 'R-twice' });
      return { tasks: [go, go], check: async (order) => { await go(); near(daysLeft(), 60, `refunded ${which}, ${order}`); } };
    });
});

test('7: a refund of one pass while another is granted, in every order: 60 days', async () => {
  await everyOrder(async () => {
    db.purchases = []; db.profiles = [];
    const [a, b] = [pass(), pass()];
    await completed(a);
    const back = () => refund(a, 49, { id: 'R-cross' });
    return {
      tasks: [back, () => completed(b)],
      check: async (order) => { await back(); await completed(b); near(daysLeft(), 60, order); assert.equal(a.status, 'revoked'); },
    };
  });
});

test('7: a payment and its own refund, or the refunds of two passes, in every order: nothing is left', async () => {
  await everyOrder(async () => {
    db.purchases = []; db.profiles = [];
    const p = pass();
    const back = () => refund(p, 49, { id: 'R-own' });
    return {
      tasks: [() => completed(p), back],
      check: async (order) => { await completed(p); await back(); assert.deepEqual([p.status, me()?.plan ?? 'free'], ['revoked', 'free'], order); },
    };
  });
  await everyOrder(async () => {
    db.purchases = []; db.profiles = [];
    const [a, b] = [pass(), pass()];
    await completed(a); await completed(b);
    const [x, y] = [() => refund(a, 49, { id: 'RX' }), () => refund(b, 49, { id: 'RY' })];
    return {
      tasks: [x, y],
      check: async (order) => { await x(); await y(); assert.deepEqual([a.status, b.status, me().plan], ['revoked', 'revoked', 'free'], order); },
    };
  });
});

test('7: a server that stops at any point, and wakes up after the next delivery, grants 60 days', async () => {
  for (const wakes of [false, true])
    for (let k = 1; k <= 8; k++) {
      db.purchases = []; db.profiles = [];
      const p = pass();
      let calls = 0;
      let wake = () => {};
      gate = () => (++calls === k ? new Promise<void>((r) => { wake = r; }) : Promise.resolve());
      const first = completed(p);
      for (let i = 0; i < 50; i++) await new Promise((r) => setImmediate(r));
      gate = null;
      await completed(p);
      if (wakes) { wake(); await first; }
      near(daysLeft(), 60, `stopped at ${k}, wakes=${wakes}`);
    }
});

/* ---------- 8. A pass that never gave days takes none back ---------- */

test('8: refunding a pass that was never granted leaves the others alone', async () => {
  // Paid while a subscription ran, so no days were added. A later pass did add its 60.
  const never = pass({ status: 'paid', paid_at: ago(2 * DAY), note: JSON.stringify({ grant: { state: 'none' } }) });
  const later = pass();
  await completed(later);
  await refund(never, 49);
  assert.equal(never.status, 'revoked');
  near(daysLeft(), 60);

  // And one whose days are still waiting: it closes, and a late delivery does not open it
  const waiting = pass({ status: 'paid', paid_at: ago(DAY), note: JSON.stringify({ grant: { state: 'todo' } }) });
  assert.equal((await refund(waiting, 49)).status, 200);
  await completed(waiting);
  assert.equal(waiting.status, 'revoked');
  near(daysLeft(), 60);
});

/* ---------- 9. Money taken and nothing given: the owner hears about it once ---------- */

const sweep = async () => (await import('./stuckPayments.ts')).sweepStuckPayments();
const heard = async () => { await new Promise((r) => setTimeout(r, 15)); return alerts.length; };

test('9: a grant that keeps failing alerts once, is listed for the owner, and is finished as soon as it can be', async () => {
  const p = pass();
  failOn = (t) => t === 'profiles' || t === 'commit_plan_change';
  assert.ok((await completed(p)).status >= 500);
  await sweep();
  assert.equal(await heard(), 0, 'the first minutes are PayPal retrying');
  p.paid_at = ago(10 * 60_000);
  for (let i = 0; i < 3; i++) await sweep();
  assert.equal(await heard(), 1);
  const { computeStats } = await import('./purchases.ts');
  assert.deepEqual(computeStats(db.purchases as never).ungranted.map((x) => x.id), [p.id]);

  failOn = null;
  await sweep();
  near(daysLeft(), 60);
  assert.deepEqual(computeStats(db.purchases as never).ungranted, []);
  await sweep();
  near(daysLeft(), 60);
  assert.equal(await heard(), 1);
});

test('9: a payment with no webhook alerts once, without the buyer coming back', async () => {
  order = orderWith('COMPLETED');
  const p = purchase({ note: 'capturing', updated_at: ago(10 * 60_000) });
  await (await import('./capturePurchase.ts')).stillBlocks(p as never);
  assert.equal(await heard(), 0, 'looking at the page is not what alerts');
  for (let i = 0; i < 3; i++) await sweep();
  assert.equal(await heard(), 1);
  assert.match(alerts[0], new RegExp(String(p.id)));
  assert.deepEqual([p.status, p.note], ['pending', 'capturing'], 'only the webhook marks it paid');

  // Opened and never paid: nothing to say
  order = () => Response.json({ status: 'APPROVED' });
  purchase({ note: 'capturing', updated_at: ago(10 * 60_000) });
  await sweep();
  assert.equal(await heard(), 1);
});

test('9: an event that keeps failing alerts once, on the second delivery', async () => {
  const p = purchase();
  const realNow = Date.now;
  failOn = (t) => t === 'purchases';
  try {
    await completed(p);
    await completed(p);
    assert.equal(await heard(), 0, 'two at the same moment are not a second delivery');
    for (const min of [3, 10, 60]) { Date.now = () => realNow() + min * 60_000; await completed(p); }
  } finally {
    Date.now = realNow;
  }
  assert.equal(await heard(), 1);
});

/* ---------- 10. Refunds count once, in any order ---------- */

test('10: partial refunds of 20 and 10 are 30, in either order', async () => {
  for (const flip of [false, true]) {
    db.purchases = []; db.profiles = [];
    const p = pass();
    await completed(p);
    const parts = [
      () => refund(p, 20, { id: 'RA', seller_payable_breakdown: { total_refunded_amount: { value: '20.00' } } }),
      () => refund(p, 10, { id: 'RB', seller_payable_breakdown: { total_refunded_amount: { value: '30.00' } } }),
    ];
    if (flip) parts.reverse();
    for (const go of [...parts, ...parts]) await go();
    assert.equal(p.status, 'paid', `flip=${flip}`);
    near(daysLeft(), 60);
    const { computeStats } = await import('./purchases.ts');
    assert.equal(computeStats(db.purchases as never).revenueILS, 19);
  }
});

/* ---------- 11. A cancelled subscription runs until the end of what was paid ---------- */

const ends = (type: string, billing_info?: Row, id = 'I-1') => hook(`BILLING.SUBSCRIPTION.${type}`, { id, custom_id: USER, billing_info });
const subscribed = () => profile({ plan: 'pro', plan_until: null, plan_source: 'paypal', paypal_subscription_id: 'I-1' });

test('11: cancelling keeps the plan until the end of the month paid for, and repeats change nothing', async () => {
  const { paidThrough } = await import('./paypalSubs.ts');
  // 31 days, the longest month: somebody billed on the 31st who paid on 28 February has until 31 March
  assert.equal(paidThrough('2027-02-28T10:00:00Z'), '2027-03-31T10:00:00.000Z');
  assert.equal(paidThrough(undefined), null);
  // PayPal's own date when it is one billing cycle away, and not when it is a retry or nonsense
  assert.equal(paidThrough('2026-11-05T10:00:00Z', '2026-12-05T10:00:00Z'), '2026-12-05T10:00:00.000Z');
  for (const next of ['2026-11-07T10:00:00Z', '2027-01-20T10:00:00Z', 'x'])
    assert.equal(paidThrough('2026-11-05T10:00:00Z', next), '2026-12-06T10:00:00.000Z', next);

  for (const type of ['CANCELLED', 'SUSPENDED', 'EXPIRED']) {
    subscribed(); mails = 0;
    const paid = ago(10 * DAY);
    await ends(type, { last_payment: { time: paid } });
    assert.deepEqual([me().plan, me().plan_until, me().plan_source], ['pro', paidThrough(paid), 'paypal'], type);
    await ends(type, { last_payment: { time: paid } });
    assert.equal(me().plan_until, paidThrough(paid));
    await heard();
    assert.equal(mails, 1, 'one email');
  }
});

test('11: the last payment is asked of PayPal when the event does not say, and no answer means try again', async () => {
  subscribed();
  subscription = () => new Response('{}', { status: 500 });
  assert.ok((await ends('CANCELLED')).status >= 500);
  assert.deepEqual([me().plan, me().plan_until], ['pro', null]);
  subscription = () => Response.json({ status: 'CANCELLED', billing_info: { last_payment: { time: ago(DAY) } } });
  await ends('CANCELLED');
  assert.ok((daysLeft() ?? 0) > 25);
});

test('11: nothing paid, or a paid month that is over, ends now', async () => {
  subscribed();
  subscription = () => Response.json({ status: 'CANCELLED', billing_info: {} });
  await ends('CANCELLED');
  assert.equal(me().plan, 'free');
  subscribed();
  await ends('SUSPENDED', { last_payment: { time: ago(40 * DAY) } });
  assert.deepEqual([me().plan, me().plan_until, me().plan_source], ['free', null, null]);
});

test('11: cancelling an older subscription does not end the current one', async () => {
  subscribed();
  await ends('CANCELLED', { last_payment: { time: ago(40 * DAY) } }, 'I-OLD');
  assert.deepEqual([me().plan, me().plan_until], ['pro', null]);
});

test('11: a pass is not sold on top of a cancelled Pro month', async () => {
  const { tripPassWorthBuying } = await import('../tripPass.ts');
  assert.equal(tripPassWorthBuying({ plan: 'pro', plan_until: at(10), plan_source: 'paypal' }), false);
  assert.equal(tripPassWorthBuying({ plan: 'pro', plan_until: ago(DAY), plan_source: 'paypal' }), true);
  assert.equal(tripPassWorthBuying({ plan: 'premium', plan_until: at(10), plan_source: 'paypal' }), true);
});

/* ---------- 12. No pass is sold before both SQL files ran ---------- */

test('12: a pass is sold only when the plan function is in the database, and the flag is set last', async () => {
  const { tripPassSellable, invalidateFlags } = await import('./flags.ts');
  for (const [keys, want] of [[['trip_pass_ready'], false], [['plan_change_v2_ready'], false], [['trip_pass_ready', 'plan_change_v2_ready'], true]] as const) {
    db.app_flags = keys.map((key) => ({ key, value: true }));
    invalidateFlags();
    assert.equal(await tripPassSellable(), want, keys.join());
  }
  invalidateFlags();
  const { readFileSync } = await import('node:fs');
  const sql = readFileSync('sql/supabase-plan-change.sql', 'utf8');
  assert.ok(sql.indexOf('insert into public.app_flags') > sql.indexOf('grant execute on function'));
  assert.ok(sql.indexOf('to_regprocedure(') > 0, 'the flag depends on the function being there');
});

/* ---------- 13. Pro during a pass: the days left wait, and continue after Pro ---------- */

const starts = (id = 'I-1', sub: Row = {}) => hook('BILLING.SUBSCRIPTION.ACTIVATED', { id, custom_id: `${USER}|pro`, ...sub });
const held = () => ((me()?.pass_hold as { ms: number } | null)?.ms ?? 0) / DAY;
const status = (s: string) => { subscription = () => Response.json({ status: s, billing_info: { last_payment: { time: ago(DAY) } } }); };
/** Moves every date in the database back, as if this many days went by. */
const wait = (days: number) => {
  const back = (v: unknown): unknown =>
    typeof v === 'string' && /^\d{4}-\d\d-\d\dT/.test(v) ? new Date(Date.parse(v) - days * DAY).toISOString()
    : typeof v === 'string' && v.startsWith('{') ? JSON.stringify(back(JSON.parse(v)))
    : Array.isArray(v) ? v.map(back)
    : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, back(x)]))
    : v;
  for (const t of ['purchases', 'profiles']) for (const r of db[t]) Object.assign(r, back(r));
};
/** Pro is over: the paid month passed and the timer ran. */
const proOver = async (days: number) => { await ends('CANCELLED', { last_payment: { time: ago(1000) } }); wait(days); await sweep(); };

test('13: subscribing keeps the days left, cancelling runs the paid month, and then the days continue', async () => {
  await completed(pass());
  wait(20);
  await starts(); await starts();
  assert.deepEqual([me().plan, me().plan_until, me().plan_source], ['pro', null, 'paypal']);
  near(held(), 40);
  wait(15);
  await ends('CANCELLED', { last_payment: { time: ago(5 * DAY) } });
  assert.equal(me().plan, 'pro');
  assert.ok(daysLeft()! > 22 && daysLeft()! < 27);
  await sweep();
  assert.equal(me().plan, 'pro', 'the paid month is not cut short');
  wait(daysLeft()!);
  await sweep(); await sweep();
  assert.deepEqual([me().plan, me().plan_source], ['premium', 'trip_pass']);
  near(daysLeft(), 40);
  near(held(), 0);
});

test('13: a subscription with nothing left to run gives the days back at once', async () => {
  await completed(pass());
  await starts();
  await ends('SUSPENDED', { last_payment: { time: ago(40 * DAY) } });
  assert.equal(me().plan_source, 'trip_pass');
  near(daysLeft(), 60);
});

test('13: refunding a pass during Pro takes only its own days, and Pro goes on', async () => {
  for (const which of [0, 1]) {
    db.purchases = []; db.profiles = [];
    const both = [pass(), pass()];
    for (const p of both) await completed(p);
    wait(10);
    await starts();
    near(held(), 110);
    wait(5);
    await refund(both[which], 49);
    assert.deepEqual([me().plan, me().plan_until], ['pro', null]);
    near(held(), which ? 50 : 60, `refunded ${which}`);
    await refund(both[1 - which], 49);
    near(held(), 0);
    await proOver(32);
    assert.equal(me().plan_until === null ? me().plan : 'dated', 'free');
  }
});

test('13: refunding after Pro takes only that pass, though its dates moved', async () => {
  for (const which of [0, 1]) {
    db.purchases = []; db.profiles = [];
    const both = [pass(), pass()];
    for (const p of both) await completed(p);
    wait(10);
    await starts();
    wait(70);
    await ends('SUSPENDED', { last_payment: { time: ago(40 * DAY) } });
    near(daysLeft(), 110);
    wait(5);
    await refund(both[which], 49);
    near(daysLeft(), which ? 45 : 60, `refunded ${which}`);
  }
});

test('13: a check taken with Pro is not counted against the pass', async () => {
  const p = pass();
  await completed(p);
  wait(10);
  await starts();
  purchase({ trip_id: 't3', status: 'paid', source: 'premium_included', amount: 0, paypal_order_id: null, paid_at: at(0) });
  await refund(p, 19.1);
  assert.equal(p.status, 'paid', '19.10 is the refund after one check, and none was taken with the pass');
});

test('13: a second pass after Pro adds to the days that were kept, even before the timer ran', async () => {
  await completed(pass());
  await starts();
  await ends('CANCELLED', { last_payment: { time: ago(1000) } });
  wait(32);
  await completed(pass());
  near(daysLeft(), 120);
  await sweep();
  near(daysLeft(), 120);
});

test('13: a pass and a subscription that arrive together, in every order, lose nothing', async () => {
  await everyOrder(async () => {
    db.purchases = []; db.profiles = [];
    const [a, b] = [pass(), pass()];
    await completed(a);
    return {
      tasks: [() => starts(), () => refund(a, 49, { id: 'R-pro' })],
      check: async (order) => {
        await starts(); await refund(a, 49, { id: 'R-pro' });
        assert.deepEqual([me().plan, a.status, b.status], ['pro', 'revoked', 'pending'], order);
        near(held(), 0, order);
      },
    };
  });
  await everyOrder(async () => {
    db.purchases = []; db.profiles = [];
    await completed(pass());
    return { tasks: [() => starts(), () => starts()], check: async (order) => { near(held(), 60, order); } };
  });
  await everyOrder(async () => {
    db.purchases = []; db.profiles = [];
    await completed(pass());
    await starts();
    Object.assign(me(), { plan_until: ago(1000) });
    const next = pass();
    return { tasks: [sweep, () => completed(next)], check: async (order) => { await completed(next); await sweep(); near(daysLeft(), 120, order); } };
  });
});

test('13: an activation delivered again after the subscription ended does not bring Pro back', async () => {
  await completed(pass());
  await starts();
  await ends('CANCELLED', { last_payment: { time: ago(40 * DAY) } });
  status('CANCELLED');
  assert.equal((await starts()).status, 200);
  assert.equal(me().plan, 'premium');
  near(daysLeft(), 60);
  status('ACTIVE'); // suspended and then resumed at PayPal
  await starts();
  assert.equal(me().plan, 'pro');
  near(held(), 60);
});

/* ---------- 14. A late activation, and orders nobody paid ---------- */

test('14: an activation or update that arrives after the end gives nothing, and no answer means try again', async () => {
  for (const type of ['ACTIVATED', 'UPDATED']) {
    db.app_flags = [{ key: 'paypal_plan_id_sandbox_pro', value: 'P-PRO' }];
    const late = () => hook(`BILLING.SUBSCRIPTION.${type}`, { id: 'I-1', custom_id: `${USER}|pro`, plan_id: 'P-PRO' });
    status('CANCELLED');
    // Whatever the profile says: it was cancelled here, or the cancellation came first and found nothing to end
    for (const row of [{}, { plan: 'pro', plan_until: at(10), plan_source: 'paypal', paypal_subscription_id: 'I-1' }, { plan: 'pro', plan_until: at(10), plan_source: 'paypal' }]) {
      profile(row);
      const before = JSON.stringify(me());
      assert.equal((await late()).status, 200);
      assert.equal(JSON.stringify(me()), before, type);
    }
    profile();
    subscription = () => new Response('{}', { status: 500 });
    assert.ok((await late()).status >= 500);
    assert.equal(me().plan, 'free');
  }
});

test('14: a cancellation in the middle of an activation, in every order, never leaves Pro without an end', async () => {
  await everyOrder(async () => {
    db.purchases = []; db.profiles = [];
    profile();
    let live = true;
    subscription = () => Response.json({ status: live ? 'ACTIVE' : 'CANCELLED', billing_info: { last_payment: { time: ago(DAY) } } });
    const stop = async () => { await gate!(); live = false; return ends('CANCELLED'); };
    return {
      tasks: [() => starts(), stop],
      check: async (order) => { assert.ok(me().plan === 'free' || me().plan_until, order); },
    };
  });
});

test('14: an unpaid order is let go, an expired one is closed, and one under review is asked about less and less', async () => {
  let asked = 0;
  const says = (reply: () => Response) => { order = () => { asked += 1; return reply(); }; };
  const stuck = (hours: number) => purchase({ note: 'capturing', created_at: ago(hours * 3_600_000), updated_at: ago(hours * 3_600_000) });

  says(() => Response.json({ status: 'APPROVED' }));
  const [fresh, old] = [stuck(1), stuck(30)];
  await sweep();
  assert.deepEqual([fresh.status, fresh.note, old.status], ['pending', null, 'failed']);
  says(() => new Response('{}', { status: 404 }));
  const gone = stuck(1);
  await sweep();
  assert.equal(gone.status, 'failed');
  asked = 0;
  await sweep();
  assert.equal(asked, 0);

  const realNow = Date.now;
  says(orderWith('PENDING'));
  const review = stuck(1);
  try {
    for (let min = 0; min < 24 * 60; min += 2) { Date.now = () => realNow() + min * 60_000; await sweep(); }
  } finally {
    Date.now = realNow;
  }
  assert.ok(asked > 3 && asked < 30, `asked ${asked} times in a day`);
  assert.equal(review.note, 'capturing');
  assert.equal(await heard(), 0);
});

/* ---------- 15. Promo codes, passes, Pro and the owner's grants, in every order ---------- */

const gifts = () => import('./planGifts.ts');
let codeNo = 0;
const promo = async (days = 30, plan = 'premium') => {
  const code = `CODE${(codeNo += 1)}`;
  (db.promo_codes ??= []).push({ code, days, plan, redeemed: 0, max_redemptions: 5 });
  return (await gifts()).redeemPromo(USER, code);
};
const owner = async (days: number | null, plan: 'premium' | 'pro' = 'premium') => (await gifts()).ownerGrant(USER, { days, plan });
const stopPro = () => ends('SUSPENDED', { last_payment: { time: ago(40 * DAY) } });

test('15: a code redeemed during Pro waits, and cancelling still ends Pro', async () => {
  subscribed();
  const got = await promo(30);
  assert.ok('waits' in got && got.waits);
  assert.deepEqual([me().plan, me().plan_source], ['pro', 'paypal']);
  await stopPro();
  assert.deepEqual([me().plan, me().plan_source], ['premium', 'promo']);
  near(daysLeft(), 30);
});

test('15: Pro that a code had marked as stripe can be cancelled again', async () => {
  profile({ plan: 'pro', plan_until: null, plan_source: 'stripe', paypal_subscription_id: 'I-1' });
  const { existingSubscription } = await import('./paypalSubs.ts');
  assert.equal((await existingSubscription(USER))?.source, 'paypal');
  await ends('CANCELLED', { last_payment: { time: ago(DAY) } });
  assert.ok(daysLeft()! > 27);
});

test('15: every order of a pass, a code, a grant and Pro keeps every day and leaves nothing without an end', async () => {
  const days: Record<string, number> = { pass: 60, promo: 30, grant: 20, pro: 0, forever: 0 };
  const act: Record<string, () => Promise<unknown>> = {
    pass: () => completed(pass()), promo: () => promo(30), grant: () => owner(20), pro: () => starts(), forever: () => owner(null),
  };
  const orders = (left: string[]): string[][] => (left.length ? left.flatMap((x) => orders(left.filter((y) => y !== x)).map((o) => [x, ...o])) : [[]]);
  const sets = [['pass', 'promo', 'grant', 'pro'], ['pass', 'promo', 'pro', 'forever'], ['grant', 'pro', 'forever'], ['promo', 'grant'], ['pass', 'grant'], ['pass', 'promo'], ['pass', 'pro'], ['promo', 'pro'], ['grant', 'pro'], ['pass', 'forever'], ['promo', 'forever']];
  for (const order of sets.flatMap(orders)) {
    db.purchases = []; db.profiles = []; db.promo_codes = []; db.promo_redemptions = [];
    let want = 0;
    for (const [i, x] of order.entries()) {
      const before = order.slice(0, i);
      const covered = before.includes('forever') && x === 'promo' && !before.includes('pro');
      // A pass is not sold while something without an end runs. If it was paid anyway, the owner is told to return the money.
      const refused = x === 'pass' && (before.includes('pro') || before.includes('forever'));
      await act[x]();
      if (!covered && !refused) want += days[x];
    }
    const name = order.join(' > ');
    if (order.includes('pro')) {
      assert.equal(me().plan, 'pro', name);
      assert.equal(me().plan_source, 'paypal', name);
      await stopPro();
    }
    if (order.includes('forever')) assert.deepEqual([me().plan, me().plan_until, me().plan_source], ['premium', null, 'grant'], name);
    else if (want) near(daysLeft(), want, name);
    else assert.deepEqual([me().plan, me().plan_until], ['free', null], name);
  }
});

test('15: a better plan runs first, and what it replaced comes back after it', async () => {
  profile({ plan: 'premium', plan_until: null, plan_source: 'grant' });
  await promo(30, 'pro');
  assert.equal(me().plan, 'pro');
  near(daysLeft(), 30);
  wait(31);
  await sweep();
  assert.deepEqual([me().plan, me().plan_until, me().plan_source], ['premium', null, 'grant']);

  profile({ plan: 'pro', plan_until: at(10), plan_source: 'grant' });
  await owner(null, 'premium');
  assert.equal(me().plan, 'pro');
  near(daysLeft(), 10);
  wait(11);
  await sweep();
  assert.deepEqual([me().plan, me().plan_until], ['premium', null]);

  profile({ plan: 'pro', plan_until: at(10), plan_source: 'promo' });
  await starts(); await stopPro();
  assert.equal(me().plan, 'pro', 'days of Pro come back as Pro');
  near(daysLeft(), 10);
});

test('15: a code that adds nothing is not used up', async () => {
  profile({ plan: 'pro', plan_until: null, plan_source: 'grant' });
  assert.deepEqual(await promo(30), { error: 'already_unlimited' });
  assert.equal(db.promo_codes.at(-1)!.redeemed, 0);
});

test('15: a refund after a code or a grant takes the days of the pass and leaves the gift', async () => {
  for (const [give, left] of [[() => promo(30), 30], [() => owner(20), 20]] as const) {
    db.purchases = []; db.profiles = [];
    const p = pass();
    await completed(p);
    wait(10);
    await give();
    near(daysLeft(), 50 + left);
    await refund(p, 49);
    near(daysLeft(), left);
  }
});

test('15: one code redeemed twice at once, or next to an activation, in every order, counts once', async () => {
  const { redeemPromo } = await gifts();
  const fresh = () => {
    db.purchases = []; db.profiles = []; db.promo_redemptions = [];
    db.promo_codes = [{ code: 'ONCE', days: 30, plan: 'premium', redeemed: 0, max_redemptions: 5 }];
  };
  await everyOrder(async () => {
    fresh();
    return { tasks: [() => redeemPromo(USER, 'ONCE'), () => redeemPromo(USER, 'ONCE')], check: async (o) => near(daysLeft(), 30, o) };
  });
  await everyOrder(async () => {
    fresh();
    return {
      tasks: [() => redeemPromo(USER, 'ONCE'), () => starts()],
      check: async (o) => { assert.equal(me().plan_source, 'paypal', o); near(held(), 30, o); },
    };
  });
});

test('15: a code is not used up when the days could not be written, and a lost answer is not an error', async () => {
  profile();
  db.promo_codes = [{ code: 'X1', days: 30, plan: 'premium', redeemed: 0, max_redemptions: 5 }];
  const { redeemPromo } = await gifts();
  failOn = (t) => t === 'redeem_promo_plan';
  assert.deepEqual(await redeemPromo(USER, 'X1'), { error: 'unavailable' });
  failOn = null;
  loseReplyOn = (t) => t === 'redeem_promo_plan';
  assert.ok(!('error' in (await redeemPromo(USER, 'X1'))));
  near(daysLeft(), 30);
});

test('15: the owner cannot take away a plan that PayPal still bills for', async () => {
  const { ownerRevoke } = await gifts();
  subscribed();
  assert.equal(await ownerRevoke(USER), 'subscription');
  assert.equal(me().plan, 'pro');
  profile({ plan: 'premium', plan_until: at(10), plan_source: 'grant', pass_hold: { ms: DAY, pauses: [] } });
  assert.equal(await ownerRevoke(USER), 'done');
  assert.deepEqual([me().plan, me().plan_until, me().pass_hold], ['free', null, null]);
});

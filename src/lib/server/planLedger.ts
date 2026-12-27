/**
 * Moving a pass onto the buyer's profile and off it again, exactly once.
 *
 * The purchase and the profile are two rows. `commit_plan_change`
 * (sql/supabase-plan-change.sql) writes both in one transaction, and only if both still look
 * the way they were read here. So of two deliveries that arrive together one writes, and the
 * other reads again and finds it done. A server that stops in the middle has written nothing.
 *
 * What was done is kept on the purchase (`note`, as JSON), because a later refund has to
 * know which days came from which pass. The arithmetic of a grant is `tripPassGrant` in
 * lib/tripPass.ts. The arithmetic of taking one back is `passTime` here: passes bought on
 * top of each other are one window after another, so removing one leaves the days of the others.
 *
 * A Pro subscription that starts during a pass stops its clock. The time left waits in
 * `profiles.pass_hold` and continues when Pro ends, and the windows move by as long as Pro ran.
 */
import { randomUUID } from 'node:crypto';
import { invalidatePlanCache } from '@/lib/server/identity';
import { eq, pgFilter, pgLimit, pgQuery, pgSelect } from '@/lib/server/pgrest';
import { purchasesFor, readPurchase, type PurchaseListRow } from '@/lib/server/purchases';
import { adminRpc, adminSelect, adminUpdate } from '@/lib/server/supabaseAdmin';
import { effectivePlan, type PaidPlan, type Plan } from '@/lib/plans';
import { DATED_SOURCES, PASS_DAY_SOURCES, TRIP_PASS_DAYS, TRIP_PASS_PLAN_SOURCE, TRIP_PASS_PRODUCT, tripPassGrant, type PassHold, type PlanRow } from '@/lib/tripPass';

const DAY_MS = 86_400_000;
const MINUTE_MS = 60_000;
/** Each retry means somebody else changed the same account in between, so a few are plenty. */
const TRIES = 6;

export interface State {
  plan: string;
  plan_until: string | null;
  plan_source: string | null;
  pass_hold: PassHold | null;
  paypal_subscription_id: string | null;
}

export interface Ledger {
  /** todo: paid, and the days are not on the profile yet. none: there was nothing to add. */
  grant?: {
    state: 'todo' | 'done' | 'none';
    at?: string;
    /** Where this pass's own 60 days begin, and the date the plan got. */
    base?: string;
    until?: string;
  };
  removal?: { state: 'done' | 'none'; at: string; removedMs: number };
  /** `amount` is this refund alone. `total` is what PayPal said was refunded so far. */
  refunds?: { id: string; amount: number; total: number; at: string }[];
  /** When the owner was told that the days are stuck. */
  alerted?: string;
  /** Different on every write, so a server that lost the answer can recognise its own. */
  by?: string;
  /** A note a person wrote before the ledger began. */
  text?: string;
}

export function readLedger(note: string | null | undefined): Ledger {
  if (!note) return {};
  if (note.startsWith('{')) {
    try {
      return JSON.parse(note) as Ledger;
    } catch {
      /* not ours - keep it as text */
    }
  }
  return { text: note };
}

/** What a pass is marked with in the same write that marks it paid. */
export const GRANT_TODO = JSON.stringify({ grant: { state: 'todo' } } satisfies Ledger);

/** Paid, and the days have not reached the profile. A pass from before the ledger has no `grant` and is finished. */
export const grantUnfinished = (r: Pick<PurchaseListRow, 'note'>): boolean => readLedger(r.note).grant?.state === 'todo';

/**
 * How much of a purchase was returned. PayPal delivers refunds in any order, so its running
 * total is compared with our own sum and never added to it.
 */
export const refundedTotal = (ledger: Ledger): number => {
  const all = ledger.refunds ?? [];
  return Math.max(all.reduce((s, x) => s + x.amount, 0), ...all.map((x) => x.total));
};

/* ---------- the two rows ---------- */

/** The plan columns right now. No row reads as free; 'db-error' is not an answer. */
async function readState(userId: string): Promise<State | 'db-error'> {
  const rows = await adminSelect<Partial<State>>(
    'profiles',
    pgQuery(eq('user_id', userId), pgSelect(['plan', 'plan_until', 'plan_source', 'pass_hold', 'paypal_subscription_id']), pgLimit(1)),
  );
  if (!rows) return 'db-error';
  const r = rows[0];
  return {
    plan: r?.plan ?? 'free', plan_until: r?.plan_until ?? null, plan_source: r?.plan_source ?? null,
    pass_hold: r?.pass_hold ?? null, paypal_subscription_id: r?.paypal_subscription_id ?? null,
  };
}

/** The plan straight from the database, past the five-minute cache. Null = could not read, so do not charge. */
export async function freshPlan(userId: string): Promise<Plan | null> {
  const rows = await adminSelect<PlanRow>('profiles', pgQuery(eq('user_id', userId), pgSelect(['plan', 'plan_until']), pgLimit(1)));
  return rows && effectivePlan(rows[0]);
}

/** The days on hold, for a refund that has to tell checks taken with the pass from checks taken with Pro. */
export async function readHold(userId: string): Promise<PassHold | null | 'db-error'> {
  const s = await readState(userId);
  return s === 'db-error' ? s : s.pass_hold;
}

/** Saves the ledger, only over the row as it was read. Returns the new row, or null to try again later. */
export async function saveLedger<T extends PurchaseListRow>(row: T, ledger: Ledger, patch: Record<string, unknown> = {}): Promise<T | null> {
  const was = Date.parse(row.updated_at);
  const note = JSON.stringify({ ...ledger, by: randomUUID() });
  const change = { ...patch, note, updated_at: new Date(Math.max(Date.now(), Number.isFinite(was) ? was + 1 : 0)).toISOString() };
  const rows = await adminUpdate<T>('purchases', pgQuery(eq('id', row.id), eq('updated_at', row.updated_at)), change);
  if (rows) return rows[0] ?? null;
  // The answer was lost, not necessarily the write
  const now = await readPurchase('id', row.id);
  return now && now !== 'db-error' && now.note === note ? { ...row, ...change } : null;
}

/** Writes both rows, or neither. `next` null: the plan stays, only the purchase is recorded. */
async function commit(
  row: PurchaseListRow, was: State, ledger: Ledger, status: 'paid' | 'revoked', next: State | null,
): Promise<'done' | 'changed' | 'unknown'> {
  const note = JSON.stringify({ ...ledger, by: randomUUID() });
  const said = await adminRpc<string>('commit_plan_change', {
    p_purchase: row.id, p_seen: row.updated_at, p_note: note, p_status: status, p_user: null, p_was: was, p_next: next,
  });
  invalidatePlanCache(row.user_id);
  if (said === 'done' || said === 'changed') return said;
  // No answer. The write may have landed, or may still land. Our own note tells the first; the second is harmless.
  const now = await readPurchase('id', row.id);
  return now && now !== 'db-error' && now.note === note ? 'done' : 'unknown';
}

/** The row again after somebody else changed it, or null when it cannot be read. */
async function again(id: string): Promise<PurchaseListRow | null> {
  const row = await readPurchase('id', id);
  return row === 'db-error' ? null : row;
}

/* ---------- giving a pass ---------- */

/**
 * The 60 days of a paid pass. 'already': it was done before, or taken back meanwhile.
 * `until` null: the account has a plan the pass adds nothing to.
 */
export async function grantPass(start: PurchaseListRow): Promise<'retry' | 'already' | { until: string | null }> {
  let row: PurchaseListRow | null = start;
  for (let i = 0; i < TRIES && row; i++) {
    if (row.status !== 'paid' || !grantUnfinished(row)) return 'already';
    const was = await readState(row.user_id);
    if (was === 'db-error') return 'retry';
    const now = settled(was);
    const g = tripPassGrant(now);
    const at = new Date().toISOString();
    const base = g && new Date(Date.parse(g.plan_until) - TRIP_PASS_DAYS * DAY_MS).toISOString();
    const grant: Ledger['grant'] = g ? { state: 'done', at, base: base!, until: g.plan_until } : { state: 'none', at };
    const said = await commit(row, was, { ...readLedger(row.note), grant }, 'paid', g && { ...now, ...g });
    if (said === 'done') return { until: g?.plan_until ?? null };
    if (said === 'unknown') return 'retry';
    row = await again(row.id);
  }
  return 'retry';
}

/* ---------- taking a pass back ---------- */

/** The window each pass was given, oldest first. A pass that never gave days has none. Passes from before the ledger are worked out from their payment dates. */
function windows(passes: PurchaseListRow[]) {
  let end = 0;
  return passes
    .filter((r) => r.paid_at && r.status !== 'pending' && (readLedger(r.note).grant?.state ?? 'done') === 'done')
    .sort((a, b) => Date.parse(a.paid_at!) - Date.parse(b.paid_at!))
    .map((r) => {
      const { grant, removal } = readLedger(r.note);
      const at = Date.parse(grant?.at ?? r.paid_at!);
      const from = grant?.base ? Date.parse(grant.base) : Math.max(at, end);
      const to = grant?.until ? Date.parse(grant.until) : from + TRIP_PASS_DAYS * DAY_MS;
      end = to;
      return { id: r.id, at, from, to, removed: removal?.removedMs ?? 0, removedAt: Date.parse(removal?.at ?? '') };
    });
}

/** Was a Pro subscription running then, so that the pass was waiting? */
export const onHold = (hold: PassHold | null, at: number): boolean =>
  (hold?.pauses ?? []).some((p) => at >= Date.parse(p.from) && (!p.to || at < Date.parse(p.to)));

/** Where one pass's window lies now: earlier passes taken back pulled it forward, and Pro pushed it back. */
export function passTime(passes: PurchaseListRow[], id: string, hold: PassHold | null = null): { from: number; to: number } | null {
  const all = windows(passes);
  const me = all.find((w) => w.id === id);
  if (!me) return null;
  let { from, to } = me;
  const moves = [
    ...all.filter((w) => w.at < me.at && w.removedAt > me.at).map((w) => ({ at: w.removedAt, by: -w.removed })),
    ...(hold?.pauses ?? [])
      .filter((p) => p.to && Date.parse(p.to) > me.at)
      .map((p) => ({ at: Date.parse(p.from), by: Date.parse(p.to!) - Date.parse(p.from) })),
  ].sort((a, b) => a.at - b.at);
  for (const { at, by } of moves) {
    if (by > 0 && to <= at) continue; // it had ended before Pro began
    if (by < 0 || from >= at) from += by;
    to += by;
  }
  return { from, to };
}

/** A plan that is not made of pass days: a subscription, or a grant the owner wrote over it. */
const replaced = (p: State, now: number) =>
  effectivePlan(p, now) !== 'free' && (!p.plan_until || !PASS_DAY_SOURCES.includes(p.plan_source ?? ''));

/** The plan without the unused days of one pass, or null when none of its days are on it. */
function without(p: State, passes: PurchaseListRow[], id: string): { removedMs: number; next: State } | null {
  const now = Date.now();
  const mine = passTime(passes, id, p.pass_hold);
  if (!mine) return null;
  const pause = openPause(p.pass_hold);
  if (pause) {
    // Its days wait for Pro to end. Pro itself stays as it is.
    const hold = p.pass_hold!;
    const removedMs = Math.min(hold.ms, Math.max(0, mine.to - Math.max(mine.from, Date.parse(pause.from))));
    return removedMs ? { removedMs, next: { ...p, pass_hold: { ...hold, ms: hold.ms - removedMs } } } : null;
  }
  if (!p.plan_until || replaced(p, now) || effectivePlan(p, now) === 'free') return null;
  const removedMs = Math.max(0, mine.to - Math.max(mine.from, now));
  if (!removedMs) return null;
  const until = Date.parse(p.plan_until) - removedMs;
  return {
    removedMs,
    // A minute of slack: what is left after taking back the only pass is rounding, not time
    next: until - now < MINUTE_MS
      ? afterPro(p, now)
      : { ...p, plan_until: new Date(until).toISOString() },
  };
}

/** Closes a refunded pass and takes its unused days off the profile. */
export async function revokePass(start: PurchaseListRow): Promise<'retry' | 'already' | 'done'> {
  let row: PurchaseListRow | null = start;
  for (let i = 0; i < TRIES && row; i++) {
    if (row.status !== 'paid') return 'already';
    // The plan before the passes: if a pass changes after this, so does the plan, and the write is refused
    const was = await readState(row.user_id);
    const passes = was === 'db-error' ? null : await purchasesFor(row.user_id, TRIP_PASS_PRODUCT);
    if (was === 'db-error' || !passes) return 'retry';
    const change = without(was, passes, row.id);
    const removal: Ledger['removal'] = { state: change ? 'done' : 'none', removedMs: change?.removedMs ?? 0, at: new Date().toISOString() };
    const said = await commit(row, was, { ...readLedger(row.note), removal }, 'revoked', change?.next ?? null);
    if (said === 'done') return 'done';
    if (said === 'unknown') return 'retry';
    row = await again(row.id);
  }
  return 'retry';
}

/* ---------- a subscription, before and after a pass ---------- */

/** Pro runs now, and the days of the pass wait. */
const openPause = (hold: PassHold | null) => hold?.pauses.find((p) => !p.to);

const waiting = (hold: PassHold | null) => Boolean(hold && (openPause(hold) || hold.ms > 0 || hold.unlimited));

/** The better of two plans. */
export const better = (a: PaidPlan | undefined, b: PaidPlan): PaidPlan => (a === 'pro' ? a : b);

/** Adds days to what waits. A pass anywhere in them keeps its name, so a refund still finds it. */
export function addToHold(p: State, ms: number, plan: PaidPlan, source: string, now: number): PassHold {
  const hold = p.pass_hold ?? { ms: 0, pauses: [] };
  const kept = hold.ms > 0 ? hold : { plan: undefined, source: undefined };
  return {
    ...hold,
    ms: hold.ms + ms,
    plan: better(kept.plan, plan),
    source: hold.ms > 0 && (kept.source ?? TRIP_PASS_PLAN_SOURCE) === TRIP_PASS_PLAN_SOURCE ? TRIP_PASS_PLAN_SOURCE : source,
    pauses: openPause(hold) ? hold.pauses : [...hold.pauses, { from: new Date(now).toISOString() }],
  };
}

/** What waits once something without an end takes over from this plan. */
export function setAside(p: State, now: number): PassHold | null {
  const plan = effectivePlan(p, now);
  if (plan === 'free') return p.pass_hold;
  if (p.plan_until && DATED_SOURCES.includes(p.plan_source ?? ''))
    return addToHold(p, Date.parse(p.plan_until) - now, plan, p.plan_source!, now);
  if (!p.plan_until && p.plan_source === 'grant')
    return { ...(p.pass_hold ?? { ms: 0, pauses: [] }), unlimited: better(p.pass_hold?.unlimited, plan) };
  return p.pass_hold;
}

/** The plan once what runs now is over at `end`: the days that waited, then a grant without an end, then free. */
function afterPro(p: State, end: number): State {
  const { ms = 0, plan: heldPlan = 'premium', source = TRIP_PASS_PLAN_SOURCE, unlimited, pauses = [] } = p.pass_hold ?? {};
  const closed = pauses.map((x) => (x.to ? x : { ...x, to: new Date(end).toISOString() }));
  if (ms > MINUTE_MS && !(unlimited && better(heldPlan, unlimited) === unlimited)) {
    return {
      ...p, plan: heldPlan, plan_until: new Date(end + ms).toISOString(), plan_source: source,
      pass_hold: { ms: 0, pauses: closed, ...(unlimited && { unlimited }) },
    };
  }
  // Days that a grant without an end covers go on waiting. They matter only if a refund asks about them.
  if (unlimited) {
    const hold = ms > 0 ? { ms, plan: heldPlan, source, pauses } : { ms: 0, pauses: closed };
    return { ...p, plan: unlimited, plan_until: null, plan_source: 'grant', pass_hold: hold };
  }
  return { ...p, plan: 'free', plan_until: null, plan_source: null, pass_hold: p.pass_hold && { ms: 0, pauses: closed } };
}

/** The plan as it should be by now: when what ran is over, what waited has begun. `early` closes the gap between two timer runs. */
export function settled(p: State, early = 0): State {
  const end = Date.parse(p.plan_until ?? '');
  if (!waiting(p.pass_hold) || !(end <= Date.now() + early)) return p;
  return afterPro(p, Math.max(end, Date.now()));
}

const sameState = (a: State, b: State) =>
  a.plan === b.plan && a.plan_source === b.plan_source && a.paypal_subscription_id === b.paypal_subscription_id &&
  Date.parse(a.plan_until ?? '0') === Date.parse(b.plan_until ?? '0') &&
  a.pass_hold?.ms === b.pass_hold?.ms && a.pass_hold?.unlimited === b.pass_hold?.unlimited;

/** A PayPal subscription is behind this plan. Codes used to rename its source to 'stripe', which was never sold here. */
export const fromPaypal = (p: Pick<State, 'plan_source' | 'paypal_subscription_id'>): boolean =>
  p.plan_source === 'paypal' || (p.plan_source === 'stripe' && Boolean(p.paypal_subscription_id));

/** Changes a plan without a purchase, as exactly once as a pass. `decide` returns null when there is nothing to change. */
export async function changePlan<R extends string = never>(
  userId: string,
  decide: (now: State) => State | null,
  /** Writes in one transaction with something else. Any answer that is not 'done' or 'changed' is passed on. */
  write: (was: State, next: State) => Promise<'done' | 'changed' | R | null> = (was, next) =>
    adminRpc('commit_plan_change', {
      p_purchase: null, p_seen: null, p_note: null, p_status: null, p_user: userId, p_was: was, p_next: next,
    }),
): Promise<{ was: State; next: State } | null | 'retry' | R> {
  for (let i = 0; i < TRIES; i++) {
    const was = await readState(userId);
    if (was === 'db-error') return 'retry';
    const next = decide(was);
    if (!next) return null;
    const said = await write(was, next);
    invalidatePlanCache(userId);
    if (said === 'done') return { was, next };
    if (said !== null && said !== 'changed') return said;
    if (said === null) {
      // The answer was lost. If the plan is what we asked for, it was written.
      const now = await readState(userId);
      return now !== 'db-error' && sameState(now, next) ? { was, next } : 'retry';
    }
  }
  return 'retry';
}

/** A subscription that started. What was left of a pass, a code or a grant is put on hold. */
export async function startSubscription(userId: string, subscriptionId: string | null, plan: PaidPlan, source: 'paypal' | 'stripe' = 'paypal'): Promise<boolean> {
  const done = await changePlan(userId, (was) => {
    const p = settled(was);
    return {
      plan, plan_until: null, plan_source: source,
      paypal_subscription_id: subscriptionId ?? p.paypal_subscription_id,
      pass_hold: setAside(p, Date.now()),
    };
  });
  return done !== 'retry';
}

/** The same end for Stripe, which has no code selling it but still has a webhook. */
export async function endStripe(userId: string): Promise<boolean> {
  return (await changePlan(userId, (p) => (p.plan_source === 'stripe' && !fromPaypal(p) ? afterPro(p, Date.now()) : null))) !== 'retry';
}

/**
 * A subscription that PayPal ended. The plan stays until `until`, the end of the month already
 * paid for: that is what the account page and the refunds page promise. Then the days of a
 * pass continue, if any are on hold. Null: nothing to change, also for the same event again.
 *
 * **Only a plan that came from this PayPal subscription.** Otherwise cancelling an old one
 * would erase an admin grant, a promo code or a newer subscription.
 */
export async function endSubscription(
  userId: string, subscriptionId: string, until: string | null,
): Promise<{ plan: PaidPlan; until: string | null; heldMs: number; passUntil: string | null } | null | 'retry'> {
  const left = until && Date.parse(until) > Date.now() ? until : null;
  const done = await changePlan(userId, (p) => {
    if (!fromPaypal(p) || p.plan_until) return null;
    if (p.paypal_subscription_id && p.paypal_subscription_id !== subscriptionId) return null;
    return left ? { ...p, plan_source: 'paypal', plan_until: left } : afterPro(p, Date.now());
  });
  if (!done || done === 'retry') return done;
  return {
    plan: done.was.plan === 'pro' ? 'pro' : 'premium',
    until: left,
    heldMs: left ? (done.next.pass_hold?.ms ?? 0) : 0,
    passUntil: left ? null : done.next.plan_until,
  };
}

/** Accounts whose paid month is over, or will be before the next timer run, move on to the days that waited. */
export async function continuePasses(early: number): Promise<void> {
  const rows = await adminSelect<{ user_id: string; pass_hold: PassHold | null }>(
    'profiles',
    pgQuery(
      pgFilter('pass_hold', 'neq', 'null'), pgFilter('plan_until', 'lte', new Date(Date.now() + early).toISOString()),
      pgSelect(['user_id', 'pass_hold']), pgLimit(1000),
    ),
  );
  for (const r of rows ?? []) {
    if (!waiting(r.pass_hold)) continue;
    await changePlan(r.user_id, (p) => {
      const next = settled(p, early);
      return next === p ? null : next;
    });
  }
}

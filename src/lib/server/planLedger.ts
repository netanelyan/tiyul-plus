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
 */
import { randomUUID } from 'node:crypto';
import { invalidatePlanCache } from '@/lib/server/identity';
import { eq, pgLimit, pgQuery, pgSelect } from '@/lib/server/pgrest';
import { purchasesFor, readPurchase, type PurchaseListRow } from '@/lib/server/purchases';
import { adminRpc, adminSelect, adminUpdate } from '@/lib/server/supabaseAdmin';
import { effectivePlan, type Plan } from '@/lib/plans';
import { TRIP_PASS_DAYS, TRIP_PASS_PLAN_SOURCE, TRIP_PASS_PRODUCT, tripPassGrant, type PlanRow } from '@/lib/tripPass';

const DAY_MS = 86_400_000;
/** Each retry means somebody else changed the same account in between, so a few are plenty. */
const TRIES = 6;

type State = { plan: string; plan_until: string | null; plan_source: string | null };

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
  const rows = await adminSelect<PlanRow>(
    'profiles',
    pgQuery(eq('user_id', userId), pgSelect(['plan', 'plan_until', 'plan_source']), pgLimit(1)),
  );
  if (!rows) return 'db-error';
  const r = rows[0];
  return { plan: r?.plan ?? 'free', plan_until: r?.plan_until ?? null, plan_source: r?.plan_source ?? null };
}

/** The plan straight from the database, past the five-minute cache. Null = could not read, so do not charge. */
export async function freshPlan(userId: string): Promise<Plan | null> {
  const p = await readState(userId);
  return p === 'db-error' ? null : effectivePlan(p);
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
    p_purchase: row.id, p_seen: row.updated_at, p_note: note, p_status: status,
    p_was_plan: was.plan, p_was_until: was.plan_until, p_was_source: was.plan_source,
    p_write: next !== null, p_plan: next?.plan ?? null, p_until: next?.plan_until ?? null, p_source: next?.plan_source ?? null,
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
    const g = tripPassGrant(was);
    const at = new Date().toISOString();
    const base = g && new Date(Date.parse(g.plan_until) - TRIP_PASS_DAYS * DAY_MS).toISOString();
    const grant: Ledger['grant'] = g ? { state: 'done', at, base: base!, until: g.plan_until } : { state: 'none', at };
    const said = await commit(row, was, { ...readLedger(row.note), grant }, 'paid', g);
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

/** Where one pass's window lies now: earlier passes that were taken back since then pulled it forward. */
export function passTime(passes: PurchaseListRow[], id: string): { from: number; to: number } | null {
  const all = windows(passes);
  const me = all.find((w) => w.id === id);
  if (!me) return null;
  const shift = all
    .filter((w) => w.at < me.at && w.removedAt > me.at)
    .reduce((sum, w) => sum + w.removed, 0);
  return { from: me.from - shift, to: me.to - shift };
}

/** A plan that is not made of pass days: a subscription, or a grant the owner wrote over it. */
const replaced = (p: State, now: number) =>
  effectivePlan(p, now) !== 'free' && (!p.plan_until || ![TRIP_PASS_PLAN_SOURCE, 'promo'].includes(p.plan_source ?? ''));

/** The plan without the unused days of one pass, or null when none of its days are on it. */
function without(p: State, passes: PurchaseListRow[], id: string): { removedMs: number; next: State } | null {
  const now = Date.now();
  const mine = passTime(passes, id);
  if (!mine || !p.plan_until || replaced(p, now) || effectivePlan(p, now) === 'free') return null;
  const removedMs = Math.max(0, mine.to - Math.max(mine.from, now));
  if (!removedMs) return null;
  const until = Date.parse(p.plan_until) - removedMs;
  return {
    removedMs,
    // A minute of slack: what is left after taking back the only pass is rounding, not time
    next: until - now < 60_000
      ? { plan: 'free', plan_until: null, plan_source: null }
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

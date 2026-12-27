/**
 * Moving a pass onto the buyer's profile and off it again, exactly once.
 *
 * The purchase and the profile are two rows, and a server can stop between two writes. So
 * every change is written down on the purchase first (`note`, as JSON), then made on the
 * profile only if the profile still looks the way it was read, then marked done. Whoever
 * comes next, usually PayPal delivering the same event again, compares the profile with
 * what was written down and knows whether the change was made:
 *
 *   profile = `prev`  it was not made, so make it now
 *   profile = `next`  it was made, so only mark it
 *   anything else     somebody else changed the plan in between: a person decides
 *
 * The arithmetic of a grant is `tripPassGrant` in lib/tripPass.ts. The arithmetic of
 * taking one back is `passTime` here: passes bought on top of each other are one window
 * after another, so removing one leaves the days of the others.
 */
import { invalidatePlanCache } from '@/lib/server/identity';
import { eq, pgFilter, pgLimit, pgQuery, pgSelect } from '@/lib/server/pgrest';
import type { PurchaseListRow, PurchaseRow } from '@/lib/server/purchases';
import { adminInsert, adminSelect, adminUpdate } from '@/lib/server/supabaseAdmin';
import { effectivePlan, type Plan } from '@/lib/plans';
import { TRIP_PASS_DAYS, TRIP_PASS_PLAN_SOURCE, tripPassGrant, type PlanRow } from '@/lib/tripPass';

const DAY_MS = 86_400_000;

type State = { plan: string; plan_until: string | null; plan_source: string | null };

export interface PlanStep {
  /** todo: nothing decided yet. open: written down, maybe made. The rest are final. */
  state: 'todo' | 'open' | 'done' | 'none' | 'manual';
  prev?: State;
  next?: State;
  /** Grant only: where this pass's own 60 days begin. */
  base?: string;
  /** Removal only: how much time was taken off the profile. */
  removedMs?: number;
  at?: string;
}

export interface Ledger {
  grant?: PlanStep;
  removal?: PlanStep;
  refunds?: { id: string; amount: number; at: string }[];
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

/** Paid, and the days have not surely reached the profile. A pass from before the ledger has no `grant` and is finished. */
export const grantUnfinished = (r: Pick<PurchaseRow, 'note'>): boolean =>
  ['todo', 'open'].includes(readLedger(r.note).grant?.state ?? '');

/* ---------- the two rows ---------- */

/** The plan columns right now. No row reads as free; 'db-error' is not an answer. */
async function readState(userId: string): Promise<{ exists: boolean; state: State; raw: string | null } | 'db-error'> {
  const rows = await adminSelect<PlanRow>(
    'profiles',
    pgQuery(eq('user_id', userId), pgSelect(['plan', 'plan_until', 'plan_source']), pgLimit(1)),
  );
  if (!rows) return 'db-error';
  const r = rows[0];
  return {
    exists: Boolean(r),
    raw: r?.plan ?? null,
    state: { plan: r?.plan ?? 'free', plan_until: r?.plan_until ?? null, plan_source: r?.plan_source ?? null },
  };
}

/** The plan straight from the database, past the five-minute cache. Null = could not read, so do not charge. */
export async function freshPlan(userId: string): Promise<Plan | null> {
  const p = await readState(userId);
  return p === 'db-error' ? null : effectivePlan(p.state);
}

const same = (a: State, b: State | undefined): boolean =>
  Boolean(b) && a.plan === b!.plan &&
  (a.plan_until && b!.plan_until ? Date.parse(a.plan_until) === Date.parse(b!.plan_until) : a.plan_until === b!.plan_until);

/** Writes the plan only if nobody changed it since it was read. 'changed': surely not written. 'unknown': no answer. */
async function writeState(
  userId: string, was: { exists: boolean; state: State; raw: string | null }, next: State,
): Promise<'written' | 'changed' | 'unknown'> {
  const patch = { ...next, updated_at: new Date().toISOString() };
  const rows = was.exists
    ? await adminUpdate<{ user_id: string }>(
        'profiles',
        pgQuery(
          eq('user_id', userId),
          was.raw === null ? pgFilter('plan', 'is', 'null') : eq('plan', was.raw),
          was.state.plan_until === null ? pgFilter('plan_until', 'is', 'null') : eq('plan_until', was.state.plan_until),
        ),
        patch,
      )
    : // Never over an existing row: a profile created meanwhile comes back as zero rows
      await adminInsert<{ user_id: string }>('profiles', { user_id: userId, ...patch }, { ignoreDuplicates: true });
  if (!rows) return 'unknown';
  return rows.length > 0 ? 'written' : 'changed';
}

/** Saves the ledger, only over the row as it was read. Returns the new row, or null to try again later. */
export async function saveLedger<T extends PurchaseListRow>(row: T, ledger: Ledger, patch: Record<string, unknown> = {}): Promise<T | null> {
  const was = Date.parse(row.updated_at);
  const note = JSON.stringify(ledger);
  const change = { ...patch, note, updated_at: new Date(Math.max(Date.now(), Number.isFinite(was) ? was + 1 : 0)).toISOString() };
  const rows = await adminUpdate<T>('purchases', pgQuery(eq('id', row.id), eq('updated_at', row.updated_at)), change);
  if (rows) return rows[0] ?? null;
  // The answer was lost, not necessarily the write
  const now = await adminSelect<T>('purchases', pgQuery(eq('id', row.id), eq('note', note), eq('updated_at', change.updated_at), pgLimit(1)));
  return now?.[0] ?? null;
}

/* ---------- one step ---------- */

export type StepResult<T> =
  /** The profile is as `step.next` says. The caller still has to save it as done. */
  | { kind: 'made'; row: T; ledger: Ledger; step: PlanStep }
  /** Nothing to change on the profile. */
  | { kind: 'none'; row: T; ledger: Ledger }
  | { kind: 'manual'; row: T; ledger: Ledger }
  | { kind: 'retry' };

async function runStep<T extends PurchaseListRow>(
  row: T,
  key: 'grant' | 'removal',
  compute: (now: State) => Pick<PlanStep, 'next' | 'base' | 'removedMs'> | null,
): Promise<StepResult<T>> {
  const ledger = readLedger(row.note);
  const step = ledger[key];
  if (step?.state === 'done') return { kind: 'made', row, ledger, step };
  if (step?.state === 'none' || step?.state === 'manual') return { kind: step.state, row, ledger };

  const profile = await readState(row.user_id);
  if (profile === 'db-error') return { kind: 'retry' };
  if (step?.state === 'open' && !same(profile.state, step.prev)) {
    return same(profile.state, step.next) ? { kind: 'made', row, ledger, step } : { kind: 'manual', row, ledger };
  }

  const change = compute(profile.state);
  if (!change?.next) return { kind: 'none', row, ledger };
  const open: PlanStep = { state: 'open', prev: profile.state, at: new Date().toISOString(), ...change };
  const next = { ...ledger, [key]: open };
  const saved = await saveLedger(row, next);
  if (!saved) return { kind: 'retry' };
  const wrote = await writeState(row.user_id, profile, change.next);
  // Two purchases of one buyer at once: the other came first. Take the plan back, so the next try starts clean.
  if (wrote === 'changed') await saveLedger(saved, { ...ledger, [key]: key === 'grant' ? { state: 'todo' } : undefined });
  if (wrote !== 'written') return { kind: 'retry' };
  invalidatePlanCache(row.user_id);
  return { kind: 'made', row: saved, ledger: next, step: open };
}

/** The 60 days of a paid pass. */
export const grantStep = (row: PurchaseRow): Promise<StepResult<PurchaseRow>> =>
  runStep(row, 'grant', (p) => {
    const g = tripPassGrant(p);
    if (!g) return null;
    return { next: { ...g }, base: new Date(Date.parse(g.plan_until) - TRIP_PASS_DAYS * DAY_MS).toISOString() };
  });

/* ---------- taking a pass back ---------- */

/** The window each pass was given, oldest first. Passes from before the ledger are worked out from their payment dates. */
function windows(passes: PurchaseListRow[]) {
  let end = 0;
  return passes
    .filter((r) => r.paid_at && r.status !== 'pending')
    .sort((a, b) => Date.parse(a.paid_at!) - Date.parse(b.paid_at!))
    .map((r) => {
      const { grant, removal } = readLedger(r.note);
      const at = Date.parse(grant?.at ?? r.paid_at!);
      const from = grant?.base ? Date.parse(grant.base) : Math.max(at, end);
      const to = grant?.next?.plan_until ? Date.parse(grant.next.plan_until) : from + TRIP_PASS_DAYS * DAY_MS;
      if (!grant || grant.state === 'done') end = to;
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

/** Takes the unused days of this pass off the profile. `replaced` = the plan now comes from elsewhere and was not touched. */
export async function removalStep<T extends PurchaseListRow>(
  row: T,
  passes: PurchaseListRow[],
): Promise<{ result: StepResult<T>; replaced: boolean }> {
  let other = false;
  const result = await runStep(row, 'removal', (p) => {
    const now = Date.now();
    other = replaced(p, now);
    const mine = passTime(passes, row.id);
    if (other || !mine || !p.plan_until || effectivePlan(p, now) === 'free') return null;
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
  });
  return { result, replaced: other };
}

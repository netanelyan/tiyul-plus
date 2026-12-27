/**
 * Days that were given and not bought: a promo code, or a grant from the owner.
 *
 * One rule for both: **a gift adds and never replaces.** On a plan with an end it adds days.
 * During a subscription it waits until the subscription is over, because writing over it is
 * how Pro once became a plan that no cancellation could end. A better plan runs first, and
 * what it replaced comes back after it.
 */
import { grantedPlanFor, planAtLeast, effectivePlan, type PaidPlan } from '@/lib/plans';
import { eq, pgLimit, pgQuery, pgSelect } from '@/lib/server/pgrest';
import { addToHold, better, changePlan, fromPaypal, setAside, settled, type State } from '@/lib/server/planLedger';
import { adminRpc, adminSelect } from '@/lib/server/supabaseAdmin';
import { TRIP_PASS_PLAN_SOURCE } from '@/lib/tripPass';

const DAY_MS = 86_400_000;

interface Gift {
  /** Null: without an end. Only the owner can give that. */
  days: number | null;
  plan: PaidPlan;
  source: 'promo' | 'grant';
}

const subscription = (p: State) => p.plan_source === 'paypal' || p.plan_source === 'stripe';

function withGift(was: State, gift: Gift): State {
  const now = Date.now();
  const p = settled(was);
  const current = effectivePlan(p, now);
  const ms = (gift.days ?? 0) * DAY_MS;
  const later = (from: number) => new Date(from + ms).toISOString();
  const wait = (): State => ({
    ...p,
    pass_hold: gift.days === null
      ? { ...(p.pass_hold ?? { ms: 0, pauses: [] }), unlimited: better(p.pass_hold?.unlimited, gift.plan) }
      : addToHold(p, ms, gift.plan, gift.source, now),
  });

  if (current === 'free') return { ...p, plan: gift.plan, plan_until: gift.days === null ? null : later(now), plan_source: gift.source };
  if (subscription(p)) return wait();
  if (p.plan_until) {
    if (gift.days !== null) {
      return {
        ...p, plan: grantedPlanFor(current, gift.plan), plan_until: later(Date.parse(p.plan_until)),
        // A pass keeps its name, so that its refund still finds its days
        plan_source: p.plan_source === TRIP_PASS_PLAN_SOURCE ? p.plan_source : gift.source,
      };
    }
    return planAtLeast(gift.plan, current)
      ? { ...p, plan: gift.plan, plan_until: null, plan_source: gift.source, pass_hold: setAside(p, now) }
      : wait();
  }
  // A plan without an end that the owner gave
  if (gift.days === null) return { ...p, plan: grantedPlanFor(current, gift.plan), plan_source: gift.source };
  return planAtLeast(current, gift.plan)
    ? wait()
    : { ...p, plan: gift.plan, plan_until: later(now), plan_source: gift.source, pass_hold: setAside(p, now) };
}

export interface GiftResult {
  plan: PaidPlan;
  until: string | null;
  /** The gift is kept and starts when the current plan is over. */
  waits: boolean;
}

const result = ({ was, next }: { was: State; next: State }): GiftResult => ({
  plan: next.plan === 'pro' ? 'pro' : 'premium',
  until: next.plan_until,
  waits: was.plan === next.plan && was.plan_until === next.plan_until && was.pass_hold !== next.pass_hold,
});

/** A grant from /admin. Null: the database did not answer. */
export async function ownerGrant(userId: string, gift: { days: number | null; plan: PaidPlan }): Promise<GiftResult | null> {
  const done = await changePlan(userId, (p) => withGift(p, { ...gift, source: 'grant' }));
  return done && done !== 'retry' ? result(done) : null;
}

/**
 * Takes the plan and everything that waits. Not while PayPal bills for it: the charges would
 * go on with nothing behind them, so the subscription has to be cancelled first.
 */
export async function ownerRevoke(userId: string): Promise<'done' | 'subscription' | 'retry'> {
  let billed = false;
  const done = await changePlan(userId, (p) => {
    billed = fromPaypal(p) && !p.plan_until;
    return billed ? null : { ...p, plan: 'free', plan_until: null, plan_source: null, pass_hold: null };
  });
  return billed ? 'subscription' : done === 'retry' ? 'retry' : 'done';
}

type Refusal = 'already_redeemed' | 'invalid_code';

/** Redeems a code. Using it up and adding the days are one transaction, so neither happens alone. */
export async function redeemPromo(
  userId: string, code: string,
): Promise<(GiftResult & { days: number }) | { error: Refusal | 'already_unlimited' | 'unavailable' }> {
  const read = (columns: string[]) =>
    adminSelect<{ days: number; plan?: string }>('promo_codes', pgQuery(eq('code', code), pgSelect(columns), pgLimit(1)));
  // `plan` is missing until sql/supabase-promo-plan.sql has run
  const rows = (await read(['days', 'plan'])) ?? (await read(['days']));
  if (!rows) return { error: 'unavailable' };
  if (!rows[0]) return { error: 'invalid_code' };
  const { days } = rows[0];
  const plan: PaidPlan = rows[0].plan === 'pro' ? 'pro' : 'premium';

  const done = await changePlan<Refusal>(
    userId,
    (p) => {
      const now = settled(p);
      // Nothing to add, so the code stays unused
      if (!subscription(now) && !now.plan_until && planAtLeast(effectivePlan(now), plan)) return null;
      return withGift(p, { days, plan, source: 'promo' });
    },
    (was, next) => adminRpc('redeem_promo_plan', { p_code: code, p_user: userId, p_days: days, p_was: was, p_next: next }),
  );
  if (!done) return { error: 'already_unlimited' };
  if (done === 'retry') return { error: 'unavailable' };
  if (typeof done === 'string') return { error: done };
  return { ...result(done), days };
}

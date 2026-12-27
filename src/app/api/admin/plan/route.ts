import { requireRole, denied, badRequest, ok, audit } from '@/lib/server/admin';
import { ownerGrant, ownerRevoke } from '@/lib/server/planGifts';
import { userByEmail } from '@/lib/server/supabaseAdmin';
import type { PaidPlan } from '@/lib/plans';

/**
 * Granting or revoking premium.
 *
 * A positive `days` = premium that expires by itself after X days. `days: 0` = forever
 * (plan_until stays NULL). This is the gap the founder chose to leave open - "both, depending on
 * the case" - which is why the default in the UI is 30 days and not "forever": a grant that
 * expires by itself does not quietly become a free subscription for life.
 *
 * **plan_source='grant'** distinguishes a gift from a paid subscription. Without it, the Stripe
 * webhook that downgrades a cancelled subscription would have downgraded manual grants too.
 *
 * A grant adds to what the account has and never replaces it (`server/planGifts.ts`), so it
 * cannot shorten a pass or hide a subscription that PayPal still bills.
 *
 * Revoking clears all three fields together - otherwise plan_until is left orphaned on a free
 * account, which is a state that is hard to explain in six months' time.
 */
export async function POST(req: Request) {
  const actor = await requireRole(req, 'admin');
  if (!actor) return denied();

  let body: { email?: unknown; action?: unknown; days?: unknown; note?: unknown; plan?: unknown };
  try {
    body = (await req.json()) as typeof body;
  } catch {
    return badRequest('bad_json');
  }

  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
  const action = body.action === 'revoke' ? 'revoke' : 'grant';
  const rawDays = Number(body.days);
  const days = Number.isFinite(rawDays) ? Math.max(0, Math.min(3650, Math.floor(rawDays))) : 30;
  const note = typeof body.note === 'string' ? body.note.slice(0, 200) : '';
  /*
    Which plan to grant. Closed list, defaulting to premium - an admin granting
    support access should get the cheaper plan unless they deliberately ask for
    the other one, and an unrecognised string must never widen a grant.
  */
  const grantPlan: PaidPlan = body.plan === 'pro' ? 'pro' : 'premium';

  if (!email || !email.includes('@')) return badRequest('bad_email');

  const user = await userByEmail(email);
  if (!user) return ok({ found: false });

  if (action === 'revoke') {
    const done = await ownerRevoke(user.id);
    if (done === 'retry') return badRequest('db_unavailable');
    if (done === 'subscription') return ok({ found: true, email: user.email, blocked: 'subscription' });
    await audit(actor, 'revoke_premium', user, { until: null, note: note || undefined });
    return ok({ found: true, email: user.email, plan: 'free', until: null });
  }

  const got = await ownerGrant(user.id, { days: days > 0 ? days : null, plan: grantPlan });
  if (!got) return badRequest('db_unavailable');
  await audit(actor, 'grant_premium', user, { given: grantPlan, days, ...got, note: note || undefined });
  return ok({ found: true, email: user.email, ...got });
}

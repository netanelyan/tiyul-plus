import { PROMO_ATTEMPTS_PER_DAY, PROMO_ATTEMPTS_PER_HOUR } from '@/lib/plans';
import { actorFrom } from '@/lib/server/admin';
import { checkLimit } from '@/lib/server/limits';
import { requestIp } from '@/lib/server/identity';
import { redeemPromo } from '@/lib/server/planGifts';
import { adminInsert } from '@/lib/server/supabaseAdmin';

/**
 * Redemption of a promo code by the traveller themself. **Not** an admin
 * route - any signed-in user can call it - which makes it the most exposed
 * point of this feature, and it is built accordingly:
 *
 * - The identity comes from the token, not the body. A code cannot be
 *   redeemed "on behalf of" somebody else.
 * - The check and the update happen in one atomic RPC (`redeem_promo_plan`), with
 *   a row lock. A read-then-write from the server would let two concurrent
 *   requests both redeem the last slot in a code.
 * - Double redemption is blocked by a composite primary key in the database,
 *   not by a condition in code.
 * - The error messages do not distinguish "code does not exist" from "code
 *   is full" - there is no reason to help somebody guessing codes.
 * - **Rate limiting on the guessing itself.** Without it every protection
 *   above is meaningless: a code is 3-24 alphanumeric characters, and a
 *   single signed-in account could scan thousands of codes a minute until
 *   one works. Counted both per account and per IP, because a new account is
 *   free and one email away - the address is what does not change easily.
 *
 * What a code does to an existing plan is in `server/planGifts.ts`: it adds
 * days, and during a subscription they wait until it is over.
 */
const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });

/** One block response for both meters - with the wait time, so the UI states a real number */
const tooMany = (r: { retryAfterSec: number }) =>
  new Response(JSON.stringify({ ok: false, error: 'too_many_attempts', retryAfterSec: r.retryAfterSec }), {
    status: 429,
    headers: { 'Content-Type': 'application/json', 'Retry-After': String(r.retryAfterSec) },
  });

export async function POST(req: Request) {
  // **The per-address limit deliberately runs before authentication.**
  // `actorFrom` makes a network call to GoTrue plus a database read on every
  // attempt; if the block sits after it, somebody scanning codes still
  // exercises both a thousand times a minute. The identity that can be
  // trusted before authentication is the address, so it is checked first.
  const ip = `ip:${requestIp(req)}`;
  const ipHour = checkLimit('promo-hour', ip, PROMO_ATTEMPTS_PER_HOUR, 60 * 60_000);
  const ipDay = checkLimit('promo-day', ip, PROMO_ATTEMPTS_PER_DAY, 24 * 60 * 60_000);
  if (!ipHour.ok || !ipDay.ok) return tooMany(ipHour.ok ? ipDay : ipHour);

  const actor = await actorFrom(req);
  if (!actor) return json({ ok: false, error: 'not_signed_in' }, 401);

  let body: { code?: unknown };
  try {
    body = (await req.json()) as { code?: unknown };
  } catch {
    return json({ ok: false, error: 'bad_json' }, 400);
  }
  const code = typeof body.code === 'string' ? body.code.trim().toUpperCase() : '';
  if (!/^[A-Z0-9]{3,24}$/.test(code)) return json({ ok: false, error: 'bad_code' }, 400);

  // And additionally per account: switching addresses does not grant a fresh
  // quota on the same account.
  const userHour = checkLimit('promo-hour', actor.userId, PROMO_ATTEMPTS_PER_HOUR, 60 * 60_000);
  const userDay = checkLimit('promo-day', actor.userId, PROMO_ATTEMPTS_PER_DAY, 24 * 60 * 60_000);
  if (!userHour.ok || !userDay.ok) return tooMany(userHour.ok ? userDay : userHour);

  const got = await redeemPromo(actor.userId, code);
  if ('error' in got) {
    const status = { unavailable: 503, already_redeemed: 409, already_unlimited: 409, invalid_code: 404 }[got.error];
    return json({ ok: false, error: got.error }, status);
  }

  await adminInsert('admin_audit', {
    actor_user_id: actor.userId,
    actor_email: actor.email,
    action: 'redeem_promo',
    target_user_id: actor.userId,
    target_email: actor.email,
    detail: { code, ...got },
  });

  return json({ ok: true, ...got });
}

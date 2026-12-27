/**
 * Taking the money for one approved PayPal order, at most once per product.
 *
 * An approved order costs nothing until we capture it, so this is the last point where
 * a second charge can still be stopped: two tabs, a double click or an old PayPal
 * window can each hold an approved order for the same check. The database has no
 * unique key on (user, trip, product), and does not need one for this:
 *
 * 1. Claim our own row (a compare-and-swap on `updated_at`).
 * 2. Read the other rows. Another claim, or a finished purchase, means we stop.
 * 3. Mark the claim as won, only if it is still ours, and capture.
 *
 * Claiming before reading is what makes it safe: of two requests, at least one sees
 * the other. Both may stop; then nobody is charged and the buyer tries again.
 */
import { randomUUID } from 'node:crypto';
import { captureOrder } from '@/lib/server/paypal';
import {
  CAPTURE_WON, casPending, claimHeld, findById, markFailed, purchasesFor, type PurchaseRow,
} from '@/lib/server/purchases';
import { TRIP_PASS_PRODUCT } from '@/lib/tripPass';

export type CaptureResult =
  | { ok: true; alreadyPaid?: true; captured?: true }
  /** 'already-purchased' and 'in-progress' are both returned before any money moves. */
  | { ok: false; error: 'not-found' | 'not-pending' | 'already-purchased' | 'in-progress' | 'declined' | 'retry' };

/** Has this product already been bought, so that capturing `p` would charge for it twice? */
function alreadyBought(p: PurchaseRow, others: Pick<PurchaseRow, 'status' | 'paid_at'>[]): boolean {
  if (p.product !== TRIP_PASS_PRODUCT) return others.some((r) => r.status === 'paid');
  // A later pass is a renewal. One paid for after this order was opened means two open tabs.
  return others.some((r) => r.status === 'paid' && r.paid_at && Date.parse(r.paid_at) > Date.parse(p.created_at));
}

export async function capturePurchase(userId: string, purchaseId: string): Promise<CaptureResult> {
  const p = await findById(purchaseId);
  // Ownership: nobody can trigger a capture on somebody else's behalf
  if (!p || p.user_id !== userId) return { ok: false, error: 'not-found' };
  if (p.status === 'paid') return { ok: true, alreadyPaid: true };
  const orderId = p.paypal_order_id;
  if (p.status !== 'pending' || !orderId) return { ok: false, error: 'not-pending' };

  // A won claim is a retry of the same order, which PayPal answers without charging again.
  if (p.note !== CAPTURE_WON) {
    if (claimHeld(p)) return { ok: false, error: 'in-progress' };
    const token = `claim:${randomUUID()}`;
    const mine = await casPending(p.id, { updated_at: p.updated_at }, token);
    if (!mine) return { ok: false, error: 'retry' };

    const all = await purchasesFor(userId, p.product, p.product === TRIP_PASS_PRODUCT ? undefined : p.trip_id);
    const others = all?.filter((r) => r.id !== p.id && (r.source !== 'paypal' || r.mode === p.mode));
    if (others && alreadyBought(p, others)) {
      await markFailed(orderId, 'not captured: already purchased');
      return { ok: false, error: 'already-purchased' };
    }
    if (!others || others.some(claimHeld)) {
      await casPending(p.id, { note: token }, null);
      return { ok: false, error: others ? 'in-progress' : 'retry' };
    }
    if (!(await casPending(p.id, { note: token }, CAPTURE_WON))) return { ok: false, error: 'retry' };
  }

  const outcome = await captureOrder(p.mode, orderId);
  // The status deliberately stays pending: only the verified webhook sets 'paid'.
  if (outcome.ok || outcome.reason === 'already-captured') return { ok: true, captured: true };
  if (outcome.reason === 'declined') {
    await markFailed(orderId, 'paypal capture declined');
    return { ok: false, error: 'declined' };
  }
  // Unknown or still pending at PayPal: the claim stays, so no second order can be charged meanwhile.
  return { ok: false, error: 'retry' };
}

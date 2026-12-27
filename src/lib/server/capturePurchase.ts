/**
 * Taking the money for one approved PayPal order, at most once per product.
 *
 * An approved order costs nothing until we capture it, so this is the last point where
 * a second charge can still be stopped: two tabs, a double click or an old PayPal
 * window can each hold an approved order for the same check.
 *
 * 1. Settle the claims of other orders. One whose server stopped is released only after
 *    PayPal says its order was not paid, so a claim can neither be ignored nor last forever.
 * 2. Claim our own row (a compare-and-swap on `updated_at`).
 * 3. Read the other rows again. Another claim, or a finished purchase, means we stop.
 * 4. Mark the claim as won, only if it is still ours, and capture within a time limit.
 *
 * Claiming before reading is what makes it safe: of two requests, at least one sees
 * the other. Both may stop; then nobody is charged and the page tries again. The unique
 * index in sql/supabase-purchase-claims.sql is a second lock on step 2, not a
 * requirement: with it the database refuses the second claim, which reads here as "not ours".
 */
import { randomUUID } from 'node:crypto';
import { captureOrder, orderPayment, paypalMode, type OrderPayment } from '@/lib/server/paypal';
import { freshPlan } from '@/lib/server/planLedger';
import {
  CAPTURE_WON, CLAIM_STALE_MS, DECLINED_NOTE, casPending, claimed, markFailed, purchasesFor, readPurchase,
  type PurchaseListRow, type PurchaseRow,
} from '@/lib/server/purchases';
import { planAtLeast } from '@/lib/plans';
import { PRODUCT_ID } from '@/lib/predeparture';
import { TRIP_PASS_PRODUCT } from '@/lib/tripPass';

/** How long after winning a claim the capture may still be sent. Well under CLAIM_STALE_MS, when others may release it. */
const SEND_WITHIN_MS = 45_000;

export type CaptureResult =
  | { ok: true; alreadyPaid?: true; captured?: true }
  | {
      ok: false;
      error:
        | 'not-found'
        | 'not-pending'
        /** These four, and 'retry', are returned with this order not charged. */
        | 'already-purchased'
        | 'included'
        | 'in-progress'
        | 'declined'
        | 'retry'
        /** PayPal holds the payment for review. */
        | 'pending'
        /** PayPal did not answer, so the buyer may or may not have been charged. */
        | 'unclear';
    };

/** Has this product already been bought, so that capturing `p` would charge for it twice? */
function alreadyBought(p: PurchaseRow, others: Pick<PurchaseRow, 'status' | 'paid_at'>[]): boolean {
  if (p.product !== TRIP_PASS_PRODUCT) return others.some((r) => r.status === 'paid');
  // A later pass is a renewal. One paid for after this order was opened means two open tabs.
  return others.some((r) => r.status === 'paid' && r.paid_at && Date.parse(r.paid_at) > Date.parse(p.created_at));
}

const ABANDONED_MS = 24 * 60 * 60_000;
const lastAsked = new Map<string, number>();
const ASK_EVERY_MS = 15_000;

/**
 * Is a payment for this row still possible or already made? Releases the claim when it is
 * neither. A fresh claim is trusted; from two minutes on, PayPal's record of the order decides.
 */
export async function stillBlocks(r: PurchaseListRow): Promise<boolean> {
  if (!claimed(r)) return false;
  const age = Date.now() - Date.parse(r.updated_at);
  if (age < CLAIM_STALE_MS) return true;
  // Never reached PayPal. Taking the token away is what stops its server from going on later.
  if (r.note !== CAPTURE_WON) return !(await casPending(r.id, { note: r.note! }, null));

  if (Date.now() - (lastAsked.get(r.id) ?? 0) < ASK_EVERY_MS) return true;
  if (lastAsked.size > 5000) lastAsked.clear();
  lastAsked.set(r.id, Date.now());
  return settleClaim(r, r.paypal_order_id ? await orderPayment(r.mode, r.paypal_order_id) : 'none');
}

/** Releases or closes an old claim by what PayPal says about its order. True: it still blocks. */
export async function settleClaim(r: PurchaseListRow, payment: OrderPayment): Promise<boolean> {
  // PayPal keeps an approval for hours, not days. After a day nobody is coming back to this order.
  if (payment === 'none' && r.paypal_order_id && Date.now() - Date.parse(r.created_at) > ABANDONED_MS)
    return !(await markFailed(r.paypal_order_id, `${DECLINED_NOTE}: never paid`));
  if (payment === 'none') return !(await casPending(r.id, { updated_at: r.updated_at }, null));
  if (payment === 'declined' || payment === 'gone') return !(await markFailed(r.paypal_order_id!, `${DECLINED_NOTE}: ${payment}`));
  if (payment === 'refunded') return !(await markFailed(r.paypal_order_id!, 'refunded at paypal before it was confirmed'));
  // Charged, or no clear answer. `stuckPayments.ts` tells the owner if the webhook never comes.
  return true;
}

async function anyBlocks(rows: PurchaseListRow[]): Promise<boolean> {
  let blocked = false;
  for (const r of rows) if (await stillBlocks(r)) blocked = true;
  return blocked;
}

export type BuyGate = 'ok' | 'already-purchased' | 'included' | 'in-progress' | 'db-unavailable';

/**
 * May this account be charged for this product now? Asked before an order is opened and
 * again before it is captured, because a pass may have been bought in between. The plan is
 * read from the database, not from the server's five-minute memory.
 */
export async function buyGate(
  userId: string, product: string, tripId: string, self?: PurchaseRow,
): Promise<{ gate: BuyGate; rows: PurchaseListRow[] }> {
  const isPass = product === TRIP_PASS_PRODUCT;
  const [all, passes, plan] = await Promise.all([
    purchasesFor(userId, product, isPass ? undefined : tripId),
    isPass ? [] : purchasesFor(userId, TRIP_PASS_PRODUCT),
    isPass ? ('free' as const) : freshPlan(userId),
  ]);
  if (!all || !passes || !plan) return { gate: 'db-unavailable', rows: [] };
  // A sandbox row says nothing about real money, and its claims could never be settled from here
  const mode = self?.mode ?? paypalMode();
  const relevant = (r: PurchaseListRow) => r.id !== self?.id && (r.source !== 'paypal' || r.mode === mode);
  const rows = all.filter(relevant);
  if (self ? alreadyBought(self, rows) : !isPass && rows.some((r) => r.status === 'paid')) return { gate: 'already-purchased', rows };
  if (planAtLeast(plan, 'premium') && product === PRODUCT_ID) return { gate: 'included', rows };
  // A pass being paid right now will include this check in a moment
  if (await anyBlocks([...rows, ...passes.filter(relevant)])) return { gate: 'in-progress', rows };
  return { gate: 'ok', rows };
}

const NOT_CHARGED = { 'already-purchased': 'already purchased', included: 'included in the plan' } as const;

export async function capturePurchase(userId: string, purchaseId: string): Promise<CaptureResult> {
  let p = await readPurchase('id', purchaseId);
  if (p === 'db-error') return { ok: false, error: 'retry' };
  // Ownership: nobody can trigger a capture on somebody else's behalf
  if (!p || p.user_id !== userId) return { ok: false, error: 'not-found' };
  if (p.status === 'paid') return { ok: true, alreadyPaid: true };
  const orderId = p.paypal_order_id;
  if (p.status !== 'pending' || !orderId) return { ok: false, error: 'not-pending' };

  // An old claim of our own is settled like anybody else's, and the row read again
  if (claimed(p) && Date.now() - Date.parse(p.updated_at) >= CLAIM_STALE_MS) {
    await stillBlocks(p);
    p = await readPurchase('id', purchaseId);
    if (!p || p === 'db-error') return { ok: false, error: 'retry' };
    if (p.status !== 'pending') return { ok: false, error: 'declined' };
  }

  const again = p.note === CAPTURE_WON;
  let start = Date.now();
  if (again) {
    // A retry of the same order, which PayPal answers without charging again. Renew the claim first.
    if (!(await casPending(p.id, { updated_at: p.updated_at }, CAPTURE_WON))) return { ok: false, error: 'retry' };
  } else {
    if (claimed(p)) return { ok: false, error: 'in-progress' };
    const { gate } = await buyGate(userId, p.product, p.trip_id, p);
    if (gate === 'db-unavailable') return { ok: false, error: 'retry' };
    if (gate === 'in-progress') return { ok: false, error: gate };
    if (gate !== 'ok') {
      await markFailed(orderId, `not captured: ${NOT_CHARGED[gate]}`);
      return { ok: false, error: gate };
    }

    const token = `claim:${randomUUID()}`;
    if (!(await casPending(p.id, { updated_at: p.updated_at }, token))) return { ok: false, error: 'retry' };
    const all = await purchasesFor(userId, p.product, p.product === TRIP_PASS_PRODUCT ? undefined : p.trip_id);
    const self = p;
    const others = all?.filter((r) => r.id !== self.id && (r.source !== 'paypal' || r.mode === self.mode));
    if (others && alreadyBought(p, others)) {
      await markFailed(orderId, `not captured: ${NOT_CHARGED['already-purchased']}`);
      return { ok: false, error: 'already-purchased' };
    }
    if (!others || others.some(claimed)) {
      await casPending(p.id, { note: token }, null);
      return { ok: false, error: others ? 'in-progress' : 'retry' };
    }
    start = Date.now();
    if (!(await casPending(p.id, { note: token }, CAPTURE_WON))) return { ok: false, error: 'retry' };
  }

  const outcome = await captureOrder(p.mode, orderId, start + SEND_WITHIN_MS);
  // The status deliberately stays pending: only the verified webhook sets 'paid'.
  if (outcome.ok) return { ok: true, captured: true };
  let payment = { declined: 'declined', pending: 'pending' }[outcome.reason as string] as string | undefined;
  // Not sent now, but an earlier try with this claim may have been. The claim is left to `stillBlocks`.
  if (outcome.reason === 'not-sent' || outcome.reason === 'not-configured') return { ok: false, error: again ? 'unclear' : 'retry' };
  payment ??= await orderPayment(p.mode, orderId);
  if (payment === 'captured' || (payment === 'unknown' && outcome.reason === 'already-captured')) return { ok: true, captured: true };
  if (payment === 'pending') return { ok: false, error: 'pending' };
  if (payment === 'declined' || payment === 'gone') {
    await markFailed(orderId, `${DECLINED_NOTE}: capture`);
    return { ok: false, error: 'declined' };
  }
  // The claim stays, so no second order is charged meanwhile. `stillBlocks` settles it later.
  return { ok: false, error: 'unclear' };
}

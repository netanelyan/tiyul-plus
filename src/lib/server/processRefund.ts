/**
 * Money PayPal gave back, by our refund or by its own reversal (a dispute, a chargeback).
 *
 * - **All of it**: what was bought ends. A check is revoked. A pass loses its unused days.
 *   Other purchases, and the days of other passes, stay.
 * - **Part of a pass, equal to the refund terms** (the price minus the price of each check
 *   taken, `passRefund`): the buyer cancelled and paid for the checks. The pass ends.
 * - **Any other part**: a gesture. It is recorded, nothing is taken away, and the owner is told.
 *
 * Checks taken with a pass always stay. After a cancellation they were paid for, and all of
 * the money goes back only when the fault was ours or the owner chose to.
 *
 * Partial refunds of one purchase add up. Each is recorded by PayPal's refund id before
 * anything else happens, so an event delivered twice counts once.
 */
import { postAlert } from '@/lib/server/alert';
import type { PaypalCapture, WebhookResult } from '@/lib/server/processCheckWebhook';
import { onHold, passTime, readHold, readLedger, refundedTotal, revokePass, saveLedger, type Ledger } from '@/lib/server/planLedger';
import { purchasesFor, readPurchase, type PurchaseRow } from '@/lib/server/purchases';
import { PRODUCT_ID } from '@/lib/predeparture';
import { TRIP_PASS_PRODUCT, passRefund } from '@/lib/tripPass';

const ok = (body: Record<string, unknown>): WebhookResult => ({ status: 200, body: { received: true, ...body } });
const retryLater = (reason: string): WebhookResult => ({ status: 503, body: { received: false, reason } });
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
/** Amounts are in agorot-precision decimals; this absorbs float noise only. */
const atLeast = (a: number, b: number) => a > b - 0.005;

/** The purchase a payment event is about: by the capture it refers to, by the order, then by our own id. */
export async function findPurchase(r: PaypalCapture, captureId?: string): Promise<PurchaseRow | null | 'db-error'> {
  const orderId = r.supplementary_data?.related_ids?.order_id;
  for (const [by, value] of [
    ['paypal_capture_id', captureId],
    ['paypal_order_id', orderId],
    ['id', r.custom_id && UUID.test(r.custom_id) ? r.custom_id : undefined],
  ] as const) {
    if (!value) continue;
    const row = await readPurchase(by, value);
    if (row) return row;
  }
  return null;
}

export async function processRefund(r: PaypalCapture, reversal: boolean): Promise<WebhookResult> {
  // PENDING, FAILED and CANCELLED moved no money. A reversal carries its own statuses.
  if (!reversal && r.status && r.status !== 'COMPLETED') return ok({ reason: 'refund-not-completed' });

  const up = r.links?.find((l) => l.rel === 'up' && l.href?.includes('/captures/'))?.href;
  const found = await findPurchase(r, up?.split('/captures/')[1]?.split(/[/?]/)[0] ?? (reversal ? r.id : undefined));
  if (found === 'db-error') return retryLater('db-unavailable');
  if (!found) {
    postAlert(`⚠️ טיול+ · PayPal דיווח על החזר ${r.id ?? ''} שלא מצאנו לו רכישה. לבדוק ידנית.`);
    return ok({ reason: 'no-match' });
  }
  // Events can arrive out of order: the payment itself is not recorded yet
  if (found.status === 'pending') return retryLater('payment-not-recorded-yet');
  if (found.status === 'failed') return ok({ reason: 'nothing-was-granted' });

  let row: PurchaseRow = found;
  let ledger: Ledger = readLedger(row.note);
  const price = Number(row.amount);
  const id = r.id ?? (reversal ? 'reversal' : 'refund');
  if (!ledger.refunds?.some((x) => x.id === id)) {
    // No amount on a reversal means all of it
    const amount = Number(r.amount?.value ?? (reversal ? price : 0));
    const total = Number(r.seller_payable_breakdown?.total_refunded_amount?.value ?? 0);
    ledger = { ...ledger, refunds: [...(ledger.refunds ?? []), { id, amount, total, at: new Date().toISOString() }] };
    const saved = await saveLedger(row, ledger);
    if (!saved) return retryLater('refund-not-recorded');
    row = saved;
  }
  if (row.status !== 'paid') return ok({ recorded: true });

  const total = refundedTotal(ledger);
  const full = atLeast(total, price);
  const what = `רכישה ${row.id} (${row.product === TRIP_PASS_PRODUCT ? 'כרטיס טיול' : 'בדיקה'}, משתמש ${row.user_id})`;
  const kept = () => {
    postAlert(`ℹ️ טיול+ · הוחזרו ${total.toFixed(2)} ₪ מתוך ${price.toFixed(2)} ₪ על ${what}. זה החזר חלקי, ולכן הגישה נשארה. אם הכוונה הייתה לבטל, צריך לבטל ידנית ב-/admin.`);
    return ok({ partial: true });
  };

  if (row.product !== TRIP_PASS_PRODUCT) {
    if (!full) return kept();
    if (!(await saveLedger(row, ledger, { status: 'revoked' }))) return retryLater('not-revoked');
    if (reversal) postAlert(`⚠️ טיול+ · PayPal משך חזרה את התשלום על ${what}. הבדיקה נסגרה.`);
    return ok({ revoked: true });
  }

  const [passes, checks, hold] = await Promise.all([
    purchasesFor(row.user_id, TRIP_PASS_PRODUCT),
    purchasesFor(row.user_id, PRODUCT_ID),
    readHold(row.user_id),
  ]);
  if (!passes || !checks || hold === 'db-error') return retryLater('db-unavailable');
  const time = passTime(passes, row.id, hold);
  const taken = checks.filter((c) => {
    const at = Date.parse(c.paid_at ?? '');
    return c.status === 'paid' && c.source === 'premium_included' && time && at >= time.from && at < time.to && !onHold(hold, at);
  });
  const settled = !full && taken.length > 0 && Math.abs(total - passRefund(taken.length)) < 0.005 && total > 0;
  if (!full && !settled) return kept();

  const done = await revokePass(row);
  if (done === 'retry') return retryLater('days-not-removed');
  if (done === 'done' && reversal) postAlert(`⚠️ טיול+ · PayPal משך חזרה את התשלום על ${what}. הכרטיס נסגר.`);
  return ok({ revoked: true });
}

/**
 * Finishing a paid pass: the days, the receipt, and the alert when there is nothing to add.
 *
 * Three callers, all safe to run at once: the webhook, the sweep in `stuckPayments.ts`, and
 * the owner's button in /admin. Only the one whose write went through gets a result with
 * `until`, so there is exactly one receipt.
 */
import { postAlert } from '@/lib/server/alert';
import { sendTripPassReceipt } from '@/lib/server/mailEvents';
import { grantPass } from '@/lib/server/planLedger';
import type { PurchaseListRow } from '@/lib/server/purchases';
import { readOwnTrip } from '@/lib/server/userTrips';

export async function finishPass(row: PurchaseListRow): ReturnType<typeof grantPass> {
  const done = await grantPass(row);
  if (done === 'retry' || done === 'already') return done;
  if (!done.until) {
    postAlert(
      `🚨 טיול+ · כרטיס טיול ${row.id} שולם (הזמנת PayPal ${row.paypal_order_id}, משתמש ${row.user_id}) אבל לחשבון כבר יש מנוי שהכרטיס לא מוסיף לו כלום, ולכן לא נוספו ימים. להחזיר את הכסף.`,
    );
    return done;
  }
  const trip = await readOwnTrip(row.user_id, row.trip_id);
  const passTrip = trip === 'db-error' ? null : trip;
  sendTripPassReceipt({
    userId: row.user_id,
    tripId: row.trip_id,
    tripName: passTrip?.name ?? '(הטיול לא נמצא)',
    trip: passTrip,
    orderId: row.paypal_order_id ?? '',
    amount: Number(row.amount),
    currency: row.currency,
    until: done.until,
  });
  return done;
}

/**
 * The PayPal webhook logic - **the only way the `status` column ever becomes
 * `paid`.** Separated from `route.ts` on purpose: `route.ts` imports
 * `next/server`, and a module that imports it cannot be loaded directly under
 * `node --test` (resolving `next/server` requires Next's full loading chain).
 * Splitting the pure logic out here is what makes this flow - including the
 * idempotency - directly testable; `route.ts` stays a thin `NextResponse`
 * wrapper on top of it.
 *
 * The signature is verified against PayPal (`server/paypal.ts`); without a valid
 * signature - 400, without touching anything. The conditional update in
 * `purchases.ts` (`WHERE ... AND status='pending'`) is what turns a duplicate
 * webhook into a no-op - not a check here.
 *
 * **A failure on our side answers 503, never 200.** PayPal delivers an event again
 * (up to 25 times over 3 days) only when the answer is not a 2xx, so a 200 while the
 * database is down loses a payment for good. Everything here can therefore run twice.
 *
 * Unrecognized events get 200 (PayPal sends dozens of event types).
 */

import { paypalConfigured, paypalMode, verifyWebhookSignature, type WebhookHeaders } from '@/lib/server/paypal';
import {
  SUBSCRIPTION_OVER,
  paidThrough,
  parseSubscriptionCustomId,
  planIdToPlan,
  readSubscription,
} from '@/lib/server/paypalSubs';
import { finishPass } from '@/lib/server/finishPass';
import { GRANT_TODO, endSubscription, grantUnfinished, startSubscription } from '@/lib/server/planLedger';
import { DECLINED_NOTE, markFailed, markPaid, purchasesFor, readPurchase, type PurchaseRow } from '@/lib/server/purchases';
import { findPurchase, processRefund } from '@/lib/server/processRefund';
import { buildPreDepartureReport } from '@/lib/server/predepartureReport';
import { readOwnTrip } from '@/lib/server/userTrips';
import { alertOnce, postAlert } from '@/lib/server/alert';
import { TRIP_PASS_PRODUCT } from '@/lib/tripPass';
import {
  sendCheckReceipt,
  sendPaymentFailed,
  sendSubscriptionActivated,
  sendSubscriptionEnded,
} from '@/lib/server/mailEvents';
import { adminSelect } from '@/lib/server/supabaseAdmin';
import { eq, pgQuery, pgSelect } from '@/lib/server/pgrest';
import type { PaidPlan } from '@/lib/plans';
import type { PreDepartureReport } from '@/lib/predeparture';

export interface PaypalCapture {
  id?: string;
  /** Subscription events only: which billing plan the subscription is on NOW */
  plan_id?: string;
  status?: string;
  amount?: { value?: string; currency_code?: string };
  custom_id?: string;
  supplementary_data?: { related_ids?: { order_id?: string } };
  /** Subscription resources: when PayPal will charge next (also the retry after a failure), and the last payment that went through */
  billing_info?: { next_billing_time?: string; last_payment?: { time?: string } };
  /** Refund events: `up` points at the capture that was refunded */
  links?: { rel?: string; href?: string }[];
  seller_payable_breakdown?: { total_refunded_amount?: { value?: string } };
}

interface PaypalEvent {
  event_type?: string;
  resource?: PaypalCapture;
}

export interface WebhookResult {
  status: number;
  body: Record<string, unknown>;
}

const ok = (body: Record<string, unknown>): WebhookResult => ({ status: 200, body });
/** Our side failed. PayPal delivers the event again, and the work is picked up where it stopped. */
const retryLater = (reason: string): WebhookResult => ({ status: 503, body: { received: false, reason } });

/** When each event first failed here. Kept on globalThis because Next may load this module twice. */
const failedAt = ((globalThis as { __tiyulWebhookFailedAt?: Map<string, number> }).__tiyulWebhookFailedAt ??= new Map());
const SECOND_DELIVERY_MS = 60_000;

/**
 * PayPal gives up after 25 tries in 3 days and tells nobody, so the owner is told on the
 * second one. Two deliveries at the same moment are a race that settles itself, not a second try.
 */
export async function processCheckWebhook(rawBody: string, headers: WebhookHeaders): Promise<WebhookResult> {
  const result = await handle(rawBody, headers);
  if (result.status !== 200 && result.status !== 503) return result;
  let event: PaypalEvent;
  try {
    event = JSON.parse(rawBody) as PaypalEvent;
  } catch {
    return result;
  }
  const key = `${event.event_type}:${event.resource?.id ?? ''}`;
  if (result.status === 200) {
    failedAt.delete(key);
    return result;
  }
  // Without PayPal keys the signature was never checked, so nothing the request says is repeated
  if (!('reason' in result.body)) return result;
  const first = failedAt.get(key);
  if (first === undefined) {
    if (failedAt.size > 5000) failedAt.clear();
    failedAt.set(key, Date.now());
  } else if (Date.now() - first >= SECOND_DELIVERY_MS) {
    const about = event.resource?.custom_id ?? event.resource?.id ?? '';
    alertOnce(
      `purchase:${about}`,
      `🚨 טיול+ · PayPal שלח שוב אירוע ${event.event_type} על ${about}, ועדיין לא הצלחנו לרשום אותו (${result.body.reason}). PayPal ימשיך לנסות עד 3 ימים. לבדוק את מסד הנתונים ואת /admin.`,
    );
  }
  return result;
}

async function handle(rawBody: string, headers: WebhookHeaders): Promise<WebhookResult> {
  const mode = paypalMode();
  if (!paypalConfigured()) {
    return { status: 503, body: { error: 'not-configured' } };
  }

  const valid = await verifyWebhookSignature(mode, headers, rawBody);
  if (!valid) {
    console.warn('[checks webhook] bad signature');
    return { status: 400, body: { error: 'bad-signature' } };
  }

  let event: PaypalEvent;
  try {
    event = JSON.parse(rawBody) as PaypalEvent;
  } catch {
    return { status: 400, body: { error: 'bad-json' } };
  }

  /*
    The premium subscription goes through the same verified webhook (the app is
    registered for All Events): ACTIVATED turns it on, cancellation/suspension/
    expiry end it when the paid month ends - with the safeguard that endSubscription
    touches only a plan whose source is PayPal, so cancelling an old subscription never
    erases an admin grant. custom_id is the uuid WE set when creating the
    subscription, and the event is signed - this is not an identity the client
    can forge.
  */
  const subUserId = event.resource?.custom_id;
  /*
    custom_id carries the tier as well since the pro plan was added
    (`<uuid>|pro`), so the same signed event says both who and what. A bare
    uuid - every subscription created before that - parses as premium.
  */
  const sub = subUserId ? parseSubscriptionCustomId(subUserId) : null;

  if (
    (event.event_type === 'BILLING.SUBSCRIPTION.ACTIVATED' ||
      event.event_type === 'BILLING.SUBSCRIPTION.UPDATED') &&
    sub
  ) {
    const subResource = event.resource;
    const subId = subResource?.id ?? '';

    /*
      **Which plan, and why plan_id comes first.**

      custom_id is fixed at creation and PayPal echoes it forever, so after a
      premium subscriber revises UP to pro it still says premium. Trusting it on
      an UPDATED event would demote the person on the very webhook confirming
      they now pay more. `plan_id` is the only field that reflects the change.

      The fallback to custom_id covers a subscription created before the pro
      plan existed, or an app_flags read that failed. It resolves to premium,
      which is the **cheaper** plan - so a failed lookup under-grants (visible,
      they tell us) rather than over-grants (invisible, we pay).

      An UPDATED event carrying a plan we cannot identify changes nothing at
      all: on this path "I do not know" must never mean "assume the old value
      is still right", because the event exists precisely because it changed.
    */
    const fromPlanId = subResource?.plan_id ? await planIdToPlan(mode, subResource.plan_id) : null;
    if (event.event_type === 'BILLING.SUBSCRIPTION.UPDATED' && !fromPlanId) {
      console.warn('[checks webhook] subscription updated with an unknown plan_id - ignored', {
        planId: subResource?.plan_id,
      });
      return ok({ received: true, premium: false, reason: 'unknown-plan' });
    }
    const plan = fromPlanId ?? sub.plan;

    /*
      Events arrive late and out of order, so PayPal is asked what is true now. A subscription
      that is over gives nothing. No clear answer gives nothing yet: PayPal delivers again.
    */
    const before = await readSubscription(mode, subId);
    if (before !== 'unknown' && SUBSCRIPTION_OVER.includes(before.status)) return ok({ received: true, premium: false, reason: 'not-active' });
    if (before === 'unknown' || before.status !== 'ACTIVE') return retryLater('subscription-not-confirmed');
    const done = await startSubscription(sub.userId, subId, plan);
    if (!done) {
      console.warn('[checks webhook] premium activation failed', { userId: sub.userId });
      return retryLater('activation-failed');
    }
    /*
      Asked again after the write. A cancellation between the first answer and the write found
      no plan to end, and would never come back. One that comes after this answer finds it.
    */
    const after = await readSubscription(mode, subId);
    if (after === 'unknown') return retryLater('subscription-not-confirmed');
    if (SUBSCRIPTION_OVER.includes(after.status)) {
      const undone = await endSubscription(sub.userId, subId, paidThrough(after.paidAt, after.nextBilling));
      if (undone === 'retry') return retryLater('downgrade-failed');
      return ok({ received: true, premium: false, reason: 'not-active' });
    }
    // Email only on a real activation; a failed write must not produce a "you are premium" mail
    sendSubscriptionActivated({
      userId: sub.userId,
      plan,
      nextBillingTime: subResource?.billing_info?.next_billing_time,
    });
    return ok({ received: true, premium: done, plan });
  }
  if (
    (event.event_type === 'BILLING.SUBSCRIPTION.CANCELLED' ||
      event.event_type === 'BILLING.SUBSCRIPTION.SUSPENDED' ||
      event.event_type === 'BILLING.SUBSCRIPTION.EXPIRED') &&
    sub
  ) {
    // What was paid for stays open to its end. The event usually says when the last payment was.
    const subId = event.resource?.id ?? '';
    let paidAt = event.resource?.billing_info?.last_payment?.time ?? null;
    let nextBilling = event.resource?.billing_info?.next_billing_time ?? null;
    if (!paidAt) {
      const now = await readSubscription(mode, subId);
      if (now === 'unknown') return retryLater('last-payment-unknown');
      ({ paidAt, nextBilling } = now);
    }
    const done = await endSubscription(sub.userId, subId, paidThrough(paidAt, nextBilling));
    if (done === 'retry') return retryLater('downgrade-failed');
    if (!done) return ok({ received: true, downgraded: false });
    // The plan as it was on the profile: custom_id still says premium after a revise up to pro
    sendSubscriptionEnded({ userId: sub.userId, ...done });
    return ok({ received: true, downgraded: true, until: done.until });
  }
  if (event.event_type === 'BILLING.SUBSCRIPTION.PAYMENT.FAILED' && sub) {
    // Nothing changes in the database - PayPal retries on its own and sends
    // SUSPENDED if the retries fail too. The traveller just gets told.
    const plan = (await currentPaidPlan(sub.userId)) ?? sub.plan;
    sendPaymentFailed({ userId: sub.userId, plan, retryTime: event.resource?.billing_info?.next_billing_time });
    return ok({ received: true, notified: true });
  }

  const resource = event.resource ?? {};

  if (event.event_type === 'PAYMENT.CAPTURE.REFUNDED' || event.event_type === 'PAYMENT.CAPTURE.REVERSED') {
    return processRefund(resource, event.event_type === 'PAYMENT.CAPTURE.REVERSED');
  }

  // DECLINED is the v2 name, DENIED the v1 one. Both end a payment that was held for review.
  if (event.event_type === 'PAYMENT.CAPTURE.DECLINED' || event.event_type === 'PAYMENT.CAPTURE.DENIED') {
    const p = await findPurchase(resource);
    if (p === 'db-error') return retryLater('db-unavailable');
    if (p?.status !== 'pending' || !p.paypal_order_id) return ok({ received: true });
    if (!(await markFailed(p.paypal_order_id, `${DECLINED_NOTE}: ${event.event_type}`, event))) return retryLater('db-unavailable');
    return ok({ received: true, declined: true });
  }

  if (event.event_type !== 'PAYMENT.CAPTURE.COMPLETED') {
    return ok({ received: true });
  }

  const orderId = resource.supplementary_data?.related_ids?.order_id;
  const captureId = resource.id;
  const amountValue = resource.amount?.value;
  const currencyCode = resource.amount?.currency_code;

  if (!captureId || !amountValue || !currencyCode || resource.status !== 'COMPLETED') {
    console.warn('[checks webhook] malformed capture resource', { orderId, captureId });
    return ok({ received: true, reason: 'malformed' });
  }

  const purchase = await findPurchase(resource);
  if (purchase === 'db-error') return retryLater('db-unavailable');
  if (!purchase) {
    console.warn('[checks webhook] no matching purchase', { orderId, customId: resource.custom_id });
    return ok({ received: true, reason: 'no-match' });
  }
  // The pass was paid and the server stopped before the days reached the profile
  if (purchase.status === 'paid' && purchase.product === TRIP_PASS_PRODUCT && grantUnfinished(purchase)) {
    return passDone(purchase);
  }
  // PayPal said no and then charged after all: honoured, unless the buyer has paid again meanwhile
  let revived = false;
  if (purchase.status === 'failed' && purchase.note?.startsWith(DECLINED_NOTE)) {
    const others = await purchasesFor(purchase.user_id, purchase.product, purchase.trip_id);
    if (!others) return retryLater('db-unavailable');
    revived = purchase.product === TRIP_PASS_PRODUCT || !others.some((r) => r.status === 'paid');
  }
  if (purchase.status === 'failed' && !revived && purchase.paypal_capture_id !== captureId) {
    postAlert(
      `🚨 טיול+ · PayPal גבה תשלום על רכישה ${purchase.id} שמסומנת אצלנו ככושלת (הזמנה ${purchase.paypal_order_id}). לא ניתנה גישה - לבדוק ולהחזיר את הכסף או להעניק ידנית.`,
    );
  }
  if (purchase.status !== 'pending' && !revived) {
    // Already paid (duplicate webhook) or failed/revoked - a deliberate no-op, not an error
    return ok({ received: true, alreadyProcessed: true });
  }
  const realOrderId = purchase.paypal_order_id;
  if (!realOrderId) {
    return ok({ received: true, reason: 'no-order-id' });
  }

  // The amount is set on our side when the order is created - this is what ensures nobody paid less
  const amountOk = Number(amountValue) === Number(purchase.amount) && currencyCode === purchase.currency;
  if (!amountOk) {
    const closed = await markFailed(
      realOrderId,
      `amount mismatch: expected ${purchase.amount} ${purchase.currency}, got ${amountValue} ${currencyCode}`,
      event,
    );
    if (!closed && !revived) return retryLater('db-unavailable');
    postAlert(
      `⚠️ טיול+ · אי-התאמת סכום ברכישה ${purchase.id} (הזמנת PayPal ${realOrderId}): ציפינו ל-${purchase.amount} ${purchase.currency}, קיבלנו ${amountValue} ${currencyCode}. לא הוענקה גישה. לבדוק ידנית.`,
    );
    return ok({ received: true, reason: 'amount-mismatch' });
  }

  /*
    ---------- The trip pass ----------

    A different product on the same money rails: there is no report to build, and
    what the buyer paid for is a window of access on their profile.

    **markPaid runs BEFORE the grant**, and in the same write it notes that the days
    are still to be granted. A delivery that follows a crash finds the note and
    finishes, and so does the sweep in `stuckPayments.ts`. How that is exactly once is
    in `planLedger.ts`.
  */
  const from = revived ? 'failed' : 'pending';
  if (purchase.product === TRIP_PASS_PRODUCT) {
    // No report: this product has none. markPaid omits the column rather than nulling it.
    const paid = await markPaid(realOrderId, { captureId, payerEmail: null, rawWebhook: event, note: GRANT_TODO, from });
    if (paid === 'db-error') return retryLater('not-recorded');
    // Zero rows: another delivery marked it. It may still stop, so this one helps, and only one of them can write.
    const row = paid ?? (await readPurchase('id', purchase.id));
    if (!row || row === 'db-error') return retryLater('not-recorded');
    return passDone(row);
  }

  const trip = await readOwnTrip(purchase.user_id, purchase.trip_id);
  // The report is saved once and never rebuilt, so an outage must not turn into an empty one
  if (trip === 'db-error') return retryLater('db-unavailable');
  const report: PreDepartureReport = trip
    ? buildPreDepartureReport(trip)
    : {
        generatedAt: new Date().toISOString(),
        tripName: '(הטיול לא נמצא)',
        placesChecked: 0,
        placesFlagged: [],
        kosherChecked: 0,
        kosherNotes: [],
        calendarFindings: [],
        routeOk: true,
        itinerary: [],
      };

  const updated = await markPaid(realOrderId, {
    captureId,
    payerEmail: null,
    report,
    rawWebhook: event,
    from,
  });
  if (updated === 'db-error') return retryLater('not-recorded');
  if (!updated) {
    // We lost a race against a duplicate webhook that arrived at almost the same moment - a valid no-op
    console.warn('[checks webhook] markPaid affected 0 rows (already processed)', { realOrderId });
  } else {
    if (!trip) {
      // They paid and we received the money, but we have nothing to build a report
      // from - this is exactly the situation Netanel asked to know about immediately.
      postAlert(
        `🚨 טיול+ · רכישה ${purchase.id} שולמה אבל הטיול (${purchase.trip_id}, משתמש ${purchase.user_id}) לא נמצא ב-user_trips. הגישה ניתנה בלי דוח תקין - לבדוק ידנית.`,
      );
    }
    // The receipt rides on the conditional update, so a duplicate webhook cannot send a second one
    sendCheckReceipt({
      userId: purchase.user_id,
      tripId: purchase.trip_id,
      tripName: report.tripName,
      trip,
      orderId: realOrderId,
      amount: Number(purchase.amount),
      currency: purchase.currency,
    });
  }

  return ok({ received: true, ok: Boolean(updated) });
}

/** The days of a paid pass. See `finishPass`. */
async function passDone(purchase: PurchaseRow): Promise<WebhookResult> {
  const done = await finishPass(purchase);
  if (done === 'retry') return retryLater('grant-not-written');
  if (done === 'already') return ok({ received: true, alreadyProcessed: true });
  return ok(done.until ? { received: true, ok: true, until: done.until } : { received: true, ok: false, reason: 'already-unlimited' });
}

/** The paid plan on the profile right now, or null when there is none / the read failed. */
async function currentPaidPlan(userId: string): Promise<PaidPlan | null> {
  const rows = await adminSelect<{ plan: string | null }>(
    'profiles',
    pgQuery(eq('user_id', userId), pgSelect(['plan'])),
  );
  const plan = rows?.[0]?.plan;
  return plan === 'premium' || plan === 'pro' ? plan : null;
}

/**
 * Server only - access to the `purchases` table (see `supabase-purchases.sql`).
 * Direct REST with the service role via `supabaseAdmin.ts`, filters via
 * `pgrest.ts` only - the exact same pattern as `server/admin.ts`.
 *
 * ## The idempotence lives here, in one sentence
 *
 * `markPaid` is `UPDATE ... WHERE paypal_order_id = X AND status = 'pending'`.
 * Two concurrent webhook requests for the same order: only one of them hits
 * a row that is still `pending` and updates it; the other updates zero rows.
 * Postgres guarantees this at the single-UPDATE level - no explicit lock is
 * needed here. `paypal_capture_id unique` on the table itself is also a
 * second, cheap defense line, in case anyone ever tries to write the same
 * capture under two different order rows.
 */

import { createHash } from 'node:crypto';
import { adminInsert, adminSelect, adminUpdate } from '@/lib/server/supabaseAdmin';
import { eq, pgFilter, pgIn, pgLimit, pgOrder, pgQuery, pgSelect } from '@/lib/server/pgrest';
import { PRODUCT_ID, type PreDepartureReport } from '@/lib/predeparture';
import type { PaypalMode } from '@/lib/server/paypal';
import { TRIP_PASS_PRODUCT } from '@/lib/tripPass';
import { grantUnfinished, readLedger, refundedTotal } from '@/lib/server/planLedger';

export type PurchaseStatus = 'pending' | 'paid' | 'failed' | 'revoked';
export type PurchaseSource = 'paypal' | 'admin_grant' | 'premium_included';

export interface PurchaseRow {
  id: string;
  user_id: string;
  trip_id: string;
  product: string;
  amount: number;
  currency: string;
  status: PurchaseStatus;
  source: PurchaseSource;
  mode: PaypalMode;
  paypal_order_id: string | null;
  paypal_capture_id: string | null;
  paypal_payer_email: string | null;
  report: PreDepartureReport | null;
  raw_webhook: unknown;
  note: string | null;
  granted_by: string | null;
  created_at: string;
  paid_at: string | null;
  updated_at: string;
}

const COLUMNS = [
  'id', 'user_id', 'trip_id', 'product', 'amount', 'currency', 'status', 'source', 'mode',
  'paypal_order_id', 'paypal_capture_id', 'paypal_payer_email', 'report', 'raw_webhook',
  'note', 'granted_by', 'created_at', 'paid_at', 'updated_at',
];

const nowIso = () => new Date().toISOString();

/** Creates a new purchase row in pending state. Returns `null` when the DB is unavailable. */
export async function createPendingPurchase(input: {
  userId: string;
  tripId: string;
  amount: number;
  currency: string;
  mode: PaypalMode;
  /**
   * Which product. Defaults to the pre-departure check, which is the only value
   * that existed when this was written - so every existing call site keeps its
   * exact behaviour and the trip pass passes `TRIP_PASS_PRODUCT`.
   *
   * `purchases.product` is deliberately free text with no CHECK constraint, so a
   * new product needs no migration here. `source` stays 'paypal' for both,
   * because both are real revenue - that is what separates them from
   * 'admin_grant' and 'premium_included', which are amount=0 and excluded from
   * the financial report.
   */
  product?: string;
}): Promise<PurchaseRow | null> {
  const rows = await adminInsert<PurchaseRow>('purchases', {
    user_id: input.userId,
    trip_id: input.tripId,
    product: input.product ?? 'predeparture-check',
    amount: input.amount,
    currency: input.currency,
    status: 'pending',
    source: 'paypal',
    mode: input.mode,
  });
  return rows?.[0] ?? null;
}

export async function setOrderId(purchaseId: string, orderId: string): Promise<boolean> {
  const rows = await adminUpdate<{ id: string }>(
    'purchases',
    eq('id', purchaseId),
    { paypal_order_id: orderId, updated_at: nowIso() },
  );
  return Boolean(rows && rows.length > 0);
}

/** One purchase, null when there is none, 'db-error' when the database did not answer. The two must never be confused. */
export async function readPurchase(
  by: 'id' | 'paypal_order_id' | 'paypal_capture_id',
  value: string,
): Promise<PurchaseRow | null | 'db-error'> {
  const rows = await adminSelect<PurchaseRow>('purchases', pgQuery(eq(by, value), pgSelect(COLUMNS), pgLimit(1)));
  return rows ? (rows[0] ?? null) : 'db-error';
}

/**
 * The most relevant **check** purchase for (user, trip): `paid` always first - that is
 * what decides "already purchased, show a result and not an offer" -
 * then one whose payment is under way, otherwise the most recent row.
 *
 * The product filter is what keeps a trip pass out. A pass carries the id of the trip it
 * was bought from, and read as a check it blocked the check that the pass includes.
 */
export async function findForUserTrip(userId: string, tripId: string): Promise<PurchaseRow | null> {
  const rows = await adminSelect<PurchaseRow>(
    'purchases',
    pgQuery(eq('user_id', userId), eq('trip_id', tripId), eq('product', PRODUCT_ID), pgSelect(COLUMNS), pgOrder('created_at', 'desc'), pgLimit(20)),
  );
  if (!rows || rows.length === 0) return null;
  return rows.find((r) => r.status === 'paid') ?? rows.find(claimed) ?? rows[0];
}

/** What `note` holds on a pending row once its capture may have been sent to PayPal. */
export const CAPTURE_WON = 'capturing';
/** From this age a claim is checked instead of trusted: its server may have stopped. See `stillBlocks`. */
export const CLAIM_STALE_MS = 2 * 60_000;

/** Does this row carry a payment claim? A pending row alone only means PayPal was opened. */
export const claimed = (r: Pick<PurchaseRow, 'status' | 'note'>): boolean =>
  r.status === 'pending' && (r.note === CAPTURE_WON || Boolean(r.note?.startsWith('claim:')));

/** The start of `note` on a purchase PayPal refused. If PayPal charges it after all, it is still honoured. */
export const DECLINED_NOTE = 'declined at paypal';

/** Every live or finished purchase of a product, for one trip or for the whole account. Null = could not read. */
export async function purchasesFor(userId: string, product: string, tripId?: string): Promise<PurchaseListRow[] | null> {
  return adminSelect<PurchaseListRow>(
    'purchases',
    pgQuery(
      eq('user_id', userId), eq('product', product), tripId === undefined ? '' : eq('trip_id', tripId),
      pgIn('status', ['pending', 'paid', 'revoked']),
      pgSelect(LIST_COLUMNS), pgOrder('created_at', 'desc'), pgLimit(500),
    ),
  );
}

/**
 * What may need the owner: payments sent to PayPal and never confirmed, and paid passes
 * whose days are still missing. A pending row the owner was told about is left out.
 */
export async function possiblyStuck(mode: PaypalMode): Promise<{ pending: PurchaseListRow[]; passes: PurchaseListRow[] } | null> {
  const [pending, passes] = await Promise.all([
    adminSelect<PurchaseListRow>(
      'purchases',
      pgQuery(
        eq('status', 'pending'), eq('note', CAPTURE_WON), eq('mode', mode), pgFilter('raw_webhook', 'is', 'null'),
        pgSelect(LIST_COLUMNS), pgOrder('created_at', 'desc'), pgLimit(50),
      ),
    ),
    adminSelect<PurchaseListRow>(
      'purchases',
      pgQuery(eq('status', 'paid'), eq('product', TRIP_PASS_PRODUCT), eq('mode', mode), pgSelect(LIST_COLUMNS), pgOrder('paid_at', 'desc'), pgLimit(200)),
    ),
  ]);
  return pending && passes ? { pending, passes: passes.filter(grantUnfinished) } : null;
}

/**
 * Notes on a pending purchase that the owner was told, once. It goes in `raw_webhook`, which
 * the webhook overwrites when it comes, and `updated_at` stays, because the claim's age is
 * read from it. False: told before, or the row moved on. Null: could not write.
 */
export async function noteAlerted(id: string): Promise<boolean | null> {
  const rows = await adminUpdate<{ id: string }>(
    'purchases',
    pgQuery(eq('id', id), eq('status', 'pending'), pgFilter('raw_webhook', 'is', 'null')),
    { raw_webhook: { alerted: nowIso() } },
  );
  return rows && rows.length > 0;
}

/** Sets the claim on a pending row, only if the row still looks the way the caller read it. */
export async function casPending(
  id: string,
  expected: { note: string } | { updated_at: string },
  note: string | null,
): Promise<boolean> {
  const guard = 'note' in expected ? eq('note', expected.note) : eq('updated_at', expected.updated_at);
  const rows = await adminUpdate<{ id: string }>(
    'purchases',
    pgQuery(eq('id', id), eq('status', 'pending'), guard),
    { note, updated_at: nowIso() },
  );
  return Boolean(rows && rows.length > 0);
}

/**
 * The real grant - **the only call site in the code that should call this is
 * the webhook route**, after signature verification. Conditional update: it
 * changes a row only if it is still `pending`, so a double call (a webhook
 * sent twice) is a no-op the second time. 'db-error' means it is not known
 * whether the row changed, and PayPal must be asked to deliver again.
 */
export async function markPaid(
  orderId: string,
  patch: {
    captureId: string;
    payerEmail: string | null;
    /**
     * The report, for the pre-departure check. **Optional**, because the trip
     * pass is a purchase with no report to store - what it buys is 60 days of
     * access, granted on the profile rather than written here.
     *
     * Omitted rather than set to null when absent: the column is left untouched,
     * so a retried capture cannot blank a report that a previous attempt already
     * stored.
     */
    report?: PreDepartureReport;
    rawWebhook: unknown;
    /** What to leave in `note`: for a pass, that its days are still to be granted. */
    note?: string;
    /** 'failed' only for a purchase PayPal declined and then charged after all. */
    from?: 'pending' | 'failed';
  },
): Promise<PurchaseRow | null | 'db-error'> {
  const rows = await adminUpdate<PurchaseRow>(
    'purchases',
    pgQuery(eq('paypal_order_id', orderId), eq('status', patch.from ?? 'pending')),
    {
      status: 'paid',
      paypal_capture_id: patch.captureId,
      paypal_payer_email: patch.payerEmail,
      ...(patch.report === undefined ? {} : { report: patch.report }),
      raw_webhook: patch.rawWebhook,
      note: patch.note ?? null, // the capture claim has done its job
      paid_at: nowIso(),
      updated_at: nowIso(),
    },
  );
  return rows ? (rows[0] ?? null) : 'db-error';
}

/**
 * The check is **included in premium** - the first tangible feature a
 * premium subscriber gets that nobody else has. `amount: 0` and
 * `source: 'premium_included'` on purpose (parallel to `adminGrant` below):
 * this is not real revenue, and `computeStats` must distinguish it from a
 * human support grant so the financial report stays accurate. **The only
 * call site that should call this** is `/api/checks/create-order`, after it
 * has itself verified that `caller.plan === 'premium'` comes from the
 * verified token - not from the request body.
 */
export async function grantPremiumIncluded(input: {
  userId: string;
  tripId: string;
  report: PreDepartureReport;
  /** How many checks were revoked on this trip, so that a new one is possible after each. */
  revoked?: number;
}): Promise<boolean> {
  /*
    The id is derived, not random: a double click sends the same id twice and the
    primary key keeps one row. An empty answer means the row is already there.
  */
  const h = createHash('sha256').update(`${input.userId}|${input.tripId}|${input.revoked ?? 0}`).digest('hex');
  const id = `${h.slice(0, 8)}-${h.slice(8, 12)}-5${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`;
  const rows = await adminInsert<PurchaseRow>('purchases', {
    id,
    user_id: input.userId,
    trip_id: input.tripId,
    product: PRODUCT_ID,
    amount: 0,
    currency: 'ILS',
    status: 'paid',
    source: 'premium_included',
    mode: 'production',
    report: input.report,
    paid_at: nowIso(),
  }, { ignoreDuplicates: true });
  return rows !== null;
}

/** Failed for real (e.g. an amount mismatch) - grants nothing, but does leave a trace */
export async function markFailed(orderId: string, note: string, rawWebhook?: unknown): Promise<boolean> {
  const rows = await adminUpdate<{ id: string }>(
    'purchases',
    pgQuery(eq('paypal_order_id', orderId), eq('status', 'pending')),
    { status: 'failed', note, raw_webhook: rawWebhook ?? null, updated_at: nowIso() },
  );
  return Boolean(rows && rows.length > 0);
}

/* ============================================================
   Admin - manual grant/revoke
   ============================================================ */

/**
 * A manual grant. `amount: 0` and `source: 'admin_grant'` on purpose - this
 * is not real revenue, and the financial report must not count it as such.
 */
export async function adminGrant(input: {
  userId: string;
  tripId: string;
  grantedBy: string;
  note: string;
  report: PreDepartureReport;
}): Promise<PurchaseRow | null> {
  const rows = await adminInsert<PurchaseRow>('purchases', {
    user_id: input.userId,
    trip_id: input.tripId,
    product: 'predeparture-check',
    amount: 0,
    currency: 'ILS',
    status: 'paid',
    source: 'admin_grant',
    mode: 'production',
    report: input.report,
    note: input.note || null,
    granted_by: input.grantedBy,
    paid_at: nowIso(),
  });
  return rows?.[0] ?? null;
}

/** Revocation of a check - turns paid purchases into revoked. A pass bought from the trip is not touched. **Does not delete** the payment record. */
export async function adminRevoke(input: {
  userId: string;
  tripId: string;
  grantedBy: string;
  note: string;
}): Promise<PurchaseRow[] | null> {
  return adminUpdate<PurchaseRow>(
    'purchases',
    pgQuery(eq('user_id', input.userId), eq('trip_id', input.tripId), eq('product', PRODUCT_ID), eq('status', 'paid')),
    { status: 'revoked', note: input.note || null, granted_by: input.grantedBy, updated_at: nowIso() },
  );
}

/* ============================================================
   Admin - listing and statistics
   ============================================================ */

const MAX_ROWS = 2000;

/**
 * A lean row for the dashboard: everything the statistics and the list need,
 * **without** `report` and `raw_webhook` - two jsonb fields of a few KB each,
 * which rode on 500 rows on every dashboard load (megabytes from Supabase
 * for 15 displayed rows). The full report is fetched only when a single
 * purchase is opened (`findForUserTrip`/`findById`).
 */
export type PurchaseListRow = Omit<PurchaseRow, 'report' | 'raw_webhook'>;
const LIST_COLUMNS = COLUMNS.filter((c) => c !== 'report' && c !== 'raw_webhook');

export async function recentPurchases(limit = 500): Promise<PurchaseListRow[]> {
  const rows = await adminSelect<PurchaseListRow>(
    'purchases',
    pgQuery(pgSelect(LIST_COLUMNS), pgOrder('created_at', 'desc'), pgLimit(Math.min(limit, MAX_ROWS))),
  );
  return rows ?? [];
}

export interface PurchaseStats {
  revenueILS: number;
  paidCount: number;
  pendingCount: number;
  /** Pending for over 15 minutes - this is what should be seen, not just counted */
  stuckPending: { id: string; userId: string; tripId: string; createdAt: string; ageMinutes: number }[];
  /** Passes that were paid and whose days are not on the account yet */
  ungranted: { id: string; userId: string; tripId: string; paidAt: string | null; ageMinutes: number }[];
  failedCount: number;
  adminGrantCount: number;
  /** Checks given as an automatic subscriber perk - not human support and not revenue */
  premiumIncludedCount: number;
}

const STUCK_AFTER_MS = 15 * 60_000;

/** What PayPal returned to the buyer, from the refunds recorded on the purchase. */
const refundedOf = (r: PurchaseListRow): number => refundedTotal(readLedger(r.note));

export function computeStats(rows: PurchaseListRow[]): PurchaseStats {
  const now = Date.now();
  let revenueILS = 0;
  let paidCount = 0;
  let pendingCount = 0;
  let failedCount = 0;
  let adminGrantCount = 0;
  let premiumIncludedCount = 0;
  const stuckPending: PurchaseStats['stuckPending'] = [];
  const ungranted: PurchaseStats['ungranted'] = [];

  for (const r of rows) {
    if (r.status === 'paid') {
      paidCount += 1;
      if (r.product === TRIP_PASS_PRODUCT && grantUnfinished(r)) {
        const ageMinutes = Math.round((now - Date.parse(r.paid_at ?? r.updated_at)) / 60_000);
        ungranted.push({ id: r.id, userId: r.user_id, tripId: r.trip_id, paidAt: r.paid_at, ageMinutes });
      }
      // Only paypal is real revenue - admin_grant and premium_included are
      // both amount=0 by design, but not the same thing: one is human
      // support, the other an automatic subscriber perk. Two separate
      // counters so the picture stays accurate.
      if (r.source === 'paypal') revenueILS += (Number(r.amount) || 0) - refundedOf(r);
      else if (r.source === 'premium_included') premiumIncludedCount += 1;
      else adminGrantCount += 1;
    } else if (r.status === 'pending') {
      pendingCount += 1;
      const ageMs = now - Date.parse(r.created_at);
      if (Number.isFinite(ageMs) && ageMs > STUCK_AFTER_MS) {
        stuckPending.push({
          id: r.id,
          userId: r.user_id,
          tripId: r.trip_id,
          createdAt: r.created_at,
          ageMinutes: Math.round(ageMs / 60_000),
        });
      }
    } else if (r.status === 'failed') {
      failedCount += 1;
    } else if (r.status === 'revoked' && r.source === 'paypal' && refundedOf(r) > 0) {
      // Part of the price stays with us when a pass is refunded after checks were taken
      revenueILS += Math.max(0, (Number(r.amount) || 0) - refundedOf(r));
    }
  }
  return {
    revenueILS: Math.round(revenueILS * 100) / 100,
    paidCount,
    pendingCount,
    stuckPending,
    ungranted,
    failedCount,
    adminGrantCount,
    premiumIncludedCount,
  };
}

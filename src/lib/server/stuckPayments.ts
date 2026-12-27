/**
 * Money that was taken and gave nothing, found without waiting for anybody.
 *
 * Every two minutes the server looks for two things:
 *
 * - **A paid pass whose days are missing.** It tries to add them itself, so a short outage
 *   heals here even after PayPal stopped delivering. Five minutes in, the owner is told.
 * - **A payment that PayPal took and never reported.** PayPal is asked about the order. Only
 *   the verified webhook marks a purchase as paid, so here the owner is told and that is all.
 *   An order nobody paid is released, or closed when it expired.
 *
 * It also starts the days of a pass that waited for a Pro subscription to end. That runs a
 * little before the paid month is over, so nobody is left without a plan between two runs.
 *
 * Each purchase alerts once. That is written on the purchase, and also kept in memory in
 * case the database is what is broken. The site runs as one server on the owner's VPS, and
 * a second copy would only repeat an alert, because the days themselves are added once.
 */
import { alertOnce } from '@/lib/server/alert';
import { settleClaim } from '@/lib/server/capturePurchase';
import { finishPass } from '@/lib/server/finishPass';
import { orderPayment, paypalMode } from '@/lib/server/paypal';
import { continuePasses, readLedger, saveLedger } from '@/lib/server/planLedger';
import { noteAlerted, possiblyStuck, readPurchase } from '@/lib/server/purchases';

const EVERY_MS = 2 * 60_000;
const TELL_AFTER_MS = 5 * 60_000;
const asked = new Map<string, number>();

export async function sweepStuckPayments(): Promise<void> {
  await continuePasses(EVERY_MS);
  const mode = paypalMode();
  if (mode === 'off') return;
  const found = await possiblyStuck(mode);
  if (!found) return;
  const old = (iso: string | null) => Date.now() - Date.parse(iso ?? '') > TELL_AFTER_MS;

  for (const pass of found.passes) {
    if ((await finishPass(pass)) !== 'retry' || !old(pass.paid_at)) continue;
    const now = await readPurchase('id', pass.id);
    const row = now && now !== 'db-error' ? now : pass;
    const ledger = readLedger(row.note);
    if (ledger.alerted) continue;
    await saveLedger(row, { ...ledger, alerted: new Date().toISOString() });
    alertOnce(
      `purchase:${pass.id}`,
      `🚨 טיול+ · כרטיס טיול ${pass.id} שולם (הזמנת PayPal ${pass.paypal_order_id}, משתמש ${pass.user_id}) והימים עדיין לא נוספו לחשבון. האתר מנסה שוב כל 2 דקות. אפשר גם ללחוץ ״להעניק עכשיו״ ב-/admin. אם זה לא עובר, לבדוק ש-sql/supabase-plan-change.sql הורץ.`,
    );
  }

  if (asked.size > 5000) asked.clear();
  for (const p of found.pending) {
    if (!old(p.updated_at) || !p.paypal_order_id) continue;
    // The older the claim, the rarer the question: a payment under review can take days
    if (Date.now() - (asked.get(p.id) ?? 0) < (Date.now() - Date.parse(p.updated_at)) / 4) continue;
    asked.set(p.id, Date.now());
    const payment = await orderPayment(p.mode, p.paypal_order_id);
    if (payment !== 'captured') {
      if (!(await settleClaim(p, payment))) asked.delete(p.id);
      continue;
    }
    if ((await noteAlerted(p.id)) === false) continue;
    alertOnce(
      `purchase:${p.id}`,
      `🚨 טיול+ · PayPal גבה תשלום על רכישה ${p.id} (הזמנה ${p.paypal_order_id}, משתמש ${p.user_id}), וה-webhook לא הגיע. לשלוח אותו שוב מהדשבורד של PayPal, או להעניק ידנית.`,
    );
  }
}

/** Called once, when the server starts. */
export function startPaymentSweep(): void {
  let busy = false;
  setInterval(() => {
    if (busy) return;
    busy = true;
    void sweepStuckPayments()
      .catch((e: unknown) => console.warn('[stuck payments]', e instanceof Error ? e.message : e))
      .finally(() => { busy = false; });
  }, EVERY_MS).unref();
}

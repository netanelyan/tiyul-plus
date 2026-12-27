import { NextResponse } from 'next/server';
import { resolveCaller } from '@/lib/server/identity';
import { checkLimit } from '@/lib/server/limits';
import { stillBlocks } from '@/lib/server/capturePurchase';
import { findForUserTrip } from '@/lib/server/purchases';

/**
 * GET -> the purchase state for a trip, for polling after returning from PayPal and for the
 * "already purchased - you see a result, not an offer" display.
 *
 * A purchase that is stuck is found by the sweep in `server/stuckPayments.ts`, whether or not
 * the traveller is still here, so nothing here alerts.
 */

export async function GET(request: Request) {
  const caller = await resolveCaller(request);
  const burst = checkLimit('checks-status', caller.id, 60, 60_000);
  if (!burst.ok) return NextResponse.json({ status: 'none' }, { status: 429 });
  if (!caller.userId) return NextResponse.json({ status: 'none', error: 'auth-required' }, { status: 401 });

  const url = new URL(request.url);
  const tripId = (url.searchParams.get('tripId') ?? '').slice(0, 100);
  if (!tripId) return NextResponse.json({ status: 'none' }, { status: 400 });

  const purchase = await findForUserTrip(caller.userId, tripId);
  if (!purchase) return NextResponse.json({ status: 'none' });

  if (purchase.status === 'paid') {
    return NextResponse.json({ status: 'paid', report: purchase.report, paidAt: purchase.paid_at });
  }
  // Pending without a claim means PayPal was opened and left: nothing was charged, so offer again.
  if (await stillBlocks(purchase)) {
    return NextResponse.json({ status: 'pending' });
  }
  // failed / revoked - from the client's point of view this is like "not purchased", it can be offered again
  return NextResponse.json({ status: 'none' });
}

import { NextResponse } from 'next/server';
import { resolveCaller } from '@/lib/server/identity';
import { checkLimit } from '@/lib/server/limits';
import { capturePurchase } from '@/lib/server/capturePurchase';

/**
 * POST -> triggers the capture against PayPal after the traveller approved it there. **This
 * is not the place that grants access** - see the header of `server/paypal.ts`. A successful
 * capture only guarantees that the money moved; what sets `status='paid'` is the verified
 * webhook in `/api/checks/webhook`, and only that. The return page calls this and then moves
 * to a "verifying" state, not to a "paid" state. `capturePurchase` is what keeps a second
 * approved order for the same thing from being charged.
 */
export async function POST(request: Request) {
  const caller = await resolveCaller(request);
  const burst = checkLimit('checks-capture', caller.id, 10, 10 * 60_000);
  if (!burst.ok) return NextResponse.json({ ok: false, error: 'rate-limited' }, { status: 429 });
  if (!caller.userId) return NextResponse.json({ ok: false, error: 'auth-required' }, { status: 401 });

  let body: { purchaseId?: unknown };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return NextResponse.json({ ok: false, error: 'bad-request' }, { status: 400 });
  }
  const purchaseId = typeof body.purchaseId === 'string' ? body.purchaseId : '';
  if (!purchaseId) return NextResponse.json({ ok: false, error: 'bad-request' }, { status: 400 });

  const result = await capturePurchase(caller.userId, purchaseId);
  if (result.ok || result.error === 'declined' || result.error === 'pending') return NextResponse.json(result);
  const status = { 'not-found': 404, retry: 503, unclear: 503 }[result.error as string] ?? 409;
  return NextResponse.json(result, { status });
}

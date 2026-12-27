import { NextResponse } from 'next/server';
import { requestIp } from '@/lib/server/identity';
import { invitePreview } from '@/lib/server/invitePreview';
import { checkLimit } from '@/lib/server/limits';

/**
 * GET /api/group/preview?code= - the read-only outline of a trip, for somebody
 * who was invited and has not signed in. The only part of the group trip that
 * answers without an account; it lives apart from `/api/group` so the member
 * payload and this one can never share a code path.
 *
 * Limited by IP and not by `resolveCaller().id`: that id honours the browser's
 * own `x-client-id` header, which somebody guessing codes would simply rotate.
 * The ceiling leaves room for a whole group behind one mobile-carrier address.
 */
const MAX_LOOKUPS = 60;
const WINDOW_MS = 10 * 60_000;

/** Never stored by a shared cache, never indexed. */
const HEADERS = { 'cache-control': 'private, no-store', 'x-robots-tag': 'noindex' };

const STATUS = { 'not-found': 404, expired: 410, full: 409 } as const;

export async function GET(request: Request) {
  const limit = checkLimit('invite-preview', `ip:${requestIp(request)}`, MAX_LOOKUPS, WINDOW_MS);
  if (!limit.ok) {
    return NextResponse.json(
      { error: 'rate-limited' },
      { status: 429, headers: { ...HEADERS, 'retry-after': String(limit.retryAfterSec) } },
    );
  }
  const code = new URL(request.url).searchParams.get('code')?.slice(0, 20) ?? '';
  const result = await invitePreview(code);
  if (!result.ok) {
    return NextResponse.json(
      { error: result.error },
      { status: STATUS[result.error], headers: HEADERS },
    );
  }
  return NextResponse.json({ preview: result.preview }, { headers: HEADERS });
}

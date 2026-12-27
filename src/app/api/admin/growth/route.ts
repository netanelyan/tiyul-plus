import { requireRole, denied, badRequest, ok } from '@/lib/server/admin';
import { adminSelectAll } from '@/lib/server/supabaseAdmin';
import { pgIn, pgOrderBy, pgQuery, pgSelect } from '@/lib/server/pgrest';
import { checkLimit, dayKey } from '@/lib/server/limits';
import { GROWTH_METRICS, type EventRow } from '@/lib/growthMath';

/**
 * The dashboard's growth metrics - read-only over `app_events`.
 *
 * The route returns the rows **as they are** and the client computes ranges
 * (7/30/all) and trends locally (`lib/growthMath.ts`, unit-tested): the
 * table is aggregate and small - one row per day per kind - so one request
 * covers all ranges and switching a range costs no server round trip.
 *
 * **`stored: false` when the table cannot be read - and that is displayed
 * as "not collected", not zero.** Netanel's rule, letter for letter: a
 * quiet week and a broken counter must not look the same.
 */
export async function GET(req: Request) {
  const actor = await requireRole(req, 'admin');
  if (!actor) return denied();

  const limit = checkLimit('admin-growth', actor.userId, 60, 60_000);
  if (!limit.ok) return badRequest('rate_limited');

  /*
    Read page by page, newest first: one request stops at PostgREST's 1,000
    rows, which this table passes within months. The ceiling is about eight
    years of rows, and past it `truncated` makes the card say that the numbers
    are partial.
  */
  const MAX_ROWS = 20_000;
  const read = await adminSelectAll<EventRow>(
    'app_events',
    pgQuery(
      pgIn('kind', GROWTH_METRICS.flatMap((m) => [...m.kinds])),
      pgSelect(['day', 'kind', 'count']),
      pgOrderBy(['day', 'desc'], ['kind', 'asc']),
    ),
    MAX_ROWS,
  );

  return ok({
    stored: read !== null,
    rows: read?.rows ?? [],
    truncated: read?.truncated ?? false,
    today: dayKey(),
  });
}

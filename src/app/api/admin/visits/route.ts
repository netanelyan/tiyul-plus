import { getCountryBySlug } from '@/data/countries';
import { getDestinationBySlug } from '@/data/destinations';
import { hubBySlug } from '@/lib/seo/hubs';
import { requireRole, denied, badRequest, ok } from '@/lib/server/admin';
import { checkLimit, dayKey } from '@/lib/server/limits';
import { newAccountsByDay } from '@/lib/server/supabaseAdmin';
import { readVisits } from '@/lib/server/visits';
import { addDays } from '@/lib/visitMath';

/**
 * The visits card: daily totals, never a person.
 *
 * `stored: false` means the table is not there, and the card says that instead
 * of showing zeros. New accounts are read from the account list itself, so they
 * are right for days before the counter existed too; only a number per day
 * leaves this route.
 */

/** The Hebrew name of a catalogue page. The card has the names of the fixed pages. */
function catalogName(page: string): string | null {
  const [, section, slug] = page.split('/');
  if (!slug) return null;
  if (section === 'countries') return getCountryBySlug(slug)?.name ?? null;
  if (section === 'collections') return hubBySlug(slug)?.title ?? null;
  return getDestinationBySlug(slug)?.name ?? null;
}

export async function GET(req: Request) {
  const actor = await requireRole(req, 'admin');
  if (!actor) return denied();
  if (!checkLimit('admin-visits', actor.userId, 60, 60_000).ok) return badRequest('rate_limited');

  const today = dayKey();
  const [visits, accounts] = await Promise.all([readVisits(), newAccountsByDay(addDays(today, -55))]);

  return ok({
    stored: visits !== null,
    today,
    since: visits?.since ?? null,
    rows: visits?.rows ?? [],
    breakdown: (visits?.breakdown ?? []).map((r) => (r.kind === 'page' ? { ...r, title: catalogName(r.name) } : r)),
    accounts,
  });
}

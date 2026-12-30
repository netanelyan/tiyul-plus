/**
 * The signed-out view of a group-trip invite.
 *
 * Holding the code is enough to SEE the outline of the trip; joining, voting and
 * everything else still needs an account (see `/api/group`).
 *
 * ## An allowlist, written out field by field
 *
 * Every property below is copied by name. There is no spread of the stored trip,
 * of the invite row or of the member's snapshot, so a field added to any of them
 * later cannot reach a stranger by accident. The stored trip carries day notes,
 * preferences (kosher, Shabbat, budget), pins with hotel names and confirmation
 * numbers, and booking status; none of those are read here.
 *
 * The trip's name is the only text the organizer typed that gets through. City
 * and place names come from the catalog, and anything not in it is skipped.
 */

import { destinations } from '@/data/destinations';
import { safeDates } from '@/lib/trip/dates';
import type { InvitePreview } from '@/lib/trip/invitePreview';
import type { Trip } from '@/lib/trip/types';
import { findInvite, isGroupFull, isInviteExpired } from '@/lib/server/groupTrips';
import { widestThumb } from '@/lib/server/photoCredit';
import { tripNotices } from '@/lib/server/travelNotice';
import { findOwnTrip } from '@/lib/server/userTrips';

export function buildInvitePreview(
  trip: Pick<Trip, 'name' | 'days' | 'startDate' | 'endDate'>,
): InvitePreview {
  const cities: string[] = [];
  const days = trip.days.map((day, i) => {
    const city = destinations.find((d) => d.slug === day.citySlug);
    if (city && !cities.includes(city.name)) cities.push(city.name);
    return {
      dayNumber: i + 1,
      cityName: city?.name ?? '',
      stops: day.placeIds
        .map((id) => city?.places.find((p) => p.id === id)?.name)
        .filter((name): name is string => Boolean(name)),
    };
  });
  const photo = widestThumb(destinations.find((d) => d.name === cities[0])?.photo);
  const notices = tripNotices(trip.days.map((d) => d.citySlug));
  const { startDate, endDate } = safeDates({ startDate: trip.startDate, endDate: trip.endDate });
  return {
    title: String(trip.name).slice(0, 80),
    destinations: cities,
    ...(startDate ? { startDate } : {}),
    ...(endDate ? { endDate } : {}),
    ...(photo ? { photo } : {}),
    dayCount: days.length,
    days,
    ...(notices.length > 0 ? { notices } : {}),
  };
}

export type InvitePreviewResult =
  | { ok: true; preview: InvitePreview }
  | { ok: false; error: 'not-found' | 'expired' | 'full' };

/**
 * A malformed code, an unknown code and an invite whose trip was deleted all
 * give the same 'not-found', so a guess learns nothing. 'expired' and 'full'
 * need the real code, and carry no trip data.
 */
export async function invitePreview(code: string): Promise<InvitePreviewResult> {
  const invite = await findInvite(code);
  if (!invite) return { ok: false, error: 'not-found' };
  const trip = await findOwnTrip(invite.owner_id, invite.trip_id);
  if (!trip) return { ok: false, error: 'not-found' };
  if (isInviteExpired(invite)) return { ok: false, error: 'expired' };
  if (await isGroupFull(invite)) return { ok: false, error: 'full' };
  return { ok: true, preview: buildInvitePreview(trip) };
}

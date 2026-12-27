import type { Destination, Place } from '@/lib/types';
import type { Trip } from '@/lib/trip/types';
import { calendar } from '@/data/calendar';
import { chagimOn } from '@/lib/hebrewCalendar';
import { dayDate } from '@/lib/trip/dates';
import { LIKELY_SHUT } from '@/lib/trip/shabbatPlan';
import { weekdayOf } from '@/lib/zmanim';

/**
 * Does our own data say this place is, or is likely to be, closed on this date?
 *
 * Used before the server ADDS a stop by itself. We hold no opening hours, so this is only
 * what the site already tells the visitor elsewhere: the weekday written in the place's
 * text, the categories the rest-day panel warns about, and the national closures in the
 * calendar. A stop the visitor chose is never removed for it.
 */
const DAYS = ['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי', 'שישי', 'שבת'];
const DAY = `(${DAYS.join('|')})(?![א-ת])`;
const ON = '(?:בימי |ביום |ב)';
const AND = 'ו';
// "Closed on Mondays", and not "closed to traffic on Sundays"
const CLOSED_ON = new RegExp(`(?<![א-ת])סגור(?:ה|ים|ות)? ${ON}${DAY}(?: ${AND}${ON}?${DAY})?`, 'g');
const ON_CLOSED = new RegExp(`(?<![א-ת])${AND}?${ON}${DAY} סגור`, 'g');

export function closedWeekdays(place: Place): Set<number> {
  const text = [place.description, place.kosherNote].filter(Boolean).join(' ');
  const names = [...text.matchAll(CLOSED_ON), ...text.matchAll(ON_CLOSED)].flatMap((m) => [m[1], m[2]]);
  return new Set(names.flatMap((n) => (n ? [DAYS.indexOf(n)] : [])));
}

export function closedOn(place: Place, dest: Destination, date: string): boolean {
  const weekday = weekdayOf(date);
  if (weekday !== null && closedWeekdays(place).has(weekday)) return true;
  if (!LIKELY_SHUT.has(place.category)) return false;
  return (
    weekday === 6 ||
    chagimOn(date).some((c) => c.restsLikeShabbat) ||
    calendar.some(
      (e) =>
        e.kind === 'closure' &&
        e.impact !== 'crowds' &&
        e.countrySlug === dest.countrySlug &&
        (!e.destinationSlugs?.length || e.destinationSlugs.includes(dest.slug)) &&
        e.dates?.some((d) => d.start <= date && date <= d.end),
    )
  );
}

/** The same for day `index` of a trip. A trip with no dates has no closed days. */
export function closedOnDay(trip: Pick<Trip, 'startDate'>, index: number, place: Place, dest: Destination | undefined): boolean {
  const date = dayDate(trip, index);
  return Boolean(date && dest && closedOn(place, dest, date));
}

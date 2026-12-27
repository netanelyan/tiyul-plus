import type { DayOption, Destination } from '@/lib/types';
import type { Trip, TripDay } from './types';

/**
 * Days that offer a choice, such as "Montserrat or Girona".
 *
 * The trip stores only the chosen stops, plus `optionDay`, which says where the
 * other options are. The map, numbering, navigation, printing, sharing and the
 * agent read `placeIds` and need no change. A day saved before this existed has
 * no `optionDay`, so it stays exactly as it was.
 */
export interface DayChoice {
  options: DayOption[];
  /** Index into `options`, or -1 when the day's stops match no single option. */
  chosen: number;
}

export function dayChoice(day: TripDay, dest: Destination | undefined): DayChoice | null {
  if (!day.optionDay || !dest || dest.slug !== day.citySlug) return null;
  const options = dest.itinerary.find((d) => d.day === day.optionDay)?.options;
  if (!options) return null;

  const any = new Set(options.flatMap((o) => o.placeIds));
  const here = day.placeIds.filter((id) => any.has(id));
  // The traveller rebuilt this day from other places, so it is no longer a choice.
  if (here.length === 0 && day.placeIds.length > 0) return null;

  // Two options may share a stop. The right one holds every stop that is here,
  // and has the fewest that are missing.
  let chosen = -1;
  let missing = Infinity;
  for (const [i, o] of options.entries()) {
    if (here.length === 0 || !here.every((id) => o.placeIds.includes(id))) continue;
    if (o.placeIds.length - here.length < missing) {
      chosen = i;
      missing = o.placeIds.length - here.length;
    }
  }
  return { options, chosen };
}

/**
 * The day's stops after picking `option`. Stops the traveller added stay, after
 * the option's own. A stop that already sits on another day is not repeated.
 */
export function placesForOption(
  trip: Trip,
  day: TripDay,
  options: DayOption[],
  option: DayOption,
): string[] {
  const any = new Set(options.flatMap((o) => o.placeIds));
  const elsewhere = new Set(trip.days.filter((d) => d.id !== day.id).flatMap((d) => d.placeIds));
  return [
    ...option.placeIds.filter((id) => !elsewhere.has(id)),
    ...day.placeIds.filter((id) => !any.has(id)),
  ];
}

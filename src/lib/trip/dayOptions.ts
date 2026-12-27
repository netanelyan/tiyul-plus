import { isKosher } from '@/lib/categories';
import type { DayOption, DayPlan, Destination } from '@/lib/types';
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
  plan: DayPlan;
  options: DayOption[];
  /** Index into `options`, or -1 when the day's stops match no single option. */
  chosen: number;
}

export function dayChoice(day: TripDay, dest: Destination | undefined): DayChoice | null {
  if (!day.optionDay || !dest || dest.slug !== day.citySlug) return null;
  const plan = dest.itinerary.find((d) => d.day === day.optionDay);
  const options = plan?.options;
  if (!plan || !options) return null;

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
  return { plan, options, chosen };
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

/** The note a day carries for one option: the option's own, then advice for all of them. */
export function optionNote(plan: DayPlan, option: DayOption): string {
  return [option.notes, plan.notes].filter(Boolean).join(' ');
}

/**
 * Swaps the catalog's note for another option with the chosen option's. Words the
 * traveller added around it stay, and a note they rewrote or deleted is left alone.
 */
export function withOptionNote(day: TripDay, dest: Destination | undefined): TripDay {
  const choice = dayChoice(day, dest);
  const chosen = choice?.options[choice.chosen];
  if (!choice || !chosen || !day.notes) return day;
  const next = optionNote(choice.plan, chosen);
  if (day.notes.includes(next)) return day;
  const old = choice.options
    .map((o) => optionNote(choice.plan, o))
    .find((n) => day.notes!.includes(n));
  return old ? { ...day, notes: day.notes.replace(old, () => next) } : day;
}

/** Does this sentence repeat something the visitor wrote? Words in `names` say nothing about it. */
export type VisitorSaid = (sentence: string, names: string) => boolean;

/**
 * Marks the days of a plan written in chat that are exactly one option of a choice day,
 * so they get the same picker as a day copied from the catalog. Kosher places beside the
 * option do not matter. A day is left alone when another option already sits on some other
 * day, since picking it would then come up short.
 *
 * The option's own note replaces the model's, or the old words would stay under the next
 * option picked. Sentences with something the visitor told us ("we meet Dana at 10") stay
 * in front of it: `said` recognises them. `kept` holds notes that were in the trip before:
 * those stay, and a day with one of them gets no picker.
 */
export function withDayChoices(
  days: TripDay[],
  destOf: (slug: string) => Destination | undefined,
  kept: ReadonlySet<string> = new Set(),
  said: VisitorSaid = () => false,
): TripDay[] {
  return days.map((day) => {
    const dest = destOf(day.citySlug);
    if (day.optionDay || !dest) return day;
    const kosher = new Set(dest.places.filter((p) => isKosher(p.category)).map((p) => p.id));
    const here = day.placeIds.filter((id) => !kosher.has(id));
    const elsewhere = new Set(days.filter((d) => d !== day).flatMap((d) => d.placeIds));
    for (const plan of dest.itinerary) {
      const option = plan.options?.find((o) => o.placeIds.length === here.length && o.placeIds.every((id) => here.includes(id)));
      if (!option || plan.options!.some((o) => o.placeIds.some((id) => elsewhere.has(id)))) continue;
      const note = optionNote(plan, option);
      if (day.notes && kept.has(day.notes) && !(note && day.notes.includes(note))) return day;
      const names = [dest.name, ...plan.options!.flatMap((o) => [o.label, ...o.placeIds.map((id) => dest.places.find((p) => p.id === id)?.name ?? '')])].join(' ');
      const theirs = (day.notes ?? '').split(/(?<=[.!?])\s+|\n+/).filter((s) => s.trim() && said(s, names));
      const notes = day.notes && note && day.notes.includes(note) ? day.notes : [...theirs, note].filter(Boolean).join(' ') || undefined;
      return { ...day, optionDay: plan.day, notes };
    }
    return day;
  });
}

/**
 * Would adding `id` put stops of two different options on one day? They are offered as a
 * choice because they do not fit together, whichever trip or day they end up in.
 */
export function mixesOptions(dest: Destination | undefined, placeIds: string[], id: string): boolean {
  return (dest?.itinerary ?? []).some((plan) => {
    if (!plan.options) return false;
    const any = new Set(plan.options.flatMap((o) => o.placeIds));
    const here = [...placeIds, id].filter((x) => any.has(x));
    return any.has(id) && !plan.options.some((o) => here.every((x) => o.placeIds.includes(x)));
  });
}

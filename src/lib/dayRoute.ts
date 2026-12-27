/**
 * Is a ready-made day one that a person can actually do?
 *
 * A day can hold only real places with correct coordinates and still be wrong:
 * the Acropolis walk in Athens ended on Mount Parnitha, 22 km north, because an
 * automatic pass had filed the mountain under the nearest day that had room.
 * Nothing crashed and every place id existed, so nothing reported it.
 *
 * Shared by `scripts/validate-catalog.mjs` and `dayRoute.test.ts`, so there is
 * one definition of an unreasonable day.
 *
 * All distances are straight lines. The road is longer, often by a third or
 * more in the mountains, so every limit here is lenient.
 */
import { haversineKm } from './trip/travel.ts';

/** Stops within this distance of each other belong to one group. */
export const GROUP_HOP_KM = 5;
/** A stop this far from a real group of three or more stops is a separate trip. */
export const DETACHED_KM = 15;
/** With only two stops in the group the day may be a drive, so the limit is wider. */
export const DETACHED_FROM_PAIR_KM = 40;
/** The whole day, in visiting order. About 180-200 km of road. */
export const MAX_DAY_KM = 140;
/** With only two stops there is nothing to see on the way, so the limit is lower. */
export const MAX_PAIR_KM = 90;
export const MAX_DAY_STOPS = 6;
/** An old town can hold more short stops, when the whole day is one short walk. */
export const COMPACT_DAY_KM = 5;
export const MAX_COMPACT_DAY_STOPS = 9;

export interface RouteStop {
  id: string;
  lat: number;
  lng: number;
}

export type RouteIssueKind = 'detached' | 'long' | 'crowded' | 'repeated';

export interface RouteIssue {
  kind: RouteIssueKind;
  /** The stops at fault, or every stop when the day as a whole is. */
  stopIds: string[];
  /** Only for `long`. */
  km?: number;
  detail: string;
}

/** The largest group of stops chained by short hops, as indexes into `stops`. */
export function mainGroup(stops: RouteStop[]): number[] {
  const left = new Set(stops.keys());
  let best: number[] = [];
  while (left.size) {
    const group = [left.values().next().value as number];
    left.delete(group[0]);
    for (let k = 0; k < group.length; k++)
      for (const j of [...left])
        if (haversineKm(stops[group[k]], stops[j]) <= GROUP_HOP_KM) {
          left.delete(j);
          group.push(j);
        }
    if (group.length > best.length) best = group;
  }
  return best;
}

export function dayKm(stops: RouteStop[]): number {
  let total = 0;
  for (let i = 1; i < stops.length; i++) total += haversineKm(stops[i - 1], stops[i]);
  return total;
}

export function dayRouteIssues(stops: RouteStop[]): RouteIssue[] {
  const issues: RouteIssue[] = [];
  const km = dayKm(stops);
  const all = stops.map((s) => s.id);

  const repeated = stops.filter((s, i) => stops.findIndex((t) => t.id === s.id) !== i);
  if (repeated.length)
    issues.push({
      kind: 'repeated',
      stopIds: repeated.map((s) => s.id),
      detail: 'the same place appears twice in one day',
    });

  if (stops.length > (km <= COMPACT_DAY_KM ? MAX_COMPACT_DAY_STOPS : MAX_DAY_STOPS))
    issues.push({ kind: 'crowded', stopIds: all, detail: `${stops.length} stops` });

  // Only a day that is mostly one group has a "rest of the day" to be far from.
  // A road trip has no such group, and is judged by its length alone.
  const group = mainGroup(stops);
  if (group.length >= 2 && group.length * 2 > stops.length) {
    const limit = group.length >= 3 ? DETACHED_KM : DETACHED_FROM_PAIR_KM;
    for (const [i, stop] of stops.entries()) {
      if (group.includes(i)) continue;
      const away = Math.min(...group.map((j) => haversineKm(stop, stops[j])));
      if (away > limit)
        issues.push({
          kind: 'detached',
          stopIds: [stop.id],
          detail: `${stop.id} is ${Math.round(away)} km from the rest of the day`,
        });
    }
  }

  if (km > (stops.length === 2 ? MAX_PAIR_KM : MAX_DAY_KM))
    issues.push({
      kind: 'long',
      stopIds: all,
      km,
      detail: `${Math.round(km)} km in a straight line with ${stops.length} stops`,
    });

  return issues;
}

/**
 * A day that breaks a rule on purpose. Listed in `scripts/route-exceptions.json`.
 * Keyed by title and not by day number, because days get inserted.
 *
 * Each part covers only what was reviewed. A stop added later, or a longer
 * drive, fails again. `crowded` and `repeated` can not be excused.
 */
export interface RouteException {
  destination: string;
  title: string;
  /** Stops that may be far from the rest of the day. */
  detached?: string[];
  /** The stops of a long day, and the straight-line distance it may reach. */
  long?: { maxKm: number; stops: string[] };
  reason: string;
}

function excuses(e: RouteException, issue: RouteIssue): boolean {
  if (issue.kind === 'detached') return issue.stopIds.every((id) => e.detached?.includes(id));
  if (issue.kind === 'long')
    return (
      !!e.long && issue.km! <= e.long.maxKm && issue.stopIds.every((id) => e.long!.stops.includes(id))
    );
  return false;
}

/** What is left of `issues` once the exceptions for that day are applied. */
export function unexcused(issues: RouteIssue[], exceptions: RouteException[]): RouteIssue[] {
  return issues.filter((i) => !exceptions.some((e) => excuses(e, i)));
}

/**
 * Parts of an exception that no longer match anything. They must be removed, or
 * the list would go on excusing a mistake that has not been made yet.
 */
export function staleParts(exception: RouteException, issues: RouteIssue[]): string[] {
  const stopsOf = (kind: RouteIssueKind) =>
    new Set(issues.filter((i) => i.kind === kind).flatMap((i) => i.stopIds));
  const far = stopsOf('detached');
  const long = stopsOf('long');
  return [
    ...(exception.detached ?? []).filter((s) => !far.has(s)).map((s) => `detached ${s}`),
    ...(exception.long?.stops ?? []).filter((s) => !long.has(s)).map((s) => `long ${s}`),
  ];
}

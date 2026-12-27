/**
 * The arithmetic of the visits card. Pure, and shared: the server sends daily
 * totals and the browser sums the periods.
 */

export const VISIT_KINDS = ['visitor', 'page_view', 'trip_started', 'trip_built', 'login_opened'] as const;
export type VisitKind = (typeof VISIT_KINDS)[number];

export interface VisitRow {
  day: string; // YYYY-MM-DD, UTC
  kind: string;
  count: number;
}

export const VISIT_SPANS = [1, 7, 28] as const;
export type VisitSpan = (typeof VISIT_SPANS)[number];

export interface SpanValue {
  current: number;
  /** null when the counter did not run for the whole previous period, so there is nothing fair to compare with */
  previous: number | null;
}

export function addDays(iso: string, days: number): string {
  return new Date(Date.parse(`${iso}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
}

/**
 * The last `span` days including today, next to the `span` days before them.
 * `since` is the first day that was counted. That day is partial, so a previous
 * period that contains it is not compared either.
 */
export function sumSpan(
  rows: VisitRow[],
  kind: string,
  today: string,
  span: VisitSpan,
  since: string | null,
): SpanValue {
  const start = addDays(today, 1 - span);
  const before = addDays(start, -span);
  let current = 0;
  let previous = 0;
  for (const r of rows) {
    if (r.kind !== kind) continue;
    if (r.day >= start) current += r.count;
    else if (r.day >= before) previous += r.count;
  }
  return { current, previous: since !== null && since < before ? previous : null };
}

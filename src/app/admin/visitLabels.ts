import { GEAR_CLICK_PREFIX, GEAR_COPY, gearClickName, type GearKind, type GearPlace } from '@/data/gear';
import { addDays, sumSpan, type VisitSpan } from '@/lib/visitMath';
import type { BreakdownRow, VisitsData } from './types';

/** Hebrew names for what the visit counter stores, and the sums both the home and the data screen show. */

export const SOURCE_LABEL: Record<string, string> = {
  direct: 'כניסה ישירה או לא ידוע',
  share: 'קישור לטיול משותף',
  other: 'אתר אחר',
  email: 'מייל',
  google: 'Google',
  bing: 'Bing',
  duckduckgo: 'DuckDuckGo',
  yahoo: 'Yahoo',
  chatgpt: 'ChatGPT',
  gemini: 'Gemini',
  perplexity: 'Perplexity',
  claude: 'Claude',
  facebook: 'פייסבוק',
  instagram: 'אינסטגרם',
  tiktok: 'טיקטוק',
  whatsapp: 'וואטסאפ',
  youtube: 'יוטיוב',
  x: 'X',
  telegram: 'טלגרם',
  reddit: 'Reddit',
  pinterest: 'Pinterest',
  linkedin: 'LinkedIn',
};

const PAGE_LABEL: Record<string, string> = {
  '/': 'דף הבית',
  '/chat': 'השיחה עם הסוכן',
  '/planner': 'המתכנן',
  '/start': 'שאלון התחלה',
  '/ask': 'שאלה לסוכן',
  '/account': 'האזור האישי',
  '/premium': 'מחירים',
  '/destinations': 'כל היעדים',
  '/countries': 'כל המדינות',
  '/collections': 'אוספים',
  '/gear': 'ציוד לטיול',
  '/videos': 'המקומות מהסרטונים',
  '/kosher': 'כשרות',
  '/t': 'טיול ששותף בקישור',
  '/trips': 'טיול שפורסם באתר',
  '/join': 'הזמנה לטיול משותף',
  '/u': 'פרופיל של מטייל',
  other: 'דף אחר',
};

const SECTION_LABEL: Record<string, string> = {
  countries: 'מדינה',
  collections: 'אוסף',
  itinerary: 'מסלול מוכן',
};

export function pageLabel(r: BreakdownRow): string {
  if (!r.title) return PAGE_LABEL[r.name] ?? r.name;
  const section = SECTION_LABEL[r.name.split('/')[1]];
  return section ? `${r.title} (${section})` : r.title;
}

const GEAR_PLACE_LABEL: Record<GearPlace, string> = { trip: 'במסך הטיול', gear: 'בעמוד הציוד' };

export const GEAR_CLICK_LABEL: Record<string, string> = Object.fromEntries(
  (Object.keys(GEAR_COPY) as GearKind[]).flatMap((kind) =>
    (Object.keys(GEAR_PLACE_LABEL) as GearPlace[]).map((place) => [
      gearClickName(kind, place),
      `${GEAR_COPY[kind].title} (${GEAR_PLACE_LABEL[place]})`,
    ]),
  ),
);

/** Clicks on products are stored among the pages, and shown apart from them */
export const isGearClick = (r: BreakdownRow) => r.name.startsWith(GEAR_CLICK_PREFIX);

export const SPAN_LABEL: Record<VisitSpan, string> = { 1: 'היום', 7: '7 ימים', 28: '28 יום' };

export const count = (d: VisitsData, kind: string, span: VisitSpan) => sumSpan(d.rows, kind, d.today, span, d.since);

/** The account list goes back further than the counter, so it can always be compared */
export const newAccounts = (d: VisitsData, span: VisitSpan) =>
  sumSpan(
    (d.accounts ?? []).map((a) => ({ ...a, kind: 'account' })),
    'account',
    d.today,
    span,
    '2000-01-01',
  );

/** One number for every day, zeros included, never before the counter started */
export function perDay(d: VisitsData, kind: string, days: number): { day: string; n: number }[] {
  const byDay = new Map<string, number>();
  for (const r of d.rows) if (r.kind === kind) byDay.set(r.day, (byDay.get(r.day) ?? 0) + r.count);
  return Array.from({ length: days }, (_, i) => addDays(d.today, i + 1 - days))
    .filter((day) => d.since === null || day >= d.since)
    .map((day) => ({ day, n: byDay.get(day) ?? 0 }));
}

/** From a visit to an account. Each step is counted by itself, so it is a share of the visitors. */
export function funnel(d: VisitsData, span: VisitSpan) {
  const visitors = count(d, 'visitor', span).current;
  return [
    { key: 'visit', label: 'ביקרו באתר', n: visitors },
    { key: 'start', label: 'התחילו לתכנן טיול', n: count(d, 'trip_started', span).current },
    { key: 'built', label: 'נבנה להם טיול', n: count(d, 'trip_built', span).current },
    { key: 'login', label: 'פתחו את חלון ההרשמה', n: count(d, 'login_opened', span).current },
    ...(d.accounts ? [{ key: 'account', label: 'פתחו חשבון', n: newAccounts(d, span).current }] : []),
  ].map((f, i) => ({ ...f, extra: i > 0 && visitors > 0 ? `${Math.round((f.n / visitors) * 100)}%` : undefined }));
}

export function top(
  d: VisitsData,
  span: VisitSpan,
  kind: BreakdownRow['kind'],
  label: (r: BreakdownRow) => string,
  { gear = false, most = 10 } = {},
) {
  const field = ({ 1: 'd1', 7: 'd7', 28: 'd28' } as const)[span];
  return d.breakdown
    .filter((r) => r.kind === kind && r[field] > 0 && isGearClick(r) === gear)
    .sort((a, b) => b[field] - a[field])
    .slice(0, most)
    .map((r) => ({ key: r.name, label: label(r), n: r[field] }));
}

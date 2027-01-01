'use client';

import { useEffect, useState } from 'react';
import { GEAR_CLICK_PREFIX, GEAR_COPY, gearClickName, type GearKind, type GearPlace } from '@/data/gear';
import { VISIT_SPANS, sumSpan, type SpanValue, type VisitRow, type VisitSpan } from '@/lib/visitMath';

/**
 * Who came to the site: our own count, which does not depend on the cookie
 * choice. How it is counted is explained in `lib/server/visits.ts`.
 *
 * Three states that must not look alike: the table is missing, nothing was
 * counted yet, and a real zero.
 */

interface BreakdownRow {
  kind: 'page' | 'source';
  name: string;
  /** Hebrew name of a catalogue page */
  title?: string | null;
  d1: number;
  d7: number;
  d28: number;
}

interface VisitsData {
  stored: boolean;
  today: string;
  since: string | null;
  rows: VisitRow[];
  breakdown: BreakdownRow[];
  accounts: { day: string; count: number }[] | null;
}

const SPAN_LABEL: Record<VisitSpan, string> = { 1: 'היום', 7: '7 ימים', 28: '28 יום' };

const SOURCE_LABEL: Record<string, string> = {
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

function pageLabel(r: BreakdownRow): string {
  if (!r.title) return PAGE_LABEL[r.name] ?? r.name;
  const section = SECTION_LABEL[r.name.split('/')[1]];
  return section ? `${r.title} (${section})` : r.title;
}

const GEAR_PLACE_LABEL: Record<GearPlace, string> = { trip: 'במסך הטיול', gear: 'בעמוד הציוד' };

const GEAR_CLICK_LABEL: Record<string, string> = Object.fromEntries(
  (Object.keys(GEAR_COPY) as GearKind[]).flatMap((kind) =>
    (Object.keys(GEAR_PLACE_LABEL) as GearPlace[]).map((place) => [
      gearClickName(kind, place),
      `${GEAR_COPY[kind].title} (${GEAR_PLACE_LABEL[place]})`,
    ]),
  ),
);

/** Clicks on products are stored among the pages, and shown apart from them */
const isGearClick = (r: BreakdownRow) => r.name.startsWith(GEAR_CLICK_PREFIX);

/** The change against the previous period, or why there is none. */
function Change({ value, span }: { value: SpanValue; span: VisitSpan }) {
  if (value.previous === null) return <span className="block text-[11px] text-night/65">אין עדיין השוואה</span>;
  const delta = value.current - value.previous;
  const tone = delta > 0 ? 'text-lagoon' : delta < 0 ? 'text-sunset-deep' : 'text-night/65';
  return (
    <span className="block text-[11px] text-night/65">
      <span className={`font-bold ${tone}`} dir="ltr">
        {delta > 0 ? `▲ ${delta}` : delta < 0 ? `▼ ${-delta}` : '='}
      </span>{' '}
      <span className="whitespace-nowrap">
        {span === 1 ? 'אתמול' : 'קודם'} {value.previous}
      </span>
    </span>
  );
}

function BarList({ title, note, rows }: { title: string; note: string; rows: { key: string; label: string; n: number }[] }) {
  const max = Math.max(1, ...rows.map((r) => r.n));
  return (
    <div>
      <h3 className="text-sm font-bold text-night">{title}</h3>
      <p className="text-[11px] text-night/65">{note}</p>
      {rows.length === 0 ? (
        <p className="mt-2 text-xs text-night/65">אין נתונים בתקופה הזאת.</p>
      ) : (
        <ul className="mt-2 space-y-1.5">
          {rows.map((r) => (
            <li key={r.key} className="text-xs font-semibold text-night">
              <div className="flex items-baseline justify-between gap-3">
                <span className="min-w-0 break-words">{r.label}</span>
                <span className="font-black">{r.n}</span>
              </div>
              <div className="mt-0.5 h-1.5 rounded-full bg-night/[0.06]">
                <div className="h-full rounded-full bg-lagoon/60" style={{ width: `${(r.n / max) * 100}%` }} />
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export default function VisitsCard({
  api,
}: {
  api: (p: string, i?: RequestInit) => Promise<{ ok: boolean; status: number; data: unknown }>;
}) {
  const [d, setD] = useState<VisitsData | 'error' | null>(null);
  const [span, setSpan] = useState<VisitSpan>(7);

  useEffect(() => {
    void (async () => {
      const { ok, data } = await api('/api/admin/visits');
      setD(ok ? (data as VisitsData) : 'error');
    })();
  }, [api]);

  if (!d) return null;

  const heading = <h2 className="text-lg font-bold text-night">👀 ביקורים באתר</h2>;
  if (d === 'error') {
    return (
      <section className="rounded-2xl bg-shell p-5 ring-1 ring-night/10">
        {heading}
        <p className="mt-2 text-xs font-semibold text-night/70">לא הצלחנו לקרוא את הנתונים. אפשר לרענן את הדף.</p>
      </section>
    );
  }

  const count = (kind: string, s: VisitSpan) => sumSpan(d.rows, kind, d.today, s, d.since);
  // The account list goes back further than the counter, so it can always be compared
  const accountRows = (d.accounts ?? []).map((a) => ({ ...a, kind: 'account' }));
  const accounts = (s: VisitSpan) => sumSpan(accountRows, 'account', d.today, s, '2000-01-01');

  const counting = d.stored && d.since !== null;
  const metrics = [
    ...(counting
      ? [
          { label: 'מבקרים', get: (s: VisitSpan) => count('visitor', s) },
          { label: 'דפים שנפתחו', get: (s: VisitSpan) => count('page_view', s) },
        ]
      : []),
    ...(d.accounts ? [{ label: 'חשבונות חדשים', get: accounts }] : []),
  ];

  const visitors = count('visitor', span).current;
  const funnel = [
    { key: 'visit', label: 'ביקרו באתר', n: visitors },
    { key: 'start', label: 'התחילו לתכנן טיול', n: count('trip_started', span).current },
    { key: 'built', label: 'נבנה להם טיול', n: count('trip_built', span).current },
    { key: 'login', label: 'פתחו את חלון ההרשמה', n: count('login_opened', span).current },
    ...(d.accounts ? [{ key: 'account', label: 'פתחו חשבון', n: accounts(span).current }] : []),
  ].map((f, i) => ({
    ...f,
    label: i > 0 && visitors > 0 ? `${f.label} (${Math.round((f.n / visitors) * 100)}%)` : f.label,
  }));

  const field = ({ 1: 'd1', 7: 'd7', 28: 'd28' } as const)[span];
  const top = (kind: BreakdownRow['kind'], label: (r: BreakdownRow) => string, gear = false) =>
    d.breakdown
      .filter((r) => r.kind === kind && r[field] > 0 && isGearClick(r) === gear)
      .sort((a, b) => b[field] - a[field])
      .slice(0, 10)
      .map((r) => ({ key: r.name, label: label(r), n: r[field] }));

  return (
    <section className="rounded-2xl bg-shell p-5 ring-1 ring-night/10">
      {heading}

      {!d.stored && (
        <p className="mt-3 rounded-xl bg-zest/15 px-3 py-2 text-xs font-semibold text-night/70">
          הביקורים עוד לא נספרים. צריך להריץ את{' '}
          <span dir="ltr" className="font-mono">
            sql/supabase-visits.sql
          </span>
          , ומאותו רגע הספירה מתחילה.
        </p>
      )}
      {d.stored && d.since === null && (
        <p className="mt-3 rounded-xl bg-night/[0.04] px-3 py-2 text-xs font-semibold text-night/70">
          הטבלה מוכנה, ועוד לא נספר בה אף ביקור.
        </p>
      )}

      {metrics.length > 0 && (
        <table className="mt-3 w-full table-fixed text-start">
          <thead>
            <tr className="text-[11px] font-bold text-night/65">
              <th className="w-[24%] pb-1 text-start">
                <span className="sr-only">מדד</span>
              </th>
              {VISIT_SPANS.map((s) => (
                <th key={s} scope="col" className="pb-1 text-start">
                  {SPAN_LABEL[s]}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {metrics.map((m) => (
              <tr key={m.label} className="border-t border-night/10 align-top">
                <th scope="row" className="py-2 pe-1 text-start text-xs font-semibold text-night/70">
                  {m.label}
                </th>
                {VISIT_SPANS.map((s) => {
                  const v = m.get(s);
                  return (
                    <td key={s} className="py-2 pe-1">
                      <span className="block text-lg font-black leading-tight text-night">{v.current}</span>
                      <Change value={v} span={s} />
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      )}

      {counting && (
        <>
          <div className="mt-4 flex gap-1.5">
            {VISIT_SPANS.map((s) => (
              <button
                key={s}
                type="button"
                aria-pressed={span === s}
                onClick={() => setSpan(s)}
                className={`rounded-full px-4 py-2 text-xs font-bold transition ${
                  span === s ? 'bg-night text-cream' : 'bg-night/[0.06] text-night/70 hover:bg-night/10'
                }`}
              >
                {SPAN_LABEL[s]}
              </button>
            ))}
          </div>
          <div className="mt-3 grid gap-5 md:grid-cols-3">
            <BarList title="מביקור עד חשבון" note="אחוזים מתוך המבקרים" rows={funnel} />
            <BarList title="מאיפה הגיעו" note="מבקרים" rows={top('source', (r) => SOURCE_LABEL[r.name] ?? r.name)} />
            <BarList title="דפים" note="פתיחות, 10 הראשונים" rows={top('page', pageLabel)} />
            <BarList
              title="לחיצות על ציוד"
              note="מבקרים שעברו לאליאקספרס, לפי מוצר"
              rows={top('page', (r) => GEAR_CLICK_LABEL[r.name] ?? r.name, true)}
            />
          </div>
          <p className="mt-4 text-[11px] font-medium leading-relaxed text-night/65">
            נספר מאז {new Date(d.since!).toLocaleDateString('he-IL', { timeZone: 'UTC' })}, גם למי שלא אישר עוגיות. כל
            מבקר נספר פעם אחת ביום, אז מי שנכנס בשלושה ימים נספר שלוש פעמים. זה מספר קרוב ולא מדויק: שני אנשים
            באותה רשת עם דפדפן זהה נספרים כאחד, ואדם אחד בטלפון ובמחשב נספר כשניים. בוטים מוכרים והדפדפן שבו פתחתם
            את אזור הניהול לא נספרים. יום מתחיל ב-02:00 בלילה, ובשעון קיץ ב-03:00.
          </p>
        </>
      )}
    </section>
  );
}

'use client';

import { useMemo, useState } from 'react';
import Fold from '@/components/Fold';
import { daysHe } from '@/lib/duration';
import { GROWTH_METRICS, computeGrowth, growthEverCounted, type GrowthRange } from '@/lib/growthMath';
import { VISIT_SPANS, type VisitSpan } from '@/lib/visitMath';
import { useAnswer } from './data';
import type { GrowthData, Overview, Stats, VisitsData } from './types';
import { BarList, Bars, Card, Change, Choice, Figures, Notice, Waiting, num } from './ui';
import {
  GEAR_CLICK_LABEL,
  SOURCE_LABEL,
  SPAN_LABEL,
  count,
  funnel,
  newAccounts,
  pageLabel,
  perDay,
  top,
} from './visitLabels';

/** Who came, what they planned, and whether it grows. */
export default function DataTab() {
  return (
    <div className="grid gap-4">
      <Visits />
      <Trips />
      <Growth />
      <Accounts />
    </div>
  );
}

/**
 * Our own count, which does not depend on the cookie choice (`lib/server/visits.ts`).
 * Three states that must not look alike: the table is missing, nothing was counted yet, and a real zero.
 */
function Visits() {
  const { data: d, failed, reload } = useAnswer<VisitsData>('visits');
  const [span, setSpan] = useState<VisitSpan>(7);
  if (!d) return <Waiting title="ביקורים באתר" failed={failed} retry={reload} />;

  const counting = d.stored && d.since !== null;
  const word = span === 1 ? 'אתמול' : 'בתקופה שלפני';
  const figures = [
    ...(counting
      ? [
          { label: 'מבקרים', v: count(d, 'visitor', span) },
          { label: 'דפים שנפתחו', v: count(d, 'page_view', span) },
        ]
      : []),
    ...(d.accounts ? [{ label: 'חשבונות חדשים', v: newAccounts(d, span) }] : []),
  ];

  return (
    <Card
      title="ביקורים באתר"
      side={
        <Choice
          label="תקופה"
          value={span}
          onChange={setSpan}
          options={VISIT_SPANS.map((s) => ({ value: s, label: SPAN_LABEL[s] }))}
        />
      }
    >
      <Figures
        items={figures.map((f) => ({
          label: f.label,
          value: num(f.v.current),
          under: <Change now={f.v.current} before={f.v.previous} word={word} />,
        }))}
      />
      {!d.stored && (
        <Notice>
          הביקורים עוד לא נספרים. צריך להריץ את <span dir="ltr">sql/supabase-visits.sql</span>, ומאותו רגע הספירה מתחילה.
        </Notice>
      )}
      {d.stored && d.since === null && <Notice>הטבלה מוכנה, ועוד לא נספר בה אף ביקור.</Notice>}

      {counting && (
        <>
          <div className="mt-5">
            <Bars title="מבקרים, 28 יום" data={perDay(d, 'visitor', 28)} tall />
          </div>
          <div className="mt-8 grid gap-8 md:grid-cols-2">
            <BarList title="מביקור עד חשבון" note="האחוזים מתוך המבקרים" rows={funnel(d, span)} />
            <BarList title="מאיפה הגיעו" note="מבקרים" rows={top(d, span, 'source', (r) => SOURCE_LABEL[r.name] ?? r.name)} />
            <BarList title="דפים" note="פתיחות, 10 הראשונים" rows={top(d, span, 'page', pageLabel)} />
            <BarList
              title="לחיצות על ציוד"
              note="מבקרים שעברו לאליאקספרס, לפי מוצר"
              rows={top(d, span, 'page', (r) => GEAR_CLICK_LABEL[r.name] ?? r.name, { gear: true })}
            />
          </div>
          <div className="mt-6 border-t border-night/15">
            <Fold title="איך סופרים">
              <p>
                נספר מאז {new Date(d.since!).toLocaleDateString('he-IL', { timeZone: 'UTC' })}, גם למי שלא אישר עוגיות. כל
                מבקר נספר פעם אחת ביום, אז מי שנכנס בשלושה ימים נספר שלוש פעמים. זה מספר קרוב ולא מדויק: שני אנשים באותה
                רשת עם דפדפן זהה נספרים כאחד, ואדם אחד בטלפון ובמחשב נספר כשניים.
              </p>
              <p className="mt-2">
                בוטים מוכרים והדפדפן שבו פתחתם את אזור הניהול לא נספרים. יום מתחיל ב-02:00 בלילה, ובשעון קיץ ב-03:00.
              </p>
            </Fold>
          </div>
        </>
      )}
    </Card>
  );
}

const EXPORT_LABEL: Record<string, string> = {
  print: 'הדפסה',
  pdf: 'PDF',
  whatsapp: 'וואטסאפ',
  share: 'קישור',
  maps: 'ניווט',
};

function Trips() {
  const { data: d, failed, reload } = useAnswer<Overview>('overview');
  if (!d) return <Waiting title="טיולים ויעדים" failed={failed} retry={reload} />;
  return (
    <Card title="טיולים ויעדים" note={`${d.windowDays} הימים האחרונים. ${d.scope}.`}>
      <Figures
        items={[
          { label: 'טיולים', value: num(d.trips.total) },
          { label: 'מטיילים', value: num(d.trips.travelers) },
          { label: 'טיולים עם עצירות', value: num(d.trips.withStops) },
          { label: 'אורך טיפוסי', value: daysHe(d.trips.medianDays) },
          { label: 'עצירות בטיול טיפוסי', value: num(d.trips.medianStops) },
          { label: 'שיתופים', value: num(d.sharing.shares) },
        ]}
      />
      <div className="mt-5 grid gap-8 md:grid-cols-2">
        <Bars title="טיולים שנוצרו" data={d.trips.perDay.map((x) => ({ day: x.day, n: x.trips }))} />
        <Bars title="קישורי שיתוף" data={d.sharing.perDay.map((x) => ({ day: x.day, n: x.shares }))} />
        <BarList
          title="מדינות"
          empty="אין עדיין נתונים."
          rows={d.places.countries.map((c) => ({ key: c.slug, label: c.label, n: c.trips }))}
        />
        <BarList
          title="ערים"
          empty="אין עדיין נתונים."
          rows={d.places.cities.map((c) => ({ key: c.slug, label: c.label, n: c.trips }))}
        />
        {/* Not tracked is null and not zero: "0 prints" would be a false number that looks real */}
        {d.sharing.exportsTracked && (
          <BarList
            title="ייצוא ושיתוף"
            empty="אף אחד עוד לא ייצא טיול."
            rows={d.sharing.exports.map((e) => ({ key: e.kind, label: EXPORT_LABEL[e.kind] ?? e.kind, n: e.count }))}
          />
        )}
      </div>
      {!d.sharing.exportsTracked && <Notice>מונה הייצוא עוד לא פעיל. צריך להריץ את supabase-admin-dash.sql.</Notice>}
      {d.trips.truncated && <Notice>הגענו לתקרת השורות, והמספרים חלקיים.</Notice>}
    </Card>
  );
}

/**
 * The route returns all the rows once and a range is a local sum (`computeGrowth`). A table that
 * was not read says so; a counter that never counted says that the SQL list is probably old.
 */
function Growth() {
  const { data: d, failed, reload } = useAnswer<GrowthData>('growth');
  const [range, setRange] = useState<GrowthRange>(7);
  const values = useMemo(() => (d?.stored ? computeGrowth(d.rows, d.today, range) : null), [d, range]);
  if (!d) return <Waiting title="צמיחה" failed={failed} retry={reload} />;
  const opens = values?.opens.current ?? 0;
  return (
    <Card
      title="צמיחה"
      side={
        <Choice<GrowthRange>
          label="תקופת הצמיחה"
          value={range}
          onChange={setRange}
          options={[
            { value: 7, label: '7 ימים' },
            { value: 30, label: '30 יום' },
            { value: 'all', label: 'הכול' },
          ]}
        />
      }
    >
      {!values ? (
        <Notice>
          לא נאסף. אין קריאה לטבלת האירועים (app_events). אם ה-SQL כבר רץ, לבדוק את SUPABASE_SERVICE_ROLE_KEY.
        </Notice>
      ) : (
        <>
          <Figures
            items={GROWTH_METRICS.map((m) => ({
              label: m.label,
              value: num(values[m.key].current),
              under: (
                <>
                  {range !== 'all' && (
                    <Change now={values[m.key].current} before={values[m.key].previous} word="בתקופה שלפני" />
                  )}
                  {m.key === 'adopts' && opens > 0 && (
                    <span className="block text-night/65">
                      {Math.round((values.adopts.current / opens) * 100)}% מהפתיחות
                    </span>
                  )}
                </>
              ),
            }))}
          />
          <p className="mt-2 text-sm text-night/65">ביקור חוזר הוא דפדפן שכבר ביקר ביום קודם, ונספר פעם אחת ביום.</p>
          {d.truncated && <Notice>הגענו לתקרת השורות, והמספרים חלקיים.</Notice>}
          {!growthEverCounted(d.rows) && (
            <Notice>
              אף אירוע עוד לא נספר. אם האתר בשימוש וזה נשאר אפס, כנראה צריך להריץ שוב את supabase-admin-dash.sql. הקובץ
              supabase-check.sql יגיד בוודאות.
            </Notice>
          )}
        </>
      )}
    </Card>
  );
}

function Accounts() {
  const { data: s, failed, reload } = useAnswer<Stats>('stats');
  if (!s) return <Waiting title="חשבונות" failed={failed} retry={reload} />;
  const a = s.accounts;
  return (
    <Card title="חשבונות">
      <Figures
        items={[
          { label: 'חשבונות', value: `${num(a.total)}${a.capped ? '+' : ''}` },
          { label: 'מנויים פעילים', value: num(a.premium), under: a.pro > 0 ? `מהם ${a.pro} בפרו` : undefined },
          { label: 'אדמינים', value: num(a.admins) },
        ]}
      />
      {/* Without this the number of accounts looks like a mistake: many sign in and never save a profile */}
      {typeof a.withProfile === 'number' && a.withProfile < a.total && (
        <p className="mt-2 text-sm text-night/65">
          {num(a.withProfile)} מהם שמרו פרופיל. השאר נכנסו ולא נגעו באזור האישי.
        </p>
      )}
    </Card>
  );
}

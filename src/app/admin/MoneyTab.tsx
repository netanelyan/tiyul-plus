'use client';

import { useState } from 'react';
import { useAdmin, useAnswer } from './data';
import { age } from './tasks';
import type { PurchaseInfo, PurchasesOverview, Spend, Stats } from './types';
import { Bars, Card, Figures, Meter, Notice, PRIMARY, SECONDARY, Tag, Waiting, hebrewDate, num, usd } from './ui';

/** What came in, what is stuck on the way, and what the AI costs. */
export default function MoneyTab() {
  return (
    <div className="grid gap-4">
      <Purchases />
      <SpendCard />
      <Usage />
    </div>
  );
}

const STATUS: Record<PurchaseInfo['status'], { label: string; tone: 'good' | 'loud' | 'quiet' }> = {
  paid: { label: 'שולם', tone: 'good' },
  pending: { label: 'ממתין', tone: 'loud' },
  failed: { label: 'נכשל', tone: 'quiet' },
  revoked: { label: 'נשלל', tone: 'quiet' },
};

export function PurchaseTag({ p }: { p: PurchaseInfo }) {
  return (
    <>
      <Tag tone={STATUS[p.status]?.tone ?? 'quiet'}>
        {STATUS[p.status]?.label ?? p.status}
        {p.source === 'admin_grant' && ' · הענקה'}
        {p.source === 'premium_included' && ' · כלול במנוי'}
      </Tag>
      {p.mode === 'sandbox' && <Tag tone="dark">ניסיון</Tag>}
    </>
  );
}

/**
 * The answer to "how will I know we took money and did not deliver". `ungranted` is a paid pass whose
 * days are missing; `stuckPending` is a payment still open after 15 minutes. The server retries both
 * by itself and alerts once (`server/stuckPayments.ts`); here they stay visible.
 */
function Purchases() {
  const { api, openPerson } = useAdmin();
  const { data: d, failed, reload } = useAnswer<PurchasesOverview>('purchases');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);

  /** Pressing it twice is safe: the server adds the days of one pass once. */
  async function finishPass(purchaseId: string) {
    setBusyId(purchaseId);
    setMsg(null);
    const { ok, data } = await api('/api/admin/purchases', {
      method: 'POST',
      body: JSON.stringify({ action: 'finish_pass', purchaseId }),
    });
    const r = data as { result?: string; until?: string | null } | null;
    setMsg(
      ok && r?.result === 'granted'
        ? `הימים נוספו. הכרטיס פעיל עד ${hebrewDate(r.until)}, וקבלה נשלחה במייל.`
        : ok && r?.result === 'already'
          ? 'הימים כבר נוספו קודם, או שהכרטיס בוטל. לא שונה דבר.'
          : ok && r?.result === 'nothing-to-add'
            ? 'לחשבון יש מנוי שהכרטיס לא מוסיף לו כלום. צריך להחזיר את הכסף ב-PayPal.'
            : 'לא הצלחנו להוסיף את הימים. לבדוק את מסד הנתונים ושהקובץ supabase-plan-change.sql הורץ, ולנסות שוב.',
    );
    setBusyId(null);
    await reload();
  }

  if (!d) return <Waiting title="הכנסות ורכישות" failed={failed} retry={reload} />;
  const { stats } = d;
  const problems = stats.stuckPending.length + stats.ungranted.length;
  const emailOf = (id: string) => d.recent.find((r) => r.id === id)?.email ?? null;

  const problem = (p: { id: string; tripId: string; ageMinutes: number }, action: React.ReactNode) => (
    <li key={p.id} className="flex flex-wrap items-center justify-between gap-3 border-t border-sunset/30 py-3">
      <span className="min-w-0 text-sm text-night/75">
        <b className="block break-all text-night">{emailOf(p.id) ?? `טיול ${p.tripId}`}</b>
        כבר {age(p.ageMinutes)}
        <span className="block break-all text-xs">
          מזהה רכישה <span dir="ltr">{p.id}</span>
        </span>
      </span>
      {action}
    </li>
  );

  return (
    <>
      {(problems > 0 || msg) && (
        <Card title="דורש טיפול" loud={problems > 0}>
          {stats.ungranted.length > 0 && (
            <div className="mb-5">
              <h3 className="font-bold text-sunset-deep">שולם, והימים לא נוספו לחשבון</h3>
              <ul className="mt-2">
                {stats.ungranted.map((p) =>
                  problem(
                    p,
                    <button
                      type="button"
                      onClick={() => void finishPass(p.id)}
                      disabled={busyId !== null}
                      className={PRIMARY}
                    >
                      {busyId === p.id ? 'מוסיפים…' : 'הוספת הימים'}
                    </button>,
                  ),
                )}
              </ul>
              <p className="text-sm text-night/70">
                האתר מנסה שוב לבד כל 2 דקות. לחיצה נוספת לא תוסיף את הימים פעמיים.
              </p>
            </div>
          )}
          {msg && (
            <p role="status" className="mb-5 font-semibold text-night">
              {msg}
            </p>
          )}
          {stats.stuckPending.length > 0 && (
            <div className="mb-5">
              <h3 className="font-bold text-sunset-deep">תשלומים שנשארו פתוחים יותר מ-15 דקות</h3>
              <ul className="mt-2">
                {stats.stuckPending.map((p) => {
                  const email = emailOf(p.id);
                  return problem(
                    p,
                    email && (
                      <button type="button" onClick={() => openPerson(email)} className={SECONDARY}>
                        למטייל
                      </button>
                    ),
                  );
                })}
              </ul>
              <p className="text-sm text-night/70">
                לפעמים הקונה פשוט עזב באמצע. כדאי לחפש את התשלום ב-PayPal, ואם הכסף התקבל, להעניק את הגישה במסך
                המטיילים.
              </p>
            </div>
          )}
        </Card>
      )}

      <Card title="הכנסות ורכישות" note="כרטיסי טיול ובדיקות לפני נסיעה. ההכנסה כוללת רק תשלומים אמיתיים ב-PayPal.">
        <Figures
          items={[
            { label: 'הכנסה', value: `₪${num(stats.revenueILS)}` },
            { label: 'שולמו', value: num(stats.paidCount) },
            { label: 'ממתינות', value: num(stats.pendingCount) },
            { label: 'נכשלו', value: num(stats.failedCount) },
            { label: 'הענקות ידניות', value: num(stats.adminGrantCount) },
            { label: 'כלולות במנוי', value: num(stats.premiumIncludedCount) },
          ]}
        />

        <h3 className="mt-5 font-bold text-night">רכישות אחרונות</h3>
        {d.recent.length === 0 ? (
          <p className="mt-2 text-sm text-night/65">עוד לא היו רכישות.</p>
        ) : (
          <ul className="mt-2">
            {d.recent.map((r) => (
              <li key={r.id} className="border-t border-night/10 py-2">
                <div className="flex items-center justify-between gap-3">
                  {r.email ? (
                    <button
                      type="button"
                      onClick={() => openPerson(r.email!)}
                      className="min-h-11 min-w-0 break-all text-start text-sm font-bold text-night underline decoration-night/30 underline-offset-4 hover:decoration-night"
                    >
                      {r.email}
                    </button>
                  ) : (
                    <span className="text-sm font-bold text-night">חשבון שנמחק</span>
                  )}
                  <span className="whitespace-nowrap font-bold text-night">
                    {r.currency === 'ILS' ? `₪${num(r.amount)}` : `${num(r.amount)} ${r.currency}`}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-2 text-sm text-night/70">
                  <PurchaseTag p={r} />
                  {r.product === 'trip-pass' ? 'כרטיס טיול' : 'בדיקה לפני נסיעה'} · {hebrewDate(r.createdAt)}
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </>
  );
}

function SpendCard() {
  const { openPerson } = useAdmin();
  const { data: d, failed, reload } = useAnswer<Spend>('spend');
  if (!d) return <Waiting title="הוצאות AI" failed={failed} retry={reload} />;
  const b = d.budget;
  const near = b.ratio >= b.alertAt;
  return (
    <Card
      title="הוצאות AI"
      loud={b.exceeded || b.stale}
      side={
        <a href="#settings" className={SECONDARY}>
          שינוי התקרה
        </a>
      }
    >
      <p className="display text-5xl leading-none text-night" dir="ltr">
        <span className="block text-right">{usd(b.spent)}</span>
      </p>
      <p className="mt-2 text-sm text-night/70">
        היום, מתוך תקרה של <span dir="ltr">{usd(b.limit)}</span>
      </p>
      {b.stale && (
        <Notice loud>
          אין כרגע סכום הוצאה משותף, כי מסד הנתונים לא נגיש. הסוכן נעול עד שהחיבור יחזור, כדי לא להוציא כסף בלי לדעת
          כמה.
        </Notice>
      )}
      {b.exceeded && (
        <Notice loud>הסוכן לא מקבל בקשות חדשות. הוא יחזור מעצמו בחצות לפי UTC, או מיד אם תעלו את התקרה.</Notice>
      )}
      {!b.exceeded && near && <Notice loud>מתקרבים לתקרה. מ-{Math.round(b.alertAt * 100)}% נשלחת התראה.</Notice>}

      <div className="mt-5 grid gap-5 md:grid-cols-2">
        <Meter
          label="מבקרים לא מחוברים"
          used={b.anonSpent}
          limit={b.anonLimit}
          note="ארנק נפרד, שלא יכול לכבות את הסוכן למחוברים."
        />
        <Meter
          label="מחוברים"
          used={b.userSpent}
          limit={b.userLimit}
          note={`כל מה שהלא מחוברים לא הוציאו, ולפחות ${Math.round((1 - b.anonShare) * 100)}% מהיום.`}
        />
      </div>
      <p className="mt-3 text-sm text-night/65">
        התקרה לאדם אחד היא <span dir="ltr">{usd(b.callerLimit)}</span> ביום, ופחות למי שלא מחובר.
      </p>

      <div className="mt-6">
        <Bars title="הוצאה ביום, 14 יום" data={d.days.map((x) => ({ day: x.day, n: x.usd }))} format={usd} tall />
      </div>

      <div className="mt-5">
        <Figures
          wide
          items={[
            { label: 'עלות טיול טיפוסי', value: usd(d.perTrip.median) },
            { label: 'הטיול היקר ביותר', value: usd(d.perTrip.max) },
            { label: 'טיולים היום', value: num(d.today.trips) },
            { label: 'קריאות היום', value: num(d.today.requests) },
          ]}
        />
      </div>

      <div className="mt-5 grid gap-8 md:grid-cols-2">
        <Costs
          title="המשתמשים היקרים"
          rows={d.topUsers.slice(0, 5).map((u, i) => ({
            key: String(i),
            name: u.kind === 'user' ? 'מחובר' : 'לא מחובר',
            usd: u.usd,
            requests: u.requests,
          }))}
        />
        <Costs
          title="לפי מודל"
          rows={d.models.map((m) => ({ key: m.model, name: m.model, usd: m.usd, requests: m.requests }))}
        />
      </div>

      <h3 className="mt-8 font-bold text-night">מנויים החודש</h3>
      {d.premium.stored ? (
        <>
          <p className="mt-1 text-sm leading-relaxed text-night/75">
            <b className="text-night" dir="ltr">
              {usd(d.premium.totalUsd)}
            </b>{' '}
            על {num(d.premium.subscribers)} מנויים פעילים. התקרה למנוי היא{' '}
            <span dir="ltr">{usd(d.premium.caps.premium)}</span> בפרימיום ו-
            <span dir="ltr">{usd(d.premium.caps.pro)}</span> בפרו.
            {d.premium.truncated && ' הגענו לתקרת השורות, והסכום חלקי.'}
          </p>
          <ul className="mt-2">
            {d.premium.top.map((t) => (
              <li key={t.userId} className="flex items-center justify-between gap-3 border-t border-night/10 text-sm">
                {t.email ? (
                  <button
                    type="button"
                    onClick={() => openPerson(t.email!)}
                    className="min-h-11 min-w-0 break-all text-start underline decoration-night/30 underline-offset-4 hover:decoration-night"
                  >
                    {t.email}
                  </button>
                ) : (
                  <span className="py-3" dir="ltr">
                    {t.userId.slice(0, 8)}
                  </span>
                )}
                <span className="whitespace-nowrap text-night/70">
                  <b className="text-night" dir="ltr">
                    {usd(t.usd)}
                  </b>{' '}
                  · {num(t.requests)} קריאות
                </span>
              </li>
            ))}
          </ul>
        </>
      ) : (
        <Notice>לא נאסף. צריך להריץ את supabase-premium-budget.sql.</Notice>
      )}
      {d.stored === null && (
        <Notice>
          אין עדיין היסטוריה שמורה. אם המספרים נשארים ריקים אחרי שימוש, צריך להריץ את supabase-ai-spend.sql. התקרה עובדת
          גם בלעדיו.
        </Notice>
      )}
    </Card>
  );
}

function Costs({
  title,
  rows,
}: {
  title: string;
  rows: { key: string; name: string; usd: number; requests: number }[];
}) {
  return (
    <div className="min-w-0">
      <h3 className="font-bold text-night">{title}</h3>
      {rows.length === 0 ? (
        <p className="mt-2 text-sm text-night/65">אין עדיין נתונים.</p>
      ) : (
        <ul className="mt-2">
          {rows.map((r) => (
            <li
              key={r.key}
              className="flex items-baseline justify-between gap-3 border-t border-night/10 py-2.5 text-sm"
            >
              <span className="min-w-0 break-words">{r.name}</span>
              <span className="whitespace-nowrap text-night/70">
                <b className="text-night" dir="ltr">
                  {usd(r.usd)}
                </b>{' '}
                · {num(r.requests)} קריאות
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function Usage() {
  const { data: s, failed, reload } = useAnswer<Stats>('stats');
  if (!s) return <Waiting title="שימוש בסוכן ומכסות" failed={failed} retry={reload} />;
  return (
    <Card title="שימוש בסוכן ומכסות">
      {s.tracked === false && (
        /* A zero caused by a read failure looks identical to a real zero, so we say what happened */
        <p className="mb-4 rounded-xl bg-sunset/15 px-3 py-2.5 text-sm font-semibold text-sunset-deep">
          לא הצלחנו לקרוא את טבלת השימוש, ולכן המספרים כאן לא ידועים. בדרך כלל צריך להריץ את supabase-premium.sql.
        </p>
      )}
      <Figures
        wide
        items={[
          {
            label: 'השתמשו היום',
            value: num(s.today.identities),
            under: `${s.today.loggedIn} מחוברים, ${s.today.anonymous} לא מחוברים`,
          },
          { label: 'יחידות AI היום', value: num(s.today.units) },
          { label: 'קרובים למכסה', value: num(s.today.nearCap) },
          { label: 'נחסמו במכסה', value: num(s.today.atCap) },
        ]}
      />
      <div className="mt-5">
        <Bars title="יחידות AI, 7 ימים" data={s.week.map((d) => ({ day: d.day, n: d.units }))} />
      </div>
    </Card>
  );
}

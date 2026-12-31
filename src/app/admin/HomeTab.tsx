'use client';

import { ChevronIcon } from '@/components/trip/icons';
import { useAnswer, type Tab } from './data';
import type { AgentLeadsData, FlagsData, PurchasesOverview, Spend, Stats, VisitsData } from './types';
import { tasksOf } from './tasks';
import { BarList, Bars, Card, Change, SECONDARY, Waiting, num, usd } from './ui';
import { SOURCE_LABEL, count, funnel, newAccounts, perDay, top } from './visitLabels';

/** Today, what waits for a person, and the week. Everything else is one tap behind it. */

function Row({ tab, children }: { tab: Tab; children: React.ReactNode }) {
  return (
    <a
      href={`#${tab}`}
      className="flex min-h-14 items-center justify-between gap-3 py-3 transition hover:text-sunset-deep"
    >
      <span className="min-w-0">{children}</span>
      <ChevronIcon className="h-5 w-5 rotate-90 text-night/65" />
    </a>
  );
}

export default function HomeTab() {
  const visits = useAnswer<VisitsData>('visits');
  const purchases = useAnswer<PurchasesOverview>('purchases');
  const leads = useAnswer<AgentLeadsData>('agent-leads');
  const spend = useAnswer<Spend>('spend');
  const flags = useAnswer<FlagsData>('flags');
  const stats = useAnswer<Stats>('stats');

  const checks = [
    { name: 'רכישות', a: purchases },
    { name: 'פניות', a: leads },
    { name: 'הוצאה', a: spend },
    { name: 'מצב הסוכן', a: flags },
    { name: 'מכסות', a: stats },
  ];
  const failed = checks.filter((c) => c.a.failed);
  const loading = checks.some((c) => !c.a.data && !c.a.failed);
  const tasks = tasksOf({
    purchases: purchases.data,
    leads: leads.data,
    spend: spend.data,
    flags: flags.data,
    stats: stats.data,
  });

  const v = visits.data;
  const counting = v !== null && v.stored && v.since !== null;
  const today = v && counting ? count(v, 'visitor', 1) : null;

  return (
    /* On a phone the two columns are one, in this order: waiting, today, the week, where people stop */
    <div className="flex flex-col gap-4 lg:grid lg:grid-cols-[1.4fr_1fr] lg:items-start">
      <div className="contents min-w-0 gap-4 lg:grid">
        <div className="order-2 lg:order-none">
          {!v ? (
            <Waiting title="מבקרים היום" failed={visits.failed} retry={visits.reload} />
          ) : (
            <Card title="מבקרים היום">
              {today ? (
                <>
                  <p className="display text-6xl leading-none text-night">{num(today.current)}</p>
                  <p className="mt-2 text-sm">
                    {today.previous === null ? (
                      <span className="text-night/65">אין עדיין השוואה לאתמול</span>
                    ) : (
                      <span className="text-night/70">אתמול, ביום שלם: {num(today.previous)}</span>
                    )}
                  </p>
                  <div className="mt-5">
                    <Bars title="14 הימים האחרונים" data={perDay(v, 'visitor', 14)} tall />
                  </div>
                </>
              ) : (
                <p className="text-sm text-night/75">
                  {v.stored ? 'עוד לא נספר אף ביקור.' : 'הביקורים עוד לא נספרים. ההסבר במסך הנתונים.'}
                </p>
              )}
            </Card>
          )}
        </div>

        {v && counting && (
          <div className="order-4 lg:order-none">
            <Card title="איפה עוצרים" note="7 הימים האחרונים. האחוזים הם מתוך המבקרים.">
              <BarList rows={funnel(v, 7)} />
            </Card>
          </div>
        )}
      </div>

      <div className="contents min-w-0 gap-4 lg:grid">
        <div className="order-1 lg:order-none">
          <Card title="מחכה לכם" loud={tasks.length > 0}>
            {tasks.length > 0 && (
              <ul className="-mt-2 divide-y divide-night/15">
                {tasks.map((t) => (
                  <li key={t.key}>
                    <Row tab={t.tab}>
                      <span className="block font-bold">{t.title}</span>
                      <span className="block text-sm text-night/70">{t.why}</span>
                    </Row>
                  </li>
                ))}
              </ul>
            )}
            {tasks.length === 0 && !loading && failed.length === 0 && (
              <p className="text-night/75">אין כרגע משהו שמחכה לכם.</p>
            )}
            {loading && (
              <p role="status" className="text-sm text-night/65">
                בודקים…
              </p>
            )}
            {failed.length > 0 && (
              <div className="mt-2 flex flex-wrap items-center gap-3">
                <p className="text-sm text-night/75">לא הצלחנו לבדוק: {failed.map((c) => c.name).join(', ')}.</p>
                <button type="button" onClick={() => failed.forEach((c) => void c.a.reload())} className={SECONDARY}>
                  לנסות שוב
                </button>
              </div>
            )}
          </Card>
        </div>

        <div className="order-3 lg:order-none">
          <Card title="במספרים">
            <ul className="-mt-2 divide-y divide-night/10">
              {v && counting && (
                <li>
                  <Row tab="data">
                    <b className="text-xl">{num(count(v, 'visitor', 7).current)}</b> מבקרים ב-7 ימים
                    <span className="block text-sm">
                      <Change
                        now={count(v, 'visitor', 7).current}
                        before={count(v, 'visitor', 7).previous}
                        word="בשבוע שלפני"
                      />
                    </span>
                  </Row>
                </li>
              )}
              {v?.accounts && (
                <li>
                  <Row tab="data">
                    <b className="text-xl">{num(newAccounts(v, 7).current)}</b> חשבונות חדשים ב-7 ימים
                    <span className="block text-sm">
                      <Change now={newAccounts(v, 7).current} before={newAccounts(v, 7).previous} word="בשבוע שלפני" />
                    </span>
                  </Row>
                </li>
              )}
              {purchases.data && (
                <li>
                  <Row tab="money">
                    <b className="text-xl">₪{num(purchases.data.stats.revenueILS)}</b> הכנסה מכרטיסים ובדיקות
                  </Row>
                </li>
              )}
              {spend.data && (
                <li>
                  <Row tab="money">
                    <b className="text-xl" dir="ltr">
                      {usd(spend.data.budget.spent)}
                    </b>{' '}
                    הוצאת AI היום, מתוך <span dir="ltr">{usd(spend.data.budget.limit)}</span>
                  </Row>
                </li>
              )}
            </ul>
          </Card>
        </div>

        {v && counting && (
          <div className="order-5 lg:order-none">
            <Card title="מאיפה הגיעו" note="מבקרים ב-7 הימים האחרונים">
              <BarList rows={top(v, 7, 'source', (r) => SOURCE_LABEL[r.name] ?? r.name, { most: 5 })} />
            </Card>
          </div>
        )}
      </div>
    </div>
  );
}

'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Fold from '@/components/Fold';
import { daysHe } from '@/lib/duration';
import type { PaidPlan, Plan, Role } from '@/lib/plans';
import { PurchaseTag } from './MoneyTab';
import { useAdmin, useAnswer } from './data';
import type { AgentLeadsData, PurchaseInfo, TripHit, TripViewData, UserInfo } from './types';
import {
  Card,
  ConfirmButton,
  FIELD,
  Figures,
  Labeled,
  Notice,
  PLAN_LABEL_HE,
  PRIMARY,
  SECONDARY,
  Tag,
  Waiting,
  hebrewDate,
  num,
  usd,
} from './ui';

/**
 * One search for a person or a trip. **Deliberately not a browsing screen**: nothing is listed until
 * something is searched for. Looking a person up and opening a trip are written to the audit log.
 */
export default function PeopleTab() {
  const { person } = useAdmin();
  return (
    <div className="grid gap-4">
      <Search key={person} start={person} />
      <Leads />
    </div>
  );
}

interface Found {
  asked: string;
  user: UserInfo | null;
  hits: TripHit[];
  total: number;
  note: string | null;
}

function Search({ start }: { start: string }) {
  const { api } = useAdmin();
  const [q, setQ] = useState(start);
  const [busy, setBusy] = useState(false);
  const [found, setFound] = useState<Found | null>(null);

  const search = useCallback(
    async (text: string) => {
      const asked = text.trim();
      if (!asked) return;
      setBusy(true);
      const trips = async (mode: 'email' | 'place' | 'name') => {
        const r = await api(`/api/admin/trips?mode=${mode}&q=${encodeURIComponent(asked)}`);
        return r.ok ? (r.data as { results?: TripHit[]; total?: number }) : null;
      };
      if (asked.includes('@')) {
        const [u, t] = await Promise.all([
          api('/api/admin/user', { method: 'POST', body: JSON.stringify({ email: asked }) }),
          trips('email'),
        ]);
        const user = u.ok ? (u.data as UserInfo) : null;
        setFound({
          asked,
          user: user?.found ? user : null,
          hits: t?.results ?? [],
          total: t?.total ?? 0,
          note: !user
            ? 'החיפוש נכשל. אפשר לנסות שוב.'
            : !user.found
              ? 'אין חשבון עם המייל הזה. צריך כתובת מלאה ומדויקת.'
              : !t
                ? 'הטיולים לא נטענו. אפשר לחפש שוב.'
                : null,
        });
      } else {
        // A word can be a city and also part of a trip's name, so both are asked
        const [place, name] = await Promise.all([trips('place'), trips('name')]);
        const hits = new Map<string, TripHit>();
        for (const h of [...(place?.results ?? []), ...(name?.results ?? [])]) hits.set(`${h.userId}:${h.id}`, h);
        const list = [...hits.values()].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
        setFound({
          asked,
          user: null,
          hits: list,
          total: Math.max(list.length, place?.total ?? 0, name?.total ?? 0),
          note:
            !place || !name
              ? 'חלק מהחיפוש נכשל. אפשר לנסות שוב.'
              : list.length === 0
                ? 'לא נמצאו טיולים לפי יעד או לפי שם.'
                : null,
        });
      }
      setBusy(false);
    },
    [api],
  );

  // Arrived from a purchase or a subscriber: look that person up once
  const started = useRef(false);
  useEffect(() => {
    if (!start || started.current) return;
    started.current = true;
    void (async () => {
      await search(start);
    })();
  }, [start, search]);

  return (
    <>
      <Card title="חיפוש" note="מייל מלא של מטייל, שם של יעד, או חלק משם הטיול.">
        <form
          role="search"
          onSubmit={(e) => {
            e.preventDefault();
            void search(q);
          }}
          className="flex gap-2"
        >
          <input
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            dir="auto"
            maxLength={80}
            autoCapitalize="none"
            autoCorrect="off"
            aria-label="חיפוש מטייל או טיול"
            placeholder="מייל, יעד או שם טיול"
            className={FIELD}
          />
          <button type="submit" disabled={busy || !q.trim()} className={PRIMARY}>
            {busy ? 'מחפשים…' : 'חיפוש'}
          </button>
        </form>
        {found?.note && (
          <p role="status" className="mt-3 text-sm font-semibold text-night/75">
            {found.note}
          </p>
        )}
      </Card>

      {found?.user && <Person key={found.user.email} info={found.user} again={() => search(found.asked)} />}

      {found && found.hits.length > 0 && (
        <Card
          key={found.asked}
          title={found.user ? 'הטיולים בחשבון' : `טיולים לפי ״${found.asked}״`}
          note={found.total > found.hits.length ? `מוצגים ${found.hits.length} מתוך ${num(found.total)}.` : undefined}
        >
          <ul>
            {found.hits.map((h) => (
              <Trip key={`${h.userId}:${h.id}`} hit={h} withEmail={!found.user} />
            ))}
          </ul>
        </Card>
      )}
    </>
  );
}

const SOURCE: Record<string, string> = {
  paypal: 'מנוי ב-PayPal',
  stripe: 'מנוי בתשלום',
  grant: 'הענקה',
  promo: 'קוד הטבה',
  trip_pass: 'כרטיס טיול',
};

function Person({ info, again }: { info: UserInfo; again: () => Promise<void> }) {
  const { api, role: myRole } = useAdmin();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [days, setDays] = useState('30');
  const [plan, setPlanChoice] = useState<PaidPlan>('premium');
  const [note, setNote] = useState('');

  const setPlan = async (action: 'grant' | 'revoke') => {
    setBusy(true);
    setMsg(null);
    const n = days.trim() === '' ? 30 : Number(days);
    const { ok, data } = await api('/api/admin/plan', {
      method: 'POST',
      body: JSON.stringify({ email: info.email, action, days: n, note, plan }),
    });
    setBusy(false);
    if (!ok) return setMsg('הפעולה נכשלה.');
    // The plan named here is the one the server wrote, not the one chosen on screen
    const d = data as { until: string | null; plan?: Plan; waits?: boolean; blocked?: string };
    const granted = PLAN_LABEL_HE[d.plan ?? 'premium'];
    setMsg(
      d.blocked
        ? 'לחשבון יש מנוי פעיל ב-PayPal, והחיוב היה ממשיך גם אחרי שלילה. קודם צריך לבטל את המנוי ב-PayPal.'
        : action === 'revoke'
          ? 'המנוי נשלל.'
          : d.waits
            ? 'לחשבון כבר יש תוכנית פעילה. ההענקה נשמרה, ותתחיל כשהיא תיגמר.'
            : d.until
              ? `${granted} עד ${hebrewDate(d.until)}.`
              : `${granted} ללא תאריך סיום.`,
    );
    void again();
  };

  const setRole = async (next: Role) => {
    setBusy(true);
    setMsg(null);
    const { ok, data } = await api('/api/admin/role', {
      method: 'POST',
      body: JSON.stringify({ email: info.email, role: next }),
    });
    setBusy(false);
    const err = (data as { error?: string } | null)?.error;
    if (!ok)
      return setMsg(
        err === 'cannot_change_own_role'
          ? 'אי אפשר לשנות את התפקיד של עצמכם. זו הגנה.'
          : err === 'cannot_demote_owner'
            ? 'אי אפשר להוריד בעלים מכאן.'
            : 'שינוי התפקיד נכשל.',
      );
    setMsg(next === 'admin' ? 'התפקיד עודכן לאדמין.' : 'התפקיד הוחזר למשתמש רגיל.');
    void again();
  };

  const forever = days === '0';
  return (
    <Card
      title={info.displayName || info.email || ''}
      side={
        <span className="flex gap-1.5">
          <Tag tone={info.plan === 'free' ? 'quiet' : 'dark'}>{PLAN_LABEL_HE[info.plan ?? 'free']}</Tag>
          {info.role !== 'user' && <Tag tone="loud">{info.role === 'owner' ? 'בעלים' : 'אדמין'}</Tag>}
        </span>
      }
      note={info.displayName ? info.email : undefined}
    >
      <Figures
        items={[
          { label: 'טיולים', value: `${num(info.trips ?? 0)}${info.tripsCapped ? '+' : ''}` },
          { label: 'יחידות AI היום', value: num(info.unitsToday ?? 0) },
          ...(typeof info.premiumUsdMonth === 'number'
            ? [
                {
                  label: 'עלות AI החודש',
                  value: usd(info.premiumUsdMonth),
                  under: typeof info.premiumCapUsd === 'number' ? `מתוך ${usd(info.premiumCapUsd)}` : undefined,
                },
              ]
            : []),
        ]}
      />
      {info.plan !== 'free' && (
        <p className="mt-2 text-sm text-night/75">
          {PLAN_LABEL_HE[info.plan ?? 'free']} {info.planUntil ? `עד ${hebrewDate(info.planUntil)}` : 'ללא תאריך סיום'}
          {info.planSource && ` · ${SOURCE[info.planSource] ?? info.planSource}`}
        </p>
      )}
      {msg && (
        <p role="status" className="mt-4 rounded-xl bg-night/5 px-3 py-2.5 text-sm font-semibold text-night">
          {msg}
        </p>
      )}

      <div className="mt-5 border-t border-night/15">
        <Fold title="הענקת ימים">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Labeled label="תוכנית">
              <select aria-label="תוכנית" value={plan} onChange={(e) => setPlanChoice(e.target.value as PaidPlan)} className={FIELD}>
                <option value="premium">{PLAN_LABEL_HE.premium}</option>
                <option value="pro">{PLAN_LABEL_HE.pro}</option>
              </select>
            </Labeled>
            <Labeled label="ימים">
              <input aria-label="ימים"
                value={days}
                onChange={(e) => setDays(e.target.value.replace(/\D/g, '').slice(0, 4))}
                inputMode="numeric"
                className={FIELD}
              />
            </Labeled>
            <Labeled label="הערה, נשמרת ביומן" className="col-span-2">
              <input aria-label="הערה, נשמרת ביומן"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="למשל: משפיען"
                className={FIELD}
              />
            </Labeled>
          </div>
          <div className="mt-4 flex flex-wrap items-center gap-3">
            <button type="button" onClick={() => void setPlan('grant')} disabled={busy} className={PRIMARY}>
              {forever ? `${PLAN_LABEL_HE[plan]} לתמיד` : `${PLAN_LABEL_HE[plan]} ל-${days || 30} ימים`}
            </button>
            <span className="text-night/65">0 ימים הם בלי תאריך סיום.</span>
          </div>
        </Fold>
        {(info.plan !== 'free' || (myRole === 'owner' && info.role !== 'owner')) && (
          <Fold title="פעולות נוספות">
            <div className="flex flex-wrap gap-3">
              {info.plan !== 'free' && (
                <ConfirmButton ask="לשלול את התוכנית?" yes="כן, לשלול" onYes={() => void setPlan('revoke')} disabled={busy}>
                  שלילת התוכנית
                </ConfirmButton>
              )}
              {myRole === 'owner' &&
                info.role !== 'owner' &&
                (info.role === 'admin' ? (
                  <ConfirmButton ask="להסיר את ההרשאה?" yes="כן, להסיר" onYes={() => void setRole('user')} disabled={busy}>
                    הסרה מאדמין
                  </ConfirmButton>
                ) : (
                  <ConfirmButton ask="לתת גישה לכל אזור הניהול?" yes="כן, למנות" onYes={() => void setRole('admin')} disabled={busy}>
                    מינוי לאדמין
                  </ConfirmButton>
                ))}
            </div>
          </Fold>
        )}
      </div>
    </Card>
  );
}

function Trip({ hit, withEmail }: { hit: TripHit; withEmail: boolean }) {
  const { api, openPerson } = useAdmin();
  const [open, setOpen] = useState(false);
  const [trip, setTrip] = useState<TripViewData | 'failed' | null>(null);

  const toggle = async () => {
    setOpen(!open);
    if (open || (trip && trip !== 'failed')) return;
    setTrip(null);
    const { ok, data } = await api(
      `/api/admin/trips?id=${encodeURIComponent(hit.id)}&user=${encodeURIComponent(hit.userId)}`,
    );
    setTrip(ok && (data as TripViewData).view ? (data as TripViewData) : 'failed');
  };

  return (
    <li className="border-t border-night/10 py-2">
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0 py-1">
          <p className="font-bold text-night">{hit.name}</p>
          <p className="text-sm text-night/70">
            {daysHe(hit.days)} · {hit.stops} עצירות · {hebrewDate(hit.updatedAt)}
          </p>
          {withEmail && hit.email && (
            <button
              type="button"
              onClick={() => openPerson(hit.email!)}
              className="min-h-11 break-all text-start text-sm text-night underline decoration-night/30 underline-offset-4 hover:decoration-night"
            >
              {hit.email}
            </button>
          )}
        </div>
        <button type="button" aria-expanded={open} aria-label={`${open ? 'סגירת' : 'פתיחת'} ${hit.name}`} onClick={() => void toggle()} className={SECONDARY}>
          {open ? 'סגירה' : 'פתיחה'}
        </button>
      </div>
      {open &&
        (trip === 'failed' ? (
          <Notice>הטיול לא נטען. אפשר לסגור ולפתוח שוב.</Notice>
        ) : trip ? (
          <TripContent trip={trip} />
        ) : (
          <p role="status" className="py-3 text-sm text-night/65">
            טוענים…
          </p>
        ))}
    </li>
  );
}

function TripContent({ trip }: { trip: TripViewData }) {
  const view = trip.view!;
  return (
    <div className="pb-4 pt-2 text-sm text-night/75">
      {(view.startDate || view.preferences.length > 0) && (
        <p className="leading-relaxed">
          {[
            view.startDate && `${hebrewDate(view.startDate)}${view.endDate ? ` עד ${hebrewDate(view.endDate)}` : ''}`,
            ...view.preferences.map((p) => `${p.label}: ${p.value}`),
          ]
            .filter(Boolean)
            .join(' · ')}
        </p>
      )}
      <ol className="mt-3">
        {view.days.map((day) => (
          <li key={day.n} className="border-t border-night/10 py-2.5">
            <p className="font-bold text-night">
              יום {day.n} · {day.cityName}
              {day.countryName && `, ${day.countryName}`}
            </p>
            <p className="mt-0.5 leading-relaxed">
              {day.stops.length === 0
                ? 'אין עצירות ביום הזה'
                : day.stops.map((s) => `${s.name}${s.unknown ? ' (לא בקטלוג)' : ''}`).join(' · ')}
            </p>
            {day.notes && <p className="mt-1 border-s-2 border-night/15 ps-3">{day.notes}</p>}
          </li>
        ))}
      </ol>
      {view.pins.length > 0 && (
        <p className="border-t border-night/10 pt-2.5 leading-relaxed">
          <b className="text-night">סיכות של המטייל</b>{' '}
          {view.pins.map((p) => `${p.name}${p.located ? '' : ' (מיקום לא אומת)'}`).join(' · ')}
        </p>
      )}
      <TripCheck trip={trip} />
      <p className="mt-3 text-night/65">הפתיחה הזאת נרשמה ביומן. אי אפשר לערוך או למחוק טיול מכאן.</p>
    </div>
  );
}

/** The paid pre-departure check of this trip, and giving it by hand when a payment went wrong */
function TripCheck({ trip }: { trip: TripViewData }) {
  const { api, reload } = useAdmin();
  const [purchase, setPurchase] = useState<PurchaseInfo | null | 'loading' | 'failed'>('loading');
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const [msg, setMsg] = useState<string | null>(null);
  const { email, userId } = trip.owner;

  const load = useCallback(async () => {
    const { ok, data } = await api(
      `/api/admin/purchases?userId=${encodeURIComponent(userId)}&tripId=${encodeURIComponent(trip.id)}`,
    );
    setPurchase(ok ? (data as { purchase: PurchaseInfo | null }).purchase : 'failed');
  }, [api, userId, trip.id]);
  useEffect(() => {
    void (async () => {
      await load();
    })();
  }, [load]);

  const act = async (action: 'grant' | 'revoke') => {
    setBusy(true);
    setMsg(null);
    const { ok, data } = await api('/api/admin/purchases', {
      method: 'POST',
      body: JSON.stringify({ email, tripId: trip.id, action, note }),
    });
    setBusy(false);
    const d = data as { found?: boolean; action?: string; granted?: boolean; reason?: string } | null;
    setMsg(
      !ok || !d
        ? 'הפעולה נכשלה.'
        : !d.found
          ? 'אין חשבון עם המייל הזה.'
          : d.action === 'grant' && d.granted === false
            ? d.reason === 'trip_not_found'
              ? 'הטיול לא נמצא, ואי אפשר לבנות דוח בלעדיו.'
              : 'ההענקה נכשלה.'
            : action === 'grant'
              ? 'הבדיקה הוענקה, כולל דוח.'
              : 'הגישה נשללה.',
    );
    await Promise.all([load(), reload('purchases')]);
  };

  return (
    <div className="mt-4 border-t border-night/15 pt-4">
      <p className="flex flex-wrap items-center gap-2 font-bold text-night">
        בדיקה לפני הנסיעה
        {purchase === 'loading' ? null : purchase === 'failed' ? (
          <Tag>לא ידוע</Tag>
        ) : purchase ? (
          <PurchaseTag p={purchase} />
        ) : (
          <Tag>לא נרכשה</Tag>
        )}
      </p>
      {email ? (
        <>
          <Labeled label="הערה, נשמרת ביומן" className="mt-3 max-w-md">
            <input aria-label="הערה, נשמרת ביומן"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="למשל: אימתתי את התשלום ב-PayPal"
              className={FIELD}
            />
          </Labeled>
          <div className="mt-3 flex flex-wrap gap-3">
            <button type="button" onClick={() => void act('grant')} disabled={busy} className={SECONDARY}>
              הענקת הבדיקה
            </button>
            {purchase !== null && typeof purchase === 'object' && purchase.status === 'paid' && (
              <ConfirmButton ask="לשלול את הגישה?" yes="כן, לשלול" onYes={() => void act('revoke')} disabled={busy}>
                שלילה
              </ConfirmButton>
            )}
          </div>
        </>
      ) : (
        <p className="mt-2">לחשבון אין מייל, ולכן אי אפשר להעניק מכאן.</p>
      )}
      {msg && (
        <p role="status" className="mt-3 font-semibold text-night">
          {msg}
        </p>
      )}
    </div>
  );
}

/** Enquiries from travel agents, from the card on the pricing page. A missing table is not "nobody wrote". */
function Leads() {
  const { api } = useAdmin();
  const { data: d, failed, reload } = useAnswer<AgentLeadsData>('agent-leads');
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState(false);
  if (!d) return <Waiting title="פניות מסוכני נסיעות" failed={failed} retry={reload} />;

  const mark = async (id: string, handled: boolean) => {
    setBusy(id);
    const { ok } = await api('/api/admin/agent-leads', { method: 'POST', body: JSON.stringify({ id, handled }) });
    setError(!ok);
    await reload();
    setBusy(null);
  };

  return (
    <Card
      title="פניות מסוכני נסיעות"
      note="מגיעות מעמוד המחירים."
      loud={d.open > 0}
      side={d.open > 0 ? <Tag tone="loud">{d.open === 1 ? 'אחת מחכה' : `${d.open} מחכות`}</Tag> : undefined}
    >
      {!d.stored ? (
        <Notice>
          לא נאסף, ולכן אי אפשר לדעת אם יש פניות. צריך להריץ את <span dir="ltr">sql/supabase-agent-leads.sql</span>.
        </Notice>
      ) : d.leads.length === 0 ? (
        <p className="text-sm text-night/70">עוד לא הגיעו פניות.</p>
      ) : (
        <ul>
          {d.leads.map((l) => (
            <li key={l.id} className="border-t border-night/15 py-3">
              <p className="font-bold text-night">
                {l.business} <span className="font-normal text-night/75">· {l.name}</span>
              </p>
              <p className="text-sm text-night/70">
                {hebrewDate(l.createdAt)}
                {l.tripsPerYear && ` · ${l.tripsPerYear} טיולים בשנה`}
              </p>
              {l.needs && <p className="mt-1.5 whitespace-pre-wrap text-sm leading-relaxed text-night/80">{l.needs}</p>}
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <a href={l.contactKind === 'email' ? `mailto:${l.contact}` : `tel:${l.contact}`} className={l.handledAt ? SECONDARY : PRIMARY}>
                  <span dir="ltr" className="break-all">
                    {l.contact}
                  </span>
                </a>
                <button type="button" onClick={() => void mark(l.id, !l.handledAt)} disabled={busy === l.id} className={SECONDARY}>
                  {l.handledAt ? 'פתיחה מחדש' : 'סימון כטופל'}
                </button>
                {l.handledAt && <span className="text-sm text-night/65">טופל ב-{hebrewDate(l.handledAt)}</span>}
              </div>
            </li>
          ))}
        </ul>
      )}
      {error && <Notice loud>השינוי לא נשמר. אפשר לנסות שוב.</Notice>}
      {d.truncated && <Notice>מוצגות 100 הפניות האחרונות.</Notice>}

      {/* The guidance sits where a lead is answered. Internal numbers, on an admin-only screen. */}
      <div className="mt-4 border-t border-night/15">
        <Fold title="איך לתמחר פנייה">
          <p>
            <b className="text-night">הבסיס הוא כ-15 ₪ לטיול מתוכנן.</b> טיול מלא עולה לנו כ-1.5$ בממוצע, וסוכן מתמחר את
            העבודה שלו לפי טיול, אז המספר הזה ברור לו מיד.
          </p>
          <ul className="mt-3">
            {[
              ['עד 15 טיולים בחודש', '249 ₪'],
              ['עד 40 טיולים בחודש', '599 ₪'],
              ['עד 80 טיולים בחודש', '1,190 ₪'],
            ].map(([what, price]) => (
              <li key={what} className="flex justify-between border-t border-night/10 py-2">
                {what} <b className="text-night">{price}</b>
              </li>
            ))}
          </ul>
          <p className="border-t border-night/10 pt-3">
            מעל 80 מתמחרים לפי אותו יחס, ובודקים שהמרווח מחזיק. כל מדרגה נבדקה גם כשטיול עולה 2.04$, ומשאירה מרווח של כ-35%
            ומעלה. לא כדאי לרדת מ-249 ₪ לחודש, כי מתחת לזה לקוח עסקי לא מכסה את התפעול שלו.
          </p>
          <p className="mt-3">
            <b className="text-night">לשלושת הראשונים כדאי לשקול פיילוט</b> של 149 ₪ לחודש לשלושה חודשים, תמורת משוב וציטוט
            שאפשר לפרסם. עוד אין לנו כלים מיוחדים לסוכנים, כמו מיתוג משלהם או כמה משתמשים, וחשוב לגלות מה באמת חסר להם.
          </p>
        </Fold>
      </div>
    </Card>
  );
}

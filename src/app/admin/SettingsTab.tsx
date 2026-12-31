'use client';

import { useState } from 'react';
import type { PaidPlan } from '@/lib/plans';
import { useAdmin, useAnswer } from './data';
import type { FlagsData, PromoCode, Spend } from './types';
import { Card, ConfirmButton, FIELD, Labeled, Notice, PLAN_LABEL_HE, PRIMARY, SECONDARY, Tag, Waiting } from './ui';

/** What changes how the site behaves. All of it applies at once, without a release. */
export default function SettingsTab() {
  return (
    <div className="grid gap-4">
      <Agent />
      <Limits />
      <Promo />
      <p className="px-1 text-sm leading-relaxed text-night/65">
        כל פעולה כאן נרשמת ביומן עם המייל שלכם והזמן, כולל חיפוש של מטייל. את היומן קוראים רק במסד הנתונים, כדי שאי אפשר
        יהיה לערוך אותו מכאן.
      </p>
    </div>
  );
}

/** The kill switch */
function Agent() {
  const { api } = useAdmin();
  const { data, failed, reload } = useAnswer<FlagsData>('flags');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  if (!data) return <Waiting title="הסוכן החכם" failed={failed} retry={reload} />;
  const enabled = data.flags.agent_enabled !== false;

  const set = async (value: boolean) => {
    setBusy(true);
    const { ok } = await api('/api/admin/flags', {
      method: 'POST',
      body: JSON.stringify({ key: 'agent_enabled', value }),
    });
    setError(!ok);
    if (ok) await reload();
    setBusy(false);
  };

  return (
    <Card title="הסוכן החכם" loud={!enabled} side={<Tag tone={enabled ? 'good' : 'loud'}>{enabled ? 'פועל' : 'כבוי'}</Tag>}>
      <p className="text-sm leading-relaxed text-night/75">
        {enabled
          ? 'כיבוי עוצר את ההוצאה על ה-AI תוך חצי דקה. האתר, המפה והמסלולים ממשיכים לעבוד, והצ׳אט עונה תשובות בסיסיות. מתאים כשמשהו נראה חשוד או כשמגיעים מאות אנשים בבת אחת.'
          : 'מטיילים מקבלים עכשיו תשובות בסיסיות בלבד.'}
      </p>
      <div className="mt-4">
        {enabled ? (
          <ConfirmButton ask="לכבות לכל האתר?" yes="כן, לכבות" onYes={() => void set(false)} disabled={busy}>
            כיבוי הסוכן
          </ConfirmButton>
        ) : (
          <button type="button" onClick={() => void set(true)} disabled={busy} className={PRIMARY}>
            הפעלה מחדש
          </button>
        )}
      </div>
      {error && <Notice loud>השינוי לא נשמר. אפשר לנסות שוב.</Notice>}
    </Card>
  );
}

function Limits() {
  const { api } = useAdmin();
  const { data: d, failed, reload } = useAnswer<Spend>('spend');
  const [test, setTest] = useState<'busy' | { configured: boolean; ok: boolean; error?: string } | null>(null);
  if (!d) return <Waiting title="תקרות הוצאה" failed={failed} retry={reload} />;

  const save = async (key: string, value: number) => {
    const { ok } = await api('/api/admin/flags', { method: 'POST', body: JSON.stringify({ key, value }) });
    if (ok) await reload();
    return ok;
  };
  const testAlert = async () => {
    setTest('busy');
    const { data } = await api('/api/admin/alert-test', { method: 'POST' });
    setTest((data as { configured: boolean; ok: boolean; error?: string } | null) ?? { configured: true, ok: false });
  };

  return (
    <Card title="תקרות הוצאה">
      <div className="grid gap-5 sm:grid-cols-2">
        <NumberField
          label="תקרה יומית, בדולרים"
          note="0 מכבה את הסוכן לגמרי."
          saved={String(d.budget.limit)}
          max={10_000}
          onSave={(n) => save('ai_daily_budget_usd', n)}
        />
        <NumberField
          label="החלק של הלא מחוברים, באחוזים"
          note="השאר שמור תמיד למחוברים."
          saved={String(Math.round(d.budget.anonShare * 1000) / 10)}
          max={100}
          onSave={(n) => save('ai_anon_share', n / 100)}
        />
      </div>
      <div className="mt-6 flex flex-wrap items-center gap-3 border-t border-night/15 pt-5">
        <button type="button" onClick={() => void testAlert()} disabled={test === 'busy'} className={SECONDARY}>
          {test === 'busy' ? 'שולחים…' : 'שליחת התראת בדיקה'}
        </button>
        {test && test !== 'busy' && (
          <p role="status" className={`text-sm font-semibold ${test.ok ? 'text-lagoon-deep' : 'text-sunset-deep'}`}>
            {test.ok
              ? 'ההתראה נשלחה.'
              : !test.configured
                ? 'לא הוגדר ערוץ להתראות (AI_BUDGET_ALERT_WEBHOOK), ולכן שום דבר לא נשלח.'
                : ['השליחה נכשלה', test.error].filter(Boolean).join(': ')}
          </p>
        )}
      </div>
    </Card>
  );
}

function NumberField({
  label,
  note,
  saved,
  max,
  onSave,
}: {
  label: string;
  note: string;
  saved: string;
  max: number;
  onSave: (n: number) => Promise<boolean>;
}) {
  /** null = not touched, and then the saved value is shown */
  const [draft, setDraft] = useState<string | null>(null);
  const [state, setState] = useState<'busy' | 'saved' | 'failed' | null>(null);
  const shown = draft ?? saved;
  const n = Number(shown);
  const valid = shown.trim() !== '' && Number.isFinite(n) && n >= 0 && n <= max;

  const save = async () => {
    setState('busy');
    const ok = await onSave(n);
    if (ok) setDraft(null);
    setState(ok ? 'saved' : 'failed');
  };

  return (
    <div>
      <Labeled label={label}>
        <input aria-label={label}
          value={shown}
          onChange={(e) => {
            setDraft(e.target.value);
            setState(null);
          }}
          inputMode="decimal"
          dir="ltr"
          className={FIELD}
        />
      </Labeled>
      <div className="mt-2 flex flex-wrap items-center gap-3">
        <button type="button" onClick={() => void save()} disabled={state === 'busy' || !valid || shown === saved} className={PRIMARY}>
          שמירה
        </button>
        <p role="status" className="text-sm text-night/65">
          {state === 'saved' ? 'נשמר, וכבר בתוקף.' : state === 'failed' ? 'לא נשמר. אפשר לנסות שוב.' : note}
        </p>
      </div>
    </div>
  );
}

function Promo() {
  const { api } = useAdmin();
  const { data, failed, reload } = useAnswer<{ codes: PromoCode[] }>('promo');
  const [code, setCode] = useState('');
  const [days, setDays] = useState('30');
  const [max, setMax] = useState('50');
  const [note, setNote] = useState('');
  const [plan, setPlan] = useState<PaidPlan>('premium');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  if (!data) return <Waiting title="קודי הטבה" failed={failed} retry={reload} />;

  const create = async () => {
    setBusy(true);
    setMsg(null);
    const { ok, data: answer } = await api('/api/admin/promo', {
      method: 'POST',
      body: JSON.stringify({ code, days: Number(days), max: Number(max), note, plan }),
    });
    setBusy(false);
    if (!ok) {
      setMsg(
        (answer as { error?: string } | null)?.error === 'bad_code'
          ? 'קוד הוא 3 עד 24 אותיות באנגלית וספרות.'
          : 'הקוד תפוס, או שהיצירה נכשלה.',
      );
      return;
    }
    setMsg(`הקוד ${code} נוצר.`);
    setCode('');
    setNote('');
    void reload();
  };

  const toggle = async (c: PromoCode) => {
    const { ok } = await api('/api/admin/promo', {
      method: 'PATCH',
      body: JSON.stringify({ code: c.code, active: !c.active }),
    });
    setMsg(ok ? null : 'השינוי לא נשמר. אפשר לנסות שוב.');
    void reload();
  };

  return (
    <Card title="קודי הטבה" note="המטייל מקליד את הקוד באזור האישי ומקבל ימים במתנה. כל חשבון יכול לפדות קוד פעם אחת.">
      {data.codes.length > 0 && (
        <ul className="mb-6">
          {data.codes.map((c) => (
            <li key={c.code} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-t border-night/10 py-3">
              <div className="min-w-0 text-sm text-night/75">
                <p className="flex items-center gap-2 text-base font-bold text-night">
                  <span dir="ltr">{c.code}</span>
                  <Tag tone={c.active ? 'good' : 'quiet'}>{c.active ? 'פעיל' : 'כבוי'}</Tag>
                </p>
                {PLAN_LABEL_HE[c.plan ?? 'premium']} ל-{c.days} ימים · נפדה {c.redeemed} מתוך {c.max_redemptions}
                {c.note && <span className="block text-night/65">{c.note}</span>}
              </div>
              <button type="button" onClick={() => void toggle(c)} aria-label={`${c.active ? 'כיבוי' : 'הפעלה'} של ${c.code}`} className={SECONDARY}>
                {c.active ? 'כיבוי' : 'הפעלה'}
              </button>
            </li>
          ))}
        </ul>
      )}
      <h3 className="font-bold text-night">קוד חדש</h3>
      <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Labeled label="קוד">
          <input aria-label="קוד"
            value={code}
            onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 24))}
            dir="ltr"
            placeholder="ARMY30"
            className={FIELD}
          />
        </Labeled>
        <Labeled label="תוכנית">
          <select aria-label="תוכנית" value={plan} onChange={(e) => setPlan(e.target.value as PaidPlan)} className={FIELD}>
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
        <Labeled label="כמה יכולים לפדות">
          <input aria-label="כמה יכולים לפדות"
            value={max}
            onChange={(e) => setMax(e.target.value.replace(/\D/g, '').slice(0, 6))}
            inputMode="numeric"
            className={FIELD}
          />
        </Labeled>
        <Labeled label="הערה" className="col-span-2 sm:col-span-4">
          <input aria-label="הערה"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="למשל: פוסט באינסטגרם"
            className={FIELD}
          />
        </Labeled>
      </div>
      <button type="button" onClick={() => void create()} disabled={busy || code.length < 3} className={`${PRIMARY} mt-4`}>
        יצירת קוד
      </button>
      {msg && (
        <p role="status" className="mt-3 text-sm font-semibold text-night">
          {msg}
        </p>
      )}
    </Card>
  );
}

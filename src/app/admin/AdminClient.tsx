'use client';

import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import Link from 'next/link';
import { authHeader } from '@/lib/auth/client';
import type { Role } from '@/lib/plans';
import ThinkingIndicator from '@/components/ThinkingIndicator';
import { markInternalBrowser } from '@/lib/events';
import DataTab from './DataTab';
import HomeTab from './HomeTab';
import MoneyTab from './MoneyTab';
import PeopleTab from './PeopleTab';
import SettingsTab from './SettingsTab';
import { AdminData, TABS, useAdmin, useAnswer, type Api, type Tab } from './data';
import type { AgentLeadsData, PurchasesOverview } from './types';
import { ChartIcon, GearIcon, HomeIcon, MoneyIcon, PeopleIcon, RefreshIcon, SECONDARY } from './ui';

/**
 * The admin area: five screens, a menu at the side on a computer and at the bottom on a phone.
 *
 * Authorization is not stored here and does not rely on anything in the
 * browser: on every load we ask /api/admin/me, and every action goes through
 * a route that re-verifies the role against the database. Whoever lacks
 * permission gets "not found" - the same answer someone who is not logged in
 * at all gets, without hinting that the area exists.
 */

interface Me {
  role: Role;
  email: string | null;
}

export default function AdminClient() {
  const [me, setMe] = useState<Me | null | 'loading' | 'offline'>('loading');
  /** The server answered 503: the feature is not configured, not a lack of permission. Two entirely different states. */
  const [unconfigured, setUnconfigured] = useState(false);

  const api = useCallback<Api>(async (path, init) => {
    try {
      const auth = await authHeader();
      const res = await fetch(path, {
        ...init,
        headers: { 'Content-Type': 'application/json', ...auth, ...(init?.headers ?? {}) },
      });
      return { ok: res.ok, status: res.status, data: (await res.json().catch(() => null)) as unknown };
    } catch {
      // No connection. A failed answer like any other, so no screen waits forever.
      return { ok: false, status: 0, data: null };
    }
  }, []);

  useEffect(() => {
    let alive = true;
    void (async () => {
      const { ok, status, data } = await api('/api/admin/me');
      if (!alive) return;
      if (status === 503 && (data as { error?: string })?.error === 'not_configured') {
        setUnconfigured(true);
        setMe(null);
        return;
      }
      /*
        A verified admin = an internal browser. From here on, no event
        (trips, shares, visits) from this browser is counted in the growth
        counters - "a trip I create while testing must not inflate the
        numbers". See lib/events.ts.
      */
      if (ok) markInternalBrowser();
      setMe(ok ? (data as Me) : status === 0 ? 'offline' : null);
    })();
    return () => {
      alive = false;
    };
  }, [api]);

  if (me === 'loading') {
    return (
      <div className="mx-auto max-w-md py-20">
        <ThinkingIndicator label="בודק הרשאות" className="justify-center" />
      </div>
    );
  }

  if (me === 'offline') {
    return (
      <div className="mx-auto max-w-lg py-20 text-center">
        <h1 className="display text-3xl text-night">אין חיבור</h1>
        <p className="mt-3 text-night/75">לא הצלחנו להגיע לשרת.</p>
        <button type="button" onClick={() => window.location.reload()} className={`${SECONDARY} mt-5`}>
          לנסות שוב
        </button>
      </div>
    );
  }

  /*
    Why a separate screen: Netanel was owner in the database and saw the
    "page not found" screen, because the key was not in env. Two entirely
    different causes looked identical. A page that knows what is missing is
    worth more than a page that guesses for you.
  */
  if (unconfigured) {
    return (
      <div className="mx-auto max-w-xl py-16">
        <h1 className="display text-3xl text-night">אזור הניהול עוד לא מוגדר</h1>
        <p className="mt-3 text-sm font-medium leading-relaxed text-night/70">
          התפקיד שלכם אולי כבר מוגדר בדאטהבייס, אבל השרת לא יכול לקרוא אותו: חסר המשתנה{' '}
          <code className="rounded bg-night/5 px-1.5 py-0.5 text-xs font-bold" dir="ltr">
            SUPABASE_SERVICE_ROLE_KEY
          </code>
          .
        </p>
        <ol className="mt-4 space-y-2 text-sm font-medium leading-relaxed text-night/70">
          <li>
            <b>1.</b> Supabase → Settings → API Keys → להעתיק את המפתח הסודי
            (service_role או sb_secret_).
          </li>
          <li>
            <b>2.</b> Vercel → הפרויקט → Settings → Environment Variables → להוסיף בשם
            הזה, ל-Production ול-Preview. שרת בלבד, בלי NEXT_PUBLIC_.
          </li>
          <li>
            <b>3.</b> <b>דיפלוי מחדש.</b> משתני סביבה לא נכנסים לתוקף בדיפלוי שכבר רץ - זה
            השלב שהכי קל לפספס.
          </li>
          <li>
            <b>4.</b> להריץ את <code dir="ltr">supabase-admin.sql</code> ב-SQL Editor, אם עוד
            לא.
          </li>
        </ol>
        <p className="mt-4 text-xs font-medium text-night/65">
          המסך הזה מוצג רק למשתמש מחובר, והוא לא חושף שום מפתח או נתון.
        </p>
      </div>
    );
  }

  if (!me) {
    return (
      <div className="mx-auto max-w-lg py-20 text-center">
        <h1 className="display text-3xl text-night">הדף לא נמצא</h1>
        <p className="mt-3 text-sm font-medium leading-relaxed text-night/70">
          אין כאן מה לראות. אם הגעתם לכאן בטעות, אפשר לחזור{' '}
          <Link href="/" className="font-bold text-sunset-deep underline">
            לדף הבית
          </Link>
          .
        </p>
      </div>
    );
  }

  return (
    <AdminData api={api} role={me.role}>
      <Shell me={me} />
    </AdminData>
  );
}

const SCREENS: Record<Tab, { label: string; Icon: typeof HomeIcon; Screen: () => React.ReactNode }> = {
  home: { label: 'בית', Icon: HomeIcon, Screen: HomeTab },
  data: { label: 'נתונים', Icon: ChartIcon, Screen: DataTab },
  people: { label: 'מטיילים', Icon: PeopleIcon, Screen: PeopleTab },
  money: { label: 'כסף', Icon: MoneyIcon, Screen: MoneyTab },
  settings: { label: 'הגדרות', Icon: GearIcon, Screen: SettingsTab },
};

/*
  The screen lives in the address (#money), so back works and a screen can be bookmarked.
  Any other hash, like the skip link's #main, leaves the screen where it was.
*/
let lastTab: Tab = 'home';
function readTab(): Tab {
  const hash = window.location.hash.slice(1);
  if (hash === '') lastTab = 'home';
  else if ((TABS as readonly string[]).includes(hash)) lastTab = hash as Tab;
  return lastTab;
}
function onHash(changed: () => void) {
  window.addEventListener('hashchange', changed);
  return () => window.removeEventListener('hashchange', changed);
}

function Shell({ me }: { me: Me }) {
  const tab = useSyncExternalStore(onHash, readTab, () => 'home' as Tab);
  const { reloadAll } = useAdmin();
  const [busy, setBusy] = useState(false);
  const purchases = useAnswer<PurchasesOverview>('purchases').data;
  const leads = useAnswer<AgentLeadsData>('agent-leads').data;
  const { label, Screen } = SCREENS[tab];

  useEffect(() => {
    window.scrollTo(0, 0);
  }, [tab]);

  /** People waiting, on the menu item where they are handled */
  const waiting: Partial<Record<Tab, number>> = {
    money: (purchases?.stats.ungranted.length ?? 0) + (purchases?.stats.stuckPending.length ?? 0),
    people: leads?.open ?? 0,
  };

  return (
    <div className="admin-shell lg:grid lg:grid-cols-[11rem_minmax(0,1fr)] lg:gap-10">
      <nav
        aria-label="מסכי הניהול"
        className="admin-nav fixed inset-x-0 bottom-0 z-40 border-t border-night/15 bg-shell lg:sticky lg:inset-auto lg:top-24 lg:self-start lg:border-0 lg:bg-transparent"
      >
        <ul className="mx-auto grid max-w-xl grid-cols-5 lg:grid-cols-1 lg:gap-1">
          {TABS.map((t) => {
            const { label: name, Icon } = SCREENS[t];
            const n = waiting[t] ?? 0;
            return (
              <li key={t}>
                <a
                  href={`#${t}`}
                  aria-current={t === tab ? 'page' : undefined}
                  className={`relative flex min-h-16 flex-col items-center justify-center gap-1 text-xs font-semibold transition lg:min-h-12 lg:flex-row lg:justify-start lg:gap-3 lg:rounded-xl lg:px-3 lg:text-base ${
                    t === tab ? 'text-sunset-deep lg:bg-night/5 lg:text-night' : 'text-night/70 hover:text-night'
                  }`}
                >
                  <Icon className="h-6 w-6 lg:h-5 lg:w-5" />
                  {name}
                  {n > 0 && t !== 'home' && (
                    <span className="absolute start-1/2 top-1.5 ms-2 flex h-5 min-w-5 items-center justify-center rounded-full bg-sunset px-1 text-xs font-bold text-cream lg:static lg:ms-auto">
                      {n}
                      <span className="sr-only"> מחכים</span>
                    </span>
                  )}
                </a>
              </li>
            );
          })}
        </ul>
      </nav>

      <div className="min-w-0">
        <header className="mb-5 flex items-end justify-between gap-4">
          <div className="min-w-0">
            <p className="break-all text-sm text-night/65">
              ניהול · {me.role === 'owner' ? 'בעלים' : 'אדמין'} · {me.email}
            </p>
            <h1 className="display text-4xl text-night">{label}</h1>
          </div>
          <button
            type="button"
            aria-label="רענון הנתונים"
            disabled={busy}
            onClick={() => {
              setBusy(true);
              void reloadAll().finally(() => setBusy(false));
            }}
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-night ring-1 ring-night/20 transition hover:ring-night/50 disabled:opacity-50"
          >
            <RefreshIcon className={`h-5 w-5 ${busy ? 'animate-spin' : ''}`} />
          </button>
        </header>
        <Screen />
      </div>
    </div>
  );
}

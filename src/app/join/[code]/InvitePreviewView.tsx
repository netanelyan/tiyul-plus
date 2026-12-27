'use client';

import Link from 'next/link';
import { requestLogin } from '@/components/LoginGate';
import TravelNotices from '@/components/TravelNotices';
import { daysHe } from '@/lib/duration';
import { formatHebrewRange } from '@/lib/trip/dates';
import { rememberInvite } from '@/lib/trip/pendingInvite';
import type { InvitePreview, InviteProblem } from '@/lib/trip/invitePreview';

/** Opens the login. The page joins by itself the moment the friend is signed in. */
function signIn(code: string) {
  rememberInvite(code);
  requestLogin('join');
}

const PRIMARY =
  'inline-flex min-h-[48px] items-center justify-center rounded-xl bg-sunset px-6 py-3 font-bold text-cream transition hover:bg-sunset-deep';
const SECONDARY =
  'inline-flex min-h-[44px] items-center justify-center rounded-xl px-5 py-2.5 text-sm font-bold text-night ring-1 ring-night/15 transition hover:bg-night/5';

/**
 * What a friend sees before signing in: the outline of the trip they were
 * invited to and one button. Read-only - no votes, no names, no comments, and
 * the server never sends them here.
 */
export function InvitePreviewView({
  code,
  preview,
  canSignIn,
}: {
  code: string;
  preview: InvitePreview;
  canSignIn: boolean;
}) {
  const dates = formatHebrewRange(preview.startDate, preview.endDate);
  return (
    <div className="rise-in mx-auto max-w-2xl pb-16">
      <header className="rounded-3xl bg-night px-6 py-8 text-center text-cream">
        <p className="text-xs font-bold text-zest">הוזמנתם לטיול משותף</p>
        <h1 className="display mt-2 break-words text-3xl">{preview.title}</h1>
        {preview.destinations.length > 0 && (
          <p className="mt-2 font-semibold text-cream/85">{preview.destinations.join(', ')}</p>
        )}
        <p className="mt-1 text-sm font-semibold text-cream/70">
          {preview.dayCount > 0 && daysHe(preview.dayCount)}
          {preview.dayCount > 0 && dates && ' · '}
          {dates}
        </p>
        {canSignIn && (
          <>
            <button onClick={() => signIn(code)} className={`${PRIMARY} mt-5`}>
              התחברות והצטרפות לטיול
            </button>
            <p className="mx-auto mt-3 max-w-sm text-sm leading-relaxed text-cream/70">
              אחרי שמצטרפים אפשר להצביע על העצירות, להגיב ולהציע מקומות. ההצטרפות בחינם.
            </p>
          </>
        )}
      </header>

      <TravelNotices notices={preview.notices ?? []} className="mt-5" />

      <h2 className="mt-6 font-bold text-night">המסלול כרגע</h2>
      {preview.days.length === 0 ? (
        <p className="mt-2 text-sm text-night/70">עוד לא נוספו ימים לטיול הזה.</p>
      ) : (
        <ol className="mt-3 space-y-3">
          {preview.days.map((d) => (
            <li key={d.dayNumber} className="rounded-2xl bg-shell p-5 ring-1 ring-night/10">
              <h3 className="text-sm font-bold text-night">
                יום {d.dayNumber}
                {d.cityName && ` · ${d.cityName}`}
              </h3>
              {d.stops.length > 0 ? (
                <ul className="mt-2 list-disc space-y-1 ps-5 text-sm leading-relaxed text-night/75 marker:text-sunset">
                  {d.stops.map((name, i) => (
                    <li key={i}>{name}</li>
                  ))}
                </ul>
              ) : (
                <p className="mt-2 text-sm text-night/65">יום חופשי</p>
              )}
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

const PROBLEM: Record<InviteProblem, { title: string; text: string }> = {
  'not-found': {
    title: 'לא מצאנו את ההזמנה',
    text: 'אולי הקישור נחתך בהעתקה, או שהוחלף בקישור חדש. בקשו ממי ששלח לכם לשלוח אותו שוב.',
  },
  expired: {
    title: 'ההזמנה פגה',
    text: 'קישור הזמנה תקף ל-30 יום. בקשו ממי שהזמין אתכם קישור חדש.',
  },
  full: {
    title: 'הקבוצה מלאה',
    text: 'לטיול משותף אפשר לצרף עד 20 חברים, והמקומות נגמרו. דברו עם מי שהזמין אתכם.',
  },
  'rate-limited': {
    title: 'היו יותר מדי ניסיונות',
    text: 'חכו כמה דקות ונסו שוב.',
  },
  failed: {
    title: 'ההזמנה לא נטענה',
    text: 'בדקו את החיבור לאינטרנט ונסו שוב.',
  },
};

/**
 * An invite that cannot be opened, for both the signed-out and the signed-in
 * visitor. Always ends in something to press.
 */
export function InviteProblemView({
  code,
  problem,
  canSignIn,
}: {
  code: string;
  problem: InviteProblem;
  canSignIn: boolean;
}) {
  const { title, text } = PROBLEM[problem];
  const retry = problem === 'failed' || problem === 'rate-limited';
  // Whoever joined before the link expired or the group filled up still gets in.
  const mayBeMember = canSignIn && (problem === 'expired' || problem === 'full');
  return (
    <div className="mx-auto max-w-lg py-20 text-center">
      <h1 className="display text-3xl text-night">{title}</h1>
      <p className="mt-3 leading-relaxed text-night/70">{text}</p>
      <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
        {retry && (
          <button onClick={() => window.location.reload()} className={PRIMARY}>
            ניסיון נוסף
          </button>
        )}
        <Link href="/planner" className={retry ? SECONDARY : PRIMARY}>
          תכננו טיול משלכם
        </Link>
      </div>
      {mayBeMember && (
        <p className="mt-6 text-sm text-night/70">
          כבר הצטרפתם לטיול הזה?{' '}
          <button
            onClick={() => signIn(code)}
            className="min-h-[44px] font-bold text-sunset-deep underline underline-offset-2"
          >
            התחברו
          </button>
        </p>
      )}
    </div>
  );
}

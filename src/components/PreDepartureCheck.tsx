'use client';

import { useEffect, useRef, useState } from 'react';
import { useAuth } from '@/lib/auth/AuthContext';
import { authHeader } from '@/lib/auth/client';
import { captureApproved } from '@/lib/billing/capture';
import PayButtons, { type StartedOrder } from '@/components/PayButtons';
import { track as gaTrack } from '@/lib/analytics';
import PanelSection from '@/components/PanelSection';
import ThinkingIndicator from '@/components/ThinkingIndicator';
import { requestLogin, takePendingLogin } from '@/components/LoginGate';
import { openPaidTools } from '@/components/PaidTools';
import { OFFLINE_HINT } from '@/lib/offline/online';
import { checkOfferEligibility, priceLabel, type PreDepartureReport } from '@/lib/predeparture';
import { todayISO } from '@/lib/trip/dates';
import type { Trip } from '@/lib/trip/types';
import { planAtLeast } from '@/lib/plans';

/**
 * "Pre-departure check" - the first paid product on the site. Always sits as one
 * panel, and is not rendered at all when there is nothing to offer and it has not
 * already been purchased - exactly like `TripDateNotes` next to it.
 *
 * ## How this stays safe, in short (the detail is in server/*)
 *
 * This component **never decides that a payment succeeded**. It posts to the
 * server, shows what the server says, and polls `/api/checks/status` until it sees
 * `paid` - which happens only after PayPal's verified webhook has updated the
 * database. Returning from PayPal (`?checkReturn=1`) does not "succeed" by itself;
 * it only triggers a capture and moves to the "verifying" state.
 */

type Phase =
  | { kind: 'loading' }
  | { kind: 'hidden' }
  | { kind: 'need-auth' }
  | { kind: 'offer' }
  | { kind: 'processing'; note: string }
  | { kind: 'result'; report: PreDepartureReport; paidAt: string | null }
  | { kind: 'notice'; message: string };

const POLL_MS = 3000;
const POLL_CEILING = 40; // ~2 minutes before dropping to a calm mode, without a burst of requests

/**
 * The PayPal mode at module level - it is derived from server environment variables
 * and does not change without a deploy, yet it was refetched on every mount of the
 * trip screen (every switch between trips). Once per session is enough; a shared
 * promise also prevents duplicate requests when both instances of the component
 * mount together. The same pattern as the cityData cache.
 */
let modePromise: Promise<string | null> | null = null;
function fetchModeOnce(): Promise<string | null> {
  modePromise ??= (async () => {
    try {
      const res = await fetch('/api/checks/mode');
      const data = (await res.json().catch(() => null)) as { mode?: string } | null;
      return data?.mode ?? null;
    } catch {
      return null;
    }
  })();
  return modePromise;
}

export default function PreDepartureCheck({
  trip,
  offline = false,
}: {
  trip: Trip;
  offline?: boolean;
}) {
  const auth = useAuth();
  const [phase, setPhase] = useState<Phase>({ kind: 'loading' });
  const [mode, setMode] = useState<'off' | 'sandbox' | 'production' | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const pollTimer = useRef<ReturnType<typeof setInterval> | null>(null);
  const returnHandled = useRef(false);

  // sandbox/production mode - independent of the rest of the flow, so the banner
  // appears immediately. Fetched once per session (fetchModeOnce) - not on every
  // mount of the trip screen.
  useEffect(() => {
    let alive = true;
    void fetchModeOnce().then((m) => {
      if (alive && m) setMode(m as 'off' | 'sandbox' | 'production');
    });
    return () => {
      alive = false;
    };
  }, []);

  const stopPolling = () => {
    if (pollTimer.current) {
      clearInterval(pollTimer.current);
      pollTimer.current = null;
    }
  };

  const pollStatus = (
    giveUp = 'התשלום עדיין בטיפול. אפשר לרענן את הדף בעוד כמה דקות, והבדיקה תופיע אוטומטית ברגע שהיא מוכנה.',
  ) => {
    stopPolling();
    let attempts = 0;
    pollTimer.current = setInterval(async () => {
      attempts += 1;
      try {
        const headers = await authHeader();
        const res = await fetch(`/api/checks/status?tripId=${encodeURIComponent(trip.id)}`, { headers });
        const data = (await res.json().catch(() => null)) as
          | { status?: string; report?: PreDepartureReport; paidAt?: string | null }
          | null;
        if (data?.status === 'paid' && data.report) {
          stopPolling();
          setPhase({ kind: 'result', report: data.report, paidAt: data.paidAt ?? null });
          return;
        }
      } catch {
        /* next attempt */
      }
      if (attempts >= POLL_CEILING) {
        stopPolling();
        setPhase({
          kind: 'notice',
          message: giveUp,
        });
      }
    }, POLL_MS);
  };

  useEffect(() => stopPolling, []);

  /** Approved at PayPal, in its window or on its page: capture, then wait for the webhook. */
  const settle = async (purchaseId: string) => {
    setError(null);
    setPhase({ kind: 'processing', note: 'משלימים את התשלום מול PayPal…' });
    const outcome = await captureApproved(purchaseId);
    if (outcome === 'included') {
      // The plan includes it by now. The offer below shows it with no payment.
      setError('הבדיקה כלולה בתוכנית שלכם, ולכן לא חויבתם. אפשר לפתוח אותה מכאן.');
      await auth.reloadProfile();
      setPhase({ kind: 'offer' });
      return;
    }
    if (outcome === 'already-purchased') {
      setPhase({ kind: 'processing', note: 'הבדיקה כבר נקנתה לטיול הזה, ולכן לא חויבתם שוב. טוענים…' });
      pollStatus();
      return;
    }
    const stop = {
      declined: 'PayPal לא אישר את התשלום. אפשר לרענן את הדף ולנסות שוב.',
      retry: 'התשלום לא בוצע ולא חויבתם. אפשר לרענן את הדף ולנסות שוב.',
      'in-progress': 'ניסיון תשלום אחר עוד פתוח, כנראה בלשונית אחרת. על הניסיון הזה לא חויבתם. רעננו את הדף בעוד כמה דקות כדי לראות אם השני הושלם.',
      pending: 'PayPal עוד בודק את התשלום. כשהוא יאושר הבדיקה תיפתח כאן ותישלח קבלה במייל. אין צורך לשלם שוב.',
    }[outcome as string];
    if (stop) {
      setPhase({ kind: 'notice', message: stop });
      return;
    }
    if (outcome === 'unclear') {
      setPhase({ kind: 'processing', note: 'מחכים לתשובה מ-PayPal אם התשלום עבר…' });
      pollStatus('לא קיבלנו מ-PayPal תשובה ברורה אם התשלום עבר. רעננו את הדף בעוד כמה דקות. אם הבדיקה לא נפתחה, בדקו ב-PayPal אם חויבתם לפני שמשלמים שוב.');
      return;
    }
    setPhase({ kind: 'processing', note: 'התשלום נשלח לאימות. זה יכול לקחת כמה שניות…' });
    pollStatus();
  };

  useEffect(() => {
    if (!auth.ready) return;
    stopPolling();

    void (async () => {
      setError(null);
      // PayPal return parameters are consumed exactly once, and not re-checked on
      // every switch between trips - they belong to the page load, not to the active trip.
      if (!returnHandled.current) {
        returnHandled.current = true;
        const params = new URLSearchParams(window.location.search);
        const checkReturn = params.get('checkReturn') === '1';
        const checkCancel = params.get('checkCancel') === '1';
        const purchaseId = params.get('purchaseId');
        if (checkReturn || checkCancel) {
          params.delete('checkReturn');
          params.delete('checkCancel');
          params.delete('purchaseId');
          const clean = params.toString();
          window.history.replaceState(null, '', window.location.pathname + (clean ? `?${clean}` : ''));
        }
        if (checkReturn && purchaseId && auth.user) {
          await settle(purchaseId);
          return;
        }
        if (checkCancel) {
          setPhase({ kind: 'notice', message: 'התשלום בוטל. אפשר לנסות שוב בכל רגע.' });
          return;
        }
      }

      if (!auth.user) {
        evaluateOffer();
        return;
      }

      try {
        const headers = await authHeader();
        const res = await fetch(`/api/checks/status?tripId=${encodeURIComponent(trip.id)}`, { headers });
        const data = (await res.json().catch(() => null)) as
          | { status?: string; report?: PreDepartureReport; paidAt?: string | null }
          | null;
        if (data?.status === 'paid' && data.report) {
          setPhase({ kind: 'result', report: data.report, paidAt: data.paidAt ?? null });
          return;
        }
        if (data?.status === 'pending') {
          setPhase({ kind: 'processing', note: 'בודקים מול PayPal ניסיון תשלום קודם…' });
          pollStatus('עוד אין תשובה סופית מ-PayPal על ניסיון תשלום קודם. רעננו את הדף בעוד כמה דקות. אם הבדיקה לא נפתחה, בדקו ב-PayPal אם חויבתם לפני שמשלמים שוב.');
          return;
        }
      } catch {
        /* no answer from the server - treat it as not purchased, the offer still works */
      }
      evaluateOffer();
    })();

    function evaluateOffer() {
      const eligibility = checkOfferEligibility(trip, todayISO());
      if (!eligibility.eligible) {
        setPhase({ kind: 'hidden' });
        return;
      }
      if (!auth.user) {
        setPhase({ kind: 'need-auth' });
        return;
      }
      setPhase({ kind: 'offer' });
    }

    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [auth.ready, auth.user?.id, trip.id, trip.startDate, trip.endDate]);

  /**
   * Back from a login this block asked for. The phase effect above already
   * moves to the offer on its own (auth.user?.id is in its deps), so there is
   * nothing to resume here - only the collapsed section around this block to
   * open, and the one-shot intent to consume so it is not left behind.
   */
  useEffect(() => {
    if (!auth.user) return;
    if (takePendingLogin('predeparture')) openPaidTools();
  }, [auth.user]);

  // Ordinal: every paid plan gets the paid tools, not only the one named 'premium'
  const isPremium = planAtLeast(auth.profile?.plan ?? 'free', 'premium');

  /** An order from our server, or null after saying why not (or after opening an included report). */
  const createOrder = async (): Promise<(StartedOrder & { url: string }) | null> => {
    setBusy(true);
    setError(null);
    gaTrack('checkout_started', { product: 'predeparture-check' });
    try {
      const headers = await authHeader();
      const res = await fetch('/api/checks/create-order', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...headers },
        body: JSON.stringify({ tripId: trip.id }),
      });
      const data = (await res.json().catch(() => null)) as
        | { url: string | null; orderId?: string; purchaseId?: string; error?: string; mode?: string; included?: boolean }
        | null;
      if (data?.url && data.orderId && data.purchaseId) {
        return { url: data.url, orderId: data.orderId, purchaseId: data.purchaseId };
      }
      /*
        Premium: no PayPal and no redirect - the report was already written on the
        server the moment the response came back. A single status query displays it
        immediately, exactly as after a successful PayPal capture - the same display
        mechanism, a different source.
      */
      if (data?.included) {
        setPhase({ kind: 'processing', note: 'מכינים את הדוח…' });
        const statusHeaders = await authHeader();
        const statusRes = await fetch(`/api/checks/status?tripId=${encodeURIComponent(trip.id)}`, {
          headers: statusHeaders,
        });
        const statusData = (await statusRes.json().catch(() => null)) as
          | { status?: string; report?: PreDepartureReport; paidAt?: string | null }
          | null;
        if (statusData?.status === 'paid' && statusData.report) {
          setPhase({ kind: 'result', report: statusData.report, paidAt: statusData.paidAt ?? null });
        } else {
          // Should not happen (the write is synchronous), but if it does, the ordinary poll catches it
          pollStatus();
        }
        return null;
      }
      if (data?.error === 'not-configured') setError('התשלום עדיין לא מוגדר באתר. ממש בקרוב.');
      else if (data?.error === 'already-purchased') setError('הבדיקה כבר נרכשה לטיול הזה.');
      else if (data?.error === 'in-progress') setError('ניסיון תשלום קודם, על הבדיקה או על כרטיס, עוד פתוח. על הלחיצה הזאת לא חויבתם. נסו שוב בעוד כמה דקות.');
      else if (data?.error === 'sandbox-blocked') setError('הרכישה כבויה כרגע באתר החי (מצב בדיקה).');
      else if (data?.error === 'not-eligible') setError('הבדיקה רלוונטית רק בסמוך לתאריך היציאה.');
      else setError('משהו השתבש - נסו שוב עוד רגע.');
    } catch {
      setError('משהו השתבש - נסו שוב עוד רגע.');
    } finally {
      setBusy(false);
    }
    return null;
  };

  /** The plain way: PayPal's own page, or the report at once when the plan includes it. */
  const buy = async () => {
    const order = await createOrder();
    if (order) window.location.assign(order.url);
  };

  const buyButton = (
    <button
      onClick={() => void buy()}
      disabled={busy || offline}
      title={offline ? OFFLINE_HINT : undefined}
      className="rounded-xl bg-sunset px-5 py-2.5 text-sm font-bold text-cream transition hover:bg-sunset-deep disabled:cursor-not-allowed disabled:opacity-50"
    >
      {busy ? 'רגע…' : isPremium ? 'בדיקה לפני הנסיעה · כלול בתוכנית שלכם' : `בדיקה לפני הנסיעה · ${priceLabel()}`}
    </button>
  );

  if (phase.kind === 'hidden' || phase.kind === 'loading') return null;

  return (
    <>
    <PanelSection
      panelKey="predeparture"
      icon="check"
      title="בדיקה לפני הנסיעה"
      ariaLabel="בדיקה לפני הנסיעה"
      /*
        The panel NEVER prints. It used to print when it held a result, which
        put the on-screen card - rounded corners, ring, status line, buttons -
        into the PDF next to the report's own print version. Netanel photographed
        the result: two renderings of the same thing, the screen one clipped at
        the page edge, because a card laid out for a column is not laid out for
        A4.

        The printable version is now a sibling of this panel (below), not a child
        of it, so "what prints" is a separate object from "what is on screen"
        rather than the same markup asked to be both.
      */
      className="print:hidden"
    >
      {mode === 'sandbox' && (
        <div
          data-sandbox-banner
          className="mb-3 rounded-xl bg-sunset px-3 py-2 text-xs font-black text-cream print:hidden"
        >
          ⚠️ מצב בדיקה (sandbox). שום כסף אמיתי לא זז, והתשלום עצמו מדומה.
        </div>
      )}

      {phase.kind === 'result' ? (
        <ResultView report={phase.report} paidAt={phase.paidAt} />
      ) : (
        <div className="rounded-2xl bg-shell p-4 ring-1 ring-night/10">
          {phase.kind === 'need-auth' && (
            /*
              Same dead end as the shared-trip panel next door: a sentence
              naming a button that is off screen on a phone. No resume effect is
              needed here - the phase effect already re-runs on auth.user?.id,
              so signing in moves this straight to the offer.
            */
            <div role="alert">
              <p className="text-sm font-semibold leading-relaxed text-night/70">
                הבדיקה נשמרת בחשבון, כדי שנוכל לשלוח קבלה ושתוכלו לפתוח אותה בכל מכשיר.
                מתחברים פעם אחת ונמשיך מכאן.
              </p>
              {auth.enabled ? (
                <button
                  onClick={() => requestLogin('predeparture')}
                  className="mt-3 rounded-xl bg-sunset px-4 py-2 text-sm font-bold text-cream transition hover:bg-sunset-deep"
                >
                  התחברות והמשך לבדיקה
                </button>
              ) : (
                <p className="mt-1 text-xs font-medium text-night/70">
                  כפתור ההתחברות נמצא למעלה בניווט.
                </p>
              )}
            </div>
          )}

          {phase.kind === 'processing' && <ThinkingIndicator label={phase.note} />}

          {phase.kind === 'notice' && (
            <p className="text-sm font-semibold text-night/70">{phase.message}</p>
          )}

          {phase.kind === 'offer' && (
            <>
              <p className="text-sm font-semibold leading-relaxed text-night/75">
                לפני שיוצאים, עוברים על הטיול פעם אחרונה: כל מקום נבדק מחדש מול הקטלוג שלנו, רשומות
                הכשרות נקראות שוב עם הפרטים העדכניים, סגירות ואירועים מותאמים לתאריכים המדויקים
                שלכם, וסדר הימים נבדק שהוא הגיוני. בסוף מקבלים מסמך אחד נקי לשמור.
              </p>
              {isPremium || offline ? (
                <div className="mt-3 flex flex-wrap items-center gap-3">
                  {buyButton}
                  <span className="text-xs font-medium text-night/65">
                    {isPremium ? 'בלי תשלום נוסף' : 'תשלום חד-פעמי, לטיול הזה בלבד'}
                  </span>
                </div>
              ) : (
                <div className="mt-4 max-w-sm">
                  <p className="mb-2.5 text-sm font-bold text-night">
                    {priceLabel()} · <span className="font-medium text-night/70">תשלום חד-פעמי, לטיול הזה בלבד</span>
                  </p>
                  <PayButtons
                    createOrder={createOrder}
                    onApproved={(id) => void settle(id)}
                    onCancel={() => setError('התשלום בוטל ולא חויבתם. אפשר לנסות שוב בכל רגע.')}
                    onFailed={() => setError('החלון של PayPal נסגר לפני שהתשלום הושלם ולא חויבתם. אפשר לנסות שוב.')}
                    fallback={buyButton}
                  />
                </div>
              )}
            </>
          )}

          {error && (
            <p className="mt-2 rounded-xl bg-sunset/10 px-3 py-2 text-xs font-bold text-sunset-deep">{error}</p>
          )}

          {phase.kind === 'offer' && (
            <p className="mt-3 text-[11px] font-medium leading-relaxed text-night/65">
              {isPremium
                ? 'הדוח נפתח מייד. אין תשלום ואין העברה לאתר חיצוני.'
                : 'התשלום מאובטח דרך PayPal. אנחנו לא רואים ולא שומרים פרטי כרטיס. הגישה נפתחת ברגע שהתשלום מאומת אצלנו, לרוב תוך כמה שניות.'}
            </p>
          )}
        </div>
      )}
    </PanelSection>
    {/* The document. Deliberately outside the panel - see the comment there. */}
    {phase.kind === 'result' && <PrintReport report={phase.report} />}
    </>
  );
}

/**
 * What actually goes into the PDF: the route that was checked, with no buttons
 * and no emotional state. Plain block flow, so it lays out on a page instead of
 * inside a column.
 */
function PrintReport({ report }: { report: PreDepartureReport }) {
  return (
    <div className="hidden print:block">
      <h2 className="text-lg font-bold text-night">בדיקה לפני הנסיעה · {report.tripName}</h2>
      <p className="text-xs text-night/70">נבדק ב-{report.generatedAt.slice(0, 10)}</p>
      {report.itinerary.map((day) => (
        <div key={day.dayNumber} className="mt-3">
          <h3 className="text-sm font-bold text-night">
            יום {day.dayNumber} · {day.cityName}
            {day.date ? ` · ${day.date}` : ''}
          </h3>
          <ol className="mt-1 space-y-0.5 text-xs text-night/75">
            {day.stops.map((s, i) => (
              <li key={i}>
                {i + 1}. {s.name}
                {s.mustSee ? ' ★' : ''}
                {s.unknown ? ' (לא בקטלוג יותר)' : ''}
              </li>
            ))}
          </ol>
        </div>
      ))}
    </div>
  );
}

function ResultView({ report, paidAt }: { report: PreDepartureReport; paidAt: string | null }) {
  const clean = report.placesFlagged.length === 0 && report.routeOk && report.calendarFindings.length === 0;
  return (
    <div className="space-y-3">
      <div className="rounded-2xl bg-shell p-4 ring-1 ring-night/10">
        <p className="text-sm font-bold text-night">
          {clean ? '✓ הכול נראה תקין' : 'הבדיקה מצאה כמה דברים לבדוק'}
        </p>
        <p className="mt-1 text-xs font-medium text-night/65">
          נבדק ב-{new Date(report.generatedAt).toLocaleDateString('he-IL', {
            day: 'numeric',
            month: 'short',
            year: 'numeric',
          })}
          {paidAt ? '' : ' (הוענק ידנית)'}
        </p>

        <ul className="mt-3 space-y-1.5 text-sm text-night/75">
          <li>
            {report.placesFlagged.length === 0 ? '✓' : '⚠️'} {report.placesChecked} מקומות נבדקו מול
            הקטלוג
            {report.placesFlagged.length > 0 && ` · ${report.placesFlagged.length} לא נמצאו יותר`}
          </li>
          <li>
            ✓ {report.kosherChecked} רשומות כשרות נקראו מחדש
            {report.kosherChecked > 0 && ' (ראו פירוט למטה, ותמיד לוודא מול המקום)'}
          </li>
          <li>
            {report.calendarFindings.length === 0 ? '✓' : '⚠️'} סגירות ואירועים בתאריכים שלכם
            {report.calendarFindings.length > 0 ? `: ${report.calendarFindings.length} נמצאו` : ': לא נמצא דבר'}
          </li>
          <li>{report.routeOk ? '✓ סדר הימים תקין' : `⚠️ ${report.routeNote}`}</li>
        </ul>

        {report.placesFlagged.length > 0 && (
          <p className="mt-3 rounded-xl bg-sunset/10 px-3 py-2 text-xs font-semibold text-sunset-deep">
            {report.placesFlagged.length} עצירות בטיול כבר לא קיימות בקטלוג שלנו, כדאי לבדוק אותן
            בתוכנית לפני היציאה.
          </p>
        )}

        {report.calendarFindings.length > 0 && (
          <ul className="mt-3 space-y-1.5">
            {report.calendarFindings.map((f) => (
              <li key={`${f.name}-${f.dayNumbers.join(',')}`} className="rounded-xl bg-cream p-2.5 text-xs">
                <span className="font-bold text-night">{f.name}</span>
                <span className="ms-1.5 rounded-full bg-night/[0.06] px-2 py-0.5 font-semibold text-night/70">
                  {f.impact}
                </span>
                <p className="mt-1 font-semibold text-night/70">{f.dates}</p>
                <p className="mt-0.5 text-night/70">{f.note}</p>
              </li>
            ))}
          </ul>
        )}

        {report.kosherNotes.length > 0 && (
          <details className="mt-3">
            <summary className="cursor-pointer text-xs font-bold text-night/70">
              פירוט הכשרות שנקראה מחדש ({report.kosherNotes.length})
            </summary>
            <ul className="mt-1.5 space-y-1.5">
              {report.kosherNotes.map((k) => (
                <li key={`${k.dayNumber}-${k.placeId}`} className="rounded-xl bg-cream p-2.5 text-xs">
                  <span className="font-bold text-night">{k.name}</span>
                  <span className="ms-1.5 text-night/65">יום {k.dayNumber}</span>
                  <p className="mt-1 text-night/70">{k.note}</p>
                </li>
              ))}
            </ul>
          </details>
        )}

        <button
          onClick={() => window.print()}
          className="mt-3 rounded-xl bg-night px-4 py-2 text-xs font-bold text-cream transition hover:bg-night/85 print:hidden"
        >
          שמירה / הדפסה של הדוח
        </button>
      </div>

    </div>
  );
}

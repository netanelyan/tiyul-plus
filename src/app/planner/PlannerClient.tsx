'use client';

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { clientIdHeader } from '@/lib/clientId';
import { trackStep } from '@/lib/events';
import type { DestinationSummary } from '@/lib/types';
import type { Trip, WizardPrefs } from '@/lib/trip/types';
import { useTrip } from '@/lib/trip/TripContext';
import { openTemplate } from '@/lib/trip/generate';
// The template is based on one city's curated itinerary - loaded on click, so the
// screen carries the catalog neither as HTML nor as JS.
import { fetchCities } from '@/lib/trip/cityData';
import ThinkingIndicator from '@/components/ThinkingIndicator';
import ResumeTrips from '@/components/ResumeTrips';
import Flag from '@/components/Flag';
import TravelNotices from '@/components/TravelNotices';
import TripWorkspace from '@/components/TripWorkspace';
import CityCombobox from '@/components/CityCombobox';
import { buildCityOptionsFromSummaries } from '@/lib/citySearch';
import { authHeader } from '@/lib/auth/client';
import { PARTY_LABELS } from '@/lib/trip/label';
import { confirmSevere, severeAmong } from '@/lib/severeWarnings';

/**
 * Keeps the open trip in the URL, so a refresh returns to it - the same contract
 * as `writeTripParam` in AgentWorkspace. `replaceState`, so Back still leaves
 * the planner instead of stepping through its own states.
 */
function writeTripParam(id: string | null) {
  const url = id ? `/planner?trip=${encodeURIComponent(id)}` : '/planner';
  if (window.location.pathname + window.location.search !== url)
    window.history.replaceState(null, '', url);
}

/**
 * The planner: the new-trip screen (buttons as the primary interface) - and the
 * moment a trip exists, exactly the same unified view as /chat (TripWorkspace):
 * itinerary + map + the agent conversation on one screen, over the same Trip object.
 */
export default function PlannerClient({
  summaries,
  shorterDays,
  notices,
  initialSlug,
}: {
  summaries: DestinationSummary[];
  /** Ready-made routes with fewer days when kosher is off, by destination */
  shorterDays: Record<string, number>;
  /** Travel warnings by destination, shown as soon as one is chosen */
  notices: Record<string, string>;
  initialSlug: string;
}) {
  const trip = useTrip();
  const [showWizard, setShowWizard] = useState(false);
  const [aiAck, setAiAck] = useState<string | null>(null);
  /**
   * Whether the open trip was chosen **during this entry**.
   *
   * The same fix as in /chat: `currentTrip` survived in storage from a previous
   * time, so entering /planner landed inside the old trip instead of on the
   * new-trip screen. `?trip=<id>` is the explicit way to continue, and the URL is
   * what holds the screen.
   */
  const [openedHere, setOpenedHere] = useState(false);
  const entry = useRef(false);
  useEffect(() => {
    if (entry.current || !trip.hydrated) return;
    entry.current = true;
    const id = new URLSearchParams(window.location.search).get('trip');
    if (id && trip.trips.some((t) => t.id === id)) {
      trip.setCurrentId(id);
      setOpenedHere(true);
    } else if (trip.currentId) {
      trip.setCurrentId(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [trip.hydrated]);

  // The URL follows the screen: the open trip, or a clean /planner over the "new trip" form
  useEffect(() => {
    if (openedHere) writeTripParam(showWizard ? null : trip.currentId);
  }, [openedHere, showWizard, trip.currentId]);

  /*
    The build button is at the end of a long form, and the trip replaces the form
    in place - so without this the visitor lands past the trip's title, dates and
    share button. Layout effect, so the wrong position is never painted.
  */
  const [builds, setBuilds] = useState(0);
  useLayoutEffect(() => {
    if (builds > 0) window.scrollTo({ top: 0, behavior: 'instant' });
  }, [builds]);

  if (!trip.hydrated) {
    return (
      <div className="rounded-2xl bg-shell p-10 text-center font-semibold text-night/65 ring-1 ring-night/10">
        <ThinkingIndicator label="טוען את הטיולים שלך" className="justify-center" />
      </div>
    );
  }

  if (!openedHere || !trip.currentTrip || showWizard) {
    return (
      <Onboarding
        summaries={summaries}
        shorterDays={shorterDays}
        notices={notices}
        initialSlug={initialSlug}
        onDone={(ack) => {
          setAiAck(ack ?? null);
          setShowWizard(false);
          // The trip was built just now, here - this is the explicit choice to open it
          setOpenedHere(true);
          setBuilds((n) => n + 1);
        }}
        onCancel={openedHere && trip.currentTrip ? () => setShowWizard(false) : undefined}
      />
    );
  }

  return (
    <>
      {/* What the AI understood from the request - one line, dismissible */}
      {aiAck && (
        <div className="rise-in mb-4 flex items-start justify-between gap-3 rounded-xl bg-sunset/10 px-4 py-3 ring-1 ring-sunset/25 print:hidden">
          <p className="whitespace-pre-line text-sm font-semibold leading-relaxed text-night">{aiAck}</p>
          <button
            onClick={() => setAiAck(null)}
            aria-label="סגירה"
            className="shrink-0 text-night/65 transition hover:text-night"
          >
            ✕
          </button>
        </div>
      )}
      <TripWorkspace onNewTrip={() => setShowWizard(true)} />
    </>
  );
}

/* ================= Onboarding: buttons as the primary interface + text for precision ================= */

// Real stages of the request, not a loop of strings: they only advance forwards and
// stop on the last one until the answer comes back - so as not to "promise" progress
// that did not happen.
const AI_STATUSES = ['קורא את הבקשה…', 'בוחר מקומות מהקטלוג…', 'מסדר את הימים לפי מיקום…'];

type Party = 'couple' | 'family' | 'friends' | 'solo';

function Onboarding({
  summaries,
  shorterDays,
  notices,
  initialSlug,
  onDone,
  onCancel,
}: {
  summaries: DestinationSummary[];
  /** Ready-made routes with fewer days when kosher is off, by destination */
  shorterDays: Record<string, number>;
  /** Travel warnings by destination, shown as soon as one is chosen */
  notices: Record<string, string>;
  initialSlug: string;
  onDone: (ack?: string | null) => void;
  onCancel?: () => void;
}) {
  const trip = useTrip();
  const cityOptions = useMemo(
    () => buildCityOptionsFromSummaries(summaries),
    [summaries],
  );
  const [prefs, setPrefs] = useState<WizardPrefs>({
    citySlugs: initialSlug ? [initialSlug] : [],
    totalDays: 4,
    pace: 'relaxed',
    tripType: 'combined',
    shopping: 'normal',
    kosherOnly: false,
  });
  const [party, setParty] = useState<Party | null>(null);
  const [notes, setNotes] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [statusIdx, setStatusIdx] = useState(0);

  // The status advances during generation - so the button does not feel frozen
  useEffect(() => {
    if (!loading) return;
    setStatusIdx(0);
    const t = setInterval(
      () => setStatusIdx((i) => Math.min(i + 1, AI_STATUSES.length - 1)),
      2500,
    );
    return () => clearInterval(t);
  }, [loading]);

  const toggleCity = (slug: string) =>
    setPrefs((p) => ({
      ...p,
      citySlugs: p.citySlugs.includes(slug)
        ? p.citySlugs.filter((s) => s !== slug)
        : [...p.citySlugs, slug],
    }));

  const canGenerate = prefs.citySlugs.length > 0 && !loading;

  async function generate() {
    if (!canGenerate) return;
    const severe = severeAmong(prefs.citySlugs);
    if (severe.length > 0 && !(await confirmSevere(severe))) return;
    trackStep('trip_started');
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/generate-trip', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          // A browser identifier - so the anonymous quota is not counted against a
          // mobile carrier's shared IP. See lib/clientId.ts.
          ...clientIdHeader(),
          ...(await authHeader()),
        },
        body: JSON.stringify({
          prefs,
          party,
          notes: notes.trim(),
          ...(severe.length > 0 ? { warningConfirmed: true } : {}),
        }),
      });
      const data = (await res.json()) as {
        trip?: Trip;
        understood?: string;
        notice?: string;
        error?: string;
      };
      if (!data.trip) {
        setError(data.error ?? 'משהו השתבש בדרך. נסו שוב עוד רגע');
        return;
      }
      trip.createTripFrom(data.trip);
      // `notice` arrives when the daily quota ran out and the free text was not read -
      // stated in the same banner, because a trip silently built only in part looks
      // like a bug
      onDone([data.understood, data.notice].filter(Boolean).join('\n') || null);
    } catch {
      setError('לא הצלחנו להתחבר לשרת. בדקו את החיבור ונסו שוב');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div>
      {onCancel && (
        <button onClick={onCancel} className="mb-4 text-sm font-semibold text-sunset-deep transition hover:underline">
          → חזרה לטיול הנוכחי
        </button>
      )}

      <section className="rise-in rounded-3xl bg-shell p-6 ring-1 ring-night/10 sm:p-8">
        <h1 className="display text-3xl text-night">בונים טיול חדש</h1>
        <p className="mt-1.5 max-w-2xl leading-relaxed text-night/70">
          בוחרים לאן ומה חשוב, ואם רוצים, מוסיפים כמה מילים לדיוק. הכול ניתן לעריכה אחר כך.
        </p>

        {/* ---- 1. Where to? ---- */}
        <div className="mt-6">
          <div className="text-sm font-bold text-night">
            לאן? <span className="font-medium text-night/65">(אפשר כמה ערים)</span>
          </div>
          <div className="mt-3">
            <CityCombobox
              options={cityOptions}
              citySlugs={prefs.citySlugs}
              onToggle={toggleCity}
            />
          </div>
          <TravelNotices
            live
            className="mt-3"
            notices={[...new Set(prefs.citySlugs.flatMap((s) => notices[s] ?? []))]}
          />
          {prefs.citySlugs.length > 1 && (
            <div className="mt-2 text-xs font-medium text-night/65">
              טיול רב-עירוני: {prefs.citySlugs.length} ערים, הימים יתחלקו ביניהן
            </div>
          )}
        </div>

        {/* ---- 2. Core settings - all buttons ---- */}
        <div className="mt-7 grid gap-x-8 gap-y-5 sm:grid-cols-2 lg:grid-cols-3">
          <div>
            <div className="text-sm font-semibold text-night/70">כמה ימים?</div>
            <div className="mt-2 flex items-center gap-2">
              <button
                onClick={() => setPrefs((p) => ({ ...p, totalDays: Math.max(1, p.totalDays - 1) }))}
                disabled={prefs.totalDays <= 1}
                aria-label="פחות ימים"
                className="flex h-10 w-10 items-center justify-center rounded-xl bg-night/5 text-lg font-bold text-night/70 transition hover:bg-night/10 disabled:opacity-30"
              >
                −
              </button>
              <div className="w-12 text-center text-lg font-bold text-night" aria-live="polite">
                {prefs.totalDays}
              </div>
              <button
                onClick={() => setPrefs((p) => ({ ...p, totalDays: Math.min(21, p.totalDays + 1) }))}
                disabled={prefs.totalDays >= 21}
                aria-label="עוד ימים"
                className="flex h-10 w-10 items-center justify-center rounded-xl bg-night/5 text-lg font-bold text-night/70 transition hover:bg-night/10 disabled:opacity-30"
              >
                +
              </button>
            </div>
          </div>

          <div>
            <div className="text-sm font-semibold text-night/70">מי נוסע?</div>
            <Seg
              options={[
                { v: 'couple', l: 'זוג' },
                { v: 'family', l: 'משפחה' },
                { v: 'friends', l: 'חברים' },
                { v: 'solo', l: PARTY_LABELS.solo },
              ]}
              value={party ?? ''}
              onChange={(v) => setParty((cur) => (cur === v ? null : (v as Party)))}
            />
          </div>

          <div>
            <div className="text-sm font-semibold text-night/70">קצב</div>
            <Seg
              options={[
                { v: 'relaxed', l: 'רגוע' },
                { v: 'packed', l: 'דחוס' },
              ]}
              value={prefs.pace}
              onChange={(v) => setPrefs((p) => ({ ...p, pace: v as WizardPrefs['pace'] }))}
            />
          </div>

          <div>
            <div className="text-sm font-semibold text-night/70">סגנון</div>
            <Seg
              options={[
                { v: 'city', l: 'עירוני' },
                { v: 'nature', l: 'טבע' },
                { v: 'combined', l: 'משולב' },
              ]}
              value={prefs.tripType}
              onChange={(v) => setPrefs((p) => ({ ...p, tripType: v as WizardPrefs['tripType'] }))}
            />
          </div>

          <div>
            <div className="text-sm font-semibold text-night/70">שופינג</div>
            <Seg
              options={[
                { v: 'more', l: 'יותר' },
                { v: 'normal', l: 'רגיל' },
                { v: 'less', l: 'פחות' },
              ]}
              value={prefs.shopping}
              onChange={(v) => setPrefs((p) => ({ ...p, shopping: v as WizardPrefs['shopping'] }))}
            />
          </div>

          <div>
            <div className="text-sm font-semibold text-night/70">כשר</div>
            <button
              onClick={() => setPrefs((p) => ({ ...p, kosherOnly: !p.kosherOnly }))}
              aria-pressed={prefs.kosherOnly}
              className={`mt-2 w-full rounded-xl px-3 py-2 text-sm font-semibold transition ${
                prefs.kosherOnly
                  ? 'bg-sunset text-cream'
                  : 'bg-night/5 text-night/70 hover:bg-night/10'
              }`}
            >
              {prefs.kosherOnly ? '✓ ' : ''}ארוחה כשרה בכל יום
            </button>
          </div>
        </div>

        {/* ---- 3. Free text - optional ---- */}
        <div className="mt-7">
          <label htmlFor="refine-notes" className="text-sm font-semibold text-night/70">
            רוצים לדייק? ספרו לנו עוד <span className="font-medium text-night/65">(לא חובה)</span>
          </label>
          <textarea
            id="refine-notes"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            onKeyDown={(e) => {
              if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') generate();
            }}
            rows={2}
            disabled={loading}
            placeholder="למשל: בלי מוזיאונים, הילדים בני 4 ו-7, אוהבים גלידה"
            className="mt-2 w-full resize-none rounded-xl bg-night/5 px-4 py-3 text-base sm:text-sm leading-relaxed text-night outline-none ring-1 ring-night/10 transition placeholder:text-night/65 focus:bg-shell focus:ring-2 focus:ring-sunset disabled:opacity-60"
          />
        </div>

        {error && (
          <p className="mt-3 rounded-xl bg-sunset/10 px-4 py-2.5 text-sm font-semibold text-sunset-deep">
            {error}
          </p>
        )}

        {/* ---- 4. The single CTA ---- */}
        <div className="mt-5 flex flex-wrap items-center gap-3">
          <button
            onClick={generate}
            disabled={!canGenerate}
            className="w-full rounded-xl bg-sunset px-6 py-3.5 text-lg font-bold text-cream transition hover:bg-sunset-deep disabled:opacity-40 sm:w-auto sm:min-w-72"
          >
            {loading ? (
              <span className="flex items-center justify-center gap-2.5">
                <span className="h-4 w-4 shrink-0 animate-spin rounded-full border-2 border-cream/40 border-t-cream" />
                <span className="text-base font-semibold">{AI_STATUSES[statusIdx]}</span>
              </span>
            ) : (
              'תבנו לי את הטיול'
            )}
          </button>
          {prefs.citySlugs.length === 0 && (
            <span className="text-xs font-semibold text-night/65">בחרו לפחות עיר אחת</span>
          )}
        </div>

        {/* A visible option to continue an existing trip - beside building, never instead of it */}
        <ResumeTrips className="mx-auto mt-7" />
      </section>

      {/* ---- 3. Tertiary: ready-made templates ---- */}
      <section className="mt-8">
        <h2 className="text-sm font-bold text-night/65">או מתחילים ממסלול מוכן</h2>
        <div className="mt-3 flex gap-3 overflow-x-auto pb-2">
          {summaries.map((d) => (
            <button
              key={d.slug}
              onClick={async () => {
                const severe = severeAmong([d.slug]);
                if (severe.length > 0 && !(await confirmSevere(severe))) return;
                // Kashrut comes from the toggle chosen above - with no choice there are no kosher places
                const [full] = await fetchCities([d.slug]);
                if (!full) return;
                trip.createTripFrom(openTemplate(full, { kosher: prefs.kosherOnly }));
                onDone();
              }}
              className={`card-pop w-36 shrink-0 rounded-2xl bg-shell p-4 text-start ring-1 transition ${
                d.slug === initialSlug ? 'ring-2 ring-sunset' : 'ring-night/10'
              }`}
            >
              <div><Flag flag={d.flag} label={d.name} size="lg" /></div>
              <div className="mt-1 truncate font-bold text-night">{d.name}</div>
              <div className="text-xs font-medium text-night/65">{(!prefs.kosherOnly && shorterDays[d.slug]) || d.days} ימים</div>
            </button>
          ))}
          <button
            onClick={() => {
              trip.createTrip('הטיול שלי');
              onDone();
            }}
            className="card-pop flex w-36 shrink-0 flex-col justify-center rounded-2xl bg-shell p-4 text-start ring-1 ring-night/10"
          >
            <div className="text-xl text-night/65">+</div>
            <div className="mt-1 font-bold text-night/70">טיול ריק</div>
            <div className="text-xs font-medium text-night/65">אבנה לבד</div>
          </button>
        </div>
      </section>
    </div>
  );
}

function Seg({
  options,
  value,
  onChange,
}: {
  options: { v: string; l: string }[];
  value: string;
  onChange: (v: string) => void;
}) {
  return (
    <div className="mt-2 flex gap-1.5">
      {options.map((o) => (
        <button
          key={o.v}
          onClick={() => onChange(o.v)}
          className={`flex-1 rounded-xl px-2 py-2 text-sm font-semibold transition ${
            value === o.v ? 'bg-sunset text-cream' : 'bg-night/5 text-night/70 hover:bg-night/10'
          }`}
        >
          {o.l}
        </button>
      ))}
    </div>
  );
}

'use client';

import Link from 'next/link';
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { clientIdHeader } from '@/lib/clientId';
import { trackStep } from '@/lib/events';
import type { DestinationSummary } from '@/lib/types';
import type { Trip, TripPreferences, WizardPrefs } from '@/lib/trip/types';
import { useTrip } from '@/lib/trip/TripContext';
import { openTemplate } from '@/lib/trip/generate';
// The template is based on one city's curated itinerary - loaded on click, so the
// screen carries the catalog neither as HTML nor as JS.
import { fetchCities } from '@/lib/trip/cityData';
import ThinkingIndicator from '@/components/ThinkingIndicator';
import ResumeTrips from '@/components/ResumeTrips';
import CatalogImage from '@/components/CatalogImage';
import { ChatIcon, ChevronIcon, PinIcon } from '@/components/trip/icons';
import ImportMapModal from '@/components/ImportMapModal';
import { saveExplored } from '@/lib/explore/storage';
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
  /** Asked in the folded part only, and stored on the trip for the agent. Unset means nobody said. */
  const [budget, setBudget] = useState<TripPreferences['budget']>();
  const [shabbat, setShabbat] = useState(false);
  const [importing, setImporting] = useState(false);
  const [more, setMore] = useState(false);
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
      trip.createTripFrom({
        ...data.trip,
        preferences: {
          ...data.trip.preferences,
          ...(budget ? { budget } : {}),
          ...(shabbat ? { shabbatAware: true } : {}),
        },
      });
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

      {/*
        Four questions, and the rest behind one line. The form asked nine things at the same
        weight, so the only one that matters (where) looked no more important than shopping. What
        is folded away keeps its answer in view, so nobody has to open it to know what they get.
      */}
      <section className="rise-in mx-auto max-w-2xl">
        <h1 className="display text-4xl text-night sm:text-5xl">בונים טיול חדש</h1>
        <p className="mt-2 leading-relaxed text-night/70">
          עונים על כמה שאלות ומקבלים מסלול יום אחרי יום. אפשר לשנות הכול אחר כך.
        </p>
        {/* The other two ways in. They had a page of their own, with a second copy of this form. */}
        <div className="mt-4 flex flex-wrap gap-2">
          <Link href="/chat" className={OTHER_WAY}>
            <ChatIcon className="h-4 w-4" /> לכתוב לסוכן
          </Link>
          <button type="button" onClick={() => setImporting(true)} className={OTHER_WAY}>
            <PinIcon className="h-4 w-4" /> לייבא מ-My Maps
          </button>
        </div>
        <ImportMapModal
          open={importing}
          onClose={() => setImporting(false)}
          onImported={(dest, imported) => {
            saveExplored(dest);
            trip.createTripFrom(imported);
            onDone();
          }}
        />

        <div className="mt-8">
          <p className={QUESTION}>
            לאן? <span className="text-sm font-medium text-night/65">אפשר כמה ערים</span>
          </p>
          <div className="mt-3">
            <CityCombobox options={cityOptions} citySlugs={prefs.citySlugs} onToggle={toggleCity} />
          </div>
          <TravelNotices
            live
            className="mt-3"
            notices={[...new Set(prefs.citySlugs.flatMap((s) => notices[s] ?? []))]}
          />
          {prefs.citySlugs.length > 1 && (
            <p className="mt-2 text-sm text-night/65">
              {prefs.citySlugs.length} ערים, והימים יתחלקו ביניהן
            </p>
          )}
        </div>

        <div className="mt-8 divide-y divide-night/10 border-y border-night/10">
          <Row label="כמה ימים?">
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setPrefs((p) => ({ ...p, totalDays: Math.max(1, p.totalDays - 1) }))}
                disabled={prefs.totalDays <= 1}
                aria-label="פחות ימים"
                className={STEP}
              >
                −
              </button>
              <div className="w-12 text-center text-xl font-bold text-night" aria-live="polite">
                {prefs.totalDays}
              </div>
              <button
                type="button"
                onClick={() => setPrefs((p) => ({ ...p, totalDays: Math.min(21, p.totalDays + 1) }))}
                disabled={prefs.totalDays >= 21}
                aria-label="עוד ימים"
                className={STEP}
              >
                +
              </button>
            </div>
          </Row>
          <Row label="מי נוסע?">
            <Seg
              label="מי נוסע"
              options={[
                { v: 'couple', l: 'זוג' },
                { v: 'family', l: 'משפחה' },
                { v: 'friends', l: 'חברים' },
                { v: 'solo', l: PARTY_LABELS.solo },
              ]}
              value={party ?? ''}
              onChange={(v) => setParty((cur) => (cur === v ? null : (v as Party)))}
            />
          </Row>
          <Row label="אוכל כשר?">
            <Seg
              label="אוכל כשר"
              options={[
                { v: 'no', l: 'לא חובה' },
                { v: 'yes', l: 'ארוחה כשרה בכל יום' },
              ]}
              value={prefs.kosherOnly ? 'yes' : 'no'}
              onChange={(v) => setPrefs((p) => ({ ...p, kosherOnly: v === 'yes' }))}
            />
          </Row>

          <div>
            <button
              type="button"
              onClick={() => setMore((v) => !v)}
              aria-expanded={more}
              aria-controls="planner-more"
              className="flex min-h-16 w-full items-center gap-4 text-start"
            >
              <span className="min-w-0 flex-1">
                <span className="block font-semibold text-night">קצב, סגנון, תקציב ושבת</span>
                <span className="mt-0.5 block text-sm text-night/65">
                  {[PACE, STYLE, SHOPPING]
                    .map((list, k) => {
                      const value = [prefs.pace, prefs.tripType, prefs.shopping][k];
                      return list.find((o) => o.v === value)?.summary;
                    })
                    .concat(BUDGET.find((o) => o.v === budget)?.summary, shabbat ? 'שומרי שבת' : undefined)
                    .filter(Boolean)
                    .join(' · ')}
                </span>
              </span>
              <ChevronIcon
                className={`h-5 w-5 text-night/65 transition-transform ${more ? 'rotate-180' : ''}`}
              />
            </button>
            <div id="planner-more" className={more ? 'divide-y divide-night/10 border-t border-night/10' : 'hidden'}>
              <Row label="קצב">
                <Seg
                  label="קצב"
                  options={PACE}
                  value={prefs.pace}
                  onChange={(v) => setPrefs((p) => ({ ...p, pace: v as WizardPrefs['pace'] }))}
                />
              </Row>
              <Row label="סגנון">
                <Seg
                  label="סגנון"
                  options={STYLE}
                  value={prefs.tripType}
                  onChange={(v) => setPrefs((p) => ({ ...p, tripType: v as WizardPrefs['tripType'] }))}
                />
              </Row>
              <Row label="קניות">
                <Seg
                  label="קניות"
                  options={SHOPPING}
                  value={prefs.shopping}
                  onChange={(v) => setPrefs((p) => ({ ...p, shopping: v as WizardPrefs['shopping'] }))}
                />
              </Row>
              <Row label="תקציב">
                <Seg
                  label="תקציב"
                  options={BUDGET}
                  value={budget ?? ''}
                  onChange={(v) => setBudget((cur) => (cur === v ? undefined : (v as TripPreferences['budget'])))}
                />
              </Row>
              <Row label="שמירת שבת">
                <Seg
                  label="שמירת שבת"
                  options={[
                    { v: 'no', l: 'לא' },
                    { v: 'yes', l: 'כן' },
                  ]}
                  value={shabbat ? 'yes' : 'no'}
                  onChange={(v) => setShabbat(v === 'yes')}
                />
              </Row>
            </div>
          </div>
        </div>

        <div className="mt-8">
          <label htmlFor="refine-notes" className={QUESTION}>
            עוד משהו שכדאי לדעת?{' '}
            <span className="text-sm font-medium text-night/65">לא חובה</span>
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
            className="mt-3 w-full resize-none rounded-2xl bg-shell px-4 py-3 text-base leading-relaxed text-night outline-none ring-1 ring-night/15 transition placeholder:text-night/65 focus:ring-2 focus:ring-sunset disabled:opacity-60"
          />
        </div>

        {error && (
          <p role="alert" className="mt-3 rounded-xl bg-sunset/10 px-4 py-2.5 text-sm font-semibold text-sunset-deep">
            {error}
          </p>
        )}

        <div className="mt-6 flex flex-wrap items-center gap-x-4 gap-y-2">
          <button
            onClick={generate}
            disabled={!canGenerate}
            className="min-h-14 w-full rounded-full bg-sunset px-8 text-lg font-bold text-cream transition hover:bg-sunset-deep disabled:opacity-40 sm:w-auto sm:min-w-72"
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
            <span className="text-sm font-medium text-night/65">קודם בוחרים לאן</span>
          )}
        </div>

        {/* A visible option to continue an existing trip - beside building, never instead of it */}
        <ResumeTrips className="mt-10" />
      </section>

      {/* ---- Ready-made routes ---- */}
      <section className="mt-16">
        <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
          <h2 className="display text-2xl text-night">או מתחילים ממסלול מוכן</h2>
          <button
            type="button"
            onClick={() => {
              trip.createTrip('הטיול שלי');
              onDone();
            }}
            className="min-h-10 text-sm font-semibold text-sunset-deep underline-offset-4 transition hover:underline"
          >
            מעדיפים לבנות לבד? פותחים טיול ריק
          </button>
        </div>
        <div className="mt-4 flex gap-4 overflow-x-auto pb-3">
          {summaries.map((d) => (
            <button
              key={d.slug}
              type="button"
              onClick={async () => {
                const severe = severeAmong([d.slug]);
                if (severe.length > 0 && !(await confirmSevere(severe))) return;
                // Kashrut comes from the toggle chosen above - with no choice there are no kosher places
                const [full] = await fetchCities([d.slug]);
                if (!full) return;
                trip.createTripFrom(openTemplate(full, { kosher: prefs.kosherOnly }));
                onDone();
              }}
              className="group w-40 shrink-0 text-start"
            >
              <span
                className={`relative block h-28 overflow-hidden rounded-xl bg-night/5 ${
                  d.slug === initialSlug ? 'ring-2 ring-sunset ring-offset-2 ring-offset-cream' : ''
                }`}
              >
                {d.photo && (
                  <CatalogImage
                    src={d.photo}
                    alt=""
                    sizes="200px"
                    className="transition duration-500 group-hover:scale-[1.03]"
                  />
                )}
              </span>
              <span className="mt-2 block truncate font-bold text-night">{d.name}</span>
              <span className="block text-sm text-night/65">
                {(!prefs.kosherOnly && shorterDays[d.slug]) || d.days} ימים
              </span>
            </button>
          ))}
        </div>
      </section>
    </div>
  );
}

const QUESTION = 'block text-lg font-bold text-night';
const STEP =
  'flex h-11 w-11 items-center justify-center rounded-full text-xl font-semibold text-night ring-1 ring-night/20 transition hover:ring-night/50 disabled:opacity-30';

/** The folded questions: the option on the button, and what the closed line says about it */
const PACE = [
  { v: 'relaxed', l: 'רגוע', summary: 'קצב רגוע' },
  { v: 'packed', l: 'דחוס', summary: 'קצב דחוס' },
];
const STYLE = [
  { v: 'city', l: 'עירוני', summary: 'עירוני' },
  { v: 'nature', l: 'טבע', summary: 'טבע' },
  { v: 'combined', l: 'משולב', summary: 'עיר וטבע' },
];
const SHOPPING = [
  { v: 'more', l: 'יותר', summary: 'הרבה קניות' },
  { v: 'normal', l: 'רגיל', summary: 'קניות במידה רגילה' },
  { v: 'less', l: 'פחות', summary: 'מעט קניות' },
];
const BUDGET = [
  { v: 'low', l: 'חסכוני', summary: 'תקציב חסכוני' },
  { v: 'medium', l: 'רגיל', summary: 'תקציב רגיל' },
  { v: 'high', l: 'מפנק', summary: 'תקציב מפנק' },
];
const OTHER_WAY =
  'inline-flex min-h-11 items-center gap-2 rounded-full px-4 text-sm font-semibold text-night/75 ring-1 ring-night/15 transition hover:text-night hover:ring-night/40';

/** One question and its answers on a line; on a phone the answers drop under it */
function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 py-3.5">
      <span className="font-semibold text-night">{label}</span>
      {children}
    </div>
  );
}

function Seg({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: { v: string; l: string }[];
  value: string;
  onChange: (v: string) => void;
}) {
  return (
    <div role="group" aria-label={label} className="flex flex-wrap gap-2">
      {options.map((o) => (
        <button
          key={o.v}
          type="button"
          aria-pressed={value === o.v}
          onClick={() => onChange(o.v)}
          className={`min-h-11 rounded-full px-4 text-sm font-semibold ring-1 transition ${
            value === o.v
              ? 'bg-night text-cream ring-night'
              : 'text-night/75 ring-night/15 hover:text-night hover:ring-night/40'
          }`}
        >
          {o.l}
        </button>
      ))}
    </div>
  );
}

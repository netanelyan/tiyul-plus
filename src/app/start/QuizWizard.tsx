'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { fetchCities } from '@/lib/trip/cityData';
import { trackStep } from '@/lib/events';
import { useTrip } from '@/lib/trip/TripContext';
import { generateTrip } from '@/lib/trip/generate';
import type { TripPreferences, WizardPrefs } from '@/lib/trip/types';
import type { CityOption } from '@/lib/citySearch';
import CityCombobox from '@/components/CityCombobox';
import TransitionPanel from '@/components/TransitionPanel';
import { PARTY_LABELS } from '@/lib/trip/label';

import { hePrefix } from '@/lib/hebrew';
import { confirmSevere, severeAmong } from '@/lib/severeWarnings';
/**
 * A guided structured questionnaire: a few simple steps that collect the trip's
 * basics per the existing preferences model (WizardPrefs + TripPreferences) -
 * and finally build a real trip with generateTrip (the same wizard/planner
 * logic, keyless) and land in the planner view. Kosher/Shabbat are equal,
 * optional preferences, not emphasized.
 */

type City = CityOption;
type Party = 'couple' | 'family' | 'friends' | 'solo';

const PARTY = (['couple', 'family', 'friends', 'solo'] as const).map((v) => ({
  v,
  label: PARTY_LABELS[v],
}));
const VIBE: { v: WizardPrefs['tripType']; label: string; hint: string }[] = [
  { v: 'city', label: 'עירוני', hint: 'מוזיאונים, אוכל, קניות' },
  { v: 'nature', label: 'טבע', hint: 'נופים, הרים, אגמים' },
  { v: 'combined', label: 'משולב', hint: 'קצת מהכול' },
];
// The Hebrew values match generateTrip's regex (targetTagsFromPreferences)
/*
  The nature interest is not offered here: it is already one of the three trip
  types a step earlier, so
  offering it again as an interest asked the same question twice in adjacent
  rows. The trip type is the stronger signal of the two - it drives the day
  packing, not just a tag boost.
*/
const INTERESTS = ['היסטוריה', 'אמנות', 'אוכל', 'חיי לילה', 'רומנטי', 'משפחה'];
const BUDGET = [
  { v: 'low', label: 'חסכוני' },
  { v: 'medium', label: 'רגיל' },
  { v: 'high', label: 'מפנק' },
];
const PACE = [
  { v: 'relaxed', label: 'רגוע' },
  { v: 'packed', label: 'דחוס' },
];
const SHOPPING = [
  { v: 'less', label: 'פחות' },
  { v: 'normal', label: 'רגיל' },
  { v: 'more', label: 'יותר' },
];

const STEPS = ['לאן', 'כמה ומי', 'סוג הטיול', 'תקציב וקצב', 'העדפות'];

function Choice({
  label,
  hint,
  active,
  onClick,
}: {
  label: string;
  hint?: string;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={`rounded-2xl px-4 py-2.5 text-sm font-semibold ring-1 transition ${
        active
          ? 'bg-sunset text-cream ring-sunset'
          : 'bg-shell text-night/65 ring-night/15 hover:ring-sunset/40'
      }`}
    >
      {label}
      {hint && (
        <span className={`mt-0.5 block text-xs font-normal ${active ? 'text-cream/80' : 'text-night/65'}`}>
          {hint}
        </span>
      )}
    </button>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <div className="mb-2 text-sm font-bold text-night">{label}</div>
      {children}
    </div>
  );
}

function tripName(citySlugs: string[], cities: City[]): string {
  const chosen = cities.filter((c) => citySlugs.includes(c.slug));
  if (chosen.length === 0) return 'הטיול שלי';
  if (chosen.length === 1) return `טיול ${hePrefix('ל', chosen[0].name)}`;
  const countries = [...new Set(chosen.map((c) => c.country))];
  if (countries.length === 1) return `טיול ${hePrefix('ל', countries[0])}`;
  return `טיול ${hePrefix('ל', chosen.map((c) => c.name).join(' + '))}`;
}

export default function QuizWizard({ cities }: { cities: City[] }) {
  const router = useRouter();
  const trip = useTrip();
  const [step, setStep] = useState(0);
  const [building, setBuilding] = useState(false);

  const [citySlugs, setCitySlugs] = useState<string[]>([]);
  const [totalDays, setTotalDays] = useState(4);
  const [party, setParty] = useState<Party | ''>('');
  const [tripType, setTripType] = useState<WizardPrefs['tripType']>('combined');
  const [interests, setInterests] = useState<string[]>([]);
  /*
    Defaults to the middle option, like pace and shopping directly beside it.
    It was the only one of the three that started unset, so the row read as
    unanswered next to two that were already answered - and a traveller who
    skipped it got no budget signal at all rather than the neutral one.
    Clicking the active chip still clears it, so "no preference" stays
    reachable.
  */
  const [budget, setBudget] = useState<TripPreferences['budget'] | ''>('medium');
  const [pace, setPace] = useState<WizardPrefs['pace']>('relaxed');
  const [shopping, setShopping] = useState<WizardPrefs['shopping']>('normal');
  const [kosher, setKosher] = useState(false);
  const [shabbat, setShabbat] = useState(false);

  const toggleCity = (slug: string) =>
    setCitySlugs((cur) => (cur.includes(slug) ? cur.filter((s) => s !== slug) : [...cur, slug]));
  const toggleInterest = (v: string) =>
    setInterests((cur) => (cur.includes(v) ? cur.filter((x) => x !== v) : [...cur, v]));

  const canNext = step === 0 ? citySlugs.length > 0 : true;
  const isLast = step === STEPS.length - 1;

  const finish = async () => {
    const severe = severeAmong(citySlugs);
    if (severe.length > 0 && !(await confirmSevere(severe))) return;
    setBuilding(true);
    // Only the chosen cities - the wizard ranks places only within them
    const chosen = await fetchCities(citySlugs);
    if (chosen.length === 0) {
      setBuilding(false);
      return;
    }
    const prefs: WizardPrefs = {
      citySlugs,
      totalDays,
      pace,
      tripType,
      shopping,
      kosherOnly: kosher,
    };
    const preferences: TripPreferences = {
      pace,
      shopping,
      ...(party ? { party } : {}),
      ...(budget ? { budget } : {}),
      ...(kosher ? { kosher: true } : {}),
      ...(shabbat ? { shabbatAware: true } : {}),
      ...(interests.length > 0 ? { interests } : {}),
    };
    const built = generateTrip(prefs, chosen, tripName(citySlugs, cities), preferences);
    trip.createTripFrom(built);
    /*
      Open the trip that was just built, not the planner's new-trip form.
      Sending them to /planner meant five answered screens, a "building your
      trip" button, and then a blank builder pre-filled with the default city -
      their real itinerary was only findable further down, in the small
      "continue an existing trip" list.

      `built.id` rather than reading the context back: createTripFrom stamps
      and stores the trip it is given, so the id is already in hand and there
      is no render to wait for. /chat?trip=<id> is the established way to open
      a specific trip (see AgentWorkspace).

      The other two entry points to /planner are untouched: both are plain
      "start a new trip" links with no trip in hand, so the builder form is
      the right landing for them.
    */
    router.push(`/chat?trip=${encodeURIComponent(built.id)}`);
  };

  return (
    <div className="mt-5 rounded-2xl bg-shell p-5 ring-1 ring-night/10 sm:p-7">
      {/* Progress bar */}
      <div className="mb-5 flex items-center gap-2">
        {STEPS.map((s, i) => (
          <div key={s} className="flex flex-1 flex-col items-center gap-1.5">
            <div
              className={`h-1.5 w-full rounded-full transition ${
                i <= step ? 'bg-sunset' : 'bg-night/10'
              }`}
            />
            <span
              className={`hidden text-[11px] font-semibold sm:block ${
                i === step ? 'text-sunset-deep' : 'text-night/65'
              }`}
            >
              {s}
            </span>
          </div>
        ))}
      </div>

      {/*
        One step at a time, sliding in the direction of travel. The panel keeps
        its own minimum height so the navigation buttons below do not jump
        between a short step and a tall one.
      */}
      {/*
          The floor stops the box collapsing between steps of different
          heights, but 15rem was well above the shortest step: measured at
          375px, step 1 is 145px of content in a 240px box, i.e. 96px of empty
          panel above the button. 11rem keeps the floor and gives most of that
          back.
        */}
        <TransitionPanel activeIndex={step} className="min-h-[11rem]">
        <Field label="לאן טסים? (אפשר לבחור כמה ערים)">
          <CityCombobox options={cities} citySlugs={citySlugs} onToggle={toggleCity} autoFocus />
          <p className="mt-2 text-xs leading-relaxed text-night/65">
            מקלידים שם עיר או מדינה, או פותחים את השדה ובוחרים מתוך {cities.length} הערים בקטלוג.
            אפשר לבחור כמה, והימים יתחלקו ביניהן.
          </p>
        </Field>

        <div className="space-y-6">
            <Field label="כמה ימים?">
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => setTotalDays((d) => Math.max(1, d - 1))}
                  aria-label="פחות ימים"
                  className="flex h-11 w-11 items-center justify-center rounded-xl bg-night/5 text-xl font-bold text-night/70 transition hover:bg-night/10"
                >
                  −
                </button>
                <span className="w-16 text-center text-xl font-bold text-night" aria-live="polite">
                  {totalDays}
                </span>
                <button
                  type="button"
                  onClick={() => setTotalDays((d) => Math.min(21, d + 1))}
                  aria-label="עוד ימים"
                  className="flex h-11 w-11 items-center justify-center rounded-xl bg-night/5 text-xl font-bold text-night/70 transition hover:bg-night/10"
                >
                  +
                </button>
              </div>
            </Field>
            <Field label="מי נוסע?">
              <div className="flex flex-wrap gap-2">
                {PARTY.map((o) => (
                  <Choice
                    key={o.v}
                    label={o.label}
                    active={party === o.v}
                    onClick={() => setParty(party === o.v ? '' : (o.v as Party))}
                  />
                ))}
              </div>
            </Field>
        </div>

        <div className="space-y-6">
            <Field label="איזה טיול בא לכם?">
              <div className="grid grid-cols-3 gap-2">
                {VIBE.map((o) => (
                  <Choice
                    key={o.v}
                    label={o.label}
                    hint={o.hint}
                    active={tripType === o.v}
                    onClick={() => setTripType(o.v)}
                  />
                ))}
              </div>
            </Field>
            <Field label="מה מעניין אתכם? (אפשר כמה, לא חובה)">
              <div className="flex flex-wrap gap-2">
                {INTERESTS.map((v) => (
                  <Choice key={v} label={v} active={interests.includes(v)} onClick={() => toggleInterest(v)} />
                ))}
              </div>
            </Field>
        </div>

        <div className="space-y-6">
            <Field label="תקציב">
              <div className="flex flex-wrap gap-2">
                {BUDGET.map((o) => (
                  <Choice
                    key={o.v}
                    label={o.label}
                    active={budget === o.v}
                    onClick={() => setBudget(budget === o.v ? '' : (o.v as TripPreferences['budget']))}
                  />
                ))}
              </div>
            </Field>
            <Field label="קצב">
              <div className="flex flex-wrap gap-2">
                {PACE.map((o) => (
                  <Choice key={o.v} label={o.label} active={pace === o.v} onClick={() => setPace(o.v as WizardPrefs['pace'])} />
                ))}
              </div>
            </Field>
            <Field label="שופינג">
              <div className="flex flex-wrap gap-2">
                {SHOPPING.map((o) => (
                  <Choice
                    key={o.v}
                    label={o.label}
                    active={shopping === o.v}
                    onClick={() => setShopping(o.v as WizardPrefs['shopping'])}
                  />
                ))}
              </div>
            </Field>
        </div>

        <div className="space-y-6">
            <Field label="העדפות (אופציונלי)">
              <div className="flex flex-wrap gap-2">
                <Choice label="אוכל כשר" active={kosher} onClick={() => setKosher((v) => !v)} />
                <Choice label="שמירת שבת" active={shabbat} onClick={() => setShabbat((v) => !v)} />
              </div>
              <p className="mt-2 text-xs leading-relaxed text-night/65">
                העדפות שוות ואופציונליות. נכבד אותן בבניית הטיול רק אם תבחרו בהן.
              </p>
            </Field>
            <div className="rounded-xl bg-cream p-4 text-sm leading-relaxed text-night/70">
              נבנה עכשיו טיול של <b>{totalDays} ימים</b>
              {citySlugs.length > 0 && (
                <>
                  {' '}
                  ל<b>{cities.filter((c) => citySlugs.includes(c.slug)).map((c) => c.name).join(' + ')}</b>
                </>
              )}
              , ותיפול ישר לתצוגת המתכנן. הכול ניתן לעריכה אחר כך.
            </div>
        </div>
      </TransitionPanel>

      {/* Navigation */}
      <div className="mt-6 flex items-center justify-between gap-3">
        <button
          type="button"
          onClick={() => setStep((s) => Math.max(0, s - 1))}
          disabled={step === 0 || building}
          className="rounded-xl px-4 py-2.5 text-sm font-semibold text-night/70 transition hover:text-night disabled:opacity-0"
        >
          → הקודם
        </button>
        {isLast ? (
          <button
            type="button"
            onClick={() => void finish()}
            disabled={building}
            className="rounded-xl bg-sunset px-6 py-3 font-bold text-cream transition hover:bg-sunset-deep disabled:opacity-70"
          >
            {building ? 'בונים…' : 'בונים לי טיול ←'}
          </button>
        ) : (
          <button
            type="button"
            onClick={() => {
              if (step === 0) trackStep('trip_started');
              setStep((s) => Math.min(STEPS.length - 1, s + 1));
            }}
            disabled={!canNext}
            className="rounded-xl bg-sunset px-6 py-3 font-bold text-cream transition hover:bg-sunset-deep disabled:bg-sunset/50"
          >
            הבא ←
          </button>
        )}
      </div>
    </div>
  );
}

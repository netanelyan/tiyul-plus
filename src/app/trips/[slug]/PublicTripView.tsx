'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import PlacesMap from '@/components/PlacesMap';
import PlanHero from '@/components/trip/PlanHero';
import ReadStops from '@/components/trip/ReadStops';
import TravelNotices from '@/components/TravelNotices';
import { daysHe } from '@/lib/duration';
import { track } from '@/lib/analytics';
import { useTrip } from '@/lib/trip/TripContext';
import { dayDescription } from '@/lib/trip/dayDescription';
import { travelLeg } from '@/lib/trip/travel';
import { newId } from '@/lib/trip/types';
import { formatRange, tripCost, type CostCity } from '@/lib/trip/cost';
import type { PublicDay } from '@/lib/trip/publicTrip';
import type { Destination, Place } from '@/lib/types';
import EmbedSnippet from '@/components/EmbedSnippet';
import { canonical } from '@/lib/seo/site';
import { confirmSevere, severeAmong } from '@/lib/severeWarnings';

/**
 * The reader's view of a published trip.
 *
 * Presentational: everything it renders arrives as props, already resolved from
 * the catalog on the server. It has no idea who published this and no way to
 * find out - there is no owner field in what it receives.
 *
 * **The cities arrive as props rather than by importing the catalog**, the same
 * rule `SharedTripView` follows: a two-city trip must not ship 4MB of
 * destinations to the browser.
 */
export default function PublicTripView({
  slug,
  days,
  cities,
  month,
  title,
  description,
  stopCount,
  heroPhoto,
  notices,
}: {
  slug: string;
  days: PublicDay[];
  cities: Destination[];
  month: string | null;
  title: string;
  description: string;
  stopCount: number;
  /** The first city's photo at its widest, which only the server knows */
  heroPhoto?: string;
  notices: string[];
}) {
  const trip = useTrip();
  const router = useRouter();
  const [copied, setCopied] = useState(false);

  const destOf = (s: string) => cities.find((c) => c.slug === s);
  const placeOf = (citySlug: string, id: string): Place | undefined =>
    destOf(citySlug)?.places.find((p) => p.id === id);

  const allPlaces: Place[] = useMemo(
    () =>
      days.flatMap((d) =>
        d.placeIds.map((id) => placeOf(d.citySlug, id)).filter((p): p is Place => Boolean(p)),
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [days, cities],
  );

  const center = allPlaces[0] ? { lat: allPlaces[0].lat, lng: allPlaces[0].lng } : { lat: 41.9, lng: 12.5 };

  /*
    The daily spend, from the deterministic cost model - the same arithmetic the
    trip screen runs, on stored published figures. 'mid' is used because this page
    has no traveller to ask: the owner's own budget preference is **not** part of
    the published snapshot, deliberately, so there is nothing personal to read it
    from. The style is stated on screen rather than implied.
  */
  const costCities = useMemo(() => {
    const map: Record<string, CostCity> = {};
    for (const c of cities) map[c.slug] = { name: c.name, dailyCost: c.dailyCost, dailyBudget: c.dailyBudget };
    return map;
  }, [cities]);

  const cost = useMemo(
    () =>
      tripCost(
        { days: days.map((d, i) => ({ id: String(i), citySlug: d.citySlug, placeIds: d.placeIds })) },
        'mid',
        costCities,
      ),
    [days, costCities],
  );

  /*
    The page people reach from a forward, so it is also the one most worth
    forwarding again. The UTM is what lets a visit that came from a WhatsApp chat
    be counted as one - a chat sends no referrer, so without it that traffic is
    indistinguishable from someone typing the address. The canonical tag keeps
    the tagged URL from counting as a second page.
  */
  const whatsAppHref = `https://wa.me/?text=${encodeURIComponent(
    `${title}, בטיול+ 🧳\n${canonical(`/trips/${slug}`)}?utm_source=whatsapp&utm_medium=share&utm_campaign=public_trip`,
  )}`;

  /** Copy this itinerary into the visitor's own planner, as a new editable trip. */
  async function duplicate() {
    const severe = severeAmong(days.map((d) => d.citySlug));
    if (severe.length > 0 && !(await confirmSevere(severe))) return;
    track('share_duplicate', { surface: 'public_trip' });
    const id = newId();
    trip.createTripFrom({
      id,
      // A generated name, not the publisher's - they never gave us one to copy,
      // and the visitor is about to rename it anyway.
      name: title.replace(/ - .*$/, ''),
      citySlugs: cities.map((c) => c.slug),
      createdAt: Date.now(),
      days: days.map((d) => ({ id: newId(), citySlug: d.citySlug, placeIds: [...d.placeIds] })),
    });
    setCopied(true);
    /*
      With the id in the URL. A bare /chat is a clean entry and clears the current
      trip (AgentWorkspace), so the copy just made opened on the empty landing
      screen - the same trap 2026-09's log records for two other flows.
    */
    setTimeout(() => router.push(`/chat?trip=${encodeURIComponent(id)}`), 600);
  }

  return (
    <div className="rise-in">
      <PlanHero
        photo={heroPhoto}
        above="מסלול של מטייל"
        title={title}
        facts={[daysHe(days.length), `${stopCount} עצירות`, month && `נסיעה בחודש ${month}`]
          .filter(Boolean)
          .join(' · ')}
      />
      <TravelNotices notices={notices} className="mt-6" />

      <div className="mt-6 max-w-3xl sm:mt-8">
        <p className="text-lg leading-relaxed text-night/85">{description}</p>
        <div className="mt-5 flex flex-wrap items-center gap-3">
          <button
            onClick={() => void duplicate()}
            disabled={copied}
            className="min-h-12 rounded-full bg-sunset px-7 font-bold text-cream transition hover:bg-sunset-deep disabled:opacity-70"
          >
            {copied ? 'נשמר אצלכם, רגע…' : 'שמירה אצלי ועריכה'}
          </button>
          <a
            href={whatsAppHref}
            target="_blank"
            rel="noopener"
            onClick={() => track('share_whatsapp', { surface: 'public_trip' })}
            className="inline-flex min-h-12 items-center rounded-full px-6 font-bold text-night ring-1 ring-night/20 transition hover:ring-night/50"
          >
            שליחה בוואטסאפ
          </a>
        </div>
        {/*
          Said plainly, near the top, because a reader who does not know what this
          page is will assume it is an editorial recommendation from us.
        */}
        <p className="mt-4 text-sm leading-relaxed text-night/70">
          מטייל בנה את המסלול בטיול+ ובחר לפרסם אותו. כל העצירות מהקטלוג שלנו, והשם והתאריכים
          המדויקים לא מופיעים. כדאי לבדוק שעות פתיחה ומחירים מול המקומות עצמם.
        </p>
      </div>

      <div className="mt-10 grid gap-8 lg:grid-cols-[1.25fr_1fr] lg:gap-12">
        <section aria-label="המסלול על המפה" className="lg:sticky lg:top-20 lg:order-last lg:self-start">
          <div className="h-72 overflow-hidden rounded-2xl ring-1 ring-night/10 sm:h-96 lg:h-[36rem]">
            <PlacesMap center={center} zoom={12} places={allPlaces} />
          </div>
        </section>

        <div className="space-y-10">
        {days.map((d, i) => {
          const dst = destOf(d.citySlug);
          const prev = i > 0 ? days[i - 1] : null;
          const leg =
            prev && prev.citySlug !== d.citySlug
              ? travelLeg(prev.citySlug, d.citySlug, {
                  from: destOf(prev.citySlug),
                  to: destOf(d.citySlug),
                })
              : null;
          return (
            <section key={i}>
              {prev && leg && (
                <p className="mb-6 border-y border-night/15 py-3 text-sm font-semibold text-night/75">
                  מעבר מ{destOf(prev.citySlug)?.name} אל {dst?.name} · {leg.label}
                </p>
              )}
              <h2 className="display text-2xl leading-tight text-night">
                יום {i + 1} · {dst?.name}
              </h2>
              {/*
                Generated from the day's real stops, never a theme somebody
                wrote - the publisher's notes are not in the snapshot at all.
              */}
              <p className="mt-1.5 leading-relaxed text-night/75">
                {dayDescription({ id: String(i), citySlug: d.citySlug, placeIds: d.placeIds }, dst)}
              </p>
              {d.placeIds.length > 0 && (
                <ReadStops
                  places={d.placeIds
                    .map((id) => placeOf(d.citySlug, id))
                    .filter((p): p is Place => Boolean(p))}
                />
              )}
            </section>
          );
        })}
        </div>
      </div>

      {/* ---------- The daily spend ---------- */}
      {cost.lines.length > 0 && (
        <section className="mt-14">
          <h2 className="display text-3xl text-night">כמה עולה יום כזה</h2>
          <p className="mt-2 leading-relaxed text-night/75">
            הוצאה יומית לאדם בסגנון בינוני על תחבורה, אוכל וכניסות. הטיסות והלינה לא כלולות.
          </p>
          <ul className="mt-4 max-w-xl border-t border-night/15 text-night/80">
            {cost.lines.map((l) => (
              <li key={l.citySlug} className="flex flex-wrap items-baseline justify-between gap-2 border-b border-night/15 py-3">
                <span className="font-semibold text-night">{l.cityName}</span>
                {/*
                  The source's own currency, not shekels. Converting would need an
                  exchange rate, and this codebase does not hold one - a made-up
                  rate on an indexable page is exactly the kind of invented number
                  hard rule 2 forbids. Israeli destinations publish in ILS and
                  therefore already read as shekels here.
                */}
                <span dir="ltr" className="font-semibold text-night">
                  {formatRange(l.perDayLow, l.perDayHigh, l.currency)}
                </span>
              </li>
            ))}
          </ul>
          {!cost.complete && (
            <p className="mt-3 text-sm text-night/65">
              לחלק מהערים במסלול אין אצלנו נתוני הוצאה, אז זה לא הסכום המלא.
            </p>
          )}
        </section>
      )}

      {/* ---------- For bloggers ---------- */}
      <EmbedSnippet slug={slug} title={title} className="mt-12" />

      {/* ---------- The invitation ---------- */}
      <div className="mt-12 rounded-2xl bg-night px-6 py-8 text-center sm:py-10">
        <p className="display text-2xl text-cream">רוצים מסלול כזה משלכם?</p>
        <p className="mx-auto mt-2 max-w-md leading-relaxed text-cream/75">
          בוחרים לאן ולכמה ימים, ומקבלים מסלול כזה עם מפה. בחינם ובלי הרשמה.
        </p>
        <div className="mt-4 flex flex-col items-center justify-center gap-2 sm:flex-row">
          <Link
            href="/planner"
            onClick={() => track('share_cta_click', { surface: 'public_trip', element: 'inline' })}
            className="inline-flex min-h-12 items-center rounded-full bg-sunset px-7 font-bold text-cream transition hover:bg-sunset-deep"
          >
            תכננו טיול משלכם, בחינם
          </Link>
          <Link
            href={`/destinations/${cities[0]?.slug ?? ''}`}
            className="inline-flex min-h-12 items-center rounded-full bg-cream/10 px-7 font-bold text-cream ring-1 ring-cream/25 transition hover:bg-cream/15"
          >
            עוד על {cities[0]?.name}
          </Link>
        </div>
      </div>
    </div>
  );
}

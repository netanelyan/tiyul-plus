'use client';

import { outboundAttrs, outboundTarget, placeMapUrl } from '@/lib/outbound';

import { useEffect, useMemo, useRef, useState } from 'react';
import { inHe } from '@/lib/hebrew';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import type { Country, Destination, PlaceCategory } from '@/lib/types';
import { categoryMeta, isKosher } from '@/lib/categories';
import { formatDurationHe } from '@/lib/duration';
import PlacesMap from '@/components/PlacesMap';
import AddToTripButton from '@/components/AddToTripButton';
import PlaceThumb from '@/components/PlaceThumb';
import CardPhoto, { HERO_OVERLAY } from '@/components/CardPhoto';
import Flag from '@/components/Flag';
import KosherBadge from '@/components/KosherBadge';
import KosherNote from '@/components/KosherNote';
import { travelFactTitle } from '@/lib/domestic';
import { daysHe } from '@/lib/duration';
import { track as gaTrack } from '@/lib/analytics';
import { fullRouteTrip } from '@/lib/trip/generate';
import { useTrip } from '@/lib/trip/TripContext';
import { confirmSevere, severeAmong } from '@/lib/severeWarnings';

/** How many places the list opens with. The rest are in the HTML, one tap away. */
const FIRST_PLACES = 8;

type Filter = 'all' | 'kosher' | PlaceCategory;

export default function DestinationClient({
  dest,
  country,
  heading,
}: {
  dest: Destination;
  country: Country;
  /**
   * The page's H1, built on the server by `destinationSnippet` so it matches the
   * search title ("X for Israelis"). Passed in rather than computed here, which
   * would pull the catalog-wide SEO overrides into the client bundle.
   */
  heading: string;
}) {
  const [filter, setFilter] = useState<Filter>('all');
  const [query, setQuery] = useState('');
  const [highlightId, setHighlightId] = useState<string | null>(null);
  const [showAll, setShowAll] = useState(false);
  const listRef = useRef<HTMLDivElement>(null);
  const [focusPlaceId, setFocusPlaceId] = useState<string | null>(null);

  // ?place=<id> comes from the site-wide search. Read from window rather than
  // from useSearchParams on purpose: useSearchParams opts the page out of
  // static prerendering (or forces a Suspense wrapper), and this page must
  // stay static.
  useEffect(() => {
    setFocusPlaceId(new URLSearchParams(window.location.search).get('place'));
  }, []);

  // Scroll to the place picked in search and highlight it
  useEffect(() => {
    if (!focusPlaceId) return;
    if (!dest.places.some((p) => p.id === focusPlaceId)) return;
    setFilter('all');
    setQuery('');
    // The place may be past the first few, and a hidden card cannot be scrolled to
    setShowAll(true);
    setHighlightId(focusPlaceId);
    // Wait for the list to render before scrolling
    const t = setTimeout(() => {
      listRef.current
        ?.querySelector(`[data-place-id="${CSS.escape(focusPlaceId)}"]`)
        ?.scrollIntoView({ block: 'center', behavior: 'smooth' });
    }, 150);
    return () => clearTimeout(t);
  }, [focusPlaceId, dest.places]);

  const usedCategories = useMemo(
    () => [...new Set(dest.places.map((p) => p.category))],
    [dest.places],
  );

  const visiblePlaces = useMemo(() => {
    const byFilter =
      filter === 'all'
        ? dest.places
        : filter === 'kosher'
          ? dest.places.filter((p) => isKosher(p.category))
          : dest.places.filter((p) => p.category === filter);
    const q = query.trim().toLowerCase();
    if (!q) return byFilter;
    // Free-text search within the city: Hebrew name, local name or the description
    return byFilter.filter((p) =>
      [p.name, p.nameLocal, p.description].some((f) => f?.toLowerCase().includes(q)),
    );
  }, [dest.places, filter, query]);

  const hiddenCount = showAll ? 0 : Math.max(0, visiblePlaces.length - FIRST_PLACES);

  function revealAll() {
    const firstNew = visiblePlaces[FIRST_PLACES]?.id;
    setShowAll(true);
    // The button is about to disappear, so focus moves on to the first card it revealed
    requestAnimationFrame(() => {
      if (!firstNew) return;
      listRef.current
        ?.querySelector<HTMLElement>(`[data-place-id="${CSS.escape(firstNew)}"]`)
        ?.focus({ preventScroll: true });
    });
  }

  // City-level facts from the destination, country-level from the country - to the user it is one continuous card.
  const practicalItems: { title: string; text: string }[] = [
    { title: travelFactTitle(dest, 'טיסות מנתב"ג'), text: dest.practical.flights },
    { title: 'ויזה', text: country.practical.visa },
    { title: 'מטבע', text: country.practical.currency },
    { title: 'סים וגלישה', text: country.practical.sim },
    { title: 'תשלומים', text: country.practical.payments },
    { title: 'תחבורה', text: dest.practical.gettingAround },
  ];

  return (
    <div>
      {/* Photo banner */}
      {/*
        The hero photograph is an image layer rather than a `background-image`, so it goes
        through `next/image` like every other catalog photo and is served from our own
        mirror. It keeps `priority` - a hero is the LCP element, and lazy-loading it would
        make the page measurably slower, which is why the cards below it do lazy-load and
        this does not. The gradient is the same value it was as a background layer.

        The two content blocks carry `relative` so they paint above the overlay: the image
        and the overlay are absolutely positioned, and in-flow siblings would otherwise sit
        underneath them.
      */}
      <div className="photo-bg relative overflow-hidden rounded-2xl px-6 py-10 sm:px-10">
        <CardPhoto
          photo={dest.photo}
          priority
          className="absolute inset-0"
          sizes="(min-width: 1152px) 1120px, 100vw"
          overlay={HERO_OVERLAY}
        />
        <div className="relative text-sm font-medium text-cream/70">
          <Link href="/" className="transition hover:text-cream">יעדים</Link> /{' '}
          <Link href={`/countries/${country.slug}`} className="transition hover:text-cream">
            {country.name}
          </Link>{' '}
          / {dest.name}
        </div>
        <div className="relative mt-3 flex flex-wrap items-end justify-between gap-5">
          <div className="max-w-2xl">
            <h1 className="display text-3xl text-cream sm:text-4xl">
              <Flag flag={dest.flag} label={dest.name} size="lg" className="me-2 align-middle" />
              {heading}
              <span className="ms-3 text-lg font-medium text-cream/60">{dest.nameLocal}</span>
            </h1>
            {dest.altSpellings && (
              <p className="mt-1 text-sm font-medium text-cream/70">
                כותבים גם {dest.altSpellings.join(' או ')}
              </p>
            )}
            <p className="mt-4 leading-relaxed text-cream/90">{dest.summary}</p>
            <div className="mt-3 text-sm font-medium text-cream/80">
              עונה מומלצת: {dest.bestSeason}
            </div>
            {dest.editorialRating && (
              <div className="mt-3 inline-flex flex-col gap-0.5 rounded-xl bg-cream/10 px-3 py-2 ring-1 ring-cream/20">
                <div className="text-sm font-bold text-cream">
                  המלצת הצוות: {dest.editorialRating.score.toFixed(1)}/5
                </div>
                <div className="text-xs text-cream/70">{dest.editorialRating.verdict}</div>
                <div className="text-[11px] text-cream/50">
                  דירוג עריכתי של צוות טיול+ - לא ממוצע של ביקורות משתמשים
                </div>
              </div>
            )}
          </div>
          <OpenRouteButton dest={dest} />
        </div>
      </div>

      {/* In-city search - alongside the category filters */}
      <div className="mt-8 max-w-sm">
        <label className="relative block">
          <span className="sr-only">חיפוש מקום ב{dest.name}</span>
          <svg
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            aria-hidden
            className="pointer-events-none absolute inset-y-0 start-3 my-auto text-night/65"
          >
            <circle cx="11" cy="11" r="7" />
            <line x1="16.5" y1="16.5" x2="21" y2="21" />
          </svg>
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={`חיפוש מקום ${inHe(dest.name)}…`}
            className="w-full rounded-2xl border border-night/15 bg-shell py-2.5 pe-4 ps-10 text-sm text-night shadow-inner outline-none transition placeholder:text-night/65 focus:border-sunset/50 focus:ring-4 focus:ring-sunset/15"
          />
        </label>
      </div>

      {/* Filters */}
      <div className="mt-3 flex flex-wrap gap-2">
        <FilterChip active={filter === 'all'} onClick={() => setFilter('all')}>
          הכול ({dest.places.length})
        </FilterChip>
        <FilterChip active={filter === 'kosher'} onClick={() => setFilter('kosher')}>
          רק כשר ({dest.places.filter((p) => isKosher(p.category)).length})
        </FilterChip>
        {usedCategories.map((c) => (
          <FilterChip key={c} active={filter === c} onClick={() => setFilter(c)}>
            {categoryMeta[c].label}
          </FilterChip>
        ))}
      </div>

      {/*
        Map + list. The list scrolls with the page: it used to be a 560px box with
        up to 10,000px of cards inside, which caught every thumb scroll on a phone.
        Beside a long list the map stays in view on desktop.

        Cards past the first few are hidden with CSS rather than left out, so the
        served HTML still carries every place for search engines.
      */}
      <div className="mt-5 grid gap-5 lg:grid-cols-5">
        <div className="h-[420px] overflow-hidden rounded-2xl ring-1 ring-night/10 lg:sticky lg:top-20 lg:col-span-3 lg:h-[560px] lg:self-start">
          <PlacesMap
            center={dest.center}
            zoom={dest.zoom}
            places={visiblePlaces}
            highlightId={highlightId}
          />
        </div>
        <div ref={listRef} className="space-y-3 lg:col-span-2">
          {visiblePlaces.length === 0 && (
            <p className="rounded-2xl bg-shell p-5 text-sm font-medium text-night/65 ring-1 ring-night/10">
              אין מקום בשם הזה ב{dest.name}. אפשר לנקות את החיפוש, או לשאול את הסוכן.
            </p>
          )}
          {visiblePlaces.map((place, i) => {
            const meta = categoryMeta[place.category];
            return (
              <div
                key={place.id}
                data-place-id={place.id}
                tabIndex={-1}
                onMouseEnter={() => setHighlightId(place.id)}
                onMouseLeave={() => setHighlightId(null)}
                className={`card-pop rounded-2xl bg-shell p-5 outline-none ring-1 transition ${
                  !showAll && i >= FIRST_PLACES ? 'hidden ' : ''
                }${
                  place.id === focusPlaceId ? 'ring-2 ring-sunset' : 'ring-night/10'
                }`}
              >
                <div className="flex gap-3">
                  <PlaceThumb place={place} className="h-20 w-20 shrink-0" />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="font-bold text-night">
                          {place.mustSee && (
                            <span className="me-1 text-sm text-zest" title="חובה לראות">
                              ★
                            </span>
                          )}
                          {place.name}
                        </div>
                        <div className="text-xs font-medium text-night/65">{place.nameLocal}</div>
                      </div>
                      <span className="badge shrink-0 rounded-full bg-night/5 px-2.5 py-1 text-xs font-semibold text-night/70">
                        <span
                          className="h-2 w-2 rounded-full"
                          style={{ backgroundColor: meta.color }}
                        />
                        {meta.label}
                      </span>
                    </div>
                    <p className="mt-2 text-sm leading-relaxed text-night/70">{place.description}</p>
                  </div>
                </div>
                <KosherNote note={place.kosherNote} className="mt-2" />
                <KosherBadge kashrut={place.kashrut} className="mt-1.5" />
                <div className="mt-3 flex flex-wrap items-center gap-3 text-xs font-semibold text-night/65">
                  <AddToTripButton citySlug={dest.slug} placeId={place.id} />
                  {place.rating && <span>⭐ {place.rating.toFixed(1)}</span>}
                  {place.priceLevel !== undefined && (
                    <span title="רמת מחיר">
                      {place.priceLevel === 0 ? 'חינם' : '₪'.repeat(place.priceLevel)}
                    </span>
                  )}
                  {formatDurationHe(place.durationMin) && (
                    <span>{formatDurationHe(place.durationMin)}</span>
                  )}
                  {placeMapUrl(place) ? (
                    <a
                      href={placeMapUrl(place)!}
                      {...outboundAttrs()}
                      className="text-sunset-deep transition hover:underline"
                    >
                      {outboundTarget(placeMapUrl(place)) === 'wikipedia' ? 'ויקיפדיה' : 'Google Maps'} ↗
                    </a>
                  ) : (
                    /*
                      No reliable coordinate - better that the missing link be
                      visible than disappear silently. We do not show a button
                      that lands the user in the wrong place.
                    */
                    <span className="text-night/65" title="לא נמצאה עבור המקום הזה קואורדינטה אמינה">
                      מיקום לא אומת
                    </span>
                  )}
                </div>
              </div>
            );
          })}
          {hiddenCount > 0 && (
            <button
              type="button"
              onClick={revealAll}
              className="min-h-11 w-full rounded-2xl bg-shell px-5 py-3 text-sm font-bold text-sunset-deep ring-1 ring-night/15 transition hover:ring-night/30"
            >
              {hiddenCount === 1 ? 'עוד מקום אחד' : `עוד ${hiddenCount} מקומות`} {inHe(dest.name)}
            </button>
          )}
        </div>
      </div>

      {/* Kosher overview */}
      <section className="mt-12 rounded-2xl bg-shell p-7 ring-1 ring-night/10">
        <h2 className="text-lg font-bold text-night">מצב הכשרות {inHe(dest.name)}</h2>
        <p className="mt-2 leading-relaxed text-night/75">{dest.practical.kosherOverview}</p>
      </section>

      {/* Practical info */}
      <section className="mt-12">
        <h2 className="display text-2xl text-night">מידע פרקטי לישראלים</h2>
        <div className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {practicalItems.map((item) => (
            <div key={item.title} className="card-pop rounded-2xl bg-shell p-5 ring-1 ring-night/10">
              <div className="font-bold text-night">{item.title}</div>
              <p className="mt-1.5 text-sm leading-relaxed text-night/70">{item.text}</p>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}

/**
 * Opens the curated route itself, ready to edit - the same thing the itinerary
 * pages' button does (`OpenInPlanner`, where the `?trip=` in the URL is
 * explained). It used to link to `/planner?dest=`, an empty form set to 4 days,
 * under a label promising a 7-day route.
 *
 * The route is added as a new trip, so trips the visitor already has stay as
 * they are. No `/api/cities` request: this page already holds the destination.
 */
function OpenRouteButton({ dest }: { dest: Destination }) {
  const trip = useTrip();
  const router = useRouter();
  const [opening, setOpening] = useState(false);
  // The count comes from the trip that will open, not from the raw itinerary
  const days = useMemo(() => fullRouteTrip(dest).days.length, [dest]);

  async function open() {
    if (opening) return;
    const severe = severeAmong([dest.slug]);
    if (severe.length > 0 && !(await confirmSevere(severe))) return;
    setOpening(true);
    gaTrack('trip_created', { source: 'destination_page', product: `${dest.slug}-${days}` });
    const built = fullRouteTrip(dest);
    trip.createTripFrom(built);
    router.push(`/chat?trip=${encodeURIComponent(built.id)}`);
  }

  return (
    <button
      type="button"
      onClick={() => void open()}
      disabled={opening}
      className="rounded-xl bg-sunset px-6 py-3 font-bold text-cream transition hover:bg-sunset-deep disabled:opacity-60"
    >
      {opening ? 'פותח את המסלול…' : `למסלול המלא (${daysHe(days)}) ←`}
    </button>
  );
}

function FilterChip({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  const style = active
    ? 'bg-sunset text-cream'
    : 'bg-shell text-night/70 ring-1 ring-night/10 hover:ring-night/25';
  return (
    <button
      onClick={onClick}
      className={`rounded-full px-4 py-2 text-sm font-semibold transition ${style}`}
    >
      {children}
    </button>
  );
}

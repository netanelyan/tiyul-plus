'use client';

import { outboundAttrs, outboundTarget, placeMapUrl } from '@/lib/outbound';

import { useEffect, useMemo, useRef, useState } from 'react';
import { inHe } from '@/lib/hebrew';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import type { Country, Destination, Place, PlaceCategory } from '@/lib/types';
import { categoryMeta, isKosher } from '@/lib/categories';
import { formatDurationHe } from '@/lib/duration';
import PlacesMap from '@/components/PlacesMap';
import AddToTripButton from '@/components/AddToTripButton';
import MoreText from '@/components/MoreText';
import PlaceThumb from '@/components/PlaceThumb';
import CardPhoto from '@/components/CardPhoto';
import Flag from '@/components/Flag';
import KosherBadge from '@/components/KosherBadge';
import KosherNote from '@/components/KosherNote';
import KosherPlaces from '@/components/KosherPlaces';
import { cityHighlights } from '@/lib/cityHighlights';
import { travelFactTitle } from '@/lib/domestic';
import { daysHe } from '@/lib/duration';
import { track as gaTrack } from '@/lib/analytics';
import { fullRouteTrip } from '@/lib/trip/generate';
import { useTrip } from '@/lib/trip/TripContext';
import { confirmSevere, severeAmong } from '@/lib/severeWarnings';

/** How many places the list opens with. The rest are in the HTML, one tap away. */
const FIRST_PLACES = 6;

type Filter = 'all' | PlaceCategory;

export default function DestinationClient({
  dest,
  country,
  heading,
  hasGuide,
  heroPhoto,
  largePhotos,
}: {
  dest: Destination;
  country: Country;
  /**
   * The page's H1, built on the server by `destinationSnippet` so it matches the
   * search title ("X for Israelis"). Passed in rather than computed here, which
   * would pull the catalog-wide SEO overrides into the client bundle.
   */
  heading: string;
  /** The guide below carries the practical facts, so they are not printed twice. */
  hasGuide: boolean;
  /** Wider versions of the photos drawn large, by place id. Only the server knows how wide each may go. */
  heroPhoto?: string;
  largePhotos: Record<string, string>;
}) {
  const [filter, setFilter] = useState<Filter>('all');
  const [query, setQuery] = useState('');
  const [highlightId, setHighlightId] = useState<string | null>(null);
  const [showAll, setShowAll] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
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
      rootRef.current
        ?.querySelector(`[data-place-id="${CSS.escape(focusPlaceId)}"]`)
        ?.scrollIntoView({ block: 'center', behavior: 'smooth' });
    }, 150);
    return () => clearTimeout(t);
  }, [focusPlaceId, dest.places]);

  const usedCategories = useMemo(
    () => [...new Set(dest.places.map((p) => p.category))].filter((c) => !isKosher(c)),
    [dest.places],
  );
  const highlights = useMemo(() => cityHighlights(dest.places), [dest.places]);
  const kosher = useMemo(() => dest.places.filter((p) => isKosher(p.category)), [dest.places]);
  const untouched = filter === 'all' && !query.trim();

  const visiblePlaces = useMemo(() => {
    const byFilter =
      filter === 'all'
        ? dest.places
        : dest.places.filter((p) => p.category === filter);
    const q = query.trim().toLowerCase();
    if (!q) return byFilter;
    // Free-text search within the city: Hebrew name, local name or the description
    return byFilter.filter((p) =>
      [p.name, p.nameLocal, p.description].some((f) => f?.toLowerCase().includes(q)),
    );
  }, [dest.places, filter, query]);

  /*
    What the list shows. Until somebody filters or searches it leaves out what the page
    already shows elsewhere: the highlights above it and the kosher section below it. The
    map always has all of them.
  */
  const listed = useMemo(() => {
    if (!untouched) return visiblePlaces;
    const above = new Set(highlights.map((p) => p.id));
    const rest = visiblePlaces.filter((p) => !above.has(p.id) && !isKosher(p.category));
    return [...rest.filter((p) => p.photo), ...rest.filter((p) => !p.photo)];
  }, [untouched, visiblePlaces, highlights]);

  const hiddenCount = showAll ? 0 : Math.max(0, listed.length - FIRST_PLACES);

  function revealAll() {
    const firstNew = listed[FIRST_PLACES]?.id;
    setShowAll(true);
    // The button is about to disappear, so focus moves on to the first card it revealed
    requestAnimationFrame(() => {
      if (!firstNew) return;
      rootRef.current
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
    <div ref={rootRef}>
      {/*
        The photo carries the name and nothing else; the paragraph sits under it, so the
        picture does not have to be darkened to hold small text. It goes through
        `next/image` with `priority`: it is the largest thing on the first screen.
      */}
      <div className="photo-bg relative -mx-4 -mt-8 flex h-72 items-end overflow-hidden sm:mx-0 sm:mt-0 sm:h-[26rem] sm:rounded-2xl">
        <CardPhoto
          photo={heroPhoto}
          priority
          className="absolute inset-0"
          sizes="(min-width: 1152px) 1120px, 100vw"
          overlay={null}
        />
        <div className="absolute inset-x-0 bottom-0 h-3/4 bg-gradient-to-t from-night/90 via-night/45 to-transparent" />
        <div className="relative p-5 sm:p-8">
          <div className="text-sm font-medium text-cream/90">
            <Link href="/" className="transition hover:text-cream">יעדים</Link> /{' '}
            <Link href={`/countries/${country.slug}`} className="transition hover:text-cream">
              {country.name}
            </Link>{' '}
            / {dest.name}
          </div>
          <h1 className="display mt-2 text-4xl text-cream sm:text-6xl">{heading}</h1>
          <p className="mt-1 flex items-center gap-2 text-base font-medium text-cream/90">
            <Flag flag={dest.flag} label={dest.name} size="md" />
            {dest.nameLocal}
          </p>
        </div>
      </div>

      <div className="mt-6 grid gap-6 sm:mt-8 lg:grid-cols-[1.6fr_1fr] lg:gap-12">
        <div>
          <p className="text-lg leading-relaxed text-night/85">{dest.summary}</p>
          {dest.altSpellings && (
            <p className="mt-2 text-sm text-night/70">כותבים גם {dest.altSpellings.join(' או ')}</p>
          )}
          <div className="mt-5">
            <OpenRouteButton dest={dest} />
          </div>
        </div>
        <dl className="border-t border-night/15 text-sm leading-relaxed text-night/75 lg:border-t-0 lg:border-s lg:ps-8">
          <div className="py-3 lg:pt-0">
            <dt className="font-bold text-night">מתי כדאי</dt>
            <dd className="mt-0.5">{dest.bestSeason}</dd>
          </div>
          {dest.editorialRating && (
            <div className="border-t border-night/10 py-3">
              <dt className="font-bold text-night">
                המלצת הצוות: {dest.editorialRating.score.toFixed(1)}/5
              </dt>
              <dd className="mt-0.5">
                {dest.editorialRating.verdict}
                <span className="mt-1 block text-xs text-night/65">
                  דירוג עריכתי של צוות טיול+, לא ממוצע של ביקורות משתמשים
                </span>
              </dd>
            </div>
          )}
        </dl>
      </div>

      {highlights.length > 0 && (
        <section className="mt-12">
          <h2 className="display text-3xl text-night">מה רואים {inHe(dest.name)}</h2>
          <div className="mt-5 grid gap-x-6 gap-y-6 lg:grid-cols-2">
            {highlights.slice(0, 1).map((p) => (
              <article
                key={p.id}
                data-place-id={p.id}
                tabIndex={-1}
                className="outline-none lg:flex lg:flex-col"
              >
                <CardPhoto
                  photo={largePhotos[p.id]}
                  overlay={null}
                  // On a desktop it grows to the height of the four beside it
                  className="photo-bg relative aspect-[4/3] overflow-hidden rounded-lg lg:aspect-auto lg:min-h-[26rem] lg:flex-1"
                  sizes="(min-width: 1024px) 1300px, 100vw"
                />
                <h3 className="display mt-3 text-2xl text-night sm:text-3xl">{p.name}</h3>
                <MoreText text={p.description} about={p.name} lines={3} className="mt-1.5 leading-relaxed text-night/75" />
                <PlaceActions place={p} citySlug={dest.slug} />
              </article>
            ))}
            <div className="grid gap-x-5 gap-y-6 sm:grid-cols-2">
              {highlights.slice(1).map((p) => (
                <article
                  key={p.id}
                  data-place-id={p.id}
                  tabIndex={-1}
                  className="outline-none"
                >
                  <CardPhoto
                    photo={largePhotos[p.id]}
                    overlay={null}
                    className="photo-bg relative h-44 overflow-hidden rounded-lg sm:h-40"
                    sizes="(min-width: 1024px) 265px, (min-width: 640px) 46vw, 94vw"
                  />
                  <h3 className="display mt-2.5 text-xl leading-tight text-night">{p.name}</h3>
                  <MoreText text={p.description} about={p.name} className="mt-1 text-sm leading-relaxed text-night/75" />
                  <PlaceActions place={p} citySlug={dest.slug} />
                </article>
              ))}
            </div>
          </div>
        </section>
      )}

      <h2 className="display mt-14 text-3xl text-night">
        {highlights.length > 0 ? 'עוד מקומות, והכול על המפה' : 'המקומות על המפה'}
      </h2>

      {/* In-city search - alongside the category filters */}
      <div className="mt-5 max-w-sm">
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
        {kosher.length > 0 && (
          <a
            href="#kosher"
            className="rounded-full bg-shell px-4 py-2 text-sm font-semibold text-night/70 ring-1 ring-night/10 transition hover:ring-night/25"
          >
            אוכל כשר ({kosher.length}) ↓
          </a>
        )}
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
        <div className="h-80 overflow-hidden rounded-2xl ring-1 ring-night/10 lg:sticky lg:top-20 lg:col-span-3 lg:h-[560px] lg:self-start">
          <PlacesMap
            center={dest.center}
            zoom={dest.zoom}
            places={visiblePlaces}
            highlightId={highlightId}
          />
        </div>
        <div className="divide-y divide-night/10 lg:col-span-2">
          {listed.length === 0 && !untouched && (
            <p className="rounded-2xl bg-shell p-5 text-sm font-medium text-night/65 ring-1 ring-night/10">
              אין מקום בשם הזה ב{dest.name}. אפשר לנקות את החיפוש, או לשאול את הסוכן.
            </p>
          )}
          {listed.map((place, i) => {
            const meta = categoryMeta[place.category];
            return (
              <div
                key={place.id}
                data-place-id={place.id}
                tabIndex={-1}
                onMouseEnter={() => setHighlightId(place.id)}
                onMouseLeave={() => setHighlightId(null)}
                className={`py-4 outline-none ${
                  !showAll && i >= FIRST_PLACES ? 'hidden ' : ''
                }${
                  place.id === focusPlaceId ? 'rounded-lg ring-2 ring-sunset' : ''
                }`}
              >
                <div className="flex gap-3">
                  <PlaceThumb place={place} className="h-24 w-24 shrink-0" rounded="rounded-lg" sizePx={150} />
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
                    <MoreText text={place.description} about={place.name} className="mt-2 text-sm leading-relaxed text-night/70" />
                  </div>
                </div>
                <KosherNote note={place.kosherNote} className="mt-2" />
                <KosherBadge kashrut={place.kashrut} className="mt-1.5" />
                <PlaceActions place={place} citySlug={dest.slug} />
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

      {/* Everything about kosher food, once */}
      <section id="kosher" className="mt-14 scroll-mt-24 border-t border-night/15 pt-10">
        <h2 className="display text-3xl text-night">
          {hasGuide ? 'אוכל כשר ושבת' : 'אוכל כשר'} {inHe(dest.name)}
        </h2>
        <p className="mt-3 max-w-3xl leading-relaxed text-night/80">{dest.practical.kosherOverview}</p>
        {kosher.length > 0 ? (
          <KosherPlaces
            places={kosher}
            focusId={focusPlaceId}
            actions={(p) => <PlaceActions place={p} citySlug={dest.slug} />}
          />
        ) : (
          hasGuide && (
            <p className="mt-3 text-sm text-night/70">
              אין בקטלוג שלנו מקום כשר מאומת {inHe(dest.name)}. זה לא אומר שאין. זה אומר שעדיין לא
              בדקנו, ובכל מקרה כדאי לוודא מול המקום עצמו.
            </p>
          )
        )}
        {/*
          Candle-lighting and havdala times are deliberately NOT here. They change every
          week and this page is built once, so it would serve a stale halachic time from
          the day after the build. The planner computes them for the real dates.
        */}
        {hasGuide && (
          <p className="mt-5 text-sm text-night/70">
            זמני כניסת שבת ויציאתה משתנים משבוע לשבוע, ולכן הם לא מופיעים בעמוד הזה -
            הסוכן מחשב אותם לפי התאריכים של הטיול שלכם.
          </p>
        )}
      </section>

      {/* Practical info */}
      {!hasGuide && (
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
      )}
    </div>
  );
}

/** Add to trip, then what is known about a visit: rating, price band, length, map link. */
function PlaceActions({ place, citySlug }: { place: Place; citySlug: string }) {
  const url = placeMapUrl(place);
  return (
    <div className="mt-3 flex flex-wrap items-center gap-3 text-xs font-semibold text-night/65">
      <AddToTripButton citySlug={citySlug} placeId={place.id} />
      {place.rating && <span>★ {place.rating.toFixed(1)}</span>}
      {place.priceLevel !== undefined && (
        <span title="רמת מחיר">
          {place.priceLevel === 0 ? 'חינם' : '₪'.repeat(place.priceLevel)}
        </span>
      )}
      {formatDurationHe(place.durationMin) && (
        <span>{formatDurationHe(place.durationMin)}</span>
      )}
      {url ? (
        <a
          href={url}
          {...outboundAttrs()}
          className="text-sunset-deep transition hover:underline"
        >
          {outboundTarget(url) === 'wikipedia' ? 'ויקיפדיה' : 'Google Maps'} ↗︎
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
      className="min-h-12 rounded-full bg-sunset px-7 font-bold text-cream transition hover:bg-sunset-deep disabled:opacity-60"
    >
      {opening ? 'פותח את המסלול…' : `פתיחת המסלול המלא (${daysHe(days)})`}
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

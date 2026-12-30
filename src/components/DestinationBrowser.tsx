'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import CardPhoto from '@/components/CardPhoto';
import { SearchIcon, SlidersIcon } from '@/components/trip/icons';
import { daysHe } from '@/lib/duration';
import type { PlaceTag } from '@/lib/types';
import {
  CONTINENTS,
  EMPTY_FACETS,
  PRICE_BANDS,
  SEASONS,
  VIBES,
  availableVibes,
  continentCounts,
  filterDestinations,
  type DestinationCard,
  type Facets,
  type PriceBand,
} from '@/lib/destinationFacets';

/**
 * The destination browser: a search field first, continents with counts, and the finer
 * filters (character, attraction prices, season) behind one button - all client-side over an
 * array the server has already computed, so the full catalog never enters the bundle.
 *
 * Until 2026-12-30 every filter was open above the first photo and all 175 destinations were
 * one column on a phone: 56 screens of scrolling. Now the photos are two to a row and come a
 * page at a time.
 *
 * The count on each continent is computed **given the other filters**, so clicking a
 * number never leads to an empty screen.
 */

/** How many destinations are on screen before "more", and how many each press adds. */
const PAGE = 24;

/**
 * Where the visitor was in the list. Opening a city and coming back would otherwise land on
 * an unfiltered first page. Written only in the browser, so it is always null on the server
 * and on a fresh load, and the first render matches the served HTML.
 */
let left: { f: Facets; shown: number } | null = null;

/** Just enough of a country to render its chip - the catalog stays on the server. */
export interface BrowserCountry {
  slug: string;
  name: string;
  nameLocal: string;
}

export default function DestinationBrowser({
  cards,
  countries,
}: {
  cards: DestinationCard[];
  countries: BrowserCountry[];
}) {
  const [f, setFacets] = useState<Facets>(() => left?.f ?? EMPTY_FACETS);
  const [shown, setShown] = useState(() => left?.shown ?? PAGE);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    left = { f, shown };
  }, [f, shown]);

  /** A different filter is a different list, so it starts from its first page. */
  const setF = (next: Facets | ((p: Facets) => Facets)) => {
    setFacets(next);
    setShown(PAGE);
  };

  const results = useMemo(() => filterDestinations(cards, f), [cards, f]);
  const counts = useMemo(() => continentCounts(cards, f), [cards, f]);
  // The season filter appears only if there is any season data at all. It was
  // dark from the day it was written, and this condition is why turning it on
  // needed no UI change: the months are now derived from each destination's own
  // `bestSeason` sentence (see seasonMonths.ts) and the chips simply appeared.
  // We still do not show a filter that would filter everything away.
  const seasonAvailable = useMemo(() => cards.some((c) => c.seasons.length > 0), [cards]);
  // Same principle as the season: show only chips that have destinations behind them
  const vibes = useMemo(() => {
    const keys = availableVibes(cards);
    return VIBES.filter((v) => keys.includes(v.key));
  }, [cards]);

  const toggleVibe = (v: PlaceTag) =>
    setF((p) => ({
      ...p,
      vibes: p.vibes.includes(v) ? p.vibes.filter((x) => x !== v) : [...p.vibes, v],
    }));

  const active =
    f.continent !== 'all' || f.vibes.length > 0 || f.price !== null || f.season !== null || f.query.trim() !== '';

  const folded = f.vibes.length + (f.price ? 1 : 0) + (f.season ? 1 : 0);

  /** The first card a press reveals takes the focus: the button may be about to go. */
  const showMore = () => {
    const next = results[shown]?.slug;
    setShown((n) => n + PAGE);
    requestAnimationFrame(() => {
      if (next) document.getElementById(`dest-${next}`)?.focus({ preventScroll: true });
    });
  };

  /**
   * The countries to show below the grid.
   *
   * This block used to live in the page, outside this component, and therefore
   * never filtered: a nonsense query dropped every continent counter to 0 and
   * emptied the grid while 83 country links sat underneath, so the page
   * contradicted itself - counters saying nothing matched, and a wall of links
   * saying otherwise.
   *
   * A country is shown when one of the destinations currently on screen is in
   * it, or when the query names the country itself. With nothing filtered it
   * is the whole index, exactly as before.
   */
  const visibleCountries = useMemo(() => {
    if (!active) return countries;
    const q = f.query.trim().toLowerCase();
    const owning = new Set(results.map((r) => r.countrySlug));
    return countries.filter(
      (c) =>
        owning.has(c.slug) ||
        (q !== '' &&
          (c.name.toLowerCase().includes(q) ||
            c.nameLocal.toLowerCase().includes(q) ||
            c.slug.includes(q))),
    );
  }, [countries, results, f.query, active]);

  return (
    <div>
      <div className="flex gap-2">
        <label className="relative block min-w-0 flex-1 sm:max-w-xl">
          <span className="sr-only">חיפוש יעד או מדינה</span>
          <SearchIcon className="pointer-events-none absolute inset-y-0 start-4 my-auto h-5 w-5 text-night/65" />
          <input
            type="search"
            value={f.query}
            onChange={(e) => setF((p) => ({ ...p, query: e.target.value }))}
            placeholder="עיר או מדינה"
            className="min-h-14 w-full rounded-full border border-night/15 bg-shell pe-5 ps-12 text-base text-night outline-none transition placeholder:text-night/65 focus:border-sunset/50 focus:ring-4 focus:ring-sunset/15"
          />
        </label>
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          aria-expanded={open}
          aria-controls="destination-filters"
          className="flex min-h-14 shrink-0 items-center gap-2 rounded-full bg-shell px-5 text-sm font-bold text-night ring-1 ring-night/15 transition hover:ring-night/40"
        >
          <SlidersIcon className="h-5 w-5" />
          סינון
          {folded > 0 && (
            <span className="flex h-5 min-w-5 items-center justify-center rounded-full bg-night px-1 text-xs text-cream">
              {folded}
            </span>
          )}
        </button>
      </div>

      <div id="destination-filters" hidden={!open} className="mt-4 border-y border-night/15 py-2">
        <FilterRow label="אופי">
          {vibes.map((v) => (
            <Chip key={v.key} label={v.label} active={f.vibes.includes(v.key)} onClick={() => toggleVibe(v.key)} />
          ))}
        </FilterRow>
        {seasonAvailable && (
          <FilterRow label="עונה">
            {SEASONS.map((s) => (
              <Chip
                key={s.key}
                label={s.label}
                active={f.season === s.key}
                onClick={() => setF((p) => ({ ...p, season: p.season === s.key ? null : s.key }))}
              />
            ))}
          </FilterRow>
        )}
        {/*
          The note is not decoration: the measure is derived from the priceLevel of the
          attractions in the catalog. Flights and lodging are most of a trip's cost and there
          is no data on them, so nothing here may read as "a cheap destination".
        */}
        <FilterRow label="מחירי אטרקציות" note="לפי מחירי הכניסה בקטלוג. טיסות ולינה לא נכללות.">
          {PRICE_BANDS.map((b) => (
            <Chip
              key={b.key}
              label={b.label}
              active={f.price === b.key}
              onClick={() => setF((p) => ({ ...p, price: p.price === b.key ? null : (b.key as PriceBand) }))}
            />
          ))}
        </FilterRow>
      </div>

      {/* Wrapped, not scrolled sideways: a name cut at the screen's edge reads as a fault */}
      <div className="mt-4 -mx-1 flex flex-wrap sm:mx-0 sm:gap-1" role="group" aria-label="יבשת">
        <ContinentTab
          label="כל העולם"
          count={counts.all}
          active={f.continent === 'all'}
          onClick={() => setF((p) => ({ ...p, continent: 'all' }))}
        />
        {CONTINENTS.map((c) => (
          <ContinentTab
            key={c}
            label={c}
            count={counts[c] ?? 0}
            active={f.continent === c}
            onClick={() => setF((p) => ({ ...p, continent: p.continent === c ? 'all' : c }))}
          />
        ))}
      </div>

      {active && (
        <p className="mt-4 flex items-center gap-3 text-sm text-night/75" role="status">
          {results.length === 0 ? 'אין יעד שמתאים לסינון הזה.' : results.length === 1 ? 'יעד אחד' : `${results.length} יעדים`}
          <button
            type="button"
            onClick={() => setF(EMPTY_FACETS)}
            className="min-h-11 font-bold text-sunset-deep underline underline-offset-2"
          >
            ניקוי הסינון
          </button>
        </p>
      )}

      {results.length === 0 ? (
        <div className="mt-6 border-y border-night/15 py-8">
          <p className="max-w-lg leading-relaxed text-night/75">
            אפשר להסיר חלק מהסינון, או לשאול את הסוכן. הוא יכול לחפש מידע גם על יעד שעוד לא בקטלוג.
          </p>
          <Link
            href="/chat"
            className="mt-4 inline-flex min-h-12 items-center rounded-full bg-sunset px-6 text-sm font-bold text-cream transition hover:bg-sunset-deep"
          >
            לשאול את הסוכן
          </Link>
        </div>
      ) : (
        /*
          Every result is in the page and the later ones are hidden with CSS: the served HTML
          keeps the link to each destination (the list in the page's structured data names
          them all), and a hidden photo is not downloaded.
        */
        <ul className="mt-6 grid grid-cols-2 gap-x-3 gap-y-7 sm:grid-cols-3 sm:gap-x-5 lg:grid-cols-4">
          {results.map((c, i) => (
            <li key={c.slug} className={i >= shown ? 'hidden' : undefined}>
              <Link prefetch={false} id={`dest-${c.slug}`} href={`/destinations/${c.slug}`} className="group block">
                <CardPhoto
                  photo={c.photo}
                  overlay={null}
                  className="photo-bg relative aspect-[4/3] overflow-hidden rounded-lg"
                  sizes="(min-width: 1024px) 300px, (min-width: 640px) 36vw, 54vw"
                />
                <h2 className="display mt-2.5 text-xl leading-tight text-night transition group-hover:text-sunset-deep">
                  {c.name}
                </h2>
                <p className="mt-0.5 text-xs font-medium text-night/70 sm:text-sm">
                  {c.country}
                  {c.days > 0 && ` · ${daysHe(c.days)}`}
                </p>
              </Link>
            </li>
          ))}
        </ul>
      )}

      {results.length > shown && (
        <div className="mt-8 text-center">
          <button
            type="button"
            onClick={showMore}
            className="min-h-12 rounded-full bg-shell px-8 text-sm font-bold text-night ring-1 ring-night/20 transition hover:ring-night/50"
          >
            עוד יעדים
          </button>
          <p className="mt-2 text-xs text-night/70">
            מוצגים {shown} מתוך {results.length}
          </p>
        </div>
      )}

      {/* The country index filters with everything else, and goes when nothing matches */}
      {visibleCountries.length > 0 && (
        <section className="mt-14 border-t border-night/15 pt-8">
          <h2 className="display text-2xl text-night sm:text-3xl">לפי מדינה</h2>
          <p className="mt-1.5 text-sm text-night/70">
            בעמוד של כל מדינה יש ויזה, מטבע, סים ותשלומים.
          </p>
          <ul className="mt-4 columns-2 gap-x-6 sm:columns-4 lg:columns-6">
            {visibleCountries.map((c) => (
              <li key={c.slug} className="break-inside-avoid">
                <Link
                  prefetch={false}
                  href={`/countries/${c.slug}`}
                  className="block py-1.5 text-sm text-night/80 underline-offset-2 transition hover:text-night hover:underline"
                >
                  {c.name}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

function FilterRow({ label, note, children }: { label: string; note?: string; children: React.ReactNode }) {
  return (
    <div className="py-3 sm:flex sm:items-baseline sm:gap-6" role="group" aria-label={label}>
      <p className="text-sm font-bold text-night sm:w-32 sm:shrink-0">{label}</p>
      <div className="mt-2 sm:mt-0">
        <div className="flex flex-wrap gap-2">{children}</div>
        {note && <p className="mt-2 text-xs text-night/70">{note}</p>}
      </div>
    </div>
  );
}

/** A count of 0 stays clickable: it is information, and switching lets another filter go. */
function ContinentTab({ label, count, active, onClick }: { label: string; count: number; active: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={`min-h-11 rounded-full px-2.5 text-sm sm:px-3.5 font-semibold transition ${
        active ? 'bg-night text-cream' : 'text-night/75 hover:bg-night/5 hover:text-night'
      }`}
    >
      {label} <span className={`text-xs ${active ? 'text-cream/80' : 'text-night/65'}`}>{count}</span>
    </button>
  );
}

function Chip({ label, active, onClick }: { label: string; active: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={`min-h-11 rounded-full px-4 text-sm font-semibold ring-1 transition ${
        active ? 'bg-night text-cream ring-night' : 'text-night/75 ring-night/15 hover:text-night hover:ring-night/40'
      }`}
    >
      {label}
    </button>
  );
}

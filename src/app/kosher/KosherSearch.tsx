'use client';

import { outboundAttrs, placeMapUrl } from '@/lib/outbound';

import { useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import type { Place } from '@/lib/types';
import { citySearchNames, normalizeQuery } from '@/lib/citySearch';
import PlacesMap from '@/components/PlacesMap';
import Flag from '@/components/Flag';
import CardPhoto from '@/components/CardPhoto';
import KosherBadge from '@/components/KosherBadge';
import { kashrutIsShippable } from '@/lib/kashrut';
import Fold from '@/components/Fold';
import { SearchIcon } from '@/components/trip/icons';
import KosherNote from '@/components/KosherNote';

export interface KosherCity {
  slug: string;
  name: string;
  nameLocal: string;
  altSpellings?: string[];
  flag: string;
  country: string;
  photo?: string;
  center: { lat: number; lng: number };
  zoom: number;
  kosherOverview: string;
  kosherPlaces: Place[];
}

function matches(city: KosherCity, query: string): boolean {
  const q = normalizeQuery(query);
  if (!q) return false;
  return [...citySearchNames(city), city.country].some((h) => normalizeQuery(h).includes(q));
}

/** "2 restaurants - one shop" - what the city actually has, by the categories in the data */
function breakdown(places: Place[]): string {
  const food = places.filter((p) => p.category === 'kosher-food').length;
  const market = places.filter((p) => p.category === 'kosher-market').length;
  const parts: string[] = [];
  if (food) parts.push(food === 1 ? 'מסעדה אחת' : `${food} מסעדות`);
  if (market) parts.push(market === 1 ? 'חנות אחת' : `${market} חנויות`);
  return parts.join(' · ');
}

export default function KosherSearch({ cities }: { cities: KosherCity[] }) {
  const [query, setQuery] = useState('');
  const [selectedSlug, setSelectedSlug] = useState<string | null>(null);

  // Only cities that genuinely have kosher records in the data - we do not invent coverage
  const covered = useMemo(
    () =>
      cities
        .filter((c) => c.kosherPlaces.length > 0)
        .sort((a, b) => b.kosherPlaces.length - a.kosherPlaces.length || a.name.localeCompare(b.name, 'he')),
    [cities],
  );

  const stats = useMemo(() => {
    const all = covered.flatMap((c) => c.kosherPlaces);
    // How many records carry a source AND a check date, i.e. how much of this
    // is verified rather than reported. Shown because the difference between
    // "57 kosher places" and "57 kosher places, 12 of them checked against a
    // source we can name" is the whole credibility of the layer, and hiding
    // the second number would make the first read as stronger than it is.
    const verified = all.filter((p) => kashrutIsShippable(p.kashrut)).length;
    return {
      places: all.length,
      verified,
      cities: covered.length,
      citiesWithout: cities.length - covered.length,
    };
  }, [cities, covered]);

  // Live filtering of the grid while typing
  const filtered = useMemo(() => {
    if (!query.trim()) return covered;
    return covered.filter((c) => matches(c, query));
  }, [covered, query]);

  // A search that found no covered city - but the city may exist in the catalog with no kashrut data
  const uncoveredMatch = useMemo(() => {
    if (!query.trim() || filtered.length > 0) return null;
    return cities.find((c) => c.kosherPlaces.length === 0 && matches(c, query)) ?? null;
  }, [cities, filtered.length, query]);

  const selected = covered.find((c) => c.slug === selectedSlug) ?? null;

  /** A city replaces the grid, so the page goes back to its top: the card may have been far down. */
  const topRef = useRef<HTMLDivElement>(null);
  const select = (slug: string | null) => {
    setSelectedSlug(slug);
    requestAnimationFrame(() => {
      topRef.current?.focus({ preventScroll: true });
      topRef.current?.scrollIntoView({ block: 'start' });
    });
  };

  return (
    <div ref={topRef} tabIndex={-1} className="mt-6 scroll-mt-24 outline-none">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (filtered.length === 1) select(filtered[0].slug);
        }}
        className="relative max-w-xl"
      >
        <SearchIcon className="pointer-events-none absolute inset-y-0 start-4 my-auto h-5 w-5 text-night/65" />
        <input
          type="search"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setSelectedSlug(null);
          }}
          placeholder="עיר או מדינה"
          aria-label="חיפוש עיר עם מידע כשרות"
          className="min-h-14 w-full rounded-full border border-night/15 bg-shell pe-5 ps-12 text-base text-night outline-none transition placeholder:text-night/65 focus:border-sunset/50 focus:ring-4 focus:ring-sunset/15"
        />
      </form>

      {/* ---- The selected city: map + list ---- */}
      {selected && (
        <div className="rise-in mt-7">
          <button
            onClick={() => select(null)}
            className="min-h-11 text-sm font-bold text-sunset-deep transition hover:underline"
          >
            → חזרה לכל הערים
          </button>
          <div className="mt-3 flex flex-wrap items-baseline gap-2">
            <h2 className="display text-3xl text-night">
              <Flag flag={selected.flag} label={selected.name} size="lg" className="me-2" />
              {selected.name}
            </h2>
            <span className="text-sm text-night/65">{selected.nameLocal}</span>
            <Link
              href={`/destinations/${selected.slug}`}
              className="ms-auto text-sm font-bold text-sunset-deep transition hover:underline"
            >
              לדף היעד המלא ←
            </Link>
          </div>
          <p className="mt-2 max-w-2xl leading-relaxed text-night/70">{selected.kosherOverview}</p>

          {/* A general disclaimer - one policy for every record */}
          <p className="mt-4 max-w-2xl border-s-2 border-zest ps-4 text-sm leading-relaxed text-night/70">
            המידע נאסף ממקורות ציבוריים (בתי חב&quot;ד וגופי ההשגחה), ולכן חשוב לוודא כשרות, השגחה
            ושעות פתיחה מול המקום לפני שמסתמכים עליו.
          </p>

          <div className="mt-5 grid gap-5 lg:grid-cols-5">
            <div className="h-[300px] overflow-hidden rounded-2xl ring-1 ring-night/10 sm:h-[360px] lg:col-span-2 lg:h-auto">
              <PlacesMap center={selected.center} zoom={selected.zoom} places={selected.kosherPlaces} />
            </div>
            <div className="divide-y divide-night/15 border-y border-night/15 lg:col-span-3">
              {selected.kosherPlaces.map((place) => (
                <div key={place.id} className="py-5">
                  <h3 className="text-lg font-bold text-night">{place.name}</h3>
                  <div className="text-xs font-medium text-night/65">{place.nameLocal}</div>
                  <p className="mt-2 text-sm leading-relaxed text-night/70">{place.description}</p>
                  <KosherNote note={place.kosherNote} className="mt-2" />
                  <KosherBadge kashrut={place.kashrut} className="mt-1.5" />
                  {placeMapUrl(place) ? (
                    <a
                      href={placeMapUrl(place)!}
                      {...outboundAttrs()}
                      className="mt-3 inline-block text-xs font-semibold text-sunset-deep transition hover:underline"
                    >
                      Google Maps ↗
                    </a>
                  ) : (
                    <span className="mt-3 block text-xs font-semibold text-night/65">מיקום לא אומת</span>
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* ---- The default: the city directory (also the live search results) ---- */}
      {!selected && (
        <div className="mt-7">
          {query.trim() ? (
            <h2 className="text-sm font-bold text-night/70" role="status">
              {filtered.length === 1 ? 'עיר אחת' : `${filtered.length} ערים`} עבור &quot;{query.trim()}&quot;
            </h2>
          ) : (
            /*
              The honest denominator stays in sight, in one line: how many records, and how many
              of them were checked against a source we can name. The rest of it is at the end.
            */
            <p className="text-sm text-night/75">
              <b className="text-night">{stats.places} מקומות</b> ב-{stats.cities} ערים. {stats.verified} מהם
              נבדקו מול מקור עם תאריך.
            </p>
          )}

          {filtered.length > 0 ? (
            <ul className="mt-5 grid grid-cols-2 gap-x-3 gap-y-7 sm:grid-cols-3 sm:gap-x-5 lg:grid-cols-4">
              {filtered.map((city) => (
                <li key={city.slug}>
                  <button type="button" onClick={() => select(city.slug)} className="group block w-full text-start">
                    <CardPhoto
                      photo={city.photo}
                      overlay={null}
                      className="photo-bg relative aspect-[4/3] overflow-hidden rounded-lg"
                      sizes="(min-width: 1024px) 300px, (min-width: 640px) 36vw, 54vw"
                    />
                    <span className="display mt-2.5 block text-xl leading-tight text-night transition group-hover:text-sunset-deep">
                      {city.name}
                    </span>
                    <span className="mt-0.5 block text-xs font-medium text-night/70">{city.country}</span>
                    <span className="mt-1 block text-sm font-semibold text-lagoon-deep">
                      {breakdown(city.kosherPlaces)}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            /* An honest empty state: either the city is in the catalog with no kashrut, or it is not in the catalog at all */
            <div className="mt-4 max-w-xl rounded-2xl bg-zest/15 px-5 py-5 ring-1 ring-zest/40">
              <p className="font-bold text-night">
                עדיין אין לנו מידע כשרות ל&quot;{query.trim()}&quot;
              </p>
              <p className="mt-1.5 text-sm leading-relaxed text-night/70">
                {uncoveredMatch ? (
                  <>
                    {uncoveredMatch.name} נמצאת בקטלוג שלנו, אבל לא אותרה בה תשתית כשרות. בדף היעד
                    כתוב בדיוק מה המצב שם.{' '}
                    <Link
                      href={`/destinations/${uncoveredMatch.slug}`}
                      className="font-semibold text-sunset-deep hover:underline"
                    >
                      לדף היעד ←
                    </Link>
                  </>
                ) : (
                  <>
                    הכשרות בקטלוג מכסה בינתיים {stats.cities} ערים. אפשר לנסות עיר אחרת, לנקות את
                    החיפוש כדי לראות את כולן, או{' '}
                    <Link href="/countries" className="font-semibold text-sunset-deep hover:underline">
                      לעיין בקטלוג היעדים
                    </Link>
                    .
                  </>
                )}
              </p>
              {query.trim() && (
                <button
                  onClick={() => setQuery('')}
                  className="mt-3 min-h-11 rounded-full bg-sunset px-5 text-sm font-bold text-cream transition hover:bg-sunset-deep"
                >
                  הצגת כל הערים
                </button>
              )}
            </div>
          )}

          <div className="mt-12 border-t border-night/15">
            <Fold title="מאיפה המידע, ומה הוא לא אומר">
              <div className="max-w-2xl space-y-2">
                <p>
                  המידע נאסף ממקורות ציבוריים. {stats.places - stats.verified} מהמקומות מופיעים בלי תאריך
                  בדיקה שלנו, וזה כתוב ליד כל אחד מהם.
                </p>
                <p>
                  מקום שלא מופיע כאן יכול להיות כשר. זה אומר רק שאין לנו עליו מידע. ב-{stats.citiesWithout}{' '}
                  יעדים נוספים בקטלוג אין לנו מידע כשרות, וזה כתוב בעמוד של כל יעד.
                </p>
              </div>
            </Fold>
          </div>
        </div>
      )}
    </div>
  );
}

import { notFound } from 'next/navigation';
import Link from 'next/link';
import type { Metadata } from 'next';
import { destinations } from '@/data/destinations';
import { countries } from '@/data/countries';
import { hePrefix, inHe } from '@/lib/hebrew';
import { daysHe } from '@/lib/duration';
import { itineraryDays } from '@/lib/seo/guide';
import {
  ITINERARY_LENGTHS,
  isItineraryLength,
  rolledOutItineraryPages,
  toDestLike,
} from '@/lib/seo/itineraries';

/** The catalog, in the shape the rollout function takes. Computed once per module. */
const ROLLOUT_INPUT = destinations.map(toDestLike);
import { pageMetadata } from '@/lib/seo/site';
import { itinerarySnippet } from '@/lib/seo/snippets';
import { relatedItineraries } from '@/lib/seo/itineraryLinks';
import ItineraryLinks from '@/components/seo/ItineraryLinks';
import { breadcrumbLd } from '@/lib/seo/jsonLd';
import JsonLd from '@/components/seo/JsonLd';
import PhotoCredits from '@/components/PhotoCredits';
import { creditsFor, shareImage } from '@/lib/server/photoCredit';
import CatalogImage from '@/components/CatalogImage';
import { categoryMeta } from '@/lib/categories';
import type { Place } from '@/lib/types';
import ItineraryMap from './ItineraryMap';
import OpenInPlanner from './OpenInPlanner';
import { seasonFactTitle, travelFactTitle } from '@/lib/domestic';
import { fullRouteTrip } from '@/lib/trip/generate';

/**
 * "maslul 5 yamim be-Roma" (a 5-day Rome itinerary) - the query shape Israelis actually type.
 *
 * ## Why this page type exists
 *
 * The site had indexable destination, country and collection pages and nothing for
 * the real query. A page about Rome is not a page about a five-day Rome itinerary,
 * and the second is what gets searched. See `lib/seo/itineraries.ts` for the page
 * set, the market rollout order and why only 30 ship first.
 *
 * ## Why it is not a thin page
 *
 * Every block below is real catalog content, unique to this pair or this city: the
 * actual stops for this length with their own descriptions, a map of exactly those
 * stops, the real season line, the real kashrut note (including the honest "there is
 * nothing here" ones), flights from TLV, and an editorial verdict that names
 * drawbacks. Nothing is generated and nothing is padded.
 *
 * ## And it is a landing page, not an article
 *
 * `OpenInPlanner` opens **this exact itinerary** in the planner, editable, in one
 * tap. That is the difference between a reader and a user, and it is the only thing
 * on the page a competitor cannot copy from the catalog.
 *
 * Static: `generateStaticParams` returns the rolled-out set, and `dynamicParams`
 * is false, so a length that is not rolled out 404s rather than rendering on demand.
 * That keeps the crawlable surface exactly the submitted surface.
 */

export const dynamicParams = false;

export function generateStaticParams() {
  return rolledOutItineraryPages(ROLLOUT_INPUT).map((p) => ({
    slug: p.slug,
    days: String(p.days),
  }));
}

function resolve(slugRaw: string, daysRaw: string) {
  const days = Number(daysRaw);
  if (!Number.isInteger(days) || !isItineraryLength(days)) return null;
  const dest = destinations.find((d) => d.slug === slugRaw);
  if (!dest || dest.itinerary.length < days) return null;
  const country = countries.find((c) => c.slug === dest.countrySlug);
  if (!country) return null;
  return { dest, country, days };
}

/** "maslul 5 yamim be-Roma" (a 5-day Rome itinerary) - hePrefix, because Vienna and Venice both start with a vav. */
const pageTitle = (name: string, days: number) => `מסלול ${daysHe(days)} ${inHe(name)}`;

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string; days: string }>;
}): Promise<Metadata> {
  const { slug, days: daysRaw } = await params;
  const r = resolve(slug, daysRaw);
  if (!r) return pageMetadata({ path: '/itinerary', title: 'מסלול', noindex: true });
  const { dest, country, days } = r;
  /*
    "trip to X N days" - the query shape itself - then the stop count, with the
    description built from this length's real stops, flight and season. Computed,
    so it cannot drift from the catalog; see `@/lib/seo/snippets`.
  */
  const { title, description } = itinerarySnippet(dest, country, days);

  const image = shareImage(dest.photo, dest.name);

  return pageMetadata({
    path: `/itinerary/${dest.slug}/${days}`,
    title,
    description,
    images: image ? [image] : undefined,
  });
}

export default async function ItineraryPage({
  params,
}: {
  params: Promise<{ slug: string; days: string }>;
}) {
  const { slug, days: daysRaw } = await params;
  const r = resolve(slug, daysRaw);
  if (!r) notFound();
  const { dest, country, days } = r;

  const allDays = itineraryDays(dest);
  const shown = allDays.slice(0, days);
  const stops = shown.reduce((n, d) => n + d.places.length, 0);
  const title = pageTitle(dest.name, days);
  /**
   * How many days the button really opens. Kosher stops are not added to a trip
   * unasked, so London's fifth day (all of it kosher) is on this page and not in the trip.
   */
  const opened = fullRouteTrip(dest, days).days.length;
  const openedTitle = pageTitle(dest.name, opened);
  /** The stops on this itinerary only - the map must match the page, not the city. */
  const mapPlaces = shown.flatMap((d) => d.places);
  /** Every stop the page names, including the options that are not on the map. */
  const listed = shown.flatMap((d) => d.options?.flatMap((o) => o.places) ?? d.places);

  return (
    <>
    <main className="mx-auto w-full max-w-4xl px-4 py-8" dir="rtl">
      <JsonLd
        data={breadcrumbLd([
          { name: 'טיול+', path: '/' },
          { name: 'יעדים', path: '/countries' },
          { name: country.name, path: `/countries/${country.slug}` },
          { name: dest.name, path: `/destinations/${dest.slug}` },
          { name: title, path: `/itinerary/${dest.slug}/${days}` },
        ])}
      />

      {/* ---------- Breadcrumb ---------- */}
      <nav aria-label="מסלול ניווט" className="text-xs font-semibold text-night/65">
        <Link href="/countries" className="hover:text-sunset-deep">
          יעדים
        </Link>
        {' / '}
        <Link href={`/countries/${country.slug}`} className="hover:text-sunset-deep">
          {country.name}
        </Link>
        {' / '}
        <Link href={`/destinations/${dest.slug}`} className="hover:text-sunset-deep">
          {dest.name}
        </Link>
      </nav>

      {/* ---------- Hero ---------- */}
      <header className="mt-3">
        <h1 className="display text-3xl font-black text-night sm:text-4xl">
          {itinerarySnippet(dest, country, days).h1}
        </h1>
        <p className="mt-2 text-sm font-semibold text-night/70">
          {stops} עצירות · {daysHe(days)} · {dest.nameLocal}
          {dest.editorialRating ? ` · המלצת הצוות ${dest.editorialRating.score}/5` : ''}
        </p>
        <p className="mt-3 text-base leading-relaxed text-night/80">{dest.summary}</p>
      </header>

      {/*
        ---------- The CTA, above the itinerary ----------
        A reader who already knows they want this should not have to scroll the whole
        route to act. The same button repeats at the bottom for one who read it all.
      */}
      <div className="mt-5">
        <OpenInPlanner slug={dest.slug} days={days} label={`בנו את ${openedTitle} לתאריכים שלכם`} />
        {opened < days && (
          <p className="mt-2 text-center text-sm font-medium text-night/70">
            במתכנן נפתחים {daysHe(opened)} מתוך {days}. ביום שנשאר בחוץ יש רק מקומות כשרים,
            ואנחנו לא מוסיפים אותם לטיול בלי שביקשתם. אפשר להוסיף אותם{' '}
            <Link href={`/destinations/${dest.slug}`} className="font-bold text-sunset-deep underline">
              מדף היעד
            </Link>
            .
          </p>
        )}
      </div>

      {/* ---------- The map of exactly these stops ---------- */}
      {mapPlaces.length > 0 && (
        <section className="mt-7">
          <h2 className="text-lg font-bold text-night">המסלול על המפה</h2>
          <div className="mt-2 h-72 overflow-hidden rounded-2xl ring-1 ring-night/10 sm:h-96">
            <ItineraryMap places={mapPlaces} center={dest.center} zoom={dest.zoom} />
          </div>
          {shown.some((d) => d.options) && (
            <p className="mt-2 text-xs font-medium text-night/65">
              ביום שיש בו כמה אפשרויות, המפה מציגה את הראשונה. במתכנן אפשר להחליף.
            </p>
          )}
        </section>
      )}

      {/* ---------- Day by day ---------- */}
      <section className="mt-8">
        <h2 className="text-lg font-bold text-night">{title} · יום אחרי יום</h2>
        <ol className="mt-3 space-y-4">
          {shown.map((d) => (
            <li
              key={d.day}
              className="rounded-2xl bg-shell p-4 ring-1 ring-night/10"
            >
              <h3 className="border-e-4 border-sunset pe-3 text-base font-black text-night">
                יום {d.day}: {d.title}
              </h3>
              {d.notes && <p className="mt-1.5 text-sm text-night/70">{d.notes}</p>}
              {d.options ? (
                d.options.map((o, i) => (
                  <div key={o.label} className="mt-4">
                    <h4 className="text-sm font-black text-night">
                      אפשרות {i + 1}: {o.label}
                    </h4>
                    <p className="mt-1 text-sm text-night/70">{o.notes}</p>
                    <Stops places={o.places} />
                  </div>
                ))
              ) : (
                <Stops places={d.places} />
              )}
            </li>
          ))}
        </ol>
        {allDays.length > days && (
          /*
            Honesty, and it is also the internal link that makes the longer page
            worth crawling: this city has more curated days than this page shows.
          */
          <p className="mt-3 text-xs font-semibold text-night/65">
            {inHe(dest.name)} יש אצלנו מסלול מלא של {daysHe(allDays.length)}, והדף הזה מציג את{' '}
            {daysHe(days)} הראשונים שלו.
          </p>
        )}
      </section>

      {/* ---------- The facts that are unique to this city ---------- */}
      <section className="mt-8 grid gap-3 sm:grid-cols-2">
        {dest.bestSeason && (
          <Fact
            title={seasonFactTitle(dest, `מתי כדאי לטוס ${inHe(dest.name)}`, `מתי כדאי לנסוע ${inHe(dest.name)}`)}
            text={dest.bestSeason}
          />
        )}
        <Fact
          title={travelFactTitle(dest, `טיסות ${hePrefix('ל', dest.name)} מתל אביב`)}
          text={dest.practical.flights}
        />
        <Fact title="להתנייד ביעד" text={dest.practical.gettingAround} />
        <Fact title={`ויזה ${hePrefix('ל', country.name)}`} text={country.practical.visa} />
        {/*
          The kashrut note renders whatever the catalog says, including the entries
          that say plainly there is nothing here. That honesty is the point: a
          traveller who keeps kosher needs the negative answer more than the positive
          one, and hiding it would make every page look equally good.
        */}
        <div className="sm:col-span-2">
          <Fact title={`אוכל כשר ${inHe(dest.name)}`} text={dest.practical.kosherOverview} />
        </div>
        {dest.editorialRating && (
          <div className="sm:col-span-2">
            <Fact
              title={`מה דעתנו על ${dest.name}`}
              text={dest.editorialRating.verdict}
            />
          </div>
        )}
      </section>

      {/* ---------- The CTA again, for the reader who got this far ---------- */}
      <div className="mt-8">
        <OpenInPlanner slug={dest.slug} days={days} label={`פתחו את ${openedTitle} במתכנן`} />
        <p className="mt-2 text-center text-xs font-medium text-night/65">
          נפתח במתכנן וניתן לעריכה: להוסיף ימים, להזיז עצירות ולשתף עם מי שנוסע איתכם.
        </p>
      </div>

      <div className="mt-8">
        <Link
          href={`/destinations/${dest.slug}`}
          className="text-sm font-bold text-sunset-deep underline hover:text-sunset"
        >
          כל מה שיש לנו {inHe(dest.name)} ←
        </Link>
      </div>

      {/*
        Other lengths of this city, then other itineraries in the country. It used to be
        other lengths only, which the one-length-per-city rollout left permanently empty.
      */}
      <ItineraryLinks
        heading={`עוד מסלולים ${inHe(country.name)}`}
        links={relatedItineraries(dest.slug, days)}
      />

      {/* Attribution is a licence requirement, not a nicety - most catalog photos are CC BY / CC BY-SA. */}
    </main>
      <PhotoCredits credits={creditsFor([dest.photo, ...listed.map((p) => p.photo)])} />
    </>
  );
}

function Stops({ places }: { places: Place[] }) {
  return (
    <ul className="mt-3 space-y-3">
      {places.map((p) => (
        <li key={p.id} className="flex gap-3">
          <Thumb place={p} />
          <div className="min-w-0">
            <p className="text-sm font-bold text-night">
              {p.name}
              {p.mustSee && <span className="ms-1 text-zest">★</span>}
            </p>
            <p className="mt-0.5 line-clamp-3 text-xs leading-relaxed text-night/70">
              {p.description}
            </p>
          </div>
        </li>
      ))}
    </ul>
  );
}

/**
 * The category tile is the BACKGROUND and the photo sits on top - copied from
 * GuideThumb deliberately. A place with no photo, or one whose URL 404s, reveals the
 * tile instead of an empty box, and it needs no client state to do it (the itinerary
 * page is the crawlable surface and must stay a server component).
 */
function Thumb({ place }: { place: Place }) {
  const meta = categoryMeta[place.category];
  return (
    <div
      className="relative h-16 w-16 shrink-0 overflow-hidden rounded-xl ring-1 ring-night/10"
      style={{ backgroundColor: `${meta.color}1a` }}
      role="img"
      aria-label={meta.label}
    >
      <span aria-hidden className="absolute inset-0 flex items-center justify-center text-xl opacity-80">
        {meta.emoji}
      </span>
      {place.photo && <CatalogImage src={place.photo} alt="" sizes="64px" />}
    </div>
  );
}

function Fact({ title, text }: { title: string; text: string }) {
  return (
    <div className="rounded-2xl bg-shell p-4 ring-1 ring-night/10">
      <h3 className="text-sm font-black text-night">{title}</h3>
      <p className="mt-1.5 text-sm leading-relaxed text-night/75">{text}</p>
    </div>
  );
}

/** Kept so a future length addition cannot silently miss the type. */
export const _lengths = ITINERARY_LENGTHS;

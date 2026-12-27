import Link from 'next/link';
import { ITINERARY_INDEX_HREF, type ItineraryLink } from '@/lib/seo/itineraryLinks';

/**
 * Links to ready day-by-day itineraries: on a destination page, a country page and at
 * the foot of an itinerary. A server component, so the links are in the served HTML.
 *
 * Renders nothing without links, so a city or country that has no live itinerary page
 * is unchanged.
 */
export default function ItineraryLinks({
  heading,
  links,
  className = 'mt-12',
}: {
  heading: string;
  links: ItineraryLink[];
  className?: string;
}) {
  if (links.length === 0) return null;
  return (
    <section className={className}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 className="display text-2xl text-night">{heading}</h2>
        <Link
          href={ITINERARY_INDEX_HREF}
          className="text-sm font-bold text-sunset-deep underline hover:text-sunset"
        >
          לכל המסלולים המוכנים
        </Link>
      </div>
      <ul className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {links.map((l) => (
          <li key={l.href}>
            <Link
              href={l.href}
              className="block h-full rounded-2xl bg-shell p-4 ring-1 ring-night/10 transition hover:ring-night/25"
            >
              <span className="block font-bold text-night">{l.label}</span>
              <span className="mt-1 block text-sm text-night/70">
                {l.stops} עצירות על המפה, מסודרות לפי ימים
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

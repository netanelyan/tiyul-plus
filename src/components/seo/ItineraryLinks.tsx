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
      <ul className="mt-4 grid border-t border-night/15 sm:grid-cols-2 sm:gap-x-12">
        {links.map((l) => (
          <li key={l.href} className="border-b border-night/15">
            <Link
              href={l.href}
              className="group flex min-h-14 items-center justify-between gap-4 py-3"
            >
              <span className="font-bold text-night transition group-hover:text-sunset-deep">{l.label}</span>
              <span className="shrink-0 text-sm text-night/70">{l.stops} עצירות</span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

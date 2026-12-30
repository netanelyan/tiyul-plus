import Link from 'next/link';
import CardPhoto from '@/components/CardPhoto';
import SectionHead from '@/components/home/SectionHead';
import { daysHe } from '@/lib/duration';
import type { FlagshipCard } from '@/lib/server/homeSections';

/**
 * The "hot destinations" mosaic, on a full-width night band: the first city large, the
 * last one wide, the rest between them. Eight cards fill twelve cells on a desktop.
 *
 * Each tile carries what the catalog actually has for that city: how many
 * places, how long the ready route is, how many kosher places - the way a
 * storefront tile says "26 shirts". The numbers are what make the tile a
 * promise rather than a poster, and they are counted server-side from the
 * data, never typed.
 *
 * A server component: the list is pinned, so there is nothing to pick after
 * mount and no skeleton to show - the tiles are in the HTML.
 *
 * "route for N days" with the Hebrew dual: the number form needs a hyphen
 * after the prefix letter ("for-6 days"), the word forms ("two days", "one
 * day") attach directly. Same rule `formatDurationHe` applies to hours.
 */
function routeLengthHe(days: number): string {
  const d = daysHe(days);
  return /^\d/.test(d) ? `מסלול ל-${d}` : `מסלול ל${d}`;
}

export default function Flagships({ cards }: { cards: FlagshipCard[] }) {
  return (
    <section className="full-bleed bg-night">
      <div className="mx-auto max-w-6xl px-4 py-12 sm:py-16">
      <SectionHead
        tone="dark"
        title="היעדים החמים"
        subtitle="הערים שישראלים טסים אליהן הכי הרבה. לכל אחת יש מסלול מוכן ומפה."
        href="/countries"
        linkLabel="כל הקטלוג"
      />

      {/*
        prefetch={false} on this grid and the two below it: Next prefetches
        every visible Link, and the homepage was fetching 11 route payloads
        several times over - 44 requests and 1.5MB decoded before anybody
        clicks anything. On Israeli mobile data that is real money for pages
        most visitors will not open. The click still works exactly as before;
        only the speculative fetch is gone.
      */}
      <div className="mt-7 grid auto-rows-[11rem] grid-cols-2 gap-2 sm:auto-rows-[14rem] sm:gap-3 lg:grid-cols-4">
        {cards.map((d, i) => {
          const large = i === 0;
          const wide = i === cards.length - 1;
          return (
          <Link
            key={d.slug}
            prefetch={false}
            href={`/destinations/${d.slug}`}
            className={`group relative block overflow-hidden rounded-lg ${
              large ? 'col-span-2 row-span-2' : wide ? 'col-span-2' : ''
            }`}
          >
            {d.photo ? (
              <CardPhoto
                photo={d.photo}
                overlay={null}
                className="photo-bg absolute inset-0 transition-transform duration-500 group-hover:scale-105"
                sizes={
                  large
                    ? '(min-width: 1024px) 740px, 140vw'
                    : wide
                      ? '(min-width: 1024px) 560px, 94vw'
                      : '(min-width: 1024px) 360px, 72vw'
                }
              />
            ) : (
              <div className="absolute inset-0 bg-gradient-to-br from-night-soft to-night" />
            )}
            {/* A night gradient at the bottom for text legibility */}
            <div className="absolute inset-0 bg-gradient-to-t from-night/90 via-night/30 to-transparent" />

            <div className="absolute inset-x-0 bottom-0 p-3 text-cream sm:p-4">
              <div className={`display leading-tight ${large ? 'text-4xl sm:text-5xl' : 'text-2xl'}`}>
                {d.name}
              </div>
              <div className="mt-1 text-xs font-medium sm:text-sm">
                {d.places} מקומות
                {d.kosher > 0 && (d.kosher === 1 ? ', אחד כשר' : `, ${d.kosher} כשרים`)}
                {(large || wide) && ` · ${routeLengthHe(d.days)}`}
              </div>
            </div>
          </Link>
          );
        })}
      </div>
      </div>
    </section>
  );
}

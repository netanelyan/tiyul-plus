import Link from "next/link";
import CardPhoto from "@/components/CardPhoto";
import SectionHead from "@/components/home/SectionHead";
import type { CollectionTile } from "@/lib/server/homeSections";

/**
 * Section 8 - the collection hubs as tiles.
 *
 * The hubs existed (they are the SEO layer's category pages) and nothing on
 * the homepage linked to them, so a visitor who thinks "somewhere for a family
 * with kids" rather than "Vienna" had no way in. The count on each tile is the
 * same number the hub page itself shows.
 */
export default function Collections({ tiles }: { tiles: CollectionTile[] }) {
  return (
    <section className="py-10">
      <SectionHead
        title="לפי סוג הטיול"
        subtitle="לא תמיד מחפשים עיר. לפעמים מחפשים חופשה עם ילדים, או אוכל, או היסטוריה."
        href="/collections"
        linkLabel="לכל האוספים"
      />

      {/* Photo tiles since 2026-12-09: the hairline text list that replaced the
          emoji tiles read as plain. A photo from one of the hub's own
          destinations, the title in the headline serif, and the first few
          places in it, so a tile says what is inside before it is opened. */}
      <ul className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 lg:grid-cols-4">
        {tiles.map((t) => (
          <li key={t.slug}>
            <Link
              prefetch={false}
              href={`/collections/${t.slug}`}
              className="card-pop group relative block h-44 overflow-hidden rounded-xl ring-1 ring-night/10 sm:h-52"
            >
              {t.photo ? (
                <CardPhoto
                  photo={t.photo}
                  overlay={null}
                  className="photo-bg absolute inset-0 transition-transform duration-500 group-hover:scale-105"
                  sizes="(min-width: 1024px) 24vw, (min-width: 640px) 31vw, 47vw"
                />
              ) : (
                <div className="absolute inset-0 bg-gradient-to-br from-night-soft to-night" />
              )}
              <div className="absolute inset-0 bg-gradient-to-t from-night/90 via-night/35 to-transparent" />
              <div className="absolute inset-x-0 bottom-0 p-3 sm:p-4">
                <span className="display block text-lg leading-tight text-cream drop-shadow sm:text-xl">
                  {t.title}
                </span>
                {t.sample.length > 0 && (
                  <span className="mt-1 block truncate text-xs font-semibold text-cream/80">
                    {t.sample.join(" · ")}
                  </span>
                )}
                <span className="mt-1 block text-[11px] font-bold text-cream/70">
                  {t.count} יעדים
                </span>
              </div>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

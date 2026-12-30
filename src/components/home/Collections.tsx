import Link from "next/link";
import CardPhoto from "@/components/CardPhoto";
import SectionHead from "@/components/home/SectionHead";
import type { CollectionTile } from "@/lib/server/homeSections";

/**
 * Four of the collection hubs as tall pictures with the words under them.
 *
 * The hubs existed (they are the SEO layer's category pages) and nothing on
 * the homepage linked to them, so a visitor who thinks "somewhere for a family
 * with kids" rather than "Vienna" had no way in. The count on each tile is the
 * same number the hub page itself shows.
 */
export default function Collections({ tiles }: { tiles: CollectionTile[] }) {
  return (
    <section className="py-12 sm:py-16">
      <SectionHead
        title="לפי סוג הטיול"
        subtitle="לא תמיד מחפשים עיר. לפעמים מחפשים חופשה עם ילדים, או אוכל, או היסטוריה."
        href="/collections"
        linkLabel="לכל האוספים"
      />

      <ul className="mt-6 grid grid-cols-2 gap-x-3 gap-y-7 sm:gap-x-5 lg:grid-cols-4">
        {tiles.map((t) => (
          <li key={t.slug}>
            <Link prefetch={false} href={`/collections/${t.slug}`} className="group block">
              <CardPhoto
                photo={t.photo}
                overlay={null}
                className="photo-bg relative aspect-[4/5] overflow-hidden rounded-lg"
                // The width of the whole photo: in a tall box it is drawn wider than the box
                sizes="(min-width: 1024px) 520px, 88vw"
              />
              <span className="display mt-3 block text-xl leading-tight text-night transition group-hover:text-sunset-deep sm:text-2xl">
                {t.title}
              </span>
              <span className="mt-1 block text-xs font-medium text-night/70 sm:text-sm">
                {t.count} יעדים, בהם {t.sample.join(", ")}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

import Link from 'next/link';
import SectionHead from '@/components/home/SectionHead';
import type { CollectionTile } from '@/lib/server/homeSections';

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

      <ul className="mt-4 grid grid-cols-1 gap-x-10 sm:grid-cols-2 lg:grid-cols-3">
        {tiles.map((t) => (
          <li key={t.slug}>
            <Link
              prefetch={false}
              href={`/collections/${t.slug}`}
              className="group flex h-full items-baseline justify-between gap-3 border-b border-night/15 py-3.5 transition hover:border-night/40"
            >
              {/* Text only since 2026-12-09: the emoji squares read as a template. */}
              <span className="text-sm font-bold leading-snug text-night sm:text-base">{t.title}</span>
              <span className="shrink-0 text-xs font-semibold text-night/70">{t.count} יעדים</span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

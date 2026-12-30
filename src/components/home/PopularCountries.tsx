import Link from 'next/link';
import Flag from '@/components/Flag';
import SectionHead from '@/components/home/SectionHead';
import type { CountryTile } from '@/lib/server/homeSections';

/**
 * Popular countries as an index: a name, its flag and "5 destinations · 81 places", both
 * numbers counted from the catalog. Plain rows on purpose, between two sections of photos.
 */

/** "5 destinations" with the dual for two, and "one destination" for one. */
function destinationsHe(n: number): string {
  if (n === 1) return 'יעד אחד';
  if (n === 2) return 'שני יעדים';
  return `${n} יעדים`;
}

export default function PopularCountries({ tiles }: { tiles: CountryTile[] }) {
  return (
    <section className="py-12 sm:py-16">
      <SectionHead
        title="מדינות פופולריות"
        subtitle="לכל מדינה יש עמוד משלה עם ויזה, מטבע, סים ותשלומים, ובתוכו הערים."
        href="/countries"
        linkLabel="לכל המדינות"
      />

      <ul className="mt-6 grid border-t border-night/15 sm:grid-cols-2 sm:gap-x-12">
        {tiles.map((c) => (
          <li key={c.slug} className="border-b border-night/15">
            <Link
              prefetch={false}
              href={`/countries/${c.slug}`}
              className="group flex min-h-14 items-center gap-3 py-3"
            >
              <Flag flag={c.flag} label={c.name} size="md" />
              <span className="display text-xl text-night transition group-hover:text-sunset-deep sm:text-2xl">
                {c.name}
              </span>
              <span className="ms-auto shrink-0 text-xs font-medium text-night/70 sm:text-sm">
                {destinationsHe(c.destinations)} · {c.places} מקומות
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

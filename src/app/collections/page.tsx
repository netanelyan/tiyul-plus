import type { Metadata } from 'next';
import Link from 'next/link';
import { pageMetadata } from '@/lib/seo/site';
import { breadcrumbLd } from '@/lib/seo/jsonLd';
import JsonLd from '@/components/seo/JsonLd';
import { HUBS, hubMembers } from '@/lib/seo/hubs';
import { promotedMembers } from '@/lib/seo/hubData';
import { leadPhotos } from '@/lib/seo/hubLead';
import { itineraryIndex, itineraryLinks } from '@/lib/seo/itineraryLinks';
import { daysHe } from '@/lib/duration';
import Flag from '@/components/Flag';
import CardPhoto from '@/components/CardPhoto';

const TITLE = 'אוספי יעדים לפי אופי הטיול | טיול+';
const DESCRIPTION =
  'יעדים מסודרים לפי מה שמחפשים: אוכל כשר, טיול משפחתי, טבע, היסטוריה, אמנות או חופשה קצרה. כל אוסף בנוי מהמקומות שבאמת יש בכל יעד.';

/*
  Through the shared helper, which is what puts the share image back. This
  page had the canonical right and served no og:image at all: declaring an
  openGraph block replaces the parent's rather than merging into it, so its
  images went with it and a WhatsApp share of this page had no picture.
*/
export const metadata: Metadata = pageMetadata({
  path: '/collections',
  title: TITLE,
  description: DESCRIPTION,
});

/**
 * The hub index.
 *
 * Its job is structural as much as editorial: it gives every hub one inbound
 * link from a page that is itself in the sitemap, so a crawler reaches all
 * twelve from the homepage in two hops.
 */
export default function CollectionsIndex() {
  const members = promotedMembers();
  const lead = leadPhotos(members);

  return (
    <div>
      <JsonLd
        data={breadcrumbLd([
          { name: 'טיול+', path: '/' },
          { name: 'אוספי יעדים', path: '/collections' },
        ])}
      />
      <nav aria-label="מיקום באתר" className="text-sm text-night/70">
        <Link href="/" className="transition hover:text-night">
          טיול+
        </Link>{' '}
        / אוספי יעדים
      </nav>

      <h1 className="display mt-4 text-4xl text-night sm:text-5xl">אוספי יעדים</h1>
      <p className="mt-2 max-w-2xl leading-relaxed text-night/75">
        לפעמים מחפשים סוג של טיול ועוד לא יודעים לאן.
      </p>
      <p className="mt-2 text-sm text-night/70">
        כבר יודעים לאן?{' '}
        <a href="#itineraries" className="font-bold text-night underline">
          {itineraryLinks.length} מסלולים מוכנים לפי מדינה
        </a>
      </p>

      {/*
        Each collection leads with a photograph of a destination that is
        actually in it.

        Tall pictures with the title under them, as on the homepage. Each card also carried its
        collection's intro until 2026-12-30: twelve paragraphs to read before choosing, when
        the title already says it and the collection's own page opens with that text.

        `CardPhoto` rather than a background-image, for the reason entry (ff)
        records: a background image cannot be lazily loaded, and twelve of them
        would all fetch on load.
      */}
      <ul className="mt-8 grid grid-cols-2 gap-x-3 gap-y-8 sm:grid-cols-3 sm:gap-x-5 lg:grid-cols-4">
        {HUBS.map((hub) => (
          <li key={hub.slug}>
            <Link prefetch={false} href={`/collections/${hub.slug}`} className="group block">
              <CardPhoto
                photo={lead.get(hub.slug)}
                overlay={null}
                className="photo-bg relative aspect-[4/5] overflow-hidden rounded-lg"
                // The width of the whole photo: in a tall box it is drawn wider than the box
                sizes="(min-width: 1024px) 520px, 88vw"
              />
              <h2 className="display mt-3 text-xl leading-tight text-night transition group-hover:text-sunset-deep sm:text-2xl">
                {hub.title}
              </h2>
              <p className="mt-1 text-xs font-medium text-night/70 sm:text-sm">
                {hubMembers(hub, members).length} יעדים
              </p>
            </Link>
          </li>
        ))}
      </ul>

      {/*
        The index of the itinerary landing pages. A section here rather than a page of its
        own: this is already the "other way into the catalog" and every page's footer links
        to it. Grouped by country so it reads as a short list per country.
      */}
      <section id="itineraries" className="mt-14 scroll-mt-24">
        <h2 className="display text-3xl text-night">מסלולים מוכנים לפי מדינה</h2>
        <p className="mt-2 max-w-2xl leading-relaxed text-night/75">
          כל מסלול מחולק לימים, עם מפה של העצירות. אפשר לפתוח אותו במתכנן ולשנות לפי התאריכים
          שלכם.
        </p>
        <ul className="mt-6 gap-x-6 sm:columns-2 lg:columns-3">
          {itineraryIndex().map((g) => (
            <li key={g.slug} className="break-inside-avoid border-t border-night/10 pb-5 pt-3">
              <h3 className="font-bold text-night">
                <Flag flag={g.flag} label={g.name} className="me-2" />
                {g.name}
              </h3>
              {/* On a phone the cities flow in a line, so 80 links stay a short scroll. */}
              <ul className="mt-1 flex flex-wrap gap-x-5 sm:block">
                {g.links.map((l) => (
                  <li key={l.href}>
                    <Link
                      href={l.href}
                      className="block py-1.5 text-sm text-night/80 underline-offset-2 transition hover:text-night hover:underline"
                    >
                      {l.city}, {daysHe(l.days)}
                    </Link>
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ul>
      </section>

      <p className="mt-10 text-sm text-night/70">
        מחפשים לפי מדינה?{' '}
        <Link href="/countries" className="font-bold text-night underline">
          קטלוג המדינות
        </Link>{' '}
        · מחפשים אוכל כשר?{' '}
        <Link href="/kosher" className="font-bold text-night underline">
          מדריך הכשרות
        </Link>
      </p>
    </div>
  );
}

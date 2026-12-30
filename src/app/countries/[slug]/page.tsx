import type { Metadata } from 'next';
import { adapterLink, powerSentence } from '@/data/gear';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { canonical } from '@/lib/seo/site';
import { countrySnippet, visaHeading } from '@/lib/seo/snippets';
import { firstSentence } from '@/lib/seo/facts';
import { hePrefix, inHe } from '@/lib/hebrew';
import { breadcrumbLd, countryLd } from '@/lib/seo/jsonLd';
import JsonLd from '@/components/seo/JsonLd';
import ItineraryLinks from '@/components/seo/ItineraryLinks';
import { daysHe } from '@/lib/duration';
import { itinerariesForCountry } from '@/lib/seo/itineraryLinks';
import { getProvider } from '@/lib/providers';
import Flag from '@/components/Flag';
import CardPhoto from '@/components/CardPhoto';
import { countries } from '@/data/countries';
import { destinations } from '@/data/destinations';
import PhotoCredits from '@/components/PhotoCredits';
import { creditsFor, shareImage, widestThumb } from '@/lib/server/photoCredit';


export function generateStaticParams() {
  return countries.map((c) => ({ slug: c.slug }));
}

/**
 * This page already set a title. It had no description, no canonical and no
 * per-country Open Graph, so a shared link showed the site-wide card and the
 * search snippet fell back to whatever Google chose to scrape.
 *
 * Title, description and the hero heading come from `countrySnippet`, built from
 * the country's own data and its cities' (or a hand-written override in
 * `@/data/seoOverrides`); see `@/lib/seo/snippets`. Nothing is generated.
 */
export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const country = countries.find((c) => c.slug === slug);
  if (!country) return {};

  const { title, description } = countrySnippet(country, destinations.filter((d) => d.countrySlug === slug));
  const url = canonical(`/countries/${country.slug}`);
  // Widened to what the original really allows - the stored 500px thumb is below
  // the width Facebook and WhatsApp need for a large card. See `shareImage`.
  const image = shareImage(country.photo, `${country.name} - ${country.tagline}`);

  return {
    title,
    description,
    alternates: { canonical: url },
    openGraph: {
      type: 'article',
      locale: 'he_IL',
      siteName: 'טיול+',
      url,
      title,
      description,
      ...(image ? { images: [image] } : {}),
    },
    twitter: {
      card: 'summary_large_image',
      title,
      description,
      ...(image ? { images: [image] } : {}),
    },
  };
}

export default async function CountryPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const provider = getProvider();
  const country = await provider.getCountry(slug);
  if (!country) notFound();
  const cities = (await provider.getDestinations()).filter((d) => d.countrySlug === slug);

  const { h1 } = countrySnippet(country, destinations.filter((d) => d.countrySlug === slug));
  // The visa row has a heading of its own, so it is not one of these. The home country has no visa question.
  const visaTitle = visaHeading(country);
  const visaAnswer = firstSentence(country.practical.visa);
  const power = powerSentence(country.slug);
  const practicalItems: { title: string; text: string; link?: { href: string; label: string } | null }[] = [
    ...(visaTitle ? [] : [{ title: 'ויזה', text: country.practical.visa }]),
    { title: 'מטבע', text: country.practical.currency },
    { title: 'סים וגלישה', text: country.practical.sim },
    { title: 'תשלומים', text: country.practical.payments },
    // Since 2026-12-09: does an Israeli charger fit here (src/data/plugs.ts). Where it
    // does not, the adapter on /gear, which is where the affiliate disclosure is.
    ...(power ? [{ title: 'חשמל ושקעים', text: power, link: adapterLink(country.slug) }] : []),
  ];

  return (
    <div>
      <JsonLd
        data={[
          breadcrumbLd([
            { name: 'טיול+', path: '/' },
            { name: 'יעדים', path: '/countries' },
            { name: country.name, path: `/countries/${country.slug}` },
          ]),
          countryLd(country, cities.length),
        ]}
      />
      {/*
        The same top as a city page: the photo carries the name and nothing else, so it does
        not have to be darkened to hold a paragraph. `priority` because it is the largest
        thing on the first screen; every photo below it loads lazily.
      */}
      <div className="photo-bg relative -mx-4 -mt-8 flex h-72 items-end overflow-hidden sm:mx-0 sm:mt-0 sm:h-[26rem] sm:rounded-2xl">
        <CardPhoto
          photo={widestThumb(country.photo)}
          priority
          className="absolute inset-0"
          sizes="(min-width: 1152px) 1120px, 100vw"
          overlay={null}
        />
        <div className="absolute inset-x-0 bottom-0 h-3/4 bg-gradient-to-t from-night/90 via-night/45 to-transparent" />
        <div className="relative p-5 sm:p-8">
          <div className="text-sm font-medium text-cream/90">
            <Link href="/countries" className="transition hover:text-cream">יעדים</Link> / {country.name}
          </div>
          <h1 className="display mt-2 text-4xl text-cream sm:text-6xl">{h1}</h1>
          <p className="mt-1 flex items-center gap-2 text-base font-medium text-cream/90">
            <Flag flag={country.flag} label={country.name} size="md" />
            {country.nameLocal}
          </p>
        </div>
      </div>

      <p className="mt-6 max-w-3xl text-lg leading-relaxed text-night/85 sm:mt-8">{country.summary}</p>

      {/* Where to go comes first: it is what the page is opened for */}
      <section className="mt-12">
        <h2 className="display text-3xl text-night">לאן נוסעים {inHe(country.name)}</h2>
        <ul
          className={`mt-6 grid gap-x-3 gap-y-8 sm:gap-x-5 ${
            cities.length === 1
              ? 'sm:grid-cols-2'
              : cities.length % 3 === 0 || cities.length > 4
                ? 'grid-cols-2 lg:grid-cols-3'
                : 'grid-cols-2'
          }`}
        >
          {cities.map((d) => (
            <li key={d.slug}>
              <Link href={`/destinations/${d.slug}`} className="group block">
                <CardPhoto
                  photo={widestThumb(d.photo, 1280)}
                  overlay={null}
                  className="photo-bg relative aspect-[4/3] overflow-hidden rounded-lg sm:aspect-[3/2]"
                  sizes="(min-width: 1024px) 560px, (min-width: 640px) 50vw, 94vw"
                />
                <h3 className="display mt-3 text-xl leading-tight text-night transition group-hover:text-sunset-deep sm:text-2xl">
                  {d.name}
                </h3>
                <p className="mt-1 text-sm leading-relaxed text-night/75">{d.tagline}</p>
                <p className="mt-1 text-xs font-medium text-night/70">
                  {daysHe(d.days)}
                  {d.kosherCount > 0 &&
                    ` · ${d.kosherCount === 1 ? 'מקום כשר אחד' : `${d.kosherCount} מקומות כשרים`}`}
                  {d.editorialRating && (
                    <span title="דירוג עריכתי של צוות טיול+, לא ממוצע של ביקורות משתמשים">
                      {' '}
                      · המלצת הצוות {d.editorialRating.score.toFixed(1)}/5
                    </span>
                  )}
                </p>
              </Link>
            </li>
          ))}
        </ul>
      </section>

      {/*
        One list instead of a visa section and four boxes. The visa row keeps the question
        people search as its heading; the text is `practical.visa` exactly as written, with its
        first sentence - the answer - in bold.
      */}
      <section className="mt-14">
        <h2 className="display text-3xl text-night">
          {visaTitle ? `לפני שטסים ${hePrefix('ל', country.name)}` : 'לפני שיוצאים לדרך'}
        </h2>
        <div className="mt-5 border-t border-night/15">
          {visaTitle && (
            <div className="border-b border-night/15 py-4 sm:grid sm:grid-cols-[14rem_1fr] sm:gap-6">
              <h3 className="font-bold text-night">{visaTitle}</h3>
              <p className="mt-1 leading-relaxed text-night/80 sm:mt-0">
                <strong className="font-bold text-night">{visaAnswer}</strong>
                {country.practical.visa.slice(visaAnswer.length)}
              </p>
            </div>
          )}
          {practicalItems.map((item) => (
            <div
              key={item.title}
              className="border-b border-night/15 py-4 sm:grid sm:grid-cols-[14rem_1fr] sm:gap-6"
            >
              <h3 className="font-bold text-night">{item.title}</h3>
              <div className="mt-1 leading-relaxed text-night/80 sm:mt-0">
                {item.text}
                {item.link && (
                  <Link
                    href={item.link.href}
                    prefetch={false}
                    className="mt-1 block font-bold text-sunset-deep underline underline-offset-2"
                  >
                    {item.link.label}
                  </Link>
                )}
              </div>
            </div>
          ))}
        </div>
      </section>

      <ItineraryLinks
        heading={`מסלולים מוכנים ${inHe(country.name)}`}
        links={itinerariesForCountry(country.slug)}
      />

      {/* Attribution for the country hero and every city card on this page. */}
      <PhotoCredits credits={creditsFor([country.photo, ...cities.map((d) => d.photo)])} />
    </div>
  );
}

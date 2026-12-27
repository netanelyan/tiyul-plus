import type { Metadata } from 'next';
import { getProvider } from '@/lib/providers';
import { isKosher } from '@/lib/categories';
import KosherSearch, { type KosherCity } from './KosherSearch';
import { pageMetadata } from '@/lib/seo/site';
import JsonLd from '@/components/seo/JsonLd';
import { collectionPageLd } from '@/lib/seo/jsonLd';

/**
 * Standalone kosher search - a separate entry point from the filter on each
 * destination page: for whoever wants to know "is there kosher food in city X"
 * without going through the full destination page first. Draws from the same
 * validated data (destinations.ts) - never invents entries for cities that are
 * not in the catalog.
 *
 * The page opens as a directory: every city that genuinely has kosher entries
 * is shown as a card before anything is typed, and the search only filters
 * them in real time.
 */
export const metadata: Metadata = pageMetadata({
  path: '/kosher',
  title: 'כשרות | טיול+',
  description:
    'ספריית הכשרות של טיול+: כל הערים בקטלוג שיש בהן מסעדות, חנויות ובתי חב"ד, עם מפה ופרטים. המידע נאסף ממקורות ציבוריים, אז כדאי לוודא מול המקום.',
});

export default async function KosherPage() {
  const provider = getProvider();
  const [summaries, countries] = await Promise.all([
    provider.getDestinations(),
    provider.getCountries(),
  ]);
  const fullDests = await Promise.all(summaries.map((s) => provider.getDestination(s.slug)));
  const countryName = (slug: string) => countries.find((c) => c.slug === slug)?.name ?? '';

  const cities: KosherCity[] = fullDests
    .filter((d) => d !== null)
    .map((d) => ({
      slug: d.slug,
      name: d.name,
      nameLocal: d.nameLocal,
      altSpellings: d.altSpellings,
      flag: d.flag,
      country: countryName(d.countrySlug),
      photo: d.photo,
      center: d.center,
      zoom: d.zoom,
      kosherOverview: d.practical.kosherOverview,
      kosherPlaces: d.places.filter((p) => isKosher(p.category)),
    }));

  // Exactly the cities the directory renders: KosherSearch drops any city with
  // no kosher place, so listing all of them here would describe a page with
  // more on it than this one has.
  const listed = cities.filter((c) => c.kosherPlaces.length > 0);

  return (
    <div>
      <JsonLd
        data={collectionPageLd({
          name: 'ספריית הכשרות של טיול+',
          description: `${listed.length} ערים בקטלוג עם מסעדות, חנויות ובתי חב"ד, כולל מפה ופרטי ההשגחה כפי שנמסרו.`,
          path: '/kosher',
          items: listed.map((c) => ({ name: c.name, path: `/destinations/${c.slug}` })),
        })}
      />

      <h1 className="display text-3xl text-night sm:text-4xl">כשרות בעולם</h1>
      <p className="mt-2 max-w-2xl leading-relaxed text-night/70">
        כל מקום כשר שיש לנו בקטלוג, לפי עיר: מסעדות, חנויות ובתי חב&quot;ד, עם מפה, פרטים
        ופרטי ההשגחה כפי שנמסרו. המידע נאסף ממקורות ציבוריים, ולכן חשוב לוודא מול המקום לפני הביקור.
      </p>
      <KosherSearch cities={cities} />
    </div>
  );
}

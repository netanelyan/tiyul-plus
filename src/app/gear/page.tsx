import type { Metadata } from 'next';
import Link from 'next/link';
import PageShell from '@/components/PageShell';
import GearList from '@/components/GearList';
import { GEAR_GROUPS } from '@/data/gear';
import { readGear } from '@/lib/server/gearCatalog';
import { pageMetadata } from '@/lib/seo/site';

/**
 * /gear - the travel gear we recommend, in one place (2026-12-09). The page the
 * Instagram bio and the videos can point to; the trip view shows a few of the
 * same items per trip, with the adapter the destination needs.
 *
 * Rebuilt hourly, so the daily price refresh reaches it without a release.
 */
export const revalidate = 3600;

export const metadata: Metadata = pageMetadata({
  path: '/gear',
  title: 'ציוד לטיול מאליאקספרס - מתאמים, סוללה ומשקל מזוודה | טיול+',
  description:
    'הציוד הקטן שחוסך בעיות בטיול: מתאם לשקע של היעד, סוללה ניידת לתיק היד, משקל מזוודה, תיק גב לטיסה וציוד לחורף. הכול מאליאקספרס, עם מחיר מעודכן.',
});

export default async function Page() {
  const gear = await readGear();
  return (
    <PageShell title="ציוד לטיול מאליאקספרס">
      <p>
        אלה הדברים שהכי קל לשכוח עד שצריך אותם בחו״ל. בחרנו כל מוצר לפי דירוג הקונים וכמות המכירות, ואם עוד לא
        בטוחים אם המטען שלכם נכנס לשקע ביעד, זה כתוב בעמוד של כל מדינה{' '}
        <Link href="/countries" className="font-bold text-sunset-deep hover:underline">
          ברשימת היעדים
        </Link>
        .
      </p>
      <p>כל המוצרים כאן נמכרים באליאקספרס, והקישורים פותחים את עמוד המוצר שם.</p>
      <div className="pt-3">
        <GearList
          sections={GEAR_GROUPS.map((g) => ({
            title: g.title,
            rows: g.kinds.flatMap((kind) => gear.items.filter((item) => item.kind === kind).map((item) => ({ item }))),
          }))}
          checked={gear.checked}
          place="gear"
        />
      </div>
    </PageShell>
  );
}

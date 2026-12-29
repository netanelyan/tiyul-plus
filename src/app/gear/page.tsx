import type { Metadata } from 'next';
import Link from 'next/link';
import PageShell from '@/components/PageShell';
import GearList from '@/components/GearList';
import { gearItems } from '@/data/gear';
import { pageMetadata } from '@/lib/seo/site';

/**
 * /gear - the travel gear we recommend, in one place (2026-12-09). The page the
 * Instagram bio and the videos can point to; the trip view shows the same items
 * per trip, with the adapter the destination needs.
 */
export const metadata: Metadata = pageMetadata({
  path: '/gear',
  title: 'ציוד לטיול מאליאקספרס - מתאמים, סוללה ומשקל מזוודה | טיול+',
  description:
    'הציוד הקטן שחוסך בעיות בטיול: מתאם לשקע של היעד, סוללה ניידת לתיק היד, משקל מזוודה ובקבוקונים לנוזלים. הכול מאליאקספרס, עם מחיר ודירוג.',
});

export default function Page() {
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
        <GearList items={gearItems} />
      </div>
    </PageShell>
  );
}

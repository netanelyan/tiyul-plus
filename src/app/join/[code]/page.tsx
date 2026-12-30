import type { Metadata } from 'next';
import JoinClient from './JoinClient';

const DESCRIPTION = 'נכנסים לראות את המסלול, מצביעים על העצירות ומציעים מקומות. בחינם.';

export const metadata: Metadata = {
  title: 'הזמנה לטיול משותף | טיול+',
  description: DESCRIPTION,
  /*
    Written out, because without it the preview was the site's own advert and nothing said it was
    an invitation. The picture is `opengraph-image.jpg` beside this file.
  */
  openGraph: {
    type: 'website',
    locale: 'he_IL',
    siteName: 'טיול+',
    title: 'הזמינו אתכם לתכנן טיול ביחד',
    description: DESCRIPTION,
  },
  twitter: { card: 'summary_large_image', title: 'הזמינו אתכם לתכנן טיול ביחד', description: DESCRIPTION },
  robots: { index: false, follow: true },
};

/**
 * /join/<code> - the friends' side of a shared trip. Signed out, the invite
 * link shows a read-only outline of the trip; signing in joins it, and then they
 * see the live trip and vote on stops. Voting needs an account (one vote per
 * person), but not premium - the whole thing is free.
 *
 * The preview's words and picture are the same for every invite on purpose. A link preview gets
 * forwarded, and looking the code up here would open a second way to try codes, outside the limit
 * in /api/group/preview.
 */
export default async function JoinPage({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  return <JoinClient code={code} />;
}

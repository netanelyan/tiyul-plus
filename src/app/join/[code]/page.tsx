import type { Metadata } from 'next';
import JoinClient from './JoinClient';

export const metadata: Metadata = {
  title: 'הצטרפות לטיול משותף | טיול+',
  description: 'הוזמנתם לראות טיול ולהצביע על העצירות · טיול+',
  robots: { index: false, follow: true },
};

/**
 * /join/<code> - the friends' side of a shared trip. Signed out, the invite
 * link shows a read-only outline of the trip; signing in joins it, and then they
 * see the live trip and vote on stops. Voting needs an account (one vote per
 * person), but not premium - the whole thing is free.
 *
 * The title and description stay generic on purpose: a link preview gets
 * forwarded, and the trip's name is the organizer's own words (sharePreview.ts).
 */
export default async function JoinPage({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  return <JoinClient code={code} />;
}

import type { Metadata } from 'next';
import { getProvider } from '@/lib/providers';
import PlannerClient from './PlannerClient';
import { pageMetadata } from '@/lib/seo/site';

export const metadata: Metadata = pageMetadata({
  path: '/planner',
  title: 'מתכנן מסלולים | טיול+',
  noindex: true,
});

export default async function PlannerPage({
  searchParams,
}: {
  searchParams: Promise<{ dest?: string }>;
}) {
  const { dest } = await searchParams;
  const provider = getProvider();
  // **Summaries, not full destinations.** This used to fetch all 166 destinations in full and
  // pass them as props - i.e. the whole catalog serialised into the page's HTML: 555kB, and a
  // TTFB of ~200ms against 10-20ms on the other pages. It reaches the client a second time as
  // JS through TripWorkspace anyway, so that was a double delivery of the same data. The
  // picker and the templates need only a name, a flag and a day count.
  // The full country list was fetched here and never read on the client at all - removed.
  const summaries = await provider.getDestinations();
  /*
    No city unless the link named one. Falling back to the first catalog entry meant
    every visitor opened the planner with Vienna already chosen - a choice nobody
    made, and one that "build my trip" would quietly act on.
  */
  const initial = summaries.find((d) => d.slug === dest)?.slug ?? '';
  return <PlannerClient summaries={summaries} initialSlug={initial} />;
}

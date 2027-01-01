import type { Metadata } from 'next';
import Link from 'next/link';
import VideoGrid from './VideoGrid';
import { readVideoFeed } from '@/lib/server/videoFeed';
import { pageMetadata } from '@/lib/seo/site';

/**
 * /videos - the page our Instagram and TikTok profiles link to. Somebody arrives a few seconds after a video,
 * so the newest is first, looks as it did in the app, and opens the trip for its place.
 *
 * Not for search engines: the titles are headlines of videos, and the place pages are what should rank.
 */
export const revalidate = 600;

export const metadata: Metadata = pageMetadata({
  path: '/videos',
  title: 'המקומות מהסרטונים | טיול+',
  description: 'ראיתם סרטון שלנו? כאן מוצאים את המקום שלו, עם מסלול מוכן ומפה.',
  noindex: true,
});

export default async function VideosPage() {
  const videos = await readVideoFeed();
  return (
    <div>
      <h1 className="display text-4xl text-night sm:text-5xl">המקומות מהסרטונים</h1>
      <p className="mt-2 text-night/75">
        {videos.length
          ? 'בוחרים סרטון ומקבלים מסלול למקום, עם מפה. בחינם ובלי הרשמה.'
          : 'הסרטונים לא נטענו כרגע. אפשר לבחור מקום מרשימת היעדים.'}
      </p>
      <div className="mt-5 flex flex-wrap items-center gap-x-5 gap-y-3">
        <Link
          href="/planner"
          className="rounded-xl bg-sunset px-5 py-3 font-bold text-cream transition hover:bg-sunset-deep"
        >
          לתכנן טיול משלכם
        </Link>
        <Link href="/countries" className="font-bold text-sunset-deep hover:underline">
          לכל היעדים
        </Link>
      </div>
      {videos.length > 0 && <VideoGrid videos={videos} />}
    </div>
  );
}

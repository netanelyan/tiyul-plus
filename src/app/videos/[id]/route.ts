import { NextResponse, type NextRequest } from 'next/server';
import { readVideoFeed } from '@/lib/server/videoFeed';
import { SITE_URL } from '@/lib/seo/site';

/**
 * The link a viewer gets for one video. It opens the page of the video's place, and carries the source
 * name on so the visit is counted under the app it came from. An unknown video opens the whole list.
 */
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const video = (await readVideoFeed()).find((v) => v.id === id);
  const to = new URL(video?.href ?? '/videos', SITE_URL);
  const source = req.nextUrl.searchParams.get('utm_source');
  if (source === 'instagram' || source === 'tiktok') to.searchParams.set('utm_source', source);
  return NextResponse.redirect(to, 307);
}

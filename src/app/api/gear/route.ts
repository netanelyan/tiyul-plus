import { readGear } from '@/lib/server/gearCatalog';

/**
 * The current gear list, for the trip screen, which runs in the browser.
 * The same for everyone, so it is built once an hour and not per request.
 */
export const dynamic = 'force-static';
export const revalidate = 3600;

export async function GET() {
  return Response.json(await readGear());
}

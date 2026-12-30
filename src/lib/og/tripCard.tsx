import { ImageResponse } from 'next/og';
import sharp from 'sharp';
import { daysHe } from '@/lib/duration';
import { inHe } from '@/lib/hebrew';
import type { SharePreview } from '@/lib/trip/sharePreview';
import { photoSrc } from '@/lib/photoMirror';
import { widestThumb } from '@/lib/server/photoCredit';
import { OG, OG_SANS, OG_SERIF, ogFonts } from '@/lib/og/fonts';
import { hasUnsupportedRtl, toVisualOrder as v } from '@/lib/og/bidi';

/**
 * The trip card drawn for a link preview - shared by `/t/<code>` (a private
 * share link) and `/trips/<slug>` (a trip its owner published).
 *
 * It lives here rather than in either route because the two cards must stay
 * the same card: they are the same itinerary seen through two doors, and a
 * forwarded `/trips/` link used to arrive in WhatsApp with no picture at all,
 * because that page set its own `openGraph` and so dropped the site default.
 * Only the small line above the headline differs, so the reader can tell a
 * private plan from a published one.
 *
 * ## The photograph is optional by construction
 *
 * The card used to refuse one: it has to be fetched from inside the scraper's
 * request, WhatsApp's scraper gives up quickly, and no card at all is worse than
 * a plain one. So the fetch has a hard limit (`PHOTO_MS`), and a photo that is
 * late, missing or broken gives the same card on the brand colour.
 *
 * ## JPEG
 *
 * `ImageResponse` only writes PNG, and a photograph as PNG is over a megabyte,
 * which WhatsApp drops without a word.
 */

export const TRIP_CARD_SIZE = { width: OG.width, height: OG.height };

/** The card's text, derived from a preview. `null` fields fall back to the brand card. */
export interface TripCardText {
  headline: string | null;
  line: string | null;
}

/**
 * **The headline is generated, not the trip's name.** The owner's own words -
 * a surname, an inside joke, sometimes a person's full name - would be
 * forwarded onward into groups the owner never chose. `sharePreview` builds
 * the same facts the page's og:title uses, so the card and the text beside it
 * in WhatsApp agree by construction.
 *
 * The RTL guard stays on the final strings because a card with mirrored
 * glyphs is worse than a plain one.
 */
export function tripCardText(preview: SharePreview): TripCardText {
  const city = preview.cityLabel;
  const candidate = city ? `${daysHe(preview.dayCount)} ${inHe(city)}` : 'מסלול שנבנה בטיול+';
  const places = preview.topPlaces.slice(0, 2).join(' · ');
  const tail = places ? ` · ${places}` : '';
  const stopsLine = `${preview.stopCount} עצירות${tail}`;
  return {
    headline: hasUnsupportedRtl(candidate) ? null : candidate,
    line: hasUnsupportedRtl(stopsLine) ? null : stopsLine,
  };
}

/** How long a photo may take before the card goes out without it */
const PHOTO_MS = 1500;

/** The photo cropped to the card, as a data URI. Null means the plain card; never throws. */
async function cardPhoto(url: string | undefined): Promise<string | null> {
  if (!url) return null;
  try {
    const res = await fetch(photoSrc(widestThumb(url, 1280)), {
      signal: AbortSignal.timeout(PHOTO_MS),
      headers: { 'user-agent': 'share-card/1.0' },
    });
    if (!res.ok) return null;
    const jpeg = await sharp(Buffer.from(await res.arrayBuffer()))
      .resize(OG.width, OG.height, { fit: 'cover' })
      .jpeg({ quality: 85 })
      .toBuffer();
    return `data:image/jpeg;base64,${jpeg.toString('base64')}`;
  } catch {
    return null;
  }
}

/*
  Every Hebrew string goes through `v()` and the layout is ltr. Satori has no bidi pass at all, so
  `direction: rtl` would only right-align the blocks and leave the letters mirrored - measured
  against Chrome, not assumed. Alignment is therefore set per block with flex.
*/
export async function renderTripCard(
  above: string,
  text: TripCardText | null,
  photoUrl?: string,
): Promise<Response> {
  const [photo, fonts] = await Promise.all([cardPhoto(photoUrl), ogFonts()]);
  const headline = text?.headline ?? 'מסלול שנבנה בטיול+';

  const png = await new ImageResponse(
    (
      <div
        style={{
          width: '100%',
          height: '100%',
          display: 'flex',
          position: 'relative',
          background: OG.night,
          fontFamily: OG_SANS,
          direction: 'ltr',
        }}
      >
        {photo && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={photo} alt="" width={OG.width} height={OG.height} style={{ position: 'absolute', top: 0, left: 0 }} />
        )}
        <div
          style={{
            position: 'absolute',
            top: 0,
            left: 0,
            width: OG.width,
            height: OG.height,
            display: 'flex',
            backgroundImage:
              'linear-gradient(to top, rgba(36,27,77,0.96) 0%, rgba(36,27,77,0.72) 38%, rgba(36,27,77,0) 78%)',
          }}
        />
        <div
          style={{
            position: 'absolute',
            left: 64,
            right: 64,
            bottom: 52,
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'flex-end',
            color: OG.cream,
          }}
        >
          <div style={{ display: 'flex', fontSize: 34 }}>{v(above)}</div>
          <div
            style={{
              display: 'flex',
              marginTop: 8,
              fontFamily: OG_SERIF,
              fontSize: headline.length > 32 ? 64 : headline.length > 24 ? 78 : 96,
              fontWeight: 700,
              lineHeight: 1.15,
            }}
          >
            {v(headline)}
          </div>
          <div
            style={{
              display: 'flex',
              flexDirection: 'row-reverse',
              justifyContent: 'space-between',
              alignItems: 'baseline',
              width: '100%',
              marginTop: 18,
            }}
          >
            <div style={{ display: 'flex', fontSize: 34 }}>{text?.line ? v(text.line) : ''}</div>
            <div style={{ display: 'flex', fontSize: 42, fontWeight: 700 }}>{v('טיול+')}</div>
          </div>
        </div>
      </div>
    ),
    { ...TRIP_CARD_SIZE, fonts },
  ).arrayBuffer();

  const jpeg = await sharp(Buffer.from(png)).jpeg({ quality: 82, mozjpeg: true }).toBuffer();
  return new Response(new Uint8Array(jpeg), { headers: { 'content-type': 'image/jpeg' } });
}

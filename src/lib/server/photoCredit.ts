// The import attribute is required, not decorative: Node 24 refuses a JSON
// import without it, and because this module sits in the import graph of the
// catalog, ten test suites crashed on load rather than failing - so they
// stopped running silently. The bundler accepts the attribute either way.
import credits from '../../../scripts/photo-credits.json' with { type: 'json' };
import { widenedThumb } from '../photoMirror';
import { SITE_URL } from '../seo/site';

/**
 * Who took each photograph, and how wide the original is.
 *
 * ## Why this exists at all
 *
 * The catalog hotlinks 3,363 Wikimedia images and credited none of them.
 * Measured across the 2,978 distinct files: **2,686 are CC BY or CC BY-SA**,
 * both of which require the author and the licence to be named. Only 292 are
 * public domain or CC0, where attribution is a courtesy rather than a
 * condition. This is a commercial site, so for roughly nine images in ten the
 * missing credit was a licence breach rather than an oversight.
 *
 * ## Server only, and that is load-bearing
 *
 * The manifest is 828KB. It must never be imported by a client component -
 * the catalog itself was once shipped to the browser by accident and cost
 * 492KB on every page. Credits are resolved here and passed down as props,
 * the same rule `cityNames` and `destinationCards` already follow.
 */

interface CreditRecord {
  artist?: string | null;
  license?: string | null;
  licenseUrl?: string | null;
  descriptionUrl?: string | null;
  width?: number | null;
  height?: number | null;
  missing?: boolean;
}

const BY_FILE = credits as Record<string, CreditRecord>;

/** The Commons filename inside a thumbnail URL, decoded. */
export function fileNameFromUrl(url: string | undefined): string | null {
  if (!url) return null;
  const m = url.match(/\/thumb\/[0-9a-f]\/[0-9a-f]{2}\/([^/]+)\/\d+px-/);
  if (!m) return null;
  try {
    return decodeURIComponent(m[1]);
  } catch {
    return m[1];
  }
}

/**
 * The widest thumbnail of a catalog photo that Commons serves, up to `ceiling`. For photos
 * drawn large: the catalog stores most of them at 500px. The browser still picks from the
 * narrower widths by `sizes`. PNGs and the HEAVY_FILES stop at 960, where they already
 * weigh as much as a JPEG does at 1920.
 */
export function widestThumb(url: string, ceiling?: number): string;
export function widestThumb(url: string | undefined, ceiling?: number): string | undefined;
export function widestThumb(url: string | undefined, ceiling = 1920): string | undefined {
  const file = fileNameFromUrl(url);
  if (!url || !file) return url;
  const heavy = /\.png$/i.test(file) || HEAVY_FILES.has(file);
  return widenedThumb(url, BY_FILE[file]?.width, heavy ? 960 : ceiling).url;
}

export interface PhotoCredit {
  /** The filename, used as the React key and as the last-resort label. */
  file: string;
  artist: string | null;
  license: string | null;
  licenseUrl: string | null;
  /** The Commons file page - where a licence expects a reader to be sent. */
  descriptionUrl: string | null;
}

export function creditFor(url: string | undefined): PhotoCredit | null {
  const file = fileNameFromUrl(url);
  if (!file) return null;
  const rec = BY_FILE[file];
  if (!rec || rec.missing) return null;
  return {
    file,
    artist: rec.artist ?? null,
    license: rec.license ?? null,
    licenseUrl: rec.licenseUrl ?? null,
    descriptionUrl: rec.descriptionUrl ?? null,
  };
}

/**
 * Credits for a page's photographs, deduplicated and ordered.
 *
 * One entry per FILE, not per use: a photograph that appears as both the hero
 * and a card is one credit, and listing it twice would read as two different
 * photographs.
 */
export function creditsFor(urls: (string | undefined)[]): PhotoCredit[] {
  const seen = new Set<string>();
  const out: PhotoCredit[] = [];
  for (const u of urls) {
    const c = creditFor(u);
    if (!c || seen.has(c.file)) continue;
    seen.add(c.file);
    out.push(c);
  }
  return out;
}

/**
 * Facebook's floor for a large share card. Below it a link renders as a small
 * square thumbnail instead of a picture, which is the whole bug being fixed.
 */
const LARGE_CARD_MIN_WIDTH = 600;

/**
 * The width share images are served at: the smallest one Wikimedia serves that clears
 * that floor, and the largest we ask for.
 *
 * It was 1280, which is right for the photo archive and too heavy for a link preview:
 * WhatsApp asks for an image under 600KB, and Greece's was over 800KB. Measured
 * across all 258 destination and country photographs (2026-12-27), 960 takes the median
 * from 321KB to 200KB and the count over 600KB from 16 to the 8 handled below.
 */
export const SHARE_WIDTH = 960;

/**
 * Photographs that are still about 600KB or more at SHARE_WIDTH, by Commons filename:
 * large PNGs and very detailed JPEGs. Wikimedia has no lighter version at a width that
 * still gets a large card (the next one down is 500), so these alone go through the
 * site's own image optimiser, which re-encodes them to 214-456KB at the same width.
 *
 * A measured list and not a rule, because nothing in the manifest predicts a file's
 * weight. To check a new photograph, look at the content-length of its 960px URL.
 */
const HEAVY_FILES = new Set([
  'View in Plitvice Lakes National Park.jpg',
  'The Jerónimos Monastery or Hieronymites Monastery.png',
  'Turkestan.png',
  "Le château d'Eltz (Burg Eltz) en allemagne (cropped).jpg",
  'La Recoleta Cemetery (41054043562).jpg',
  'Krimml Waterfalls, 2014 (02).JPG',
  'Mogren Beach Budva 1b.png',
  'Mount kinabalu 01.png',
  'Sainte Chapelle - Upper level 1.jpg',
]);

/** The optimiser's URL. 1080 is a width it is configured for; it never enlarges. */
const optimisedUrl = (url: string) =>
  `${SITE_URL}/_next/image?url=${encodeURIComponent(url)}&w=1080&q=75`;

/** What `openGraph.images` and `twitter.images` take. */
export interface ShareImage {
  url: string;
  alt: string;
  width?: number;
  height?: number;
}

/** A stored URL that already asks for more than SHARE_WIDTH, brought down to it. */
function cappedUrl(url: string): string {
  if (url.startsWith('https://images.unsplash.com/')) {
    return url.replace(/([?&]w=)(\d+)/, (m, key, w) => (Number(w) > SHARE_WIDTH ? `${key}${SHARE_WIDTH}` : m));
  }
  return url.replace(/\/(\d+)px-(?=[^/]+$)/, (m, w) => (Number(w) > SHARE_WIDTH ? `/${SHARE_WIDTH}px-` : m));
}

/**
 * The photograph for a page's share card, as wide as the source really allows.
 *
 * ## The bug this exists to fix
 *
 * The catalog stores most photographs as 500px thumbnails, and both the country
 * and destination pages used that URL verbatim as `og:image` while declaring
 * `twitter:card=summary_large_image`. Facebook and WhatsApp drop to a small
 * square thumbnail below roughly 600px wide, so 77 of 83 country pages and 58 of
 * 166 destinations shared as a thumbnail rather than a picture. WhatsApp is how
 * this product actually spreads, which makes that half the catalog's most
 * valuable moment rendered at its weakest.
 *
 * ## Why widening is safe here and nowhere else in the client
 *
 * `thumbShrinkSrcSet` refuses to widen because it runs in the browser with no
 * way to know how big the original is. This module is server-only and holds the
 * manifest, so it can hand `widenedThumb` the real source width - which is the
 * single condition that makes asking Commons for a bigger thumbnail anything
 * other than the mistake that killed 170 URLs.
 *
 * ## The dimensions are declared, and they describe the bytes
 *
 * `width`/`height` let a scraper lay the card out from the tags without
 * fetching the image first - WhatsApp frequently renders a link before the
 * download finishes, and a card with no declared size is the one that arrives
 * without a picture.
 *
 * They describe the FILE, which is not always the same as the original. Nine
 * catalog photographs are stored asking for 960px from an original of 600-869px,
 * and the returned bytes measure a real 960px wide - Wikimedia upscales to a
 * listed size rather than refusing. So 960 is the honest number there, and the
 * original's width would have been the wrong one. Read from the JPEG header
 * rather than reasoned about, because the imageinfo API describes that same
 * request as "unscaled" and is misleading about it.
 *
 * ## The one place this deliberately upscales
 *
 * `widenedThumb` refuses to ask for more detail than the original holds, which
 * is right for the archive - storing an upscaled copy spends bytes on pixels
 * that carry nothing. But six catalog photographs have originals of 604-900px,
 * and the largest listed width that fits under 960 is 500 - so the strict rule
 * leaves exactly those six sharing as a thumbnail with no way out.
 *
 * For a share card that is the wrong trade, so they step up to 960. This is
 * measured rather than hoped: all six return HTTP 200 and the bytes really are
 * 960px wide, because Wikimedia upscales to a listed size rather than refusing.
 * The declared dimensions therefore still describe the file. What is lost is
 * sharpness in a preview thumbnail; what is gained is the preview existing at
 * all.
 *
 * Non-Commons photographs - the handful of Unsplash heroes, stored at 1600px - are
 * narrowed through Unsplash's own `w` parameter and carry no dimensions, because we do
 * not know their aspect ratio and a guessed one is worse than an absent one.
 */
export function shareImage(url: string | undefined, alt: string): ShareImage | null {
  if (!url) return null;
  url = cappedUrl(url);
  const file = fileNameFromUrl(url);
  const rec = file ? BY_FILE[file] : undefined;
  let { url: wide, width } = widenedThumb(url, rec?.width, SHARE_WIDTH);

  if (rec?.width && width && width < LARGE_CARD_MIN_WIDTH) {
    const step = widenedThumb(url, SHARE_WIDTH);
    if (step.width === SHARE_WIDTH) ({ url: wide, width } = step);
  }

  if (file && HEAVY_FILES.has(file.replace(/_/g, ' '))) wide = optimisedUrl(wide);

  if (!width || !rec?.width || !rec?.height) return { url: wide, alt };
  // The bytes are `width` even when that is more than the original held, so the
  // declared size describes the file rather than the source.
  return { url: wide, alt, width, height: Math.round((width * rec.height) / rec.width) };
}

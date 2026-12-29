import data from './gear.json' with { type: 'json' };
import { countryPower, type PlugType } from './plugs';

/**
 * Travel gear we recommend on AliExpress (since 2026-12-09, 14 kinds since
 * 2026-12-29): the plug adapter a destination needs, and the things a trip from
 * Israel uses.
 *
 * The products and their affiliate links are written by
 * `scripts/gear-refresh.mjs`, which runs on the VPS every day (the AliExpress
 * keys live there, never here). The site reads the live file through
 * `lib/server/gearCatalog.ts`; `gear.json` here is the copy it falls back to.
 * The links carry the `tiyulplus` tracking id, so a purchase pays tiyul+ a
 * commission, and every place that shows them says so. Which of the items a
 * trip sees is decided in `lib/gear/engine.ts`.
 *
 * The Hebrew here is ours, not AliExpress's product titles: a title says what
 * the thing is for, and `why` says when a traveller needs it. It has to stay
 * true for the backup product of the same kind too.
 */
export type GearKind =
  | 'adapter-G'
  | 'adapter-universal'
  | 'power-bank'
  | 'charger'
  | 'packing-cubes'
  | 'luggage-scale'
  | 'travel-bottles'
  | 'backpack'
  | 'sling-bag'
  | 'neck-pillow'
  | 'tripod'
  | 'phone-pouch'
  | 'thermal'
  | 'gloves';

export interface GearItem {
  kind: GearKind;
  productId: string;
  priceIls: number;
  rating: string | null;
  sold: number | null;
  image: string;
  url: string;
  affiliate: boolean;
}

export interface GearCatalog {
  /** YYYY-MM-DD, the day the prices were read */
  checked: string;
  items: GearItem[];
}

export const GEAR_COPY: Record<GearKind, { title: string; why: string }> = {
  'adapter-G': {
    title: 'מתאם לשקע בריטי',
    why: 'בבריטניה, באירלנד, בקפריסין ובמלטה השקע הוא בריטי עם שלושה פינים, והמטען הישראלי פשוט לא נכנס.',
  },
  'adapter-universal': {
    title: 'מתאם אוניברסלי עם USB',
    why: 'מתאם אחד לשקעים של רוב העולם, עם שתי יציאות USB ויציאת USB-C, כך שמטעינים כמה מכשירים משקע אחד.',
  },
  'power-bank': {
    title: 'סוללה ניידת 10,000mAh',
    why: 'קטנה מספיק לתיק היד, ושם היא צריכה להיות: סוללות ניידות אסור להכניס למזוודה שנשלחת לבטן המטוס.',
  },
  charger: {
    title: 'מטען מהיר עם כמה יציאות',
    why: 'טלפון, שעון ומחשב נייד משקע אחד, במקום מטען לכל מכשיר. בוחרים את הגרסה עם תקע EU, שנכנס גם לשקע בבית.',
  },
  'packing-cubes': {
    title: 'שקיות אריזה למזוודה',
    why: 'מחלקים את המזוודה לפי סוגים, וכל דבר נמצא בלי לפרוק הכול על המיטה במלון.',
  },
  'luggage-scale': {
    title: 'משקל מזוודה דיגיטלי',
    why: 'בטיסות לואו קוסט כל קילו מעל המותר עולה כסף. שוקלים במלון לפני הטיסה חזרה, ולא מגלים את זה ליד הדלפק.',
  },
  'travel-bottles': {
    title: 'בקבוקוני סיליקון לנוזלים',
    why: 'בהרבה שדות תעופה נוזלים בתיק היד מוגבלים ל-100 מ״ל לבקבוק. ממלאים שמפו וקרם וטסים רק עם תיק.',
  },
  backpack: {
    title: 'תיק גב לטיסה בלי מזוודה',
    why: 'במידות 40x30x20 ס״מ, ונפתח כמו מזוודה. המידות של התיק שכלול בכרטיס משתנות בין חברות, אז בודקים לפני שמזמינים.',
  },
  'sling-bag': {
    title: 'תיק חזה לדרכון ולטלפון',
    why: 'יושב מקדימה, כך שרואים אותו גם ברכבת צפופה או בשוק.',
  },
  'neck-pillow': {
    title: 'כרית צוואר לטיסה',
    why: 'כרית ויסקו לטיסות ארוכות ולנסיעות לילה, למי שלא מצליח לישון בישיבה.',
  },
  tripod: {
    title: 'חצובה קטנה לטלפון',
    why: 'נפתחת למקל סלפי או לחצובה. היא מתחברת לטלפון במגנט (MagSafe), ולטלפון אחר צריך טבעת מגנטית.',
  },
  'phone-pouch': {
    title: 'נרתיק אטום לטלפון',
    why: 'לחוף, לשיט ולמפלים. לפני שמכניסים טלפון, משקיעים אותו פעם אחת במים עם נייר בפנים.',
  },
  thermal: {
    title: 'סט תרמי, חולצה ומכנס',
    why: 'שכבה דקה מתחת לבגדים, לחורף באירופה או לסקי. המידות באליאקספרס שונות מהארץ, אז הולכים לפי טבלת המידות.',
  },
  gloves: {
    title: 'כפפות חורף עמידות למים',
    why: 'לשלג, לסקי ולימים קפואים. שווה לבדוק את טבלת המידות לפני שמזמינים.',
  },
};

/** The sections of /gear. Every kind is in exactly one (gear.test.ts). */
export const GEAR_GROUPS: { title: string; kinds: GearKind[] }[] = [
  { title: 'חשמל וטעינה', kinds: ['adapter-universal', 'adapter-G', 'power-bank', 'charger'] },
  { title: 'אריזה וטיסה', kinds: ['packing-cubes', 'luggage-scale', 'backpack', 'travel-bottles', 'neck-pillow'] },
  { title: 'במהלך הטיול', kinds: ['sling-bag', 'tripod', 'phone-pouch'] },
  { title: 'לטיול חורף', kinds: ['thermal', 'gloves'] },
];

/** The few whose photos stand on the homepage card, which only leads to /gear */
export const HOME_KINDS: GearKind[] = ['adapter-universal', 'power-bank', 'packing-cubes', 'luggage-scale', 'backpack', 'neck-pillow'];

/** Where a link to a product can stand */
export type GearPlace = 'trip' | 'gear';
export const GEAR_PLACES: ReadonlySet<string> = new Set<GearPlace>(['trip', 'gear']);

/**
 * The visit counter's name for a click on a product: `/gear/go/trip/power-bank`.
 * It is stored next to the page names (they allow this shape and nothing else),
 * and no page of the site can have an address under it.
 */
export const GEAR_CLICK_PREFIX = '/gear/go/';
export const gearClickName = (kind: GearKind, place: GearPlace): string => `${GEAR_CLICK_PREFIX}${place}/${kind.toLowerCase()}`;

const PRODUCT_URL = 'https://s.click.aliexpress.com/';
/** Also the only AliExpress host in the image rule of next.config.ts */
const PHOTO_URL = 'https://ae-pic-a1.aliexpress-media.com/';
/** Fewer than this is a broken file, not a short list */
const MIN_ITEMS = 5;

/**
 * A catalog from outside the bundle (the daily file, or our own route), or null
 * when it is not one. Kinds this version of the site has no text for are left
 * out, and so is any link or photo that is not AliExpress's.
 */
export function parseGearCatalog(raw: unknown): GearCatalog | null {
  const r = raw as { checked?: unknown; items?: unknown } | null;
  if (!r || typeof r.checked !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(r.checked) || !Array.isArray(r.items)) return null;
  const items: GearItem[] = [];
  for (const g of r.items as Partial<GearItem>[]) {
    if (!g || typeof g.kind !== 'string' || !Object.hasOwn(GEAR_COPY, g.kind)) continue;
    if (items.some((x) => x.kind === g.kind)) continue;
    if (typeof g.priceIls !== 'number' || !(g.priceIls > 0) || typeof g.productId !== 'string') continue;
    if (typeof g.url !== 'string' || !g.url.startsWith(PRODUCT_URL)) continue;
    if (typeof g.image !== 'string' || !g.image.startsWith(PHOTO_URL)) continue;
    items.push({
      kind: g.kind,
      productId: g.productId,
      priceIls: g.priceIls,
      rating: typeof g.rating === 'string' ? g.rating : null,
      sold: typeof g.sold === 'number' ? g.sold : null,
      image: g.image,
      url: g.url,
      affiliate: g.affiliate === true,
    });
  }
  return items.length >= MIN_ITEMS ? { checked: r.checked, items } : null;
}

/** The list as it was at this release */
export const bundledGear: GearCatalog = { checked: data.checked, items: data.items as GearItem[] };

/**
 * The adapter a country needs for an Israeli plug, or null when the plug fits.
 * A British (G) socket gets the cheap single-type adapter; any other socket an
 * Israeli plug does not fit gets the universal one.
 */
export function adapterFor(countrySlug: string): GearKind | null {
  const p = countryPower[countrySlug];
  if (!p || p.fit === 'fits') return null;
  return (p.adapter as PlugType | undefined) === 'G' ? 'adapter-G' : 'adapter-universal';
}

/** Where a page that says "you need an adapter" sends the reader, or null when nobody needs one. */
export function adapterLink(countrySlug: string): { href: string; label: string } | null {
  const kind = countrySlug === 'israel' ? null : adapterFor(countrySlug);
  return kind ? { href: `/gear#${kind}`, label: kind === 'adapter-G' ? 'למתאם לשקע בריטי' : 'למתאם שמתאים לשם' } : null;
}

/**
 * The plug answer for a country in one Hebrew sentence (socket type, voltage,
 * whether an Israeli charger fits), for the trip panel and the country page. Null for Israel and for
 * a country with no entry.
 */
export function powerSentence(countrySlug: string): string | null {
  const p = countryPower[countrySlug];
  if (!p || countrySlug === 'israel') return null;
  const fit =
    p.fit === 'fits'
      ? 'המטען הישראלי נכנס, לא צריך מתאם.'
      : p.fit === 'mostly'
        ? 'המטען הישראלי נכנס לרוב השקעים, אבל לא לכולם, אז מתאם קטן חוסך הפתעות.'
        : 'המטען הישראלי לא נכנס, צריך מתאם.';
  return `שקע מסוג ${p.plugs.join('/')}, ${p.voltage}V. ${fit}${p.noteHe ? ` ${p.noteHe}` : ''}`;
}

/** The price as AliExpress showed it to Israel on the check date, e.g. "₪9.69". */
export const gearPrice = (g: GearItem): string => `₪${g.priceIls.toFixed(2)}`;

/** The check date as a Hebrew day and month, for the "prices checked on" line. */
export function gearCheckedLabel(checked: string): string {
  const [y, m, d] = checked.split('-').map(Number);
  const months = ['בינואר', 'בפברואר', 'במרץ', 'באפריל', 'במאי', 'ביוני', 'ביולי', 'באוגוסט', 'בספטמבר', 'באוקטובר', 'בנובמבר', 'בדצמבר'];
  return `${d} ${months[m - 1]} ${y}`;
}

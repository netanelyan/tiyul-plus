import data from './gear.json' with { type: 'json' };
import { countryPower, type PlugType } from './plugs';

/**
 * Travel gear we recommend on AliExpress (2026-12-09): the plug adapter a
 * destination needs, and the few things every trip from Israel uses.
 *
 * The products and their affiliate links come from `gear.json`, which
 * `scripts/gear-refresh.mjs` writes on the VPS (the AliExpress keys live there,
 * never here). The links carry the `tiyulplus` tracking id, so a purchase pays
 * tiyul+ a commission; every place that shows them says so. Prices are as
 * checked on `gearChecked` and are shown with that date.
 *
 * The Hebrew here is ours, not AliExpress's product titles: a title says what
 * the thing is for, and `why` says when a traveller needs it.
 */
export type GearKind = 'adapter-G' | 'adapter-universal' | 'luggage-scale' | 'power-bank' | 'packing-cubes' | 'travel-bottles';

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

export const GEAR_COPY: Record<GearKind, { title: string; why: string }> = {
  'adapter-G': {
    title: 'מתאם לשקע בריטי',
    why: 'בבריטניה, באירלנד, בקפריסין ובמלטה השקע הוא בריטי עם שלושה פינים, והמטען הישראלי פשוט לא נכנס.',
  },
  'adapter-universal': {
    title: 'מתאם אוניברסלי עם USB',
    why: 'מתאם אחד לשקעים של רוב העולם, עם שתי יציאות USB ויציאת USB-C, כך שמטעינים כמה מכשירים משקע אחד.',
  },
  'luggage-scale': {
    title: 'משקל מזוודה דיגיטלי',
    why: 'בטיסות לואו קוסט כל קילו מעל המותר עולה כסף. שוקלים במלון לפני הטיסה חזרה, ולא מגלים את זה ליד הדלפק.',
  },
  'power-bank': {
    title: 'סוללה ניידת 10,000mAh',
    why: 'קטנה מספיק לתיק היד, ושם היא צריכה להיות: סוללות ניידות אסור להכניס למזוודה שנשלחת לבטן המטוס.',
  },
  'packing-cubes': {
    title: 'שקיות אריזה למזוודה',
    why: 'מחלקים את המזוודה לפי סוגים, וכל דבר נמצא בלי לפרוק הכול על המיטה במלון.',
  },
  'travel-bottles': {
    title: 'בקבוקוני סיליקון לנוזלים',
    why: 'בהרבה שדות תעופה נוזלים בתיק היד מוגבלים ל-100 מ״ל לבקבוק. ממלאים שמפו וקרם וטסים רק עם תיק.',
  },
};

export const gearChecked: string = data.checked;
export const gearItems = data.items as GearItem[];

export const gearItem = (kind: GearKind): GearItem | undefined => gearItems.find((g) => g.kind === kind);

/** The things every trip abroad can use, in the order we suggest them. */
export const EVERY_TRIP: GearKind[] = ['power-bank', 'luggage-scale', 'travel-bottles', 'packing-cubes'];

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

/** What a trip through these countries should take: the adapters first, then the rest. */
export function gearForCountries(countrySlugs: string[]): GearItem[] {
  const kinds = new Set<GearKind>();
  for (const slug of countrySlugs) {
    const a = adapterFor(slug);
    if (a) kinds.add(a);
  }
  // Two different adapters on one trip: the universal one covers both.
  if (kinds.has('adapter-G') && kinds.has('adapter-universal')) kinds.delete('adapter-G');
  for (const k of EVERY_TRIP) kinds.add(k);
  return [...kinds].map(gearItem).filter((g): g is GearItem => Boolean(g));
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
export function gearCheckedLabel(): string {
  const [y, m, d] = gearChecked.split('-').map(Number);
  const months = ['בינואר', 'בפברואר', 'במרץ', 'באפריל', 'במאי', 'ביוני', 'ביולי', 'באוגוסט', 'בספטמבר', 'באוקטובר', 'בנובמבר', 'בדצמבר'];
  return `${d} ${months[m - 1]} ${y}`;
}

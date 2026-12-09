// Plug types and mains power by country, for "will my charger fit?" (IEC World Plugs, checked 2026-12-09).
//
// Each entry answers one question: does an Israeli charger go into the wall sockets there?
// Israel's sockets are types C and H, and almost every Israeli phone or laptop charger ends
// in a type C Europlug (the three-pin Israeli H fits nowhere abroad), so `fit` is about type C:
//   'fits'    - the normal sockets take it.
//   'mostly'  - many sockets do, some don't; noteHe says which ones don't.
//   'adapter' - the common sockets don't take it.
// `adapter` is the adapter to buy, set exactly when fit !== 'fits' (plugs.test.ts holds it).
//
// Where the values come from, and the limit on that:
// - `plugs`, `voltage` and `hz` are the country's IEC World Plugs entry. On 2026-12-09
//   iec.ch/world-plugs refused automated reads (HTTP 403), and Wikipedia's "Mains electricity
//   by country" records that the IEC retired the guide by September 2026. So these were NOT
//   read on iec.ch itself: they are the per-country IEC entries as that Wikipedia table cites
//   them ({{sfn|IEC|2020|loc=...}}, i.e. the guide's 2020-11-28 snapshot). Malta, which the
//   table cites to another source, comes from the IEC type G page as indexed by web search.
//   Whoever can open the guide (or its archived copy) should re-check the rows against it.
// - Every row was cross-checked against WorldStandards
//   (https://www.worldstandards.eu/electricity/plug-voltage-by-country/, read 2026-12-09).
//   Where the IEC entry gives no voltage, the voltage is the one WorldStandards and the
//   Wikipedia table agree on. Disagreements that change nothing for a traveller (220 vs 230 V,
//   an extra socket type that also takes type C) are noted per row and the IEC value is kept.
// - `fit` follows what a traveller actually meets, with a source, when that differs from the
//   IEC list: Malaysia and Singapore are listed with type C but their sockets are British, so
//   they are 'adapter'; Thailand and Cambodia are listed with A/B but practically every socket
//   is a hybrid that takes type C, so they are 'fits'.
// - Don't fill a new country in from memory. A catalog country gets an entry once its IEC entry
//   and one independent source have both been read.

export type PlugType = 'A' | 'B' | 'C' | 'D' | 'E' | 'F' | 'G' | 'H' | 'I' | 'J' | 'K' | 'L' | 'M' | 'N' | 'O';
export type IsraeliPlugFit = 'fits' | 'mostly' | 'adapter';
export interface CountryPower {
  plugs: PlugType[]; // per IEC
  voltage: number; // e.g. 230
  hz: 50 | 60;
  fit: IsraeliPlugFit; // does a type C (Israeli charger) plug fit common sockets
  adapter?: PlugType; // when fit !== 'fits': the adapter to buy (e.g. 'G' for the UK)
  noteHe?: string; // optional Hebrew note, one short sentence, only when it matters
  source: string; // the IEC page URL used
}

const IEC = 'https://www.iec.ch/world-plugs';

// For the 100-127 V countries. The voltage itself is shown next to the note, so the note
// only says what it means for the things Israelis pack.
const lowVoltage = (v: number): string =>
  `מטען שכתוב עליו 100-240V יעבוד רגיל על ${v} וולט, אבל מייבש שיער או מחליק של 230 וולט יעבדו חלש, אם בכלל.`;

// For countries where most sockets are A/C hybrids but some take flat US pins only.
// Sources: IEC lists type A for each, and WorldStandards says "most sockets" (not all) accept both.
const HYBRID_AC = 'השקעים שם בדרך כלל משולבים, והבעיה היא רק בשקע אמריקאי עם שני חורים שטוחים.';

export const countryPower: Record<string, CountryPower> = {
  // ---------- Europe ----------
  austria: { plugs: ['C', 'F'], voltage: 230, hz: 50, fit: 'fits', source: IEC },
  // WorldStandards and the Wikipedia table add F; it takes type C either way.
  slovakia: { plugs: ['C', 'E'], voltage: 230, hz: 50, fit: 'fits', source: IEC },
  czechia: { plugs: ['C', 'E'], voltage: 230, hz: 50, fit: 'fits', source: IEC },
  hungary: { plugs: ['C', 'F'], voltage: 230, hz: 50, fit: 'fits', source: IEC },
  // Type L comes in a 10 A size that takes a Europlug and a 16 A size that doesn't; hybrid
  // sockets taking both are common (Wikipedia notes), so 'fits'.
  italy: { plugs: ['C', 'F', 'L'], voltage: 230, hz: 50, fit: 'fits', source: IEC },
  greece: { plugs: ['C', 'F'], voltage: 230, hz: 50, fit: 'fits', source: IEC },
  spain: { plugs: ['C', 'F'], voltage: 230, hz: 50, fit: 'fits', source: IEC },
  germany: { plugs: ['C', 'F'], voltage: 230, hz: 50, fit: 'fits', source: IEC },
  // IEC gives no voltage for Cyprus; 230 V per WorldStandards and Wikipedia.
  cyprus: { plugs: ['G'], voltage: 230, hz: 50, fit: 'adapter', adapter: 'G', source: IEC },
  switzerland: { plugs: ['C', 'J'], voltage: 230, hz: 50, fit: 'fits', source: IEC },
  montenegro: { plugs: ['C', 'F'], voltage: 230, hz: 50, fit: 'fits', source: IEC },
  iceland: { plugs: ['C', 'F'], voltage: 230, hz: 50, fit: 'fits', source: IEC },
  slovenia: { plugs: ['C', 'F'], voltage: 230, hz: 50, fit: 'fits', source: IEC },
  croatia: { plugs: ['C', 'F'], voltage: 230, hz: 50, fit: 'fits', source: IEC },
  norway: { plugs: ['C', 'F'], voltage: 230, hz: 50, fit: 'fits', source: IEC },
  portugal: { plugs: ['C', 'F'], voltage: 230, hz: 50, fit: 'fits', source: IEC },
  poland: { plugs: ['C', 'E'], voltage: 230, hz: 50, fit: 'fits', source: IEC },
  netherlands: { plugs: ['C', 'F'], voltage: 230, hz: 50, fit: 'fits', source: IEC },
  romania: { plugs: ['C', 'F'], voltage: 230, hz: 50, fit: 'fits', source: IEC },
  // IEC gives no voltage for Turkey; 230 V per WorldStandards and Wikipedia.
  turkey: { plugs: ['C', 'F'], voltage: 230, hz: 50, fit: 'fits', source: IEC },
  ireland: { plugs: ['G'], voltage: 230, hz: 50, fit: 'adapter', adapter: 'G', source: IEC },
  bulgaria: { plugs: ['C', 'F'], voltage: 230, hz: 50, fit: 'fits', source: IEC },
  sweden: { plugs: ['C', 'F'], voltage: 230, hz: 50, fit: 'fits', source: IEC },
  // E and F sockets are legal but rare; the usual K socket takes a Europlug (Wikipedia notes).
  denmark: { plugs: ['C', 'E', 'F', 'K'], voltage: 230, hz: 50, fit: 'fits', source: IEC },
  finland: { plugs: ['C', 'F'], voltage: 230, hz: 50, fit: 'fits', source: IEC },
  // IEC gives no voltage for Lithuania; 230 V per WorldStandards and Wikipedia.
  lithuania: { plugs: ['C', 'F'], voltage: 230, hz: 50, fit: 'fits', source: IEC },
  estonia: { plugs: ['C', 'F'], voltage: 230, hz: 50, fit: 'fits', source: IEC },
  latvia: { plugs: ['C', 'F'], voltage: 230, hz: 50, fit: 'fits', source: IEC },
  albania: { plugs: ['C', 'F'], voltage: 230, hz: 50, fit: 'fits', source: IEC },
  bosnia: { plugs: ['C', 'F'], voltage: 230, hz: 50, fit: 'fits', source: IEC },
  serbia: { plugs: ['C', 'F'], voltage: 230, hz: 50, fit: 'fits', source: IEC },
  france: { plugs: ['C', 'E'], voltage: 230, hz: 50, fit: 'fits', source: IEC },
  'united-kingdom': { plugs: ['G'], voltage: 230, hz: 50, fit: 'adapter', adapter: 'G', source: IEC },
  // Malta's IEC entry is from the IEC type G list (via web search); WorldStandards: G, 230 V, 50 Hz.
  malta: { plugs: ['G'], voltage: 230, hz: 50, fit: 'adapter', adapter: 'G', source: IEC },
  belgium: { plugs: ['C', 'E'], voltage: 230, hz: 50, fit: 'fits', source: IEC },
  'north-macedonia': { plugs: ['C', 'F'], voltage: 230, hz: 50, fit: 'fits', source: IEC },
  // IEC gives no voltage for Moldova; 230 V per WorldStandards and Wikipedia.
  moldova: { plugs: ['C', 'F'], voltage: 230, hz: 50, fit: 'fits', source: IEC },

  // ---------- Caucasus and Central Asia ----------
  georgia: { plugs: ['C', 'F'], voltage: 220, hz: 50, fit: 'fits', source: IEC },
  azerbaijan: { plugs: ['C', 'F'], voltage: 220, hz: 50, fit: 'fits', source: IEC },
  // IEC gives no voltage for Kazakhstan; 230 V per WorldStandards and Wikipedia.
  kazakhstan: { plugs: ['C', 'F'], voltage: 230, hz: 50, fit: 'fits', source: IEC },
  armenia: { plugs: ['C', 'F'], voltage: 230, hz: 50, fit: 'fits', source: IEC },
  // IEC lists C only; WorldStandards C/F, the Wikipedia table C/E/F. All take type C.
  uzbekistan: { plugs: ['C'], voltage: 220, hz: 50, fit: 'fits', source: IEC },
  kyrgyzstan: { plugs: ['C', 'F'], voltage: 220, hz: 50, fit: 'fits', source: IEC },
  // IEC lists C/E, WorldStandards C/F with many universal sockets. All take type C.
  mongolia: { plugs: ['C', 'E'], voltage: 220, hz: 50, fit: 'fits', source: IEC },

  // ---------- Middle East and Africa ----------
  // IEC: G. WorldStandards: G is the official standard. Remitly (2025): "Some newer hotel rooms in
  // Dubai or the UAE also have universal sockets", and hotels lend adapters at the front desk
  // (https://www.remitly.com/blog/technology/electrical-outlets-in-the-uae/).
  uae: {
    plugs: ['G'],
    voltage: 230,
    hz: 50,
    fit: 'adapter',
    adapter: 'G',
    noteHe: 'בחלק מהמלונות יש גם שקע אוניברסלי או מתאם להשאיל בקבלה, אבל עדיף לא לסמוך על זה.',
    source: IEC,
  },
  // IEC lists B/C/D/F/G/J. WorldStandards: "Hybrid sockets compatible with both plug types C and A
  // are by far the most commonly found", with type G also frequently used.
  jordan: {
    plugs: ['B', 'C', 'D', 'F', 'G', 'J'],
    voltage: 230,
    hz: 50,
    fit: 'mostly',
    adapter: 'G',
    noteHe: 'ברוב המקומות השקע משולב, אבל בחלק מהמלונות יש שקע בריטי עם שלושה חורים מלבניים.',
    source: IEC,
  },
  egypt: { plugs: ['C', 'F'], voltage: 220, hz: 50, fit: 'fits', source: IEC },
  morocco: { plugs: ['C', 'E'], voltage: 220, hz: 50, fit: 'fits', source: IEC },
  // IEC: G at 240 V. WorldStandards says 230 V; the IEC value is kept.
  oman: { plugs: ['G'], voltage: 240, hz: 50, fit: 'adapter', adapter: 'G', source: IEC },
  // IEC lists D/G; WorldStandards: G is the official standard.
  tanzania: { plugs: ['D', 'G'], voltage: 230, hz: 50, fit: 'adapter', adapter: 'G', source: IEC },
  // IEC lists C/M/N. WorldStandards: M is still the de facto standard, "both M and C can be found
  // in every home and hotel", and post-2018 buildings have N sockets, which take type C.
  'south-africa': {
    plugs: ['C', 'M', 'N'],
    voltage: 230,
    hz: 50,
    fit: 'mostly',
    adapter: 'M',
    noteHe: 'כמעט בכל בית ומלון יש שקע שהתקע הישראלי נכנס בו, אבל השקע הנפוץ, הגדול עם שלושה חורים עגולים, צריך מתאם.',
    source: IEC,
  },
  // IEC lists C/G (WorldStandards C/E/G): "It is common to find both [incompatible] socket types
  // installed side by side."
  mauritius: {
    plugs: ['C', 'G'],
    voltage: 230,
    hz: 50,
    fit: 'mostly',
    adapter: 'G',
    noteHe: 'הרבה פעמים יש שקע אירופאי ממש ליד השקע הבריטי, אבל לא תמיד.',
    source: IEC,
  },
  seychelles: { plugs: ['G'], voltage: 240, hz: 50, fit: 'adapter', adapter: 'G', source: IEC },
  // The home country. IEC's 2020 entry lists only H; the C is added because an H socket takes a
  // Europlug and C/H is what WorldStandards lists. fit is trivially 'fits'.
  israel: { plugs: ['C', 'H'], voltage: 230, hz: 50, fit: 'fits', source: IEC },

  // ---------- Asia ----------
  // IEC lists A/B/C/O (no voltage; 230 V per WorldStandards and Wikipedia). WorldStandards:
  // "Virtually all sockets in Thailand are hybrid ones, compatible with all four", so 'fits'
  // despite the A/B in the list.
  thailand: {
    plugs: ['A', 'B', 'C', 'O'],
    voltage: 230,
    hz: 50,
    fit: 'fits',
    noteHe: 'כמעט כל השקעים שם משולבים ומקבלים גם תקע אירופאי וגם אמריקאי.',
    source: IEC,
  },
  // IEC: types A and B, 100 V, "50, 60 Hz". East Japan (Tokyo) is 50 Hz and west Japan (Osaka,
  // Kyoto) is 60 Hz; the field holds one value, so it holds Tokyo's. Chargers don't care.
  japan: { plugs: ['A', 'B'], voltage: 100, hz: 50, fit: 'adapter', adapter: 'A', noteHe: lowVoltage(100), source: IEC },
  // IEC lists C/D/M; WorldStandards C/D/M with "many homes and hotels" on universal sockets, and
  // type C as "by far the most frequently used plug". A Europlug sits loosely in a D socket
  // (WorldStandards, Bhutan page: "the connection may be a bit unstable").
  nepal: {
    plugs: ['C', 'D', 'M'],
    voltage: 230,
    hz: 50,
    fit: 'mostly',
    adapter: 'D',
    noteHe: 'התקע האירופאי הכי נפוץ שם ובהרבה מלונות יש שקע אוניברסלי, אבל בשקע ההודי עם שלושה חורים עגולים הוא לפעמים רופף.',
    source: IEC,
  },
  // IEC lists A/C/F (WorldStandards A/B/C); most sockets are A/C hybrids per both WorldStandards
  // and the Wikipedia notes.
  vietnam: { plugs: ['A', 'C', 'F'], voltage: 220, hz: 50, fit: 'mostly', adapter: 'A', noteHe: HYBRID_AC, source: IEC },
  'south-korea': { plugs: ['C', 'F'], voltage: 220, hz: 60, fit: 'fits', source: IEC },
  // IEC gives no voltage for Indonesia; 230 V per WorldStandards and Wikipedia.
  indonesia: { plugs: ['C', 'F'], voltage: 230, hz: 50, fit: 'fits', source: IEC },
  // IEC lists C/G/M (no voltage), but WorldStandards lists G only, and Wikipedia: "Devices using a
  // Europlug (Type C) may be sold but require an adaptor, since there are usually no sockets for
  // them." So 'adapter'.
  malaysia: {
    plugs: ['C', 'G', 'M'],
    voltage: 230,
    hz: 50,
    fit: 'adapter',
    adapter: 'G',
    noteHe: 'כמעט כל השקעים שם בריטיים, גם אם בחנויות מוכרים מכשירים עם תקע אירופאי.',
    source: IEC,
  },
  // IEC lists D/G/M; WorldStandards: G only, the sale of non-G sockets banned from August 2018.
  'sri-lanka': { plugs: ['D', 'G', 'M'], voltage: 230, hz: 50, fit: 'adapter', adapter: 'G', source: IEC },
  // IEC lists A/C/G. WorldStandards: "literally all sockets in Cambodia are designed to accept
  // multiple types", either A/C hybrids or full universal sockets. Both take type C, so 'fits'.
  cambodia: { plugs: ['A', 'C', 'G'], voltage: 230, hz: 50, fit: 'fits', source: IEC },
  // IEC lists A/B/C/E/F (WorldStandards A/B/C); "most sockets in Laos are designed to accept both".
  laos: { plugs: ['A', 'B', 'C', 'E', 'F'], voltage: 230, hz: 50, fit: 'mostly', adapter: 'A', noteHe: HYBRID_AC, source: IEC },
  taiwan: { plugs: ['A', 'B'], voltage: 110, hz: 60, fit: 'adapter', adapter: 'A', noteHe: lowVoltage(110), source: IEC },
  // IEC lists C/D/M (WorldStandards D/M). Wikipedia: a type C plug in a type D socket "may often be
  // workable, but it is unsafe".
  india: {
    plugs: ['C', 'D', 'M'],
    voltage: 230,
    hz: 50,
    fit: 'mostly',
    adapter: 'D',
    noteHe: 'בשקע ההודי, עם שלושה חורים עגולים, התקע הישראלי נכנס אבל לפעמים רופף.',
    source: IEC,
  },
  // IEC lists C/G/M, but WorldStandards lists G only and Wikipedia: "Type C appliances may be
  // sold, but may require an adaptor". So 'adapter', as in Malaysia.
  singapore: {
    plugs: ['C', 'G', 'M'],
    voltage: 230,
    hz: 50,
    fit: 'adapter',
    adapter: 'G',
    noteHe: 'כמעט כל השקעים שם בריטיים, גם אם בחנויות מוכרים מכשירים עם תקע אירופאי.',
    source: IEC,
  },
  // IEC lists C/D/F/G/M (WorldStandards C/D/M). WorldStandards: "most homes and hotels have
  // universal sockets", and a Europlug in a D socket "may be a bit unstable".
  bhutan: {
    plugs: ['C', 'D', 'F', 'G', 'M'],
    voltage: 230,
    hz: 50,
    fit: 'mostly',
    adapter: 'D',
    noteHe: 'ברוב הבתים והמלונות יש שקע אוניברסלי, ובשקע הישן עם שלושה חורים עגולים התקע הישראלי נכנס אבל רופף.',
    source: IEC,
  },
  // IEC lists A/B/C (no voltage; 230 V per WorldStandards and Wikipedia); most sockets are hybrids.
  philippines: { plugs: ['A', 'B', 'C'], voltage: 230, hz: 60, fit: 'mostly', adapter: 'A', noteHe: HYBRID_AC, source: IEC },

  // ---------- Oceania ----------
  // IEC gives no voltage for Australia; 230 V per WorldStandards and Wikipedia.
  australia: { plugs: ['I'], voltage: 230, hz: 50, fit: 'adapter', adapter: 'I', source: IEC },
  'new-zealand': { plugs: ['I'], voltage: 230, hz: 50, fit: 'adapter', adapter: 'I', source: IEC },

  // ---------- The Americas ----------
  usa: { plugs: ['A', 'B'], voltage: 120, hz: 60, fit: 'adapter', adapter: 'A', noteHe: lowVoltage(120), source: IEC },
  canada: { plugs: ['A', 'B'], voltage: 120, hz: 60, fit: 'adapter', adapter: 'A', noteHe: lowVoltage(120), source: IEC },
  mexico: { plugs: ['A', 'B'], voltage: 127, hz: 60, fit: 'adapter', adapter: 'A', noteHe: lowVoltage(127), source: IEC },
  // IEC lists A/B/C at 220 V, 60 Hz (WorldStandards says 230 V); "most sockets in Peru are designed
  // to accept both types" (WorldStandards).
  peru: { plugs: ['A', 'B', 'C'], voltage: 220, hz: 60, fit: 'mostly', adapter: 'A', noteHe: HYBRID_AC, source: IEC },
  // IEC lists I only. WorldStandards: "many households and hotels have hybrid sockets supporting
  // both types C and I", and the Wikipedia table lists C and I.
  argentina: {
    plugs: ['I'],
    voltage: 220,
    hz: 50,
    fit: 'mostly',
    adapter: 'I',
    noteHe: 'בהרבה בתים ומלונות השקע משולב, והבעיה היא בשקע הארגנטינאי עם החורים השטוחים באלכסון.',
    source: IEC,
  },
  'costa-rica': { plugs: ['A', 'B'], voltage: 120, hz: 60, fit: 'adapter', adapter: 'A', noteHe: lowVoltage(120), source: IEC },
  chile: { plugs: ['C', 'L'], voltage: 220, hz: 50, fit: 'fits', source: IEC },
  // IEC: C and N at "127, 220 V", 60 Hz. WorldStandards lists the voltage by state: 127 V in Rio de
  // Janeiro, Sao Paulo, Parana (Iguazu) and Amazonas, 220 V in most of the northeast. The field
  // holds 127, the one that matters for an Israeli hair dryer.
  brazil: {
    plugs: ['C', 'N'],
    voltage: 127,
    hz: 60,
    fit: 'fits',
    noteHe:
      'המתח בריו ובסאו פאולו הוא 127 וולט (בצפון-מזרח 220), אז מטען שכתוב עליו 100-240V בסדר, אבל מייבש שיער או מחליק של 230 וולט יעבדו שם חלש.',
    source: IEC,
  },
  // IEC: A and B, 60 Hz, no voltage. The Wikipedia table gives 120 V; WorldStandards says 110 V.
  colombia: { plugs: ['A', 'B'], voltage: 120, hz: 60, fit: 'adapter', adapter: 'A', noteHe: lowVoltage(120), source: IEC },
  // IEC lists A/C (WorldStandards A/B/C); "most sockets in Bolivia are designed to accept both".
  bolivia: { plugs: ['A', 'C'], voltage: 230, hz: 50, fit: 'mostly', adapter: 'A', noteHe: HYBRID_AC, source: IEC },
  guatemala: { plugs: ['A', 'B'], voltage: 120, hz: 60, fit: 'adapter', adapter: 'A', noteHe: lowVoltage(120), source: IEC },
  // IEC gives no voltage for Panama; 120 V per WorldStandards and Wikipedia.
  panama: { plugs: ['A', 'B'], voltage: 120, hz: 60, fit: 'adapter', adapter: 'A', noteHe: lowVoltage(120), source: IEC },
  ecuador: { plugs: ['A', 'B'], voltage: 120, hz: 60, fit: 'adapter', adapter: 'A', noteHe: lowVoltage(120), source: IEC },
};

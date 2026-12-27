/**
 * ---------- "Build it anyway?" for destinations under a level 4 warning ----------
 *
 * Some destinations of our own catalog are in countries the National Security Council
 * tells Israelis not to enter. The owner decided (2026-12-27) that we warn and ask before
 * building there. This is the one switch for it; off, they open like any other place, with
 * the warning first.
 *
 * While it is on, nothing puts such a place into a trip before the visitor has read the
 * warning and tapped "build anyway": the chat and `/api/generate-trip` refuse on the server,
 * and every button that opens a ready-made trip asks first (`SevereConfirm`). A map imported
 * from Google comes back from the server with the warnings of the countries it is in.
 *
 * Safe to import in the browser: it holds slugs only, never the catalog or the texts.
 */
export const CONFIRM_LEVEL_4: boolean = true;

let forTest: boolean | null = null;
export const setConfirmLevel4ForTest = (on: boolean | null) => {
  forTest = on;
};
export const confirmLevel4On = (): boolean => forTest ?? CONFIRM_LEVEL_4;

/** Kept equal to the official table by a test in draftFirst.test.ts */
export const SEVERE_SLUGS: readonly string[] = [
  'amman-north',
  'cappadocia',
  'java',
  'lycian-coast',
  'malaysian-borneo',
  'muscat-north-oman',
  'penang-perak',
  'petra',
  'sinai',
];

export const BUILD_ANYWAY = 'לבנות בכל זאת';
export const OTHER_PLACE = 'יעד אחר';

/** The places that need a yes first. Always empty while the switch is off. */
export const severeAmong = (slugs: readonly string[], already: readonly string[] = []): string[] =>
  confirmLevel4On()
    ? [...new Set(slugs)].filter((s) => SEVERE_SLUGS.includes(s) && !already.includes(s))
    : [];

/* ---------- Asking, in the browser ---------- */

type Ask = (slugs: string[], notices: string[]) => Promise<boolean>;
let ask: Ask | null = null;
/** The dialog in the layout registers itself here */
export const registerSevereAsk = (fn: Ask | null) => {
  ask = fn;
};

/** True when the trip may open. With no dialog on the page the answer is no. */
export const confirmSevere = async (slugs: string[], notices: string[] = []): Promise<boolean> =>
  (slugs.length === 0 && notices.length === 0) || (ask ? ask(slugs, notices) : false);

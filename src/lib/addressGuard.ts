/**
 * Keeps sign-in values out of everything we measure.
 *
 * The one-tap link in the login email lands on `/#access_token=...&refresh_token=...`,
 * and supabase-js clears that fragment only after a network round trip. Whoever
 * holds those two values holds the account, so until they are gone the address
 * must not reach Google - neither through the address we pass, nor through a tag
 * that reads the page by itself.
 *
 * Two independent layers:
 *
 * 1. `addressForReport` builds the address we send. It keeps the path and the
 *    campaign parameters and drops everything else, so a parameter nobody thought
 *    of is dropped too.
 * 2. `addressIsClean` is the gate the tag waits behind. gtag.js is not loaded
 *    while the address still holds a sign-in value - see `Analytics.tsx`.
 */

/** Parameters that sign somebody in, or prove who they are. PayPal's return adds `token` as well. */
const SIGN_IN_KEYS = new Set([
  'access_token',
  'refresh_token',
  'provider_token',
  'provider_refresh_token',
  'id_token',
  'token',
  'token_hash',
  'ba_token',
  'code',
  'otp',
]);

/** The only parameters worth reporting: where a visit came from. */
const CAMPAIGN_KEY = /^(utm_[a-z_]+|gclid|gbraid|wbraid|dclid|gad_source|fbclid|ttclid|msclkid|srsltid)$/;

/** These pages read `token` from their own address when the button is pressed. */
const READS_ITS_TOKEN = /^\/newsletter\//;

/**
 * An invite code opens the trip's outline to whoever holds it, and a share code
 * the trip itself (the long kind contains it), so both stay out of the address we
 * report. One path for every invite is also the useful report.
 */
export const redactCodes = (address: string): string =>
  address.replace(/(\/(?:join|t)\/)[^/?#]+/, '$1[code]');

/** An address, or a path, as it may be reported: no fragment, no code, campaign parameters only. */
export function addressForReport(address: string): string {
  if (!address) return '';
  let url: URL;
  try {
    url = new URL(address, 'https://relative.invalid');
  } catch {
    return '';
  }
  const kept = new URLSearchParams([...url.searchParams].filter(([k]) => CAMPAIGN_KEY.test(k)));
  const query = kept.toString();
  const site = url.host === 'relative.invalid' ? '' : `${url.protocol}//${url.host}`;
  return site + redactCodes(url.pathname) + (query ? `?${query}` : '');
}

/** A fragment with a value in it is an answer from Auth (tokens or an error); `#days` is an anchor. */
export function hasSignInValues(address: string): boolean {
  const url = new URL(address);
  return url.hash.includes('=') || [...url.searchParams.keys()].some((k) => SIGN_IN_KEYS.has(k));
}

/** The same address without its sign-in values. Everything else in it is left alone. */
export function withoutSignInValues(address: string): string {
  const url = new URL(address);
  // An empty fragment goes too: it is what supabase-js leaves behind.
  if (url.hash === '' || url.hash.includes('=')) url.hash = '';
  if (!READS_ITS_TOKEN.test(url.pathname)) {
    for (const key of [...url.searchParams.keys()]) if (SIGN_IN_KEYS.has(key)) url.searchParams.delete(key);
  }
  return url.toString();
}

/* ------------------------------------------------------------------ *
 * The gate
 * ------------------------------------------------------------------ */

// Read when the module loads, which is before the Supabase client exists.
let waitingForAuth = typeof window !== 'undefined' && hasSignInValues(window.location.href);
const waiting = new Set<() => void>();

export function addressIsClean(): boolean {
  return !waitingForAuth && !hasSignInValues(window.location.href);
}

/** Runs `fn` once, when the address is clean. Returns a way to stop waiting. */
export function onceAddressIsClean(fn: () => void): () => void {
  if (addressIsClean()) {
    fn();
    return () => {};
  }
  waiting.add(fn);
  return () => waiting.delete(fn);
}

/** Called when the address may have changed. */
export function recheckAddress(): void {
  if (!addressIsClean()) return;
  const ready = [...waiting];
  waiting.clear();
  ready.forEach((fn) => fn());
}

function cleanAddress(): void {
  const clean = withoutSignInValues(window.location.href);
  /*
    Through replaceState even when supabase-js already emptied the fragment: Next
    keeps its own copy of the address from the first load, tokens included, and
    writes it back on a later refresh unless it is told otherwise.
  */
  if (clean !== window.location.href) window.history.replaceState(null, '', clean);
}

/**
 * Called once Auth has read the address, and before anything reacts to the user.
 *
 * When the sign-in failed and there is no error in the address, the tokens stay
 * where they are: the usual cause is a dropped connection, and a refresh then
 * signs the visitor in. The gate stays closed until they leave the page.
 */
export function authHasReadAddress(signedIn: boolean): void {
  if (!waitingForAuth) return;
  waitingForAuth = false;
  if (signedIn || !/[#&?](access_token|refresh_token)=/.test(window.location.href)) cleanAddress();
  recheckAddress();
}

/**
 * supabase-js empties the fragment by adding a history entry, so the Back button
 * returns to the address with the tokens. Clean it again before anybody reads it.
 */
export function cleanAfterBack(): void {
  if (!waitingForAuth) cleanAddress();
}

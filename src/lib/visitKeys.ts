/**
 * What a visit is allowed to say about itself: one page name and one source
 * name, both from closed lists.
 *
 * Shared by the browser, which reduces the address **before** anything is sent,
 * and by the server, which accepts nothing else. So a share code, an invite
 * code, a search, a sign-in value or a full referring address never leaves the
 * page it was on.
 */

/** Counted under their own address. Everything below them is cut off. */
const PLAIN_PAGES = new Set([
  'about', 'accessibility', 'account', 'affiliate-disclosure', 'ask', 'chat', 'contact', 'cookies',
  'gear', 'join', 'kosher', 'newsletter', 'planner', 'premium', 'privacy', 'refunds', 'start', 't',
  'terms', 'trips', 'u', 'videos',
]);

/** Pages of the public catalogue: the name after the slash is ours, so it is kept. */
const CATALOG_PAGES = new Set(['collections', 'countries', 'destinations', 'itinerary']);

/** Our own screens. Opening one is not a visit. */
const NOT_COUNTED = new Set(['admin', 'tiktok']);

/** The page name for a path, or null for a page that is not counted. */
export function pageKey(pathname: string): string | null {
  const [first = '', second = ''] = pathname.split(/[?#]/)[0].split('/').filter(Boolean);
  if (!first) return '/';
  if (NOT_COUNTED.has(first)) return null;
  if (PLAIN_PAGES.has(first)) return `/${first}`;
  if (!CATALOG_PAGES.has(first)) return 'other';
  if (!second) return `/${first}`;
  return /^[a-z0-9-]{1,60}$/.test(second) ? `/${first}/${second}` : 'other';
}

/** Hosts we name. Any other site is counted as 'other', without its address. */
const SOURCE_HOSTS: [RegExp, string][] = [
  [/(^|\.)(chatgpt\.com|chat\.openai\.com)$/, 'chatgpt'],
  [/(^|\.)gemini\.google\.com$/, 'gemini'],
  [/(^|\.)perplexity\.ai$/, 'perplexity'],
  [/(^|\.)claude\.ai$/, 'claude'],
  [/^mail\.|(^|\.)outlook\.(com|live\.com|office\.com)$/, 'email'],
  [/(^|\.)google\.[a-z.]{2,6}$|^com\.google\.android\.googlequicksearchbox$/, 'google'],
  [/(^|\.)bing\.com$/, 'bing'],
  [/(^|\.)duckduckgo\.com$/, 'duckduckgo'],
  [/(^|\.)yahoo\.com$/, 'yahoo'],
  [/(^|\.)(facebook\.com|fb\.com|fb\.me)$/, 'facebook'],
  [/(^|\.)instagram\.com$/, 'instagram'],
  [/(^|\.)tiktok\.com$/, 'tiktok'],
  [/(^|\.)(whatsapp\.com|wa\.me)$/, 'whatsapp'],
  [/(^|\.)(youtube\.com|youtu\.be)$/, 'youtube'],
  [/(^|\.)(t\.co|x\.com|twitter\.com)$/, 'x'],
  [/(^|\.)(t\.me|telegram\.org)$/, 'telegram'],
  [/(^|\.)reddit\.com$/, 'reddit'],
  [/(^|\.)pinterest\.[a-z.]{2,6}$/, 'pinterest'],
  [/(^|\.)linkedin\.com$/, 'linkedin'],
];

export const SOURCES: ReadonlySet<string> = new Set([
  ...SOURCE_HOSTS.map(([, name]) => name),
  'direct',
  'share',
  'other',
]);

/**
 * Where an arrival came from, or null when it is not an arrival: a page opened
 * from another page of this site.
 *
 * `utm_source` is compared with the same list and then dropped, because the
 * apps our links are shared in usually send no referring address at all.
 */
export function sourceKey(referrer: string, ownHost: string, search = ''): string | null {
  let host = '';
  try {
    host = referrer ? new URL(referrer).hostname.toLowerCase() : '';
  } catch {
    /* not an address - treated as if there was none */
  }
  const site = (h: string) => h.replace(/^www\./, '');
  if (host && site(host) === site(ownHost.toLowerCase())) return null;
  const tagged = new URLSearchParams(search).get('utm_source')?.toLowerCase() ?? '';
  if (tagged !== 'other' && SOURCES.has(tagged)) return tagged;
  if (!host) return 'direct';
  return SOURCE_HOSTS.find(([re]) => re.test(host))?.[1] ?? 'other';
}

import type { NextConfig } from 'next';

/**
 * Security headers.
 *
 * HSTS is set by the proxy in front of the app - Caddy on the VPS
 * (deploy/Caddyfile.tiyulplus); it was Vercel until 2026-11. These six are set
 * here so they hold whichever proxy that is. The one not to skip is
 * x-frame-options: the site has a login flow, and without it any page can be
 * framed and clickjacked.
 *
 * ## The CSP is now ENFORCED, and what that did and did not cost
 *
 * It shipped report-only first, deliberately: a content policy that blocks
 * something real breaks the page silently for every visitor, and this site
 * loads from several origins it genuinely needs - Leaflet's tiles, Wikimedia
 * and Unsplash photographs, flagcdn and the database API.
 *
 * Before enforcing, the policy was measured rather than reasoned about: every
 * page below was loaded in a real browser with the header ENFORCING and the
 * console captured, and the violation count was zero. What makes that cheap to
 * trust is a property of the two payment flows rather than of the list - **both
 * PayPal checkout and the TikTok authorize are top-level navigations**, and a
 * top-level navigation is not subject to CSP at all (`navigate-to` was removed
 * from the spec and never shipped). So the one flow that could not be exercised
 * from here is also the one the policy cannot break.
 *
 * `frame-src`/`form-action` still name PayPal, because those cover the shapes
 * a future embedded checkout would take, and removing them would make adding
 * one a silent breakage instead of a no-op.
 *
 * To roll back in a hurry: rename the header on line ~90 back to
 * `content-security-policy-report-only`. Nothing else has to change.
 */
/*
  The database API's origin, read from the same variable the browser client
  uses rather than typed here: it was a *.supabase.co project until 2026-11 and
  is the self-hosted db.tiyulplus.com since (deploy/db/). A hardcoded host is
  how a database move silently breaks sign-in for every visitor.
*/
const DB_ORIGIN = (() => {
  try {
    return new URL(process.env.NEXT_PUBLIC_SUPABASE_URL ?? '').origin;
  } catch {
    return null;
  }
})();

const CSP = [
  "default-src 'self'",
  /*
    'unsafe-inline' is required rather than sloppy: Next injects inline
    bootstrap scripts, and this app adds its own (the accessibility settings
    are applied before first paint precisely to avoid a flash). Removing it
    needs per-request nonces, which a statically prerendered page cannot have.
  */
  /*
    googletagmanager.com is where gtag.js is served from - GA4's loader lives
    on that host even when no Tag Manager container is used. Omitting it does
    not degrade analytics, it blocks the script outright, and the only symptom
    is a console violation nobody reads.
  */
  /*
    accounts.google.com/gsi/ is Google sign-in (src/lib/auth/google.ts): the
    script, the button's iframe, its stylesheet and its token calls - the four
    entries Google documents for a CSP. Path-scoped, not the whole host. The
    script is only requested when the login modal opens.
  */
  "script-src 'self' 'unsafe-inline' https://www.paypal.com https://www.paypalobjects.com https://www.googletagmanager.com https://accounts.google.com/gsi/client",
  "style-src 'self' 'unsafe-inline' https://accounts.google.com/gsi/style",
  // Self-hosted since the font move - no Google origin to allow.
  "font-src 'self' data:",
  [
    "img-src 'self' data: blob:",
    // Our own photo mirror. Every catalog photograph is served from here once
    // NEXT_PUBLIC_PHOTO_MIRROR_BASE is set; upload.wikimedia.org stays allowed
    // because it is the fallback until the mirror is complete, and because the
    // map popup and the lightbox can still reach for the original.
    'https://*.public.blob.vercel-storage.com',
    'https://upload.wikimedia.org',
    // The covers of our posted videos (/videos)
    'https://cards.tiyulplus.com',
    'https://images.unsplash.com',
    'https://flagcdn.com',
    'https://tile.openstreetmap.org',
    'https://*.tile.openstreetmap.org',
    'https://www.paypalobjects.com',
    // The AliExpress product photos in the travel gear list (src/data/gear.json).
    'https://ae-pic-a1.aliexpress-media.com',
    /*
      GA falls back to a GET on a 1x1 image when `navigator.sendBeacon` is
      unavailable or a request is made during page unload - which is exactly
      when the last event of a session is sent. Without this the tail of every
      session is lost on older browsers.
    */
    'https://www.google-analytics.com',
    'https://*.google-analytics.com',
  ].join(' '),
  /*
    GA4 does not beacon to one host. Measurement goes to
    `*.google-analytics.com` (region-sharded: `region1.`, `region2.`, ...),
    server-side config comes back from `*.analytics.google.com`, and
    googletagmanager itself is contacted again for the container. All four
    shapes are needed; with any one missing, events are dropped silently and
    the reports are simply short - which is the worst kind of wrong, because
    it looks like low traffic rather than a bug.
  */
  [
    "connect-src 'self'",
    /*
      The photo hosts public/sw.js caches (its PHOTO_HOSTS). A service worker's
      own fetch() is governed by connect-src, not img-src, so without these the
      worker's photo fetches were refused and it answered every photo it
      intercepted with Response.error(): broken images for any visitor the
      worker already controlled (found 2026-12-10, 14 of 23 homepage photos at
      phone width). Keep this list in step with PHOTO_HOSTS.
    */
    'https://upload.wikimedia.org',
    'https://images.unsplash.com',
    'https://flagcdn.com',
    ...(DB_ORIGIN ? [DB_ORIGIN] : []),
    'https://www.google-analytics.com',
    'https://*.google-analytics.com',
    'https://*.analytics.google.com',
    'https://www.googletagmanager.com',
    'https://accounts.google.com/gsi/',
    // PayPal's own pay buttons (src/lib/billing/paypalSdk.ts)
    'https://www.paypal.com',
    'https://api-m.paypal.com',
  ].join(' '),
  "frame-src 'self' https://www.paypal.com https://accounts.google.com/gsi/",
  // The machine-readable twin of x-frame-options, and the one modern browsers
  // actually consult.
  "frame-ancestors 'self'",
  "base-uri 'self'",
  "form-action 'self' https://www.paypal.com",
  "object-src 'none'",
].join('; ');

const SECURITY_HEADERS = [
  { key: 'x-frame-options', value: 'SAMEORIGIN' },
  { key: 'x-content-type-options', value: 'nosniff' },
  { key: 'referrer-policy', value: 'strict-origin-when-cross-origin' },
  /*
    Nothing here uses a camera, a microphone or payment request APIs, and the
    map never asks for location - the traveller types where they are going.
    Denying them costs nothing and removes them from any embedded third party.
  */
  {
    key: 'permissions-policy',
    value: 'camera=(), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=()',
  },
  /*
    same-origin-allow-popups rather than same-origin: the share action opens a
    WhatsApp window and then navigates it, and the strict value puts a popup in
    its own browsing-context group. This keeps the cross-origin isolation that
    matters and leaves that flow working.
  */
  { key: 'cross-origin-opener-policy', value: 'same-origin-allow-popups' },
  { key: 'content-security-policy', value: CSP },
];

/**
 * `/embed/` is the one route that is **meant** to be framed by other sites, and
 * the blanket headers above forbid exactly that - twice.
 *
 * `x-frame-options: SAMEORIGIN` and `frame-ancestors 'self'` are both correct
 * defaults and both make the embed feature impossible: a blogger's iframe would
 * render a blank box, with the only trace a console message on their site, not
 * ours. Found by reading the response headers of the real route, not by
 * reasoning about the config - the route set its own CSP and the blanket rule
 * replaced it.
 *
 * So the embed gets its own set, and it is **narrower everywhere except framing**:
 * the document is server-rendered HTML with one same-origin script (the
 * trademark signature), no images, no fonts, no network calls, no forms. There
 * is nothing for a wider policy to allow.
 *
 * `x-frame-options` is deliberately absent rather than set to something
 * permissive: the header has no "allow any site" value (`ALLOW-FROM` is dead and
 * ignored by every current browser), so the only way to permit framing is not to
 * send it. `frame-ancestors` is what modern browsers consult anyway.
 */
const EMBED_CSP = [
  "default-src 'none'",
  "script-src 'self'",
  "style-src 'unsafe-inline'",
  "img-src 'self' data:",
  // The whole point of this route.
  'frame-ancestors *',
  "base-uri 'none'",
  "form-action 'none'",
  "object-src 'none'",
].join('; ');

const EMBED_HEADERS = [
  { key: 'x-content-type-options', value: 'nosniff' },
  { key: 'referrer-policy', value: 'strict-origin-when-cross-origin' },
  {
    key: 'permissions-policy',
    value: 'camera=(), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=()',
  },
  { key: 'content-security-policy', value: EMBED_CSP },
];

const nextConfig: NextConfig = {
  // Turns off Next's floating dev indicator - it looks like a broken tab at the edge of
  // the screen when testing the dev server from a phone on the local network. Dev only anyway.
  devIndicators: false,
  /**
   * Catalog photographs go through `next/image`.
   *
   * `remotePatterns` is an allowlist, not a convenience: without the entry the
   * optimiser refuses the URL outright, so a missing host is a page full of
   * broken images rather than a slow one.
   *
   * - the Blob store is our own mirror (see `src/lib/photoMirror.ts`)
   * - `upload.wikimedia.org` is what every catalog URL still points at, and is
   *   what renders until the mirror is populated and switched on
   * - Unsplash covers the handful of country heroes that never came from Commons
   *
   * `deviceSizes` is deliberately short. Next generates one transformation per
   * width per image, and the default list has eight entries - across ~3,000
   * catalog photographs that is a large number of billable transformations for
   * variants nobody can tell apart. Five widths, chosen to cover a phone at DPR
   * 2-3, a tablet and a wide hero, is the same visual result for a fraction of
   * the work. `minimumCacheTTL` is a year because a catalog photograph at a
   * given URL never changes: the mirror path is derived from the filename, so a
   * different photograph is a different URL.
   */
  images: {
    remotePatterns: [
      { protocol: 'https', hostname: '*.public.blob.vercel-storage.com' },
      { protocol: 'https', hostname: 'upload.wikimedia.org' },
      { protocol: 'https', hostname: 'images.unsplash.com' },
    ],
    deviceSizes: [640, 828, 1080, 1200, 1920],
    imageSizes: [96, 160, 256, 384],
    minimumCacheTTL: 60 * 60 * 24 * 365,
  },
  async headers() {
    return [
      /*
        Everything EXCEPT /embed/. The negative lookahead is load-bearing: Next
        applies every matching rule and a later one only overrides the header
        keys it names, so a blanket `/:path*` rule would keep sending
        `x-frame-options: SAMEORIGIN` to the embed no matter what followed it -
        and that header alone is enough to blank the iframe.
      */
      { source: '/((?!embed/).*)', headers: SECURITY_HEADERS },
      { source: '/embed/:path*', headers: EMBED_HEADERS },
    ];
  },
};

export default nextConfig;

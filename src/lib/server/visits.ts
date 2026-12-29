/**
 * Server only - counting visits without knowing who visited.
 *
 * ## How two visitors are told apart
 *
 * The address and the browser's user agent go through a keyed hash whose key is
 * 32 random bytes. The key and the hashes live **only in this process's
 * memory**: they are replaced when the day changes (UTC, like every other
 * counter here) and are gone on a restart. They are not written to the
 * database, to a file or to a log, so there is no backup they could survive in.
 * What is written is a daily total - see sql/supabase-visits.sql.
 *
 * ## What that makes the number
 *
 * - Two people behind one address with an identical browser are one visitor
 *   (mobile carriers share addresses, so this undercounts).
 * - One person on a phone and a laptop, or on Wi-Fi and then mobile data, is two.
 * - Somebody who arrives again after a deploy on the same day is counted again.
 *   Somebody who was in the middle of browsing is not: only an arrival from
 *   outside the site counts as a visitor.
 * - A week is the sum of its days. A person who came on three days is three.
 *
 * ## Nothing here can hurt a page or fill the database
 *
 * The route answers 204 whatever happens and never waits for the write. Names
 * come from closed lists, limits apply per address and for the whole site, and
 * the database function has its own ceiling on rows per day.
 */
import { createHmac, randomBytes } from 'node:crypto';
import { getCountryBySlug } from '@/data/countries';
import { GEAR_COPY, GEAR_PLACES, gearClickName, type GearKind, type GearPlace } from '@/data/gear';
import { getDestinationBySlug } from '@/data/destinations';
import { hubBySlug } from '@/lib/seo/hubs';
import { requestIp } from '@/lib/server/identity';
import { checkLimit, dayKey } from '@/lib/server/limits';
import { gte, pgFilter, pgIn, pgLimit, pgOrder, pgQuery, pgSelect } from '@/lib/server/pgrest';
import { adminDelete, adminRpc, adminSelect } from '@/lib/server/supabaseAdmin';
import { SOURCES, pageKey } from '@/lib/visitKeys';
import { VISIT_KINDS, addDays, type VisitRow } from '@/lib/visitMath';

const HOUR = 60 * 60_000;
/** One address. A shared office or carrier address that passes it is undercounted, never blocked. */
const PER_ADDRESS_HOUR = 300;
/** New visitors from one address in a day, so that changing the browser name does not make a crowd. */
const NEW_PER_ADDRESS_DAY = 50;
/** The whole site, in a minute */
const PER_SITE_MINUTE = 600;
/** Hashes held in memory for one day */
const MAX_SEEN = 100_000;
/** Writes waiting for the database at once. A stuck database must not pile up requests. */
const MAX_IN_FLIGHT = 20;
/** Page and source rows older than this are deleted */
export const DETAIL_DAYS = 90;

interface State {
  day: string;
  key: Buffer;
  seen: Set<string>;
  inFlight: number;
}

/*
  On globalThis because Next may load a module more than once in one process,
  and two copies would count the same visitor twice.
*/
const holder = globalThis as typeof globalThis & { __tiyulVisits?: State };

function today(): State {
  const day = dayKey();
  const s = holder.__tiyulVisits;
  if (s?.day === day) return s;
  const next: State = { day, key: randomBytes(32), seen: new Set(), inFlight: s?.inFlight ?? 0 };
  holder.__tiyulVisits = next;
  return next;
}

/** A home connection owns a whole IPv6 /64 and its devices change address inside it. */
export function addressGroup(ip: string): string {
  if (!ip.includes(':') || ip.includes('.')) return ip;
  const [head, tail] = ip.toLowerCase().split('::');
  const left = head ? head.split(':') : [];
  const right = tail ? tail.split(':') : [];
  const full = tail === undefined ? left : [...left, ...Array(Math.max(0, 8 - left.length - right.length)).fill('0'), ...right];
  return full.slice(0, 4).map((p) => p.replace(/^0+(?=.)/, '')).join(':');
}

const hash = (s: State, value: string) => createHmac('sha256', s.key).update(value).digest('base64url').slice(0, 22);

/**
 * Programs that say what they are. "Cubot" is a phone maker.
 * A program that pretends to be a browser and runs the page's code is counted.
 */
const BOT =
  /(?<!cu)bot|crawl|spider|slurp|headless|phantom|puppeteer|playwright|selenium|lighthouse|pagespeed|gtmetrix|pingdom|uptime|monitor|facebookexternalhit|meta-external|^whatsapp|telegram|embedly|preview|scrap|google-inspection|googleother|mediapartners|apis-google|bingpreview|curl|wget|python|java\/|okhttp|axios|node-fetch|undici|go-http|libwww|httpclient/i;

export const isBot = (ua: string): boolean => ua.length < 20 || BOT.test(ua);

/** The in-app browsers of the social apps, which often hide where the visitor came from */
function sourceFromApp(ua: string): string | null {
  if (/Instagram/i.test(ua)) return 'instagram';
  if (/musical_ly|BytedanceWebview|TikTok/i.test(ua)) return 'tiktok';
  if (/FBAN|FBAV|FB_IAB/.test(ua)) return 'facebook';
  return null;
}

/** A page name is accepted only if the site really has that page. */
function knownPage(value: unknown): string | null {
  if (typeof value !== 'string' || value.length > 80) return 'other';
  const page = pageKey(value);
  const [, section, slug] = page?.split('/') ?? [];
  if (!slug) return page;
  if (section === 'countries') return getCountryBySlug(slug) ? page : 'other';
  if (section === 'collections') return hubBySlug(slug) ? page : 'other';
  return getDestinationBySlug(slug) ? page : 'other';
}

/** What the browser may send. `trip_created` arrives through the export counter. */
export const VISIT_EVENTS = new Set(['view', 'trip_started', 'login_opened', 'trip_created', 'gear_click']);

export interface VisitBody {
  kind: string;
  page?: unknown;
  from?: unknown;
  /** gear_click: which product, and on which screen */
  item?: unknown;
  place?: unknown;
}

/** Counts one event. Returns at once and never throws. */
export function countVisit(req: Request, body: VisitBody): void {
  try {
    const ua = req.headers.get('user-agent') ?? '';
    if (!VISIT_EVENTS.has(body.kind) || isBot(ua)) return;
    // Chrome marks a page it loads ahead of time
    if (/prefetch|prerender/i.test(req.headers.get('sec-purpose') ?? req.headers.get('purpose') ?? '')) return;

    const s = today();
    const address = addressGroup(requestIp(req));
    // The limiter's own key is the hash too, so it does not hold an address either
    const from = hash(s, address);
    // Per address first, so one noisy address cannot use up the whole site's allowance
    if (!checkLimit('visits', from, PER_ADDRESS_HOUR, HOUR).ok) return;
    if (!checkLimit('visits-site', 'all', PER_SITE_MINUTE, 60_000).ok) return;

    const who = hash(s, `${address}|${ua}`);
    /** True once a day for each visitor and step */
    const first = (step: string): boolean => {
      const k = `${who}${step}`;
      if (s.seen.has(k) || s.seen.size >= MAX_SEEN) return false;
      s.seen.add(k);
      return true;
    };

    const kinds: string[] = [];
    let page: string | null = null;
    let source: string | null = null;

    if (body.kind === 'view') {
      page = knownPage(body.page);
      if (!page) return;
      kinds.push('page_view');
      // No `from` means the page was opened from another page of the site
      if (typeof body.from === 'string' && first(':visit')) {
        if (checkLimit('visits-new', from, NEW_PER_ADDRESS_DAY, 24 * HOUR).ok) {
          kinds.push('visitor');
          source = SOURCES.has(body.from) ? body.from : 'other';
          if (source === 'direct') source = sourceFromApp(ua) ?? source;
        }
      }
    } else if (body.kind === 'gear_click') {
      const { item, place } = body;
      if (typeof item !== 'string' || !Object.hasOwn(GEAR_COPY, item)) return;
      if (typeof place !== 'string' || !GEAR_PLACES.has(place)) return;
      const name = gearClickName(item as GearKind, place as GearPlace);
      // A named row and no total: it is not a page, so it must not add to page_view
      if (first(name)) write(s, [], name, null);
      return;
    } else if (body.kind === 'login_opened') {
      if (first(':login')) kinds.push('login_opened');
    } else {
      // A trip that was built was also started, whichever screen built it
      if (first(':start')) kinds.push('trip_started');
      if (body.kind === 'trip_created' && first(':built')) kinds.push('trip_built');
    }
    if (kinds.length > 0) write(s, kinds, page, source);
  } catch {
    /* a counter is never a reason for a request to fail */
  }
}

let prunedDay = '';

function write(s: State, kinds: string[], page: string | null, source: string | null): void {
  if (s.inFlight >= MAX_IN_FLIGHT) return;
  s.inFlight += 1;
  void adminRpc('bump_visit', { p_day: s.day, p_kinds: kinds, p_page: page, p_source: source }).finally(() => {
    const now = holder.__tiyulVisits ?? s;
    now.inFlight = Math.max(0, now.inFlight - 1);
  });
  if (prunedDay !== s.day) {
    prunedDay = s.day;
    void adminDelete(
      'site_visits',
      pgQuery(pgIn('kind', ['page', 'source']), pgFilter('day', 'lt', addDays(s.day, -DETAIL_DAYS))),
    );
  }
}

/* ---------- Reading, for the admin card ---------- */

export interface VisitBreakdownRow {
  kind: 'page' | 'source';
  name: string;
  d1: number;
  d7: number;
  d28: number;
}

/** `null` when the table is not there yet - which is not the same as zero visits. */
export async function readVisits(): Promise<{
  rows: VisitRow[];
  since: string | null;
  breakdown: VisitBreakdownRow[];
} | null> {
  const day = dayKey();
  const [rows, oldest, breakdown] = await Promise.all([
    adminSelect<VisitRow>(
      'site_visits',
      pgQuery(
        pgIn('kind', [...VISIT_KINDS]),
        gte('day', addDays(day, -55)),
        pgSelect(['day', 'kind', 'count']),
        pgOrder('day', 'desc'),
        pgLimit(500),
      ),
    ),
    adminSelect<{ day: string }>(
      'site_visits',
      pgQuery(pgIn('kind', ['page_view']), pgSelect(['day']), pgOrder('day'), pgLimit(1)),
    ),
    adminRpc<VisitBreakdownRow[]>('visit_breakdown', { p_today: day }),
  ]);
  if (rows === null) return null;
  return { rows, since: oldest?.[0]?.day ?? null, breakdown: breakdown ?? [] };
}

/** For tests only: a restart of the server */
export function resetVisitsForTest(): void {
  delete holder.__tiyulVisits;
  prunedDay = '';
}

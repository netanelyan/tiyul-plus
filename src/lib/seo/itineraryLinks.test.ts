/**
 * Every live itinerary page has a link a visitor can follow.
 *
 * The defect: 80 pages at the sitemap's highest priority, and no page on the site
 * linking to any of them. The one link block that existed listed other lengths of the
 * same city, which the rollout never has, so it rendered on no page at all.
 *
 * Two halves, because either can break alone: the lists must cover every live page, and
 * the pages must actually render the lists.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { destinations } from '@/data/destinations';
import { rolledOutItineraryPages, toDestLike } from './itineraries.ts';
import {
  ITINERARY_INDEX_HREF,
  MAX_RELATED,
  itinerariesForCountry,
  itinerariesForDestination,
  itineraryIndex,
  relatedItineraries,
} from './itineraryLinks.ts';

const live = rolledOutItineraryPages(destinations.map(toDestLike));
const liveHrefs = new Set(live.map((p) => `/itinerary/${p.slug}/${p.days}`));
const indexHrefs = itineraryIndex().flatMap((g) => g.links.map((l) => l.href));

/** Source without comments, so a commented-out block does not count as a link. */
const code = (file: string) =>
  readFileSync(file, 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|\s)\/\/.*$/gm, '');

test('every live itinerary is linked from its destination, its country and the index', () => {
  const orphans: string[] = [];
  for (const p of live) {
    const href = `/itinerary/${p.slug}/${p.days}`;
    const dest = destinations.find((d) => d.slug === p.slug)!;
    const has = (links: { href: string }[]) => links.some((l) => l.href === href);
    if (!has(itinerariesForDestination(p.slug))) orphans.push(`${href}: destination page`);
    if (!has(itinerariesForCountry(dest.countrySlug))) orphans.push(`${href}: country page`);
    if (!indexHrefs.includes(href)) orphans.push(`${href}: index`);
  }
  assert.deepEqual(orphans, [], 'an itinerary page has no internal link');
});

test('the pages render those lists', () => {
  const wiring: [file: string, call: RegExp][] = [
    ['src/app/destinations/[slug]/page.tsx', /<ItineraryLinks[^>]*links=\{itinerariesForDestination\(/],
    ['src/app/countries/[slug]/page.tsx', /<ItineraryLinks[^>]*links=\{itinerariesForCountry\(/],
    ['src/app/itinerary/[slug]/[days]/page.tsx', /<ItineraryLinks[^>]*links=\{relatedItineraries\(/],
    ['src/app/collections/page.tsx', /itineraryIndex\(\)\.map\([\s\S]*href=\{l\.href\}/],
    ['src/components/seo/ItineraryLinks.tsx', /href=\{l\.href\}/],
  ];
  for (const [file, call] of wiring) assert.match(code(file), call, `${file} dropped its links`);
});

test('the index is reachable: its anchor exists and the footer links to it', () => {
  const [path, id] = ITINERARY_INDEX_HREF.split('#');
  assert.ok(code(`src/app${path}/page.tsx`).includes(`id="${id}"`), `no #${id} on ${path}`);
  assert.ok(code('src/components/SiteFooter.tsx').includes(`href: '${ITINERARY_INDEX_HREF}'`));
});

test('no link points at a page that is not live, and the index lists each once', () => {
  assert.equal(new Set(indexHrefs).size, indexHrefs.length);
  assert.deepEqual(indexHrefs.filter((h) => !liveHrefs.has(h)), []);
});

test('related itineraries are never the page itself, and stay a short list', () => {
  for (const p of live) {
    const related = relatedItineraries(p.slug, p.days);
    assert.ok(related.length <= MAX_RELATED);
    assert.ok(!related.some((l) => l.href === `/itinerary/${p.slug}/${p.days}`));
  }
});

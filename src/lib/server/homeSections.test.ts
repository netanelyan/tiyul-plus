/**
 * The homepage's numbers, checked against the catalog they claim to describe.
 *
 * The homepage says "33 places" on the Vienna tile and "81 places" on the
 * Italy tile. Both are counted, never typed - and this is what keeps it that
 * way: if a future edit replaces a count with a string, or a flagship slug is
 * renamed in the data and its tile quietly vanishes, the assertion here names
 * it.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { destinations } from '@/data/destinations';
import {
  FLAGSHIP_SLUGS,
  HERO_PHOTO,
  HOME_COLLECTIONS,
  HOME_COUNTRY_TILES,
  collectionTiles,
  flagshipCards,
  homeCollections,
  homePagePhotos,
  popularCountries,
  samplePreview,
} from './homeSections';
import { HUBS, hubMembers } from '@/lib/seo/hubs';
import { promotedMembers } from '@/lib/seo/hubData';
import { SAMPLE_TRIPS, buildSampleTrip } from '@/lib/trip/sampleTrips';
import { getProvider } from '@/lib/providers';
import { creditFor } from './photoCredit';
import { homePhoto } from './homePhotos';
import type { Destination } from '@/lib/types';

test('every flagship slug exists in the catalog, so no tile silently drops out', () => {
  const cards = flagshipCards();
  assert.equal(cards.length, FLAGSHIP_SLUGS.length);
  for (const slug of FLAGSHIP_SLUGS) {
    assert.ok(
      destinations.some((d) => d.slug === slug),
      `flagship "${slug}" is not in the catalog - renamed? The homepage tile would vanish`,
    );
  }
});

test('flagship counts are the catalog counts, and every flagship has a photo and a ready route', () => {
  for (const c of flagshipCards()) {
    const d = destinations.find((x) => x.slug === c.slug)!;
    assert.equal(c.places, d.places.length, `${c.slug}: places`);
    assert.equal(c.days, d.itinerary.length, `${c.slug}: days`);
    assert.equal(
      c.kosher,
      d.places.filter((p) => p.category.startsWith('kosher')).length,
      `${c.slug}: kosher`,
    );
    // A flagship tile without a photo is a purple rectangle on the most
    // visible band of the site; a flagship without a route is an empty promise.
    assert.ok(c.photo, `${c.slug} has no photo - it cannot be a flagship`);
    assert.ok(c.days >= 3, `${c.slug} has a ${c.days}-day route - too short to lead the page`);
    assert.ok(c.places >= 15, `${c.slug} has ${c.places} places - too thin to lead the page`);
  }
});

test('popular countries are ranked by what we actually have, and the counts add up', () => {
  const tiles = popularCountries();
  assert.equal(tiles.length, HOME_COUNTRY_TILES);
  for (let i = 1; i < tiles.length; i++) {
    assert.ok(tiles[i - 1].places >= tiles[i].places, 'not sorted by places desc');
  }
  for (const t of tiles) {
    const ds = destinations.filter((d) => d.countrySlug === t.slug);
    assert.equal(t.destinations, ds.length, `${t.slug}: destinations`);
    assert.equal(
      t.places,
      ds.reduce((n, d) => n + d.places.length, 0),
      `${t.slug}: places`,
    );
    assert.ok(t.flag, `${t.slug} has no flag`);
  }
});

test('collection tiles mirror the hubs and never show an empty collection', () => {
  const tiles = collectionTiles();
  assert.ok(tiles.length > 0);
  assert.ok(tiles.length <= HUBS.length);
  for (const t of tiles) {
    assert.ok(t.count > 0, `${t.slug} would render "0 destinations"`);
    assert.ok(HUBS.some((h) => h.slug === t.slug), `${t.slug} is not a hub`);
  }
});

test('each trip type on the homepage shows a photo of a destination it really contains', () => {
  assert.equal(homeCollections().length, HOME_COLLECTIONS.length);
  for (const { slug, photoFrom } of HOME_COLLECTIONS) {
    const hub = HUBS.find((h) => h.slug === slug)!;
    const members = hubMembers(hub, promotedMembers()).map((m) => m.dest.slug);
    assert.ok(members.includes(photoFrom), `${photoFrom} is not in ${slug}`);
  }
});

test('no photo appears twice on the homepage, and each one is credited', () => {
  const photos = [HERO_PHOTO, ...homePagePhotos()];
  assert.equal(photos.length, 1 + 2 + FLAGSHIP_SLUGS.length + HOME_COLLECTIONS.length);
  assert.equal(new Set(photos).size, photos.length);
  for (const p of photos) {
    assert.ok(creditFor(p), `no credit for ${p}`);
  }
});

test('the homepage has its own sharp copy of every photo it draws', () => {
  for (const p of homePagePhotos()) {
    const own = homePhoto(p)!;
    for (const f of [own, own.replace('-1280', '-640')]) {
      assert.ok(existsSync(`public${f}`), `${f} is missing - run npm run home:photos`);
    }
  }
});

/*
  The hero's trip preview. The promise under test is "the card opens the trip it shows",
  so the trip here is built the way the press builds it: the cities from the
  provider, which is what `/api/cities` serves, then `buildSampleTrip` with the preview's own key.
*/
async function openedTrip() {
  const preview = samplePreview();
  assert.ok(preview, 'the hero has no preview - the sample or its photo stop is gone');
  const sample = SAMPLE_TRIPS.find((s) => s.key === preview.key);
  assert.ok(sample, `the preview's key "${preview.key}" is not a sample the button can open`);
  const found = await Promise.all(sample.citySlugs.map((s) => getProvider().getDestination(s)));
  const cities = found.filter((c): c is Destination => c !== null);
  const trip = buildSampleTrip(sample, cities);
  assert.ok(trip);
  const places = new Map(cities.flatMap((c) => c.places).map((p) => [p.id, p]));
  return { preview, trip, days: trip.days.map((d) => d.placeIds.map((id) => places.get(id)!)) };
}

test('the preview opens the trip it shows: same name, length, stops and order', async () => {
  const { preview, trip, days } = await openedTrip();
  assert.equal(preview.title, trip.name);
  assert.equal(preview.days, trip.days.length);
  assert.equal(preview.stops, days.flat().length);
  assert.ok(preview.outline.length > 0 && preview.outline.length <= days.length);
  preview.outline.forEach((shown, i) => {
    assert.deepEqual(
      shown.stops,
      days[i].slice(0, shown.stops.length).map((p) => p.name),
      `day ${i + 1}`,
    );
    assert.equal(shown.stops.length + shown.more, days[i].length, `day ${i + 1}: stops left`);
  });
  assert.deepEqual(
    preview.route.map((d) => d.points.length),
    days.map((d) => d.length),
    'the map must have one point per stop',
  );
});

test('every stop of the trip is on the preview map, on a phone too', async () => {
  const { preview } = await openedTrip();
  const { width, height, src } = preview.map;
  assert.ok(existsSync(`public${src}`), `${src} is missing - run scripts/preview-map.mjs`);
  // A phone shows a square cut from the middle of the picture; 8 units is a pin's radius.
  const edge = (width - height * 0.95) / 2;
  for (const [x, y] of preview.route.flatMap((d) => d.points)) {
    assert.ok(x >= edge + 8 && x <= width - edge - 8, `x=${x} is cut off on a phone`);
    assert.ok(y >= 8 && y <= height - 8, `y=${y} is off the map`);
  }
});

test('the preview photo is a stop of that trip, is credited, and is not repeated below', async () => {
  const { preview, days } = await openedTrip();
  const stop = days.flat().find((p) => p.photo === preview.photo.url);
  assert.ok(stop, 'the lead photo is not of a stop in the trip');
  assert.equal(preview.photo.alt, stop.name);
  assert.ok(creditFor(preview.photo.url), 'the lead photo has no credit record');
  const below = [...flagshipCards(), ...collectionTiles()].map((c) => c.photo);
  assert.ok(!below.includes(preview.photo.url), 'the same photo appears twice on the homepage');
});

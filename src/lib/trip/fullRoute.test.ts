/**
 * The trip behind the destination page's main button. The button promises a
 * number of days, so the trip has to have exactly those, each with stops.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { destinations } from '@/data/destinations';
import { daysHe } from '@/lib/duration';
import { allItineraryPages, toDestLike } from '@/lib/seo/itineraries';
import { fullRouteTrip, openTemplate, tripFromTemplate } from './generate';

const dest = (slug: string) => destinations.find((d) => d.slug === slug)!;

test('the whole curated route opens, in order', () => {
  const athens = dest('athens');
  const trip = fullRouteTrip(athens);
  assert.equal(trip.days.length, 7);
  assert.deepEqual(trip.citySlugs, ['athens']);
  trip.days.forEach((d, i) => {
    assert.ok(d.placeIds.every((id) => athens.itinerary[i].placeIds.includes(id)), `day ${i + 1}`);
  });
});

test('no destination opens with an empty day, and the name states the real length', () => {
  for (const d of destinations) {
    const trip = fullRouteTrip(d);
    assert.ok(trip.days.length > 0, d.slug);
    assert.ok(trip.days.every((x) => x.placeIds.length > 0), `${d.slug}: empty day`);
    assert.ok(trip.name.includes(daysHe(trip.days.length)), `${d.slug}: ${trip.name}`);
  }
});

test('London: the all-kosher fifth day is left out rather than opened empty', () => {
  assert.equal(dest('london').itinerary.length, 5);
  assert.equal(fullRouteTrip(dest('london')).days.length, 4);
});

test('a ready-made planner route never opens an empty day, with kosher on or off', () => {
  for (const d of destinations)
    for (const kosher of [false, true]) {
      const trip = openTemplate(d, { kosher });
      assert.ok(trip.days.length > 0 && trip.days.every((x) => x.placeIds.length > 0), `${d.slug} ${kosher}`);
      assert.equal(trip.name, tripFromTemplate(d).name);
    }
  assert.equal(openTemplate(dest('london')).days.length, 4);
  assert.equal(openTemplate(dest('london'), { kosher: true }).days.length, 5);
  const planner = readFileSync('src/app/planner/PlannerClient.tsx', 'utf8');
  assert.match(planner, /createTripFrom\(openTemplate\(full/);
});

test('every length an itinerary page can have opens with no empty day, named by its real length', () => {
  const shorter: string[] = [];
  // Every length the catalog supports, not only the live ones: London is not rolled out yet
  for (const p of allItineraryPages(destinations.map(toDestLike))) {
    const trip = fullRouteTrip(dest(p.slug), p.days);
    assert.ok(trip.days.every((x) => x.placeIds.length > 0), `${p.slug}/${p.days}: empty day`);
    assert.ok(trip.name.includes(daysHe(trip.days.length)), `${p.slug}/${p.days}: ${trip.name}`);
    if (trip.days.length !== p.days) shorter.push(`${p.slug}/${p.days} opens ${trip.days.length}`);
  }
  // The page explains the difference in general terms: the day left out is all kosher places
  assert.deepEqual(shorter, ['london/5 opens 4']);
});

test('the itinerary page and its button count the days of the same trip', () => {
  const dir = 'src/app/itinerary/[slug]/[days]';
  assert.match(readFileSync(`${dir}/page.tsx`, 'utf8'), /fullRouteTrip\(dest, days\)/);
  assert.match(readFileSync(`${dir}/OpenInPlanner.tsx`, 'utf8'), /fullRouteTrip\(full, days\)/);
});

test('opening twice makes two trips, never the same id', () => {
  assert.notEqual(fullRouteTrip(dest('rome')).id, fullRouteTrip(dest('rome')).id);
});

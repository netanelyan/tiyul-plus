import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { destinations } from '../data/destinations.ts';
import { dayRouteIssues, staleParts, unexcused, type RouteException } from './dayRoute.ts';
import { coordDriftKm, sharedCoords, type CoordReference } from './coordReference.ts';

const exceptions: { days: RouteException[] } = JSON.parse(
  readFileSync(new URL('../../scripts/route-exceptions.json', import.meta.url), 'utf8'),
);

const acropolis = { id: 'acropolis', lat: 37.9715, lng: 23.7257 };
const plaka = { id: 'plaka', lat: 37.9725, lng: 23.7303 };
const museum = { id: 'museum', lat: 37.9685, lng: 23.7285 };
const parnitha = { id: 'parnitha', lat: 38.1736, lng: 23.7174 };

const kinds = (stops: { id: string; lat: number; lng: number }[]) =>
  dayRouteIssues(stops).map((i) => i.kind);

test('the Athens day that ended on Mount Parnitha is reported', () => {
  const issues = dayRouteIssues([acropolis, plaka, museum, parnitha]);
  assert.deepEqual(issues.map((i) => [i.kind, i.stopIds]), [['detached', ['parnitha']]]);
  assert.deepEqual(kinds([acropolis, plaka, museum]), []);
});

test('a road trip with evenly spread stops is not reported', () => {
  const drive = [0, 0.3, 0.6, 0.9].map((d, i) => ({ id: `s${i}`, lat: 45 + d, lng: 7 }));
  assert.deepEqual(kinds(drive), []);
});

test('long, crowded and repeated days are reported', () => {
  assert.deepEqual(kinds([acropolis, { id: 'far', lat: 40.6, lng: 22.9 }]), ['long']);
  assert.deepEqual(kinds([acropolis, plaka, acropolis]), ['repeated']);
});

test('two stops 100 km apart are too far, the same distance with a stop on the way is not', () => {
  const a = { id: 'a', lat: 45, lng: 7 };
  const b = { id: 'b', lat: 45.9, lng: 7 };
  assert.deepEqual(kinds([a, b]), ['long']);
  assert.deepEqual(kinds([a, { id: 'mid', lat: 45.45, lng: 7 }, b]), []);
});

test('a compact old town may hold up to nine stops, a spread day only six', () => {
  const day = (n: number, step: number) =>
    Array.from({ length: n }, (_, i) => ({ id: `p${i}`, lat: 45 + i * step, lng: 7 }));
  assert.deepEqual(kinds(day(9, 0.003)), []);
  assert.deepEqual(kinds(day(10, 0.003)), ['crowded']);
  assert.deepEqual(kinds(day(6, 0.02)), []);
  assert.deepEqual(kinds(day(7, 0.02)), ['crowded']);
});

test('an exception covers only the stop it names', () => {
  const issues = dayRouteIssues([acropolis, plaka, museum, parnitha]);
  const right: RouteException = { destination: 'x', title: 'y', reason: 'r', detached: ['parnitha'] };
  assert.deepEqual(unexcused(issues, [right]), []);
  assert.equal(unexcused(issues, [{ ...right, detached: ['other'] }]).length, 1);
  assert.deepEqual(staleParts(right, issues), []);
  assert.deepEqual(staleParts(right, []), ['detached parnitha']);
});

test('an exception for a long day fails for an added stop or a longer drive', () => {
  const north = { id: 'north', lat: 39.5, lng: 23.7 };
  const long = { maxKm: 180, stops: ['acropolis', 'north'] };
  const e: RouteException = { destination: 'x', title: 'y', reason: 'r', long };
  const issues = dayRouteIssues([acropolis, north]);
  assert.deepEqual(issues.map((i) => i.kind), ['long']);
  assert.deepEqual(unexcused(issues, [e]), []);
  assert.deepEqual(staleParts(e, issues), []);
  assert.equal(unexcused(issues, [{ ...e, long: { ...long, maxKm: 150 } }]).length, 1);
  const added = unexcused(dayRouteIssues([plaka, acropolis, north]), [e]);
  assert.ok(added.some((i) => i.kind === 'long'));
  assert.deepEqual(staleParts({ ...e, long: { ...long, stops: [...long.stops, 'gone'] } }, issues), [
    'long gone',
  ]);
});

test('a pin in another town is reported, a small difference is not', () => {
  const hazor: CoordReference = [33.01788, 35.56878, 'OSM way 230115066'];
  const megiddo = { lat: 32.58543, lng: 35.18419, category: 'historic' };
  assert.ok((coordDriftKm(megiddo, hazor) ?? 0) > 50);
  assert.equal(coordDriftKm({ lat: 33.0167, lng: 35.5669, category: 'historic' }, hazor), null);
  // A park is an area, so the same 10 km is fine for one and wrong for a museum.
  const tenKm = { lat: 33.108, lng: 35.56878 };
  assert.equal(coordDriftKm({ ...tenKm, category: 'nature' }, hazor), null);
  assert.ok(coordDriftKm({ ...tenKm, category: 'museum' }, hazor));
});

test('two places on one point are reported', () => {
  assert.deepEqual(sharedCoords([acropolis, { ...plaka, id: 'copy' }, plaka]), [['copy', 'plaka']]);
});

test('every ready-made day is reasonable or has a documented exception', () => {
  const problems: string[] = [];
  for (const d of destinations) {
    const byId = new Map(d.places.map((p) => [p.id, p]));
    for (const day of d.itinerary) {
      const stops = day.placeIds.flatMap((id) => byId.get(id) ?? []);
      const known = exceptions.days.filter((e) => e.destination === d.slug && e.title === day.title);
      for (const i of unexcused(dayRouteIssues(stops), known))
        problems.push(`${d.slug} day ${day.day}: ${i.detail}`);
    }
  }
  assert.deepEqual(problems, []);
});

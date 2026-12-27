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
  const seven = Array.from({ length: 7 }, (_, i) => ({ ...plaka, id: `p${i}` }));
  assert.deepEqual(kinds(seven), ['crowded']);
});

test('an exception covers only the stop and the kind it names', () => {
  const issues = dayRouteIssues([acropolis, plaka, museum, parnitha]);
  const base = { destination: 'x', title: 'y', reason: 'r' };
  const right: RouteException = { ...base, kinds: ['detached'], stops: ['parnitha'] };
  assert.deepEqual(unexcused(issues, [right]), []);
  assert.equal(unexcused(issues, [{ ...right, stops: ['other'] }]).length, 1);
  assert.equal(unexcused(issues, [{ ...base, kinds: ['long'] }]).length, 1);
  assert.deepEqual(staleParts(right, issues), []);
  assert.deepEqual(staleParts(right, []), ['detached', 'parnitha']);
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

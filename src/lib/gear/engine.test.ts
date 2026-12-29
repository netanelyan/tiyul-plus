import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bundledGear } from '@/data/gear';
import { destinations } from '@/data/destinations';
import { MAX_PICKS, daysUntil, isCold, orderTiming, pickGear, type GearTrip } from '@/lib/gear/engine';

function trip(slugs: string[], over: Partial<GearTrip> = {}): GearTrip {
  const cities = slugs.map((s) => {
    const d = destinations.find((x) => x.slug === s);
    assert.ok(d, `no destination ${s}`);
    return d;
  });
  return { cities, days: 5, stops: [], ...over };
}
/** Every stop of a city, as if all of them were in the plan */
const allStops = (slug: string): GearTrip['stops'] =>
  destinations.find((d) => d.slug === slug)!.places.map((p) => ({ name: p.name, category: p.category, citySlug: slug }));
const kinds = (t: GearTrip) => pickGear(t, bundledGear).map((p) => p.item.kind);

test('the adapter comes first where the plug does not fit, and is absent where it does', () => {
  const london = pickGear(trip(['london']), bundledGear);
  assert.equal(london[0].item.kind, 'adapter-G');
  assert.match(london[0].reason ?? '', /בלונדון/);
  assert.ok(!kinds(trip(['rome'])).some((k) => k.startsWith('adapter')));
});

test('two kinds of foreign socket on one trip get one universal adapter', () => {
  const k = kinds(trip(['london', 'new-york']));
  assert.equal(k[0], 'adapter-universal');
  assert.ok(!k.includes('adapter-G'));
});

test('winter clothes follow the place and the month, in both hemispheres', () => {
  const january = { startDate: '2027-01-20' };
  const july = { startDate: '2027-07-20' };
  assert.ok(kinds(trip(['prague'], january)).includes('thermal'));
  assert.ok(!kinds(trip(['prague'], july)).includes('thermal'));
  assert.ok(!kinds(trip(['prague'])).includes('thermal'), 'without dates the season is a guess');
  assert.ok(!kinds(trip(['phuket'], january)).includes('thermal'));
  assert.ok(!kinds(trip(['queenstown'], january)).includes('thermal'));
  assert.ok(kinds(trip(['queenstown'], july)).includes('thermal'));
});

test('snow gloves are for snow, not for a grey week in London', () => {
  const january = { startDate: '2027-01-20' };
  assert.ok(kinds(trip(['finnish-lapland'], january)).includes('gloves'));
  assert.ok(kinds(trip(['sofia'], january)).includes('gloves'));
  assert.ok(!kinds(trip(['london'], january)).includes('gloves'));
  assert.ok(!kinds(trip(['venice'], january)).includes('gloves'));
});

test('the names in the cold list are real destinations', () => {
  for (const slug of ['sofia', 'kazbegi-mtskheta', 'almaty', 'new-york', 'seoul-dmz', 'japanese-alps', 'cappadocia']) {
    assert.ok(isCold(trip([slug]).cities[0], 1), slug);
  }
});

test('the phone pouch needs a beach in the plan and water one can go into', () => {
  const has = (slug: string, startDate?: string, stops = allStops(slug)) =>
    pickGear(trip([slug], { stops, startDate }), bundledGear, 99).some((p) => p.item.kind === 'phone-pouch');
  assert.ok(has('phuket', '2027-01-20'));
  assert.ok(!has('phuket', '2027-01-20', []));
  assert.ok(has('crete', '2027-07-20'));
  assert.ok(!has('crete', '2027-01-20'));
  assert.ok(!has('reykjavik', '2027-07-20'), 'the black beach is not for swimming');
  assert.ok(!has('patagonia-south', '2027-01-20'), 'Laguna Torre is a glacier lake');
});

test('the neck pillow is for a long flight, the cabin bag for a short trip', () => {
  assert.ok(kinds(trip(['tokyo'])).includes('neck-pillow'));
  assert.ok(!kinds(trip(['rome'])).includes('neck-pillow'));
  assert.ok(kinds(trip(['rome'], { days: 3 })).includes('backpack'));
  assert.ok(!kinds(trip(['rome'], { days: 9 })).includes('backpack'));
});

test('who is travelling changes the list', () => {
  assert.ok(kinds(trip(['rome'], { party: 'couple' })).includes('tripod'));
  assert.ok(!kinds(trip(['rome'], { party: 'family' })).includes('tripod'));
});

test('a trip inside Israel gets nothing, and no list is longer than the panel holds', () => {
  assert.deepEqual(pickGear(trip([]), bundledGear), []);
  for (const d of destinations) {
    for (const startDate of [undefined, '2027-01-20', '2027-07-20']) {
      const picks = pickGear(trip([d.slug], { startDate, stops: allStops(d.slug), party: 'couple' }), bundledGear);
      assert.ok(picks.length > 0 && picks.length <= MAX_PICKS, d.slug);
      assert.equal(new Set(picks.map((p) => p.item.kind)).size, picks.length);
      for (const p of picks) assert.ok(!/[—–]|undefined|null/.test(p.reason ?? ''), `${d.slug}: ${p.reason}`);
    }
  }
});

test('a product that disappeared today is skipped and the next one takes its place', () => {
  const t = trip(['london']);
  const without = { ...bundledGear, items: bundledGear.items.filter((g) => g.kind !== 'power-bank') };
  const picks = pickGear(t, without).map((p) => p.item.kind);
  assert.ok(!picks.includes('power-bank'));
  assert.equal(picks.length, MAX_PICKS);
});

test('ordering is offered only while a parcel can still arrive', () => {
  const today = new Date(2026, 11, 29, 23, 30);
  assert.equal(daysUntil('2026-12-30', today), 1);
  assert.equal(orderTiming(undefined, today), 'no-date');
  assert.equal(orderTiming('2026-12-01', today), 'late');
  assert.equal(orderTiming('2027-01-07', today), 'late');
  assert.equal(orderTiming('2027-01-08', today), 'tight');
  assert.equal(orderTiming('2027-01-27', today), 'tight');
  assert.equal(orderTiming('2027-01-28', today), 'enough');
});

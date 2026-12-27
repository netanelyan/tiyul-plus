import assert from 'node:assert/strict';
import test from 'node:test';
import { destinations } from '@/data/destinations';
import { RIDE_CITIES } from './cityRides';
import { haversineKm } from './travel';
import {
  MAX_POINTS_PER_LEG,
  WALK_MAX_DAY_KM,
  WALK_MAX_HOP_KM,
  dayLegs,
  dayTravel,
  googleMapsLegs,
  googleMapsUrl,
  travelModeFor,
  type NavPoint,
} from './mapsExport';

const pt = (i: number): NavPoint => ({ name: `עצירה ${i}`, lat: 48.2 + i / 100, lng: 16.3 + i / 100 });
const many = (n: number) => Array.from({ length: n }, (_, i) => pt(i + 1));

test('שתי נקודות: מקור ויעד, בלי waypoints', () => {
  const url = googleMapsUrl(many(2))!;
  const q = new URL(url).searchParams;
  assert.equal(q.get('api'), '1');
  assert.equal(q.get('origin'), '48.210000,16.310000');
  assert.equal(q.get('destination'), '48.220000,16.320000');
  assert.equal(q.get('waypoints'), null);
  assert.equal(q.get('travelmode'), 'walking');
});

test('הסדר נשמר: העצירות הן waypoints בין הראשונה לאחרונה', () => {
  const q = new URL(googleMapsUrl(many(4))!).searchParams;
  assert.equal(q.get('origin'), '48.210000,16.310000');
  assert.equal(q.get('destination'), '48.240000,16.340000');
  assert.deepEqual(q.get('waypoints')!.split('|'), ['48.220000,16.320000', '48.230000,16.330000']);
});

test('נקודה אחת או אפס: אין לאן לנווט', () => {
  assert.equal(googleMapsUrl(many(1)), null);
  assert.equal(googleMapsUrl([]), null);
  assert.deepEqual(googleMapsLegs(many(1)), []);
});

test('קואורדינטה לא תקינה נזרקת ולא מגיעה לקישור', () => {
  const bad: NavPoint[] = [
    { name: 'טוב', lat: 48.2, lng: 16.3 },
    { name: 'רע', lat: Number.NaN, lng: 16.4 },
    { name: 'מחוץ לטווח', lat: 200, lng: 16.5 },
    { name: 'טוב 2', lat: 48.3, lng: 16.6 },
  ];
  const q = new URL(googleMapsUrl(bad)!).searchParams;
  assert.equal(q.get('waypoints'), null, 'שתי הנקודות הפגומות לא נכנסו');
  assert.equal(q.get('destination'), '48.300000,16.600000');
});

test('אופן ההגעה נגזר מהרכב', () => {
  assert.equal(travelModeFor('have'), 'driving');
  assert.equal(travelModeFor('need'), 'driving');
  assert.equal(travelModeFor('not_needed'), 'walking');
  assert.equal(travelModeFor(undefined), 'walking');
  const q = new URL(googleMapsUrl(many(3), 'driving')!).searchParams;
  assert.equal(q.get('travelmode'), 'driving');
});

test('יום ארוך מפוצל לקטעים - ושום עצירה לא נעלמת', () => {
  const stops = many(14);
  const legs = googleMapsLegs(stops);
  assert.ok(legs.length > 1, 'התפצל');
  // Every point appears at least once in one of the legs
  const seen = new Set<string>();
  for (const leg of legs) {
    const q = new URL(leg.url).searchParams;
    seen.add(q.get('origin')!);
    seen.add(q.get('destination')!);
    for (const w of (q.get('waypoints') ?? '').split('|').filter(Boolean)) seen.add(w);
  }
  for (const s of stops) assert.ok(seen.has(`${s.lat.toFixed(6)},${s.lng.toFixed(6)}`), s.name);
});

test('הקטעים חופפים בנקודה אחת - אין חור במסלול', () => {
  const legs = googleMapsLegs(many(14));
  for (let i = 1; i < legs.length; i++) {
    const prevEnd = new URL(legs[i - 1].url).searchParams.get('destination');
    const nextStart = new URL(legs[i].url).searchParams.get('origin');
    assert.equal(nextStart, prevEnd, `קטע ${i + 1} מתחיל בסוף הקודם`);
  }
});

test('אף קטע לא חורג ממה שגוגל מקבלת', () => {
  for (const leg of googleMapsLegs(many(40))) {
    assert.ok(leg.count <= MAX_POINTS_PER_LEG, String(leg.count));
    const q = new URL(leg.url).searchParams;
    const w = (q.get('waypoints') ?? '').split('|').filter(Boolean);
    assert.ok(w.length <= 9, `${w.length} נקודות ביניים`);
  }
});

test('יום של בדיוק 11 נקודות נשאר קטע אחד', () => {
  assert.equal(googleMapsLegs(many(MAX_POINTS_PER_LEG)).length, 1);
  assert.equal(googleMapsLegs(many(MAX_POINTS_PER_LEG + 1)).length, 2);
});

/* ---------- walking or driving, decided by the distances ---------- */

/** One day of a destination's curated route, as the trip view hands it over */
const catalogDay = (slug: string, day: number): NavPoint[] => {
  const d = destinations.find((x) => x.slug === slug)!;
  return d.itinerary[day - 1].placeIds.map((id) => d.places.find((p) => p.id === id)!);
};
/** Points on one meridian in open country, at these distances (km) from the first */
const along = (...km: number[]): NavPoint[] =>
  km.map((k) => ({ name: `${k}`, lat: 40 + k / 111.195, lng: 20 }));
/** The same, starting in the center of Rome */
const inRome = (...km: number[]): NavPoint[] =>
  km.map((k) => ({ name: `${k}`, lat: 41.88 + k / 111.195, lng: 12.482 }));
const modesOf = (points: NavPoint[]) =>
  dayLegs(points, dayTravel(points, 'walking')).map(
    (l) => new URL(l.url).searchParams.get('travelmode'),
  );

test('city day: old-town days stay on foot', () => {
  assert.deepEqual(dayTravel(catalogDay('rome', 2), 'walking'), { mode: 'walking' });
  assert.deepEqual(dayTravel(catalogDay('prague', 1), 'walking'), { mode: 'walking' });
});

test('Tel Aviv day 1 is a walk: the promenade is on the city shore, not in Herzliya', () => {
  // A geocoder once matched a promenade 10 km north, which made the walk from Jaffa a transit day
  assert.equal(dayTravel(catalogDay('tel-aviv', 1), 'walking').mode, 'walking');
});

test('island day: every day of the Crete route is a drive - the reported bug', () => {
  const crete = destinations.find((x) => x.slug === 'crete')!;
  // The Samaria day is a single stop, so it has no hop to measure.
  const days = crete.itinerary.filter((d) => d.placeIds.length > 1);
  assert.ok(days.length >= 4);
  for (const { day } of days) {
    const { mode, because } = dayTravel(catalogDay('crete', day), 'walking');
    assert.equal(mode, 'driving', `day ${day}`);
    assert.equal(because?.kind, 'hop');
    assert.ok(because!.km > WALK_MAX_HOP_KM, `day ${day}: ${because!.km}`);
  }
});

test('mixed day: one far stop among close ones makes the whole day a drive', () => {
  assert.deepEqual(dayTravel(along(0, 0.5, 1, 17.5), 'walking'), {
    mode: 'driving',
    because: { kind: 'hop', km: 16 },
  });
  // Vienna's day out of town: two close stops, then 66 km
  assert.equal(dayTravel(catalogDay('vienna', 6), 'walking').mode, 'driving');
});

test('the thresholds themselves: the longest hop, and the whole day', () => {
  assert.equal(dayTravel(along(0, WALK_MAX_HOP_KM - 0.05), 'walking').mode, 'walking');
  assert.equal(dayTravel(along(0, WALK_MAX_HOP_KM + 0.05), 'walking').mode, 'driving');
  // Four hops of 2.5 km: none is too long, the day is
  assert.deepEqual(dayTravel(along(0, 2.5, 5, 7.5, 10), 'walking').because, {
    kind: 'day',
    km: Math.floor(10 - 0.001),
  });
  assert.equal(dayTravel(along(0, 2.5, 5, WALK_MAX_DAY_KM - 0.05), 'walking').mode, 'walking');
});

test('a stated car wins and needs no explanation', () => {
  assert.deepEqual(dayTravel(catalogDay('rome', 2), 'driving'), { mode: 'driving' });
});

test('a broken coordinate does not turn a walk into a drive', () => {
  const day = [...along(0, 1), { name: 'x', lat: Number.NaN, lng: 0 }, { name: 'y', lat: 200, lng: 0 }];
  assert.equal(dayTravel(day, 'walking').mode, 'walking');
});

test('city day with one long hop: walk plus a ride, never a car - Athens day 2', () => {
  const day = catalogDay('athens', 2);
  const travel = dayTravel(day, 'walking');
  assert.deepEqual(travel, { mode: 'city', ride: 'transit' });
  const legs = dayLegs(day, travel);
  assert.deepEqual(legs.map((l) => l.mode), ['walking', 'transit']);
  assert.equal(legs[1].to, day[day.length - 1].name);
});

test('every link opens the mode it is labeled with, and a transit link has no waypoints', () => {
  for (const d of destinations) {
    for (const { day } of d.itinerary) {
      const points = catalogDay(d.slug, day).filter(Boolean);
      const legs = dayLegs(points, dayTravel(points, 'walking'));
      legs.forEach((leg, i) => {
        const q = new URL(leg.url).searchParams;
        assert.equal(q.get('travelmode'), leg.mode);
        if (leg.mode === 'transit') assert.equal(q.get('waypoints'), null, `${d.slug} ${day}`);
        // No hole in the day: each leg starts where the previous one ended
        if (i > 0) assert.equal(q.get('origin'), new URL(legs[i - 1].url).searchParams.get('destination'));
      });
    }
  }
});

test('the same distances: a ride in a city, a drive in the country', () => {
  assert.deepEqual(modesOf(inRome(0, 1, 5)), ['walking', 'transit']);
  assert.deepEqual(modesOf(along(0, 1, 5)), ['driving']);
  // Long hops back to back leave no walking leg between them
  assert.deepEqual(modesOf(inRome(0, 4, 8)), ['transit', 'transit']);
});

test('a city day with no long hop stays a walk however many kilometers add up', () => {
  assert.deepEqual(dayTravel(inRome(0, 2.5, 5, 2.5, 0.5), 'walking'), {
    mode: 'walking',
    because: { kind: 'day', km: 9 },
  });
});

test('where the catalog sends people to taxis, the long hop is a taxi - Kathmandu', () => {
  const day = catalogDay('kathmandu', 1);
  assert.deepEqual(dayTravel(day, 'walking'), { mode: 'city', ride: 'taxi' });
  assert.ok(dayLegs(day, dayTravel(day, 'walking')).some((l) => l.mode === 'driving'));
});

test('leaving the city makes it a drive: Prague with Karlštejn', () => {
  assert.equal(dayTravel(catalogDay('prague', 5), 'walking').mode, 'driving');
});

test('every ride city is a real destination, and its circle is where that city is', () => {
  for (const c of RIDE_CITIES) {
    const d = destinations.find((x) => x.slug === c.slug);
    assert.ok(d, c.slug);
    const inside = d.places.filter((p) => haversineKm(c, p) <= c.km).length;
    assert.ok(inside >= 5, `${c.slug}: only ${inside} places inside the circle`);
  }
});

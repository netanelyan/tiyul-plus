/**
 * Days that offer a choice. The promise: the trip holds the chosen option alone, so
 * everything that reads `placeIds` is right without knowing about options, and a trip
 * saved before options existed does not change.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { destinations } from '@/data/destinations';
import { buildGroundingDetail } from '@/lib/server/grounding';
import { executeAgentTool, sanitizeClientTrip, serializeTripForModel } from './agent';
import { settleAnswer } from '@/lib/server/draftAnswer';
import { dayChoice, mixesOptions, optionNote, placesForOption, withOptionNote } from './dayOptions';
import { fullRouteTrip } from './generate';
import { encodeTripShare } from './share';
import { decodeTripShare } from '@/lib/server/shareDecode';
import type { Trip } from './types';

const barcelona = destinations.find((d) => d.slug === 'barcelona')!;
const optionDays = destinations.flatMap((d) =>
  d.itinerary.filter((day) => day.options).map((day) => ({ dest: d, day })),
);

function barcelonaDay(): { trip: Trip; index: number } {
  const trip = fullRouteTrip(barcelona);
  return { trip, index: trip.days.findIndex((d) => d.optionDay) };
}

test('a choice day opens with the first option only', () => {
  const { trip, index } = barcelonaDay();
  assert.deepEqual(trip.days[index].placeIds, ['bcn-montserrat']);
  assert.equal(dayChoice(trip.days[index], barcelona)?.chosen, 0);
  assert.equal(trip.days.filter((d) => d.optionDay).length, 1);
});

test('every option of every choice day can be picked, and gives exactly its stops', () => {
  assert.ok(optionDays.length >= 15);
  for (const { dest, day } of optionDays) {
    const trip = fullRouteTrip(dest);
    const tripDay = trip.days.find((d) => d.optionDay === day.day);
    assert.ok(tripDay, `${dest.slug} ${day.day}`);
    day.options!.forEach((o, i) => {
      const placeIds = placesForOption(trip, tripDay, day.options!, o);
      assert.deepEqual(placeIds, o.placeIds, `${dest.slug} ${day.day}: ${o.label}`);
      assert.equal(dayChoice({ ...tripDay, placeIds }, dest)?.chosen, i, `${dest.slug}: ${o.label}`);
    });
  }
});

test('stops the traveller added survive a switch, and removed ones do not hide the choice', () => {
  const { trip, index } = barcelonaDay();
  const day = { ...trip.days[index], placeIds: ['bcn-montserrat', 'mine'] };
  const { options } = dayChoice(day, barcelona)!;
  assert.deepEqual(placesForOption(trip, day, options, options[1]), [
    'bcn-girona',
    'bcn-figueres',
    'mine',
  ]);
  assert.equal(dayChoice({ ...day, placeIds: [] }, barcelona)?.chosen, -1);
  assert.equal(dayChoice({ ...day, placeIds: ['bcn-cadaques'] }, barcelona)?.chosen, 2);
});

test('a stop that already sits on another day is not repeated', () => {
  const { trip, index } = barcelonaDay();
  const days = trip.days.map((d, i) =>
    i === 0 ? { ...d, placeIds: [...d.placeIds, 'bcn-figueres'] } : d,
  );
  const { options } = dayChoice(days[index], barcelona)!;
  assert.deepEqual(placesForOption({ ...trip, days }, days[index], options, options[1]), [
    'bcn-girona',
  ]);
});

test('a day built in chat gets the picker for every option in the catalog, and every switch is right', () => {
  for (const { dest, day } of optionDays) {
    const other = dest.places.find((p) => !p.category.startsWith('kosher') && !day.options!.some((o) => o.placeIds.includes(p.id)))!;
    day.options!.forEach((o, i) => {
      const text = `${dest.slug} ${day.day}: ${o.label}`;
      const out = executeAgentTool(null, 'create_trip_full', {
        name: 'טיול',
        dayPlans: [
          { citySlug: dest.slug, placeIds: [other.id] },
          { citySlug: dest.slug, placeIds: [...o.placeIds].reverse(), notes: 'הערה של הסוכן' },
        ],
      });
      const [plain, built] = out.trip!.days;
      assert.equal(plain.optionDay, undefined, text);
      const choice = dayChoice(built, dest);
      assert.ok(choice, text);
      assert.deepEqual([...choice.options[choice.chosen].placeIds].sort(), [...o.placeIds].sort(), text);
      assert.equal(built.notes ?? '', optionNote(choice.plan, choice.options[choice.chosen]), text);
      const next = choice.options[(i + 1) % choice.options.length];
      const placeIds = placesForOption(out.trip!, built, choice.options, next);
      assert.deepEqual(placeIds, next.placeIds, text);
      assert.doesNotMatch(withOptionNote({ ...built, placeIds }, dest).notes ?? '', /הערה של הסוכן/, text);
    });
  }
});

test('no picker in chat for part of an option, a mix, or when another option is on another day', () => {
  const build = (trip: Trip | null, ...plans: { placeIds: string[]; notes?: string }[]) =>
    executeAgentTool(trip, 'create_trip_full', { name: 'טיול', dayPlans: plans.map((p) => ({ citySlug: 'barcelona', ...p })) }, [], null, trip !== null).trip!;
  const none = (trip: Trip) => assert.ok(trip.days.every((d) => !d.optionDay));
  none(build(null, { placeIds: ['bcn-girona'] }));
  none(build(null, { placeIds: ['bcn-montserrat', 'bcn-girona'] }));
  none(build(null, { placeIds: ['bcn-montserrat'] }, { placeIds: ['bcn-girona', 'bcn-figueres'] }));
  // Words that were in the trip before stay as they are
  const old = build(null, { placeIds: ['bcn-montserrat'] });
  assert.ok(old.days[0].optionDay);
  const mine = { ...old, days: [{ ...old.days[0], notes: 'פגישה עם דנה בשמונה' }] };
  const again = build(mine, { placeIds: ['bcn-montserrat'], notes: 'פגישה עם דנה בשמונה' });
  assert.equal(again.days[0].notes, 'פגישה עם דנה בשמונה');
  none(again);
});

test('a trip saved before options existed has no picker and keeps all its stops', () => {
  const placeIds = ['bcn-montserrat', 'bcn-girona', 'bcn-figueres', 'bcn-cadaques'];
  const old = { id: 'd', citySlug: 'barcelona', placeIds };
  assert.equal(dayChoice(old, barcelona), null);
  const trip = { id: 't', name: 'x', citySlugs: ['barcelona'], days: [old], createdAt: 1 };
  assert.deepEqual(sanitizeClientTrip(trip)!.days[0].placeIds, placeIds);
  assert.ok(!('optionDay' in sanitizeClientTrip(trip)!.days[0]));
});

test('a day rebuilt from other places, or moved to another city, is no longer a choice', () => {
  const { trip, index } = barcelonaDay();
  const day = trip.days[index];
  assert.equal(dayChoice({ ...day, placeIds: ['mine'] }, barcelona), null);
  assert.equal(dayChoice(day, destinations.find((d) => d.slug === 'rome')), null);
});

test('the marker survives the round trip through the agent', () => {
  const { trip, index } = barcelonaDay();
  assert.equal(sanitizeClientTrip(trip)!.days[index].optionDay, trip.days[index].optionDay);
});

test('the agent reads a choice day as alternatives, not as one list of stops', () => {
  const detail = buildGroundingDetail(['barcelona'], false);
  assert.match(detail, /"chooseOne":\[\{"label"/);
});

test('no catalog day or option is empty', () => {
  for (const d of destinations)
    for (const day of d.itinerary)
      for (const o of day.options ?? [day]) assert.ok(o.placeIds.length > 0, `${d.slug} ${day.day}`);
});

test('the note follows the option, in every choice day', () => {
  for (const { dest, day } of optionDays) {
    const trip = fullRouteTrip(dest);
    let tripDay = trip.days.find((d) => d.optionDay === day.day)!;
    assert.equal(tripDay.notes, optionNote(day, day.options![0]));
    for (const o of [...day.options!].reverse()) {
      const placeIds = placesForOption(trip, tripDay, day.options!, o);
      tripDay = withOptionNote({ ...tripDay, placeIds }, dest);
      assert.equal(tripDay.notes, optionNote(day, o), `${dest.slug}: ${o.label}`);
      if (day.notes) assert.ok(tripDay.notes!.endsWith(day.notes));
    }
  }
});

test("the traveller's own words survive, and a rewritten or deleted note is left alone", () => {
  const { trip, index } = barcelonaDay();
  const day = trip.days[index];
  const plan = barcelona.itinerary.find((d) => d.options)!;
  const [montserrat, girona] = plan.options!;
  const pick = (notes?: string) =>
    withOptionNote({ ...day, notes, placeIds: girona.placeIds }, barcelona).notes;
  assert.equal(pick(`${optionNote(plan, montserrat)} mine`), `${optionNote(plan, girona)} mine`);
  assert.equal(pick('mine'), 'mine');
  assert.equal(pick(undefined), undefined);
});

test('share and the agent carry the chosen option alone, and the agent can switch it', () => {
  const { trip, index } = barcelonaDay();
  const plan = barcelona.itinerary.find((d) => d.options)!;
  const [montserrat, girona] = plan.options!;
  const input = { dayNumber: index + 1, placeIds: girona.placeIds };
  const next = executeAgentTool(trip, 'set_day_places', input).trip!;
  assert.equal(next.days[index].notes, girona.notes);
  const shared = decodeTripShare(encodeTripShare(next))!;
  assert.deepEqual(shared.days[index].placeIds, girona.placeIds);
  assert.equal(shared.days[index].notes, girona.notes);
  const seen = JSON.parse(serializeTripForModel(next)).days[index];
  assert.equal(seen.notes, girona.notes);
  assert.ok(!JSON.stringify(seen).includes(montserrat.placeIds[0]));
});

test('an answer under a draft never puts two options on one day, and the picker still knows the choice', () => {
  const answers = ['אוכל טוב', 'היסטוריה ואמנות', 'טבע ונופים', 'יותר עמוס', 'יותר רגוע', 'משפחה עם ילדים', 'עוד יומיים', 'יום פחות'];
  for (const dest of new Set(optionDays.map((o) => o.dest))) {
    const trip = fullRouteTrip(dest);
    for (const answer of answers) {
      const after = settleAnswer(trip, null, [
        { role: 'user', content: 'טיול' },
        { role: 'assistant', content: 'מה תרצו?' },
        { role: 'user', content: answer },
      ]);
      after.days.forEach((d, i) => {
        d.placeIds.forEach((id, k) => {
          assert.ok(!mixesOptions(dest, d.placeIds.slice(0, k), id), `${dest.slug} ${answer} day ${i + 1}`);
        });
        const choice = dayChoice(d, dest);
        if (choice && d.placeIds.length > 0) assert.ok(choice.chosen >= 0, `${dest.slug} ${answer} day ${i + 1}`);
      });
    }
  }
});

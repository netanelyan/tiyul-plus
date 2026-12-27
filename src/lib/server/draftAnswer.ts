import { destinations } from '@/data/destinations';
import { isEating, isKosher, kosherStatusOf } from '@/lib/categories';
import { asksForMore, defaultTripDays, daysText, listHe, refusedKinds, isRefused, tidyDraft, wantsRelaxed } from '@/lib/server/firstDraft';
import type { NamedPlaces } from '@/lib/server/firstDraft';
import { statedPace, statesTripLength } from '@/lib/server/tripBrief';
import { MAX_TRIP_DAYS, isPlainAnswer, rangeNote, requestedDays } from '@/lib/server/plainText';
import { mixesOptions, withOptionNote } from '@/lib/trip/dayOptions';
import { closedOnDay } from '@/lib/trip/closedDays';
import { addDays, formatHebrewRange } from '@/lib/trip/dates';
import { openTemplate, targetTagsFromPreferences } from '@/lib/trip/generate';
import { newId } from '@/lib/trip/types';
import type { Trip, TripDay, TripPreferences } from '@/lib/trip/types';
import type { Destination, Place } from '@/lib/types';

/**
 * ---------- The answer to the question under a draft, in one model call ----------
 *
 * The model is asked for the whole updated plan at once, the way it builds the first
 * one. It does not always obey: a tap on "family with kids" once became five calls and 36
 * seconds, because one refused edit or one long walk between two stops sent the turn back
 * for another round, with no limit. So there is one round, and the server makes a
 * valid trip out of whatever came back: the length that was asked for, no empty day, and
 * a change made here when the model made none. The reply is the difference between the trips.
 */

type Message = { role: string; content: string };
const lastText = (messages: Message[]) => messages[messages.length - 1]?.content ?? '';

function preferencesFrom(text: string, had: TripPreferences | undefined): TripPreferences {
  // "A couple without children" is not a family: only an answer with no unknown word is stored here
  if (!isPlainAnswer(text, statesTripLength(text))) return { ...had };
  const party = /משפח|ילד|תינוק/.test(text)
    ? 'family'
    : /(?<![א-ת])לבד(?![א-ת])|סולו/.test(text)
      ? 'solo'
      : /חבר/.test(text)
        ? 'friends'
        : /זוג/.test(text)
          ? 'couple'
          : undefined;
  const pace = statedPace(text) ?? undefined;
  const taste = targetTagsFromPreferences({ interests: [text] }).size > 0 && !party;
  return {
    ...had,
    ...(party ? { party } : {}),
    ...(pace ? { pace } : {}),
    ...(taste ? { interests: [...new Set([...(had?.interests ?? []), text.trim().slice(0, 40)])].slice(0, 8) } : {}),
  };
}

const km = (a: Place, b: Place): number =>
  Math.hypot((a.lng - b.lng) * 111 * Math.cos((a.lat * Math.PI) / 180), (a.lat - b.lat) * 111);

const sameStops = (a: Trip, b: Trip): boolean =>
  JSON.stringify(a.days.map((d) => [d.citySlug, d.placeIds])) ===
  JSON.stringify(b.days.map((d) => [d.citySlug, d.placeIds]));

/* ---------- What a button is about ---------- */

/** Which places answer this message. Null when it is not about a kind of place. */
function kindWanted(text: string): ((p: Place) => boolean) | null {
  if (!isPlainAnswer(text, statesTripLength(text))) return null;
  const tests: ((p: Place) => boolean)[] = [];
  const tagged = (p: Place, ...tags: string[]) => (p.tags ?? []).some((t) => tags.includes(t));
  if (/אוכל|קולינר|מסעד/.test(text)) {
    tests.push((p) => (isEating(p.category) || p.category === 'market' || tagged(p, 'foodie')) && (p.rating ?? 4) >= 4);
  }
  if (/היסטור|עתיק|מורשת|אמנות|מוזיאו|תרבות/.test(text)) {
    tests.push((p) => p.category === 'historic' || p.category === 'museum' || tagged(p, 'history', 'art'));
  }
  if (/טבע|נוף|נופים|פארק|הליכ/.test(text)) {
    tests.push((p) => p.category === 'nature' || p.category === 'viewpoint' || tagged(p, 'outdoors'));
  }
  if (/משפח|ילד|תינוק/.test(text)) tests.push((p) => tagged(p, 'families'));
  if (/חבר/.test(text)) tests.push((p) => tagged(p, 'nightlife', 'foodie'));
  const rest = targetTagsFromPreferences({ interests: [text] });
  if (tests.length === 0 && rest.size > 0) tests.push((p) => tagged(p, ...rest));
  return tests.length > 0 ? (p) => tests.some((t) => t(p)) : null;
}

const RELAXED = 3;
const NORMAL = 4;
const PACKED = 6;
/** How far from the day's other stops a place may be to join it */
const NEARBY_KM = 5;

/** Did the trip change the way this answer asks? Any change will do for an answer about nothing we know. */
function answered(before: Trip, after: Trip, text: string, placeOf: (id: string) => Place | undefined): boolean {
  const days = requestedDays(text, before.days.length);
  if (days !== null) return after.days.length === Math.min(days, MAX_TRIP_DAYS);
  const had = before.days.flatMap((d) => d.placeIds);
  const has = after.days.flatMap((d) => d.placeIds);
  const pace = statedPace(text);
  if (pace) return pace === 'relaxed' ? has.length < had.length : has.length > had.length;
  const kind = kindWanted(text);
  if (kind) {
    if (/משפח|ילד|תינוק/.test(text) && has.length < had.length && has.every((id) => had.includes(id))) return true;
    return has.some((id) => {
      const p = had.includes(id) ? undefined : placeOf(id);
      return p !== undefined && kind(p);
    });
  }
  if (/לבד|סולו/.test(text)) return had.some((id) => !has.includes(id) && placeOf(id)?.tags?.includes('romantic'));
  return !sameStops(before, after);
}

const cityIn = (explored: Destination[]) => (slug: string) =>
  destinations.find((d) => d.slug === slug) ?? explored.find((d) => d.slug === slug);

export function settleAnswer(before: Trip, got: Trip | null, messages: Message[], explored: Destination[] = []): Trip {
  const text = lastText(messages);
  const cityOf = cityIn(explored);
  const all = new Map([...before.days, ...(got?.days ?? [])].flatMap((d) => cityOf(d.citySlug)?.places ?? []).map((p) => [p.id, p]));
  const placeOf = (id: string) => all.get(id);
  const kinds = refusedKinds(messages);
  const preferences = preferencesFrom(text, (got ?? before).preferences);
  const kosher = preferences.kosher === true;
  const relaxed = wantsRelaxed(messages, got ?? before);
  const target = Math.min(requestedDays(text, before.days.length) ?? before.days.length, MAX_TRIP_DAYS);
  /** Set per plan below: the model may have moved the dates in the same answer */
  let dated: Pick<Trip, 'startDate'> = before;
  const open = (p: Place, slug: string, at: number) => !closedOnDay(dated, at, p, cityOf(slug));
  const counted = (ids: string[]) => ids.filter((id) => !isKosher(placeOf(id)?.category ?? 'attraction')).length;

  const spare = (days: TripDay[], slug: string): Place[] => {
    const used = new Set(days.flatMap((d) => d.placeIds));
    return (cityOf(slug)?.places ?? []).filter(
      (p) =>
        !used.has(p.id) &&
        !isRefused(p, kinds) &&
        !(preferences.party === 'family' && p.tags?.includes('nightlife') && !p.tags.includes('families')) &&
        (kosher ? !isEating(p.category) || kosherStatusOf(p) === 'kosher' : !isKosher(p.category)) &&
        p.category !== 'kosher-market',
    );
  };
  const mustFirst = (a: Place, b: Place) => Number(Boolean(b.mustSee)) - Number(Boolean(a.mustSee));

  /** A day around the best unused place of the city and what is near it; empty when too little is left */
  const freshStops = (days: TripDay[], slug: string, at: number): string[] => {
    const left = spare(days, slug).filter((p) => open(p, slug, at));
    const [seed, ...rest] = left.filter((p) => !isKosher(p.category)).sort(mustFirst);
    if (!seed || rest.length === 0) return [];
    const byDistance = (a: Place, b: Place) => km(seed, a) - km(seed, b);
    const meal = left.filter((p) => p.category === 'kosher-food').sort(byDistance)[0];
    const near = rest.sort(byDistance).reduce<Place[]>(
      (day, p) => (day.length < RELAXED && !mixesOptions(cityOf(slug), day.map((x) => x.id), p.id) ? [...day, p] : day),
      [seed],
    );
    return [...near, ...(meal ? [meal] : [])].map((p) => p.id);
  };

  /**
   * One more day when the city has nothing left to add: the last stops of its fullest days
   * move to a day of their own, and each of those days keeps at least two.
   */
  const spreadOut = (days: TripDay[]): TripDay[] => {
    for (const slug of new Set(days.map((d) => d.citySlug))) {
      const next = days.map((d) => ({ ...d, placeIds: [...d.placeIds] }));
      const moved: string[] = [];
      while (moved.length < 2) {
        const from = next
          .filter((d) => d.citySlug === slug && counted(d.placeIds) > 2)
          .sort((a, b) => counted(b.placeIds) - counted(a.placeIds))[0];
        const id = from?.placeIds.findLast((x) => !isKosher(placeOf(x)?.category ?? 'attraction'));
        if (!from || !id) break;
        from.placeIds = from.placeIds.filter((x) => x !== id);
        moved.push(id);
      }
      if (moved.length < 2) continue;
      const at = next.findLastIndex((d) => d.citySlug === slug);
      return [...next.slice(0, at + 1), { id: newId(), citySlug: slug, placeIds: moved }, ...next.slice(at + 1)];
    }
    return days;
  };

  /** The length: the one asked for, or the one there was */
  const fitLength = (from: TripDay[]): TripDay[] => {
    let days = from;
    const count = (slug: string) => days.filter((d) => d.citySlug === slug).length;
    days = days.map((d, i) => (d.placeIds.length > 0 ? d : { ...d, placeIds: freshStops(days, d.citySlug, i) }));
    days = days.filter((d) => d.placeIds.length > 0);
    while (days.length > target) {
      // From the end, and from the city with the most days, so a city is dropped only when it must be
      const most = Math.max(...days.map((d) => count(d.citySlug)));
      const at = days.findLastIndex((d) => count(d.citySlug) === most);
      days = days.filter((_, i) => i !== at);
    }
    while (days.length < target) {
      const slug = [...new Set(days.map((d) => d.citySlug))].sort((a, b) => spare(days, b).length - spare(days, a).length)[0];
      const at = days.findLastIndex((d) => d.citySlug === slug);
      const placeIds = slug ? freshStops(days, slug, at + 1) : [];
      if (placeIds.length === 0) {
        const spread = spreadOut(days);
        if (spread === days) break;
        days = spread;
        continue;
      }
      days = [...days.slice(0, at + 1), { id: newId(), citySlug: slug, placeIds }, ...days.slice(at + 1)];
    }
    return days;
  };

  /** The nearest thing to what was asked, one place a day, on the way and within the pace */
  const adjust = (from: TripDay[]): TripDay[] => {
    const days = [...from];
    const pace = statedPace(text);
    const kind = kindWanted(text);
    const solo = !kind && /לבד|סולו/.test(text);
    const limit = pace === 'packed' ? PACKED : relaxed ? RELAXED : NORMAL;
    days.forEach((day, i) => {
      const stops = day.placeIds.flatMap((id) => placeOf(id) ?? []);
      const last = (test: (p: Place) => boolean) => [...stops].reverse().find((p) => !p.mustSee && !isKosher(p.category) && test(p));
      if (pace === 'relaxed') {
        const out = counted(day.placeIds) > 2 ? (last(() => true) ?? undefined) : undefined;
        if (out) days[i] = { ...day, placeIds: day.placeIds.filter((id) => id !== out.id) };
        return;
      }
      if (!pace && !kind && !solo) return;
      const best = spare(days, day.citySlug)
        .filter((p) => open(p, day.citySlug, i) && !mixesOptions(cityOf(day.citySlug), day.placeIds, p.id))
        .filter((p) => (kind ? kind(p) : !p.tags?.includes('romantic') && !isKosher(p.category)))
        // A second kosher meal in one day is not what "good food" means
        .filter((p) => !isKosher(p.category) || !stops.some((s) => isKosher(s.category)))
        .map((p) => ({ p, far: Math.min(...stops.map((s) => km(s, p))) }))
        .filter((x) => x.far <= NEARBY_KM)
        .sort((a, b) => (b.p.rating ?? 4) - b.far * 0.3 - ((a.p.rating ?? 4) - a.far * 0.3))[0]?.p;
      if (!best) {
        // Nothing for children to add here, but a full day can be made lighter for them
        const out = /משפח|ילד|תינוק/.test(text) && counted(day.placeIds) > RELAXED ? last((p) => !kind?.(p)) : undefined;
        if (out) days[i] = { ...day, placeIds: day.placeIds.filter((id) => id !== out.id) };
        return;
      }
      const romantic = (p: Place) => p.tags?.includes('romantic') === true;
      const out = pace ? undefined : solo ? last(romantic) : last((p) => !kind?.(p));
      if (solo && !out) return;
      const room = isKosher(best.category) || counted(day.placeIds) < limit;
      if (!out && !room) return;
      const rest = stops.filter((p) => p.id !== (isKosher(best.category) ? undefined : out?.id));
      // Where it adds the least walking
      const cost = (at: number) =>
        (rest[at - 1] ? km(rest[at - 1], best) : 0) +
        (rest[at] ? km(best, rest[at]) : 0) -
        (rest[at - 1] && rest[at] ? km(rest[at - 1], rest[at]) : 0);
      const at = [...rest.keys(), rest.length].sort((a, b) => cost(a) - cost(b))[0];
      const ids = rest.map((p) => p.id);
      days[i] = { ...day, placeIds: [...ids.slice(0, at), best.id, ...ids.slice(at)] };
    });
    return days;
  };

  /** The model's own additions go through the same check, and a day left with nothing gets other stops */
  const had = new Set(before.days.flatMap((d) => d.placeIds));
  const openOnly = (days: TripDay[]): TripDay[] => {
    const next = days.map((d, i) => {
      const ids = d.placeIds.filter((id) => {
        const p = placeOf(id);
        return !p || had.has(id) || open(p, d.citySlug, i);
      });
      return ids.length === d.placeIds.length ? d : { ...d, placeIds: ids };
    });
    next.forEach((d, i) => {
      if (d.placeIds.length === 0) next[i] = { ...d, placeIds: freshStops(next, d.citySlug, i) };
    });
    return next.some((d) => d.placeIds.length === 0) ? days : next;
  };

  const finish = (from: Trip, days: TripDay[]): Trip => {
    // Dates follow the length, or the trip would end on a day it does not have
    const endDate = from.startDate && days.length !== before.days.length ? addDays(from.startDate, days.length - 1) : null;
    const noted = days.map((d) => withOptionNote(d, cityOf(d.citySlug)));
    const next = { ...from, ...(endDate ? { endDate } : {}), id: before.id, createdAt: before.createdAt, days: noted, preferences };
    const cities = [...new Set(days.map((d) => d.citySlug))];
    return tidyDraft(cities.join() === from.citySlugs.join() ? next : { ...next, citySlugs: cities }, messages, explored);
  };

  /*
    The model's plan when it does what was asked; the same plan with our own change when it
    does not; and the plan that was on the screen with that change when even this fails. The
    last one is what the button was tried on before it was offered.
  */
  const starts = got && got.days.length > 0 && got !== before ? [got, before] : [before];
  let best: Trip | null = null;
  for (const start of starts) {
    dated = start;
    const days = openOnly(fitLength(start.days));
    if (days.length === 0) continue;
    const plain = finish(start, days);
    if (answered(before, plain, text, placeOf)) return plain;
    const changed = finish(start, adjust(plain.days));
    if (answered(before, changed, text, placeOf)) return changed;
    best ??= plain;
  }
  return best ?? { ...before, preferences };
}

/**
 * Would this button do anything? It is tried on the draft before it is offered, with no
 * help from the model, so what is promised holds even when the model does nothing.
 */
export function buttonWorks(trip: Trip, messages: Message[], reply: string, explored: Destination[] = []): boolean {
  const said = [...messages, { role: 'user', content: reply }];
  const places = new Map(trip.days.flatMap((d) => cityIn(explored)(d.citySlug)?.places ?? []).map((p) => [p.id, p]));
  return answered(trip, settleAnswer(trip, null, said, explored), reply, (id) => places.get(id));
}

/**
 * What can be built from a refused plan: known cities, known places, each once, and as
 * many days as a trip holds. Null when too much would be lost and the model has another try.
 */
export function salvagePlan(
  input: Record<string, unknown>,
  explored: Destination[],
  lastChance: boolean,
): Record<string, unknown> | null {
  const cityOf = cityIn(explored);
  const plans = (Array.isArray(input.dayPlans) ? input.dayPlans : []) as { citySlug?: unknown; placeIds?: unknown }[];
  const used = new Set<string>();
  let lost = 0;
  let all = 0;
  const dayPlans = plans.slice(0, MAX_TRIP_DAYS).flatMap((d) => {
    const city = cityOf(String(d?.citySlug ?? ''));
    const ids = (Array.isArray(d?.placeIds) ? d.placeIds : []).map(String);
    all += ids.length;
    const good = ids.filter((id) => city?.places.some((p) => p.id === id) && !used.has(id));
    good.forEach((id) => used.add(id));
    lost += ids.length - good.length;
    return city && good.length > 0 ? [{ ...d, placeIds: good }] : [];
  });
  if (dayPlans.length === 0 || (!lastChance && lost > all / 4)) return null;
  return { ...input, name: typeof input.name === 'string' && input.name.trim() ? input.name : 'הטיול שלי', dayPlans };
}

/** Our own written route for the one city they named, at the length they asked for */
export function draftFromCatalog(named: NamedPlaces, messages: Message[], kosher: boolean): Trip | null {
  const city = named.cities.length === 1 && named.countries.length === 0 ? cityIn([])(named.cities[0]) : undefined;
  if (!city) return null;
  const asked = messages.filter((m) => m.role === 'user').map((m) => requestedDays(m.content)).findLast((n) => n !== null);
  const days = Math.min(asked ?? defaultTripDays(named), MAX_TRIP_DAYS);
  const start = openTemplate(city, { kosher, days });
  if (start.days.length === 0) return null;
  const fitted = settleAnswer(start, null, [...messages, { role: 'user', content: String(days) }]);
  return tidyDraft(fitted, messages);
}

/** The trip's last day follows its length, unless the same answer set the dates itself */
export function datesFollow(before: Trip, after: Trip): Trip {
  if (!after.startDate || after.days.length === before.days.length) return after;
  if (after.startDate !== before.startDate || after.endDate !== before.endDate) return after;
  const endDate = addDays(after.startDate, after.days.length - 1);
  return endDate && endDate !== after.endDate ? { ...after, endDate } : after;
}

/**
 * Stops the model added in a free-word answer on a day our data says they are closed. A
 * stop the visitor named stays, and so does the last stop of a day.
 */
export function withoutClosed(before: Trip, after: Trip, messages: Message[], explored: Destination[] = []): { trip: Trip; dropped: string[] } {
  const had = new Set(before.days.flatMap((d) => d.placeIds));
  const said = lastText(messages);
  const dropped: string[] = [];
  const days = after.days.map((day, i) => {
    const dest = cityIn(explored)(day.citySlug);
    const shut = day.placeIds.flatMap((id) => {
      const p = had.has(id) ? undefined : dest?.places.find((x) => x.id === id);
      return p && !said.includes(p.name) && closedOnDay(after, i, p, dest) ? [p] : [];
    });
    if (shut.length === 0 || shut.length === day.placeIds.length) return day;
    dropped.push(...shut.map((p) => p.name));
    return { ...day, placeIds: day.placeIds.filter((id) => !shut.some((p) => p.id === id)) };
  });
  return dropped.length > 0 ? { trip: { ...after, days }, dropped } : { trip: after, dropped };
}

/**
 * What the visitor reads after an answer in free words. The model says "I extended it to
 * two weeks" also when it did not, so whatever is said about the trip comes from the two
 * trips. Of its own words only a question, a "cannot", and the answer to something they
 * asked are kept.
 */
export function freeAnswerReply(before: Trip, after: Trip, said: string, messages: Message[], explored: Destination[], actions: string[]): string {
  const asked = asksForMore(lastText(messages));
  const kept = said
    .split(/(?<=[.!?:\n])\s+/)
    .map((s) => s.trim())
    .filter((s) => s && !CLAIMS_CHANGE.test(s) && (s.endsWith('?') || CANNOT.test(s) || asked));
  const strip = (t: Trip) => JSON.stringify({ ...t, preferences: undefined, updatedAt: undefined });
  const changed = strip(before) !== strip(after);
  const real = answerSummary(before, after, messages, explored, true);
  // A pin or a note is not in the summary; the action line was written by the edit itself
  const facts = changed && /נשאר/.test(real) ? (actions.length > 0 ? `${actions.join('. ')}.` : 'עדכנתי את פרטי הטיול.') : real;
  if (!changed && kept.some((s) => s.endsWith('?'))) return kept.join(' ');
  return [facts, ...kept].join(' ');
}
/** First person past, or a statement about how the trip is now */
const CLAIMS_CHANGE =
  /(?<![א-ת])ו?(?:הארכתי|האריך|הוארך|הוספתי|הורדתי|הסרתי|החלפתי|שיניתי|עדכנתי|קיצרתי|סידרתי|התאמתי|בניתי|יצרתי|הזזתי|העברתי|שיבצתי|הכנסתי|הוצאתי|הפכתי|פרסתי|פיזרתי|הגדלתי|ביטלתי|עשיתי|תיקנתי|שמרתי|רשמתי|הרחבתי|מחקתי|עודכן|עודכנו|נוסף|נוספו|מעכשיו|עכשיו)(?![א-ת])|(?:הטיול|המסלול)[^.!?]{0,20}(?:ימים|שבוע|ארוך|קצר|יומיים)/;
const CANNOT = /לא (?:הצלחתי|מצאתי|אוכל|יכול|יכולה)|אי אפשר|אין (?:לי|לנו|במאגר)/;

/** What changed, from the two trips. When nothing did, it says that. */
export function answerSummary(before: Trip, after: Trip, messages: Message[], explored: Destination[] = [], byModel = false): string {
  const all = [...before.citySlugs, ...after.citySlugs, ...before.days.map((d) => d.citySlug)].flatMap(
    (s) => (destinations.find((d) => d.slug === s) ?? explored.find((d) => d.slug === s))?.places ?? [],
  );
  const names = (ids: string[]) => ids.flatMap((id) => all.find((p) => p.id === id)?.name ?? []);
  const had = before.days.flatMap((d) => d.placeIds);
  const has = after.days.flatMap((d) => d.placeIds);
  const added = names(has.filter((id) => !had.includes(id)));
  const removed = names(had.filter((id) => !has.includes(id)));
  const some = (list: string[]) =>
    list.length > 4 ? `${list.slice(0, 3).join(', ')} ועוד ${list.length - 3}` : listHe(list);
  const asked = requestedDays(lastText(messages), before.days.length);
  const chosen = after.days.length === asked ? rangeNote(lastText(messages), after.days.length) : '';
  const lines = [
    chosen,
    !chosen.includes('עכשיו') && after.days.length !== before.days.length ? `עכשיו הטיול הוא ${daysText(after.days.length)}.` : '',
    asked !== null && asked > after.days.length
      ? after.days.length >= MAX_TRIP_DAYS
        ? `ביקשתם ${daysText(asked)}, וטיול אחד אצלי הוא עד ${MAX_TRIP_DAYS} ימים.`
        : byModel
          ? // The model did not do it, and why is not known here
            `${after.days.length === before.days.length ? `הטיול הוא עדיין ${daysText(after.days.length)}. ` : ''}אם תרצו ${daysText(asked)}, כתבו לי.`
          : `ביקשתם ${daysText(asked)}, אבל אין לי במאגר מספיק מקומות ליותר מזה.`
      : '',
    added.length > 0 ? `הוספתי את ${some(added)}.` : '',
    removed.length > 0
      ? `הורדתי את ${some(removed)}${added.length === 0 && /משפח|ילד|תינוק/.test(lastText(messages)) ? ', כדי שהימים יהיו קלים יותר עם ילדים' : ''}.`
      : '',
  ].filter(Boolean);
  if (added.length === 0 && removed.length === 0 && !sameStops(before, after) && lines.length === 0) {
    lines.push('סידרתי מחדש את העצירות בין הימים. המקומות עצמם נשארו.');
  }
  // The same line the first draft carries when a kosher restaurant is in it
  const meal = all.some((p) => isKosher(p.category) && has.includes(p.id) && !had.includes(p.id));
  if (meal) lines.push('לפני שהולכים למסעדה כשרה, ודאו מולה שהתעודה בתוקף.');
  if (after.startDate && (after.startDate !== before.startDate || (after.endDate !== before.endDate && after.days.length === before.days.length))) {
    lines.push(`תאריכי הטיול: ${formatHebrewRange(after.startDate, after.endDate)}.`);
  }
  if (after.name !== before.name) lines.push(`שם הטיול עכשיו: ${after.name}.`);
  if (lines.length > 0) return lines.join(' ');
  return JSON.stringify(before.preferences ?? {}) !== JSON.stringify(after.preferences ?? {})
    ? 'רשמתי את זה, והמסלול נשאר כמו שהיה. אם יש יום שתרצו לשנות, כתבו לי איזה.'
    : 'המסלול נשאר כמו שהיה. אם יש יום שתרצו לשנות, כתבו לי איזה.';
}

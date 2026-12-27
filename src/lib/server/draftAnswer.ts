import { destinations } from '@/data/destinations';
import { isEating, isKosher, kosherStatusOf } from '@/lib/categories';
import { daysText, listHe, refusedKinds, isRefused, tidyDraft, wantsRelaxed } from '@/lib/server/firstDraft';
import { statedPace } from '@/lib/server/tripBrief';
import { targetTagsFromPreferences } from '@/lib/trip/generate';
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

/** The number of days a short answer asks for; null when it is not about length */
export function requestedDays(text: string): number | null {
  const t = (text ?? '').trim();
  if (/עוד|פחות|להוסיף|להוריד/.test(t)) return null;
  const n = /^(\d{1,2})$/.exec(t) ?? /(\d{1,2})\s*(?:ימים|יום|לילות)/.exec(t);
  const weeks = /(\d)\s*שבועות/.exec(t);
  const days = weeks
    ? Number(weeks[1]) * 7
    : n
      ? Number(n[1])
      : /שבועיים/.test(t)
        ? 14
        : /יומיים/.test(t)
          ? 2
          : /יום אחד/.test(t)
            ? 1
            : /(?<![א-ת])שבוע(?![א-ת])/.test(t)
              ? 7
              : 0;
  return days >= 1 && days <= 21 ? days : null;
}

function preferencesFrom(text: string, had: TripPreferences | undefined): TripPreferences {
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

export function settleAnswer(before: Trip, got: Trip | null, messages: Message[], explored: Destination[] = []): Trip {
  const text = lastText(messages);
  const cityOf = (slug: string) => destinations.find((d) => d.slug === slug) ?? explored.find((d) => d.slug === slug);
  const kinds = refusedKinds(messages);
  const start = got && got.days.length > 0 ? got : before;
  const preferences = preferencesFrom(text, start.preferences);
  const kosher = preferences.kosher === true;
  const perDay = wantsRelaxed(messages, start) ? 3 : 4;

  let days: TripDay[] = start.days;
  const placesOf = (d: { citySlug: string }) => cityOf(d.citySlug)?.places ?? [];
  const stopsOf = (d: TripDay) => d.placeIds.flatMap((id) => placesOf(d).find((p) => p.id === id) ?? []);
  const spare = (slug: string): Place[] => {
    const used = new Set(days.flatMap((d) => d.placeIds));
    return placesOf({ citySlug: slug })
      .filter(
        (p) =>
          !used.has(p.id) &&
          !isKosher(p.category) &&
          !isRefused(p, kinds) &&
          !(kosher && isEating(p.category) && kosherStatusOf(p) !== 'kosher'),
      )
      .sort((a, b) => Number(Boolean(b.mustSee)) - Number(Boolean(a.mustSee)));
  };
  /** A day around the best unused place of the city and what is near it; empty when too little is left */
  const freshStops = (slug: string): string[] => {
    const [seed, ...rest] = spare(slug);
    if (!seed || rest.length === 0) return [];
    const near = rest.sort((a, b) => km(seed, a) - km(seed, b)).slice(0, Math.min(perDay, 3) - 1);
    const meal = kosher
      ? placesOf({ citySlug: slug })
          .filter((p) => p.category === 'kosher-food' && !days.some((d) => d.placeIds.includes(p.id)))
          .sort((a, b) => km(seed, a) - km(seed, b))[0]
      : undefined;
    return [seed, ...near, ...(meal ? [meal] : [])].map((p) => p.id);
  };

  /* ---------- The length: the one asked for, or the one there was ---------- */
  const target = requestedDays(text) ?? before.days.length;
  const count = (slug: string) => days.filter((d) => d.citySlug === slug).length;
  days = days.map((d) => (d.placeIds.length > 0 ? d : { ...d, placeIds: freshStops(d.citySlug) }));
  days = days.filter((d) => d.placeIds.length > 0);
  while (days.length > target) {
    // From the end, and from the city with the most days, so a city is dropped only when it must be
    const most = Math.max(...days.map((d) => count(d.citySlug)));
    const at = days.findLastIndex((d) => count(d.citySlug) === most);
    days = days.filter((_, i) => i !== at);
  }
  while (days.length < target) {
    const slug = [...new Set(days.map((d) => d.citySlug))].sort((a, b) => spare(b).length - spare(a).length)[0];
    const placeIds = slug ? freshStops(slug) : [];
    if (placeIds.length === 0) break;
    const at = days.findLastIndex((d) => d.citySlug === slug);
    days = [...days.slice(0, at + 1), { id: newId(), citySlug: slug, placeIds }, ...days.slice(at + 1)];
  }
  if (days.length === 0) return { ...before, preferences };

  const finish = (): Trip => {
    const same = days === start.days;
    const next = { ...start, id: before.id, createdAt: before.createdAt, days, preferences };
    return tidyDraft(same ? next : { ...next, citySlugs: [...new Set(days.map((d) => d.citySlug))] }, messages, explored);
  };
  let after = finish();
  if (requestedDays(text) !== null || !sameStops(before, after)) return after;

  /* ---------- The model changed nothing: a small change of our own ---------- */
  days = after.days;
  const pace = statedPace(text);
  const wanted = targetTagsFromPreferences({ party: preferences.party, interests: [text] });
  const fits = (p: Place) => (p.tags ?? []).some((t) => wanted.has(t));
  for (let i = 0; i < days.length; i++) {
    const day = days[i];
    const stops = stopsOf(day);
    const near = (list: Place[]) =>
      list
        .map((p) => ({ p, far: Math.min(...stops.map((s) => km(s, p))) }))
        .filter((x) => x.far <= 8)
        .sort((a, b) => a.far - b.far)[0]?.p;
    let ids = day.placeIds;
    if (pace === 'relaxed' && stops.length > 2) {
      const out = [...stops].reverse().find((p) => !p.mustSee && !isKosher(p.category));
      if (out) ids = ids.filter((id) => id !== out.id);
    } else if (pace === 'packed' && stops.length < 6) {
      const add = near(spare(day.citySlug));
      if (add) ids = [...ids, add.id];
    } else if (!pace && wanted.size > 0) {
      const add = near(spare(day.citySlug).filter(fits));
      const out = [...stops].reverse().find((p) => !p.mustSee && !fits(p) && !isKosher(p.category));
      if (add && out) ids = ids.map((id) => (id === out.id ? add.id : id));
      else if (add && stops.length < perDay) ids = [...ids, add.id];
    }
    if (ids !== day.placeIds) days = days.map((d, k) => (k === i ? { ...d, placeIds: ids } : d));
  }
  after = finish();
  return after;
}

/** What changed, from the two trips. When nothing did, it says that. */
export function answerSummary(before: Trip, after: Trip, messages: Message[], explored: Destination[] = []): string {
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
  const asked = requestedDays(lastText(messages));
  const lines = [
    after.days.length !== before.days.length ? `עכשיו הטיול הוא ${daysText(after.days.length)}.` : '',
    asked !== null && asked > after.days.length
      ? `ביקשתם ${daysText(asked)}, אבל אין לי במאגר מספיק מקומות ליותר מזה.`
      : '',
    added.length > 0 ? `הוספתי את ${some(added)}.` : '',
    removed.length > 0 ? `הורדתי את ${some(removed)}.` : '',
  ].filter(Boolean);
  if (added.length === 0 && removed.length === 0 && !sameStops(before, after) && lines.length === 0) {
    lines.push('סידרתי מחדש את העצירות בין הימים. המקומות עצמם נשארו.');
  }
  if (lines.length > 0) return lines.join(' ');
  return JSON.stringify(before.preferences ?? {}) !== JSON.stringify(after.preferences ?? {})
    ? 'רשמתי את זה, והמסלול נשאר כמו שהיה. אם יש יום שתרצו לשנות, כתבו לי איזה.'
    : 'המסלול נשאר כמו שהיה. אם יש יום שתרצו לשנות, כתבו לי איזה.';
}

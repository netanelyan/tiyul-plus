import { countries } from '@/data/countries';
import { destinations } from '@/data/destinations';
import type { NamedPlaces } from '@/lib/server/firstDraft';
import { tripNotices, travelNotice } from '@/lib/server/travelNotice';
import { BUILD_ANYWAY, OTHER_PLACE, SEVERE_SLUGS, confirmLevel4On, severeAmong } from '@/lib/severeWarnings';

/**
 * The chat's side of the level 4 question (see `lib/severeWarnings.ts`): the warning, two
 * buttons, and a trip only after the tap. Everything here is a no-op while the switch is off.
 */

type Message = { role: string; content: string };

/** The next turn recognises a tap by this exact sentence before it */
const QUESTION = 'לבנות לשם מסלול בכל זאת?';

/** Well known, covered, and offered only while they carry no warning of their own */
const POPULAR = [
  'prague', 'vienna', 'budapest', 'rome', 'athens', 'barcelona', 'lisbon', 'larnaca', 'crete', 'sofia', 'tbilisi',
  'bangkok', 'tokyo', 'singapore', 'new-york', 'buenos-aires',
];

/** Four covered places without a warning, the nearest to the one that was refused */
export function safeAlternatives(near?: { lat: number; lng: number }): string[] {
  const from = near ?? { lat: 41.9, lng: 12.5 };
  return POPULAR.flatMap((s) => destinations.find((d) => d.slug === s) ?? [])
    .filter((d) => travelNotice(d.slug) === null)
    .map((d) => ({
      name: d.name,
      far: Math.hypot((d.center.lng - from.lng) * Math.cos((from.lat * Math.PI) / 180), d.center.lat - from.lat),
    }))
    .sort((a, b) => a.far - b.far)
    .slice(0, 4)
    .map((d) => d.name);
}

export const severeQuestion = (slugs: string[]): { text: string; replies: string[] } => ({
  text: `חשוב לפני הכול. ${tripNotices(slugs).join('\n\n')}\n\n${QUESTION}`,
  replies: [BUILD_ANYWAY, OTHER_PLACE],
});

/** The places whose warning was shown and then answered with the button */
export function confirmedSevere(messages: Message[]): string[] {
  if (!confirmLevel4On()) return [];
  return messages.flatMap((m, i) => {
    const reply = messages[i + 1];
    if (m.role !== 'assistant' || !m.content.includes(QUESTION)) return [];
    if (reply?.role !== 'user' || reply.content.trim() !== BUILD_ANYWAY) return [];
    return SEVERE_SLUGS.filter((s) => m.content.includes(travelNotice(s) ?? '\0'));
  });
}

/** Named by the visitor and still needing a yes. A country counts when all we cover in it does. */
export function severeNamed(named: NamedPlaces, confirmed: string[]): string[] {
  if (!confirmLevel4On()) return [];
  const slugs = named.cities.concat(
    named.region
      ? []
      : countries
          .filter((c) => named.countries.includes(c.slug))
          .flatMap((c) => {
            const own = destinations.filter((d) => d.countrySlug === c.slug).map((d) => d.slug);
            return own.length > 0 && own.every((s) => SEVERE_SLUGS.includes(s)) ? own : [];
          }),
  );
  return severeAmong(slugs, confirmed);
}

/** They tapped "another place" under the question */
export const wantsOtherPlace = (messages: Message[]): boolean =>
  confirmLevel4On() &&
  messages[messages.length - 1]?.content.trim() === OTHER_PLACE &&
  Boolean(messages[messages.length - 2]?.content.includes(QUESTION));

export const confirmedInstruction = (slugs: string[]): string =>
  `WARNING CONFIRMED - the traveller read the official travel warning and tapped "build anyway" for: ${slugs.join(', ')}. ` +
  'Carry out the request they made before that question, now, with the tools. Do not repeat the warning and do not ask again.';

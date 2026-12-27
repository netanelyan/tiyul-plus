import { countries } from '@/data/countries';
import { destinations } from '@/data/destinations';
import type { NamedPlaces } from '@/lib/server/firstDraft';
import { tokensOf } from '@/lib/server/plainText';
import { normalizeName } from '@/lib/server/placeResolve';
import { noticeWithoutAge, tripNotices, travelNotice } from '@/lib/server/travelNotice';
import { BUILD_ANYWAY, OTHER_PLACE, SEVERE_SLUGS, confirmLevel4On, severeAmong } from '@/lib/severeWarnings';

/**
 * The chat's side of the level 4 question (see `lib/severeWarnings.ts`): the warning, two
 * buttons, and a trip only after the tap. Everything here is a no-op while the switch is off.
 */

type Message = { role: string; content: string };

/** The next turn recognises a tap by this exact sentence before it */
const QUESTION = 'לבנות לשם מסלול בכל זאת?';

/*
  The answer may be typed. Every word has to be one of these, so "yes, but Paris instead" is
  read by the model and never taken as a yes to the warning.
*/
const words = (list: string) => new Set(list.split(' ').map(normalizeName));
const YES = words('כן בטח סבבה יאללה קדימה מאשר מאשרת מאשרים אישור לבנות תבנה תבני תבנו בנה בנו בכל זאת אוקיי בסדר לי לנו את זה המסלול הטיול בבקשה אני אנחנו רוצה רוצים');
const YES_CORE = words('כן בטח סבבה יאללה קדימה מאשר מאשרת מאשרים אישור לבנות תבנה תבני תבנו בנה בנו');
const NO = words('לא תודה אז יעד אחר מקום משהו עזוב עזבי עזבו נוותר מוותר מוותרת מוותרים תציע תציעו לי לנו בעצם רוצה רוצים');
const NO_CORE = words('לא אחר עזוב עזבי עזבו נוותר מוותר מוותרת מוותרים');
const only = (text: string, all: Set<string>, core: Set<string>): boolean => {
  const said = tokensOf(text);
  return said.length > 0 && said.every((w) => all.has(w)) && said.some((w) => core.has(w));
};
const saysYes = (text: string) => only(text, YES, YES_CORE);
const saysNo = (text: string) => only(text, NO, NO_CORE);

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
    if (reply?.role !== 'user' || !saysYes(reply.content)) return [];
    return SEVERE_SLUGS.filter((s) => m.content.includes(noticeWithoutAge(s) ?? '\0'));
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
  saysNo(messages[messages.length - 1]?.content ?? '') &&
  Boolean(messages[messages.length - 2]?.content.includes(QUESTION));

/** This very message is the yes */
export const justConfirmed = (messages: Message[]): boolean =>
  confirmedSevere(messages.slice(-2)).length > 0;

export const confirmedInstruction = (slugs: string[]): string =>
  `WARNING CONFIRMED - the traveller read the official travel warning and tapped "build anyway" for: ${slugs.join(', ')}. ` +
  'Carry out the request they made before that question, now, with the tools. Do not repeat the warning and do not ask again.';

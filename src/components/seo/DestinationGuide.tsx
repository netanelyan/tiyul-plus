import Link from 'next/link';
import type { ReactNode } from 'react';
import type { Country, Destination } from '@/lib/types';
import { adapterLink, powerSentence } from '@/data/gear';
import { categoryMeta } from '@/lib/categories';
import { daysHe } from '@/lib/duration';
import { hePrefix } from '@/lib/hebrew';
import { formatAmount } from '@/lib/trip/cost';
import {
  MIN_FAMILY_PLACES,
  calendarForDestination,
  familyPlaces,
  guideGroups,
  itineraryDays,
  plannerHref,
} from '@/lib/seo/guide';
import { faqPairs } from '@/lib/seo/jsonLd';
import { hubsForDestination } from '@/lib/seo/hubs';
import { promotedMembers } from '@/lib/seo/hubData';
import { travelFactTitle } from '@/lib/domestic';

/**
 * The long-form, statically rendered guide under a destination's catalog page.
 *
 * ## Why it lives on the existing route rather than a new one
 *
 * The obvious alternative was a separate `/guides/<slug>` route. It was
 * rejected: a second page per city puts two URLs in competition for the same
 * Hebrew query on a domain with no authority yet, and duplicates content that
 * already exists. This is a **server component appended below** the existing
 * interactive catalog UI, so `DestinationClient` is untouched and the app
 * experience above it is exactly as it was.
 *
 * ## Everything here is catalog prose
 *
 * No copy is written in this file and nothing calls a model - not at build time
 * and not at request time. Every sentence a reader sees is a `description`,
 * `summary`, `bestSeason`, `verdict`, `kosherOverview` or calendar `note` that a
 * data session sourced. Where the catalog has nothing, **the section is
 * omitted** rather than filled: that is why almost every block below is behind a
 * length check.
 *
 * ## What it leaves out
 *
 * The place cards, the kosher places and the summary are above it, in
 * `DestinationClient`, whose served HTML holds every place with its description. Until
 * 2026-12-30 they were printed here a second time, which made up most of a 28,000px
 * phone page. The lists here name the places and stop there.
 *
 * ## Headings
 *
 * Phrased the way Hebrew speakers actually type a travel query - "what to do
 * in", "how many days in", "family trip to", "route for" - and every one of them
 * runs the city name through `hePrefix`, because a one-letter Hebrew prefix
 * doubles a word-initial vav and three of the promoted thirty (Vienna, Venice,
 * Warsaw) begin with one.
 */
export default function DestinationGuide({
  dest,
  country,
}: {
  dest: Destination;
  country: Country;
}) {
  const inCity = hePrefix('ב', dest.name);
  const toCity = hePrefix('ל', dest.name);
  const groups = guideGroups(dest);
  const family = familyPlaces(dest);
  const days = itineraryDays(dest);
  const events = calendarForDestination(dest);
  const cost = dest.dailyCost;
  // The card carries the derived attributes (continent, vibes) the hub
  // predicates read; `promotedMembers` is the same source the hub pages use.
  const card = promotedMembers().find((m) => m.card.slug === dest.slug)?.card;
  const hubs = card ? hubsForDestination(card, dest) : [];
  const faq = faqPairs(dest, country);
  const power = powerSentence(country.slug);

  return (
    <section
      id="guide"
      aria-label={`מדריך ${dest.name}`}
      className="mt-10 border-t border-night/10 pt-10"
    >
      <h2 className="display text-2xl text-night sm:text-3xl">
        המדריך של טיול+ {toCity}
      </h2>
      {/* ---- What to do: the catalog's real places, grouped ---- */}
      {groups.length > 0 && (
        <div className="mt-10">
          <SectionHeading>מה לעשות {inCity}</SectionHeading>
          <p className="mt-2 text-sm text-night/70">
            {dest.places.length} מקומות שנאספו ונבדקו על ידי הצוות.
          </p>
          <dl className="mt-4 grid gap-x-10 sm:grid-cols-2">
            {groups.map((g) => (
              <div key={g.category} className="border-t border-night/10 py-3">
                <dt className="flex items-center gap-2 font-bold text-night">
                  <span
                    aria-hidden
                    className="h-2 w-2 rounded-full"
                    style={{ backgroundColor: categoryMeta[g.category].color }}
                  />
                  {categoryMeta[g.category].label}
                </dt>
                <dd className="mt-1 text-sm leading-relaxed text-night/75">
                  {g.places.map((p) => p.name).join(' · ')}
                </dd>
              </div>
            ))}
          </dl>
        </div>
      )}

      {/* ---- How many days: answered from the curated itinerary, not a guess ---- */}
      {days.length > 0 && (
        <div className="mt-10">
          <SectionHeading>כמה ימים {inCity}</SectionHeading>
          <p className="mt-2 max-w-3xl leading-relaxed text-night/75">
            המסלול המוכן שלנו {toCity} הוא{' '}
            <strong className="text-night">{daysHe(days.length)}</strong>, והוא מכסה{' '}
            {days.reduce((n, d) => n + d.places.length, 0)} עצירות. אפשר לקצר או להאריך
            אותו - הסוכן יבנה מחדש לפי מספר הימים שיש לכם.
          </p>
        </div>
      )}

      {/* ---- The route itself, day by day ---- */}
      {days.length > 0 && (
        <div className="mt-8">
          <SectionHeading>מסלול {toCity} - יום אחרי יום</SectionHeading>
          <ol className="mt-4 space-y-4">
            {days.map((d) => (
              <li key={d.day} className="rounded-2xl bg-shell p-4 ring-1 ring-night/10">
                <h4 className="font-bold text-night">
                  יום {d.day} · {d.title}
                </h4>
                {d.options ? (
                  <ul className="mt-2 space-y-3 text-sm leading-relaxed text-night/75">
                    {d.options.map((o, i) => (
                      <li key={o.label}>
                        <strong className="text-night">אפשרות {i + 1}:</strong>{' '}
                        {o.places.map((p) => p.name).join(' · ')}
                        <span className="block text-night/70">{o.notes}</span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  d.places.length > 0 && (
                    <p className="mt-2 text-sm leading-relaxed text-night/75">
                      {d.places.map((p) => p.name).join(' · ')}
                    </p>
                  )
                )}
                {d.notes && <p className="mt-2 text-sm text-night/70">{d.notes}</p>}
              </li>
            ))}
          </ol>
        </div>
      )}

      {/* ---- Family: only when there is enough tagged to be worth a heading ---- */}
      {family.length >= MIN_FAMILY_PLACES && (
        <div className="mt-10">
          <SectionHeading>טיול משפחתי {toCity}</SectionHeading>
          <p className="mt-2 text-sm text-night/70">
            {family.length} מקומות בקטלוג מסומנים כמתאימים למשפחות עם ילדים.
          </p>
          <p className="mt-2 max-w-3xl leading-relaxed text-night/75">
            {family.map((p) => p.name).join(' · ')}
          </p>
        </div>
      )}

      {/* ---- When to go: bestSeason (166/166) + sourced calendar entries ---- */}
      <div className="mt-10">
        <SectionHeading>מתי כדאי לנסוע {toCity}</SectionHeading>
        <p className="mt-2 max-w-3xl leading-relaxed text-night/75">{dest.bestSeason}</p>
        {events.length > 0 && (
          <>
            <h4 className="mt-5 text-sm font-bold text-night/70">
              מה עוד קורה שם: אירועים וסגירות ששווה להכיר
            </h4>
            <ul className="mt-3 space-y-3">
              {events.map((e) => (
                <li key={e.id} className="rounded-2xl bg-shell p-4 ring-1 ring-night/10">
                  <h5 className="font-bold text-night">{e.name}</h5>
                  <p className="mt-1 text-sm leading-relaxed text-night/75">{e.note}</p>
                  {/*
                    An entry whose dates were never officially published carries
                    only a window in words, and it is printed verbatim. We never
                    turn a window into a date.
                  */}
                  {!e.datesConfirmed && e.window && (
                    <p className="mt-1 text-xs text-night/70">
                      {e.window} · התאריכים לשנה הזו עדיין לא פורסמו רשמית.
                    </p>
                  )}
                </li>
              ))}
            </ul>
          </>
        )}
      </div>

      {/* ---- Costs: only the 19 cities that have a sourced figure ---- */}
      {cost && (
        <div className="mt-10">
          <SectionHeading>כמה זה עולה {inCity}</SectionHeading>
          <p className="mt-2 max-w-3xl text-sm leading-relaxed text-night/70">
            הוצאה יומית טיפוסית לאדם על תחבורה מקומית, אוכל וכניסות -{' '}
            <strong className="text-night">בלי טיסות ובלי לינה</strong>.
          </p>
          <ul className="mt-4 grid gap-3 sm:grid-cols-3">
            {(
              [
                ['חסכוני', cost.budget],
                ['ממוצע', cost.mid],
                ['בנוח', cost.comfort],
              ] as const
            ).map(([label, tier]) => (
              <li
                key={label}
                className="rounded-2xl bg-shell p-4 text-center ring-1 ring-night/10"
              >
                <div className="text-xs font-bold text-night/70">{label}</div>
                <div className="mt-1 text-lg font-bold text-night">
                  {formatAmount(tier.transport + tier.food + tier.activities, cost.currency)}
                </div>
                <div className="text-xs text-night/65">ליום, לאדם</div>
              </li>
            ))}
          </ul>
          <p className="mt-2 text-xs text-night/65">
            מקור: {cost.source.title} · נבדק ב-{cost.source.checked}
          </p>
        </div>
      )}

      {/* ---- Getting there: city facts plus the country's own practical block ---- */}
      <div className="mt-10">
        <SectionHeading>איך מגיעים {toCity} ואיך מסתובבים</SectionHeading>
        <dl className="mt-4 grid gap-3 sm:grid-cols-2">
          <Fact title={travelFactTitle(dest, 'טיסות מתל אביב')} text={dest.practical.flights} />
          <Fact title="תחבורה בעיר" text={dest.practical.gettingAround} />
          <Fact title={`ויזה ${hePrefix('ל', country.name)}`} text={country.practical.visa} />
          <Fact title="מטבע" text={country.practical.currency} />
          <Fact title="סים וגלישה" text={country.practical.sim} />
          <Fact title="תשלומים" text={country.practical.payments} />
          {power && <Fact title="חשמל ושקעים" text={power} link={adapterLink(country.slug)} />}
        </dl>
      </div>

      {/* ---- FAQ ----
          Rendered from `faqPairs`, which is the SAME function that builds the
          FAQPage JSON-LD on this route. That is not a tidiness preference:
          structured data must describe content the page actually shows, and two
          separate sources would drift into markup describing answers no reader
          can see. One function, so they cannot. */}
      {faq.length >= 2 && (
        <div className="mt-10">
          <SectionHeading>שאלות נפוצות על {dest.name}</SectionHeading>
          <dl className="mt-4 space-y-4">
            {faq.map((qa) => (
              <div key={qa.question} className="rounded-2xl bg-shell p-4 ring-1 ring-night/10">
                <dt className="font-bold text-night">{qa.question}</dt>
                <dd className="mt-2 text-sm leading-relaxed text-night/75">{qa.answer}</dd>
              </div>
            ))}
          </dl>
        </div>
      )}

      {/* ---- Into the planner ----
          rel="nofollow" is not decoration. AgentWorkspace auto-sends a ?q= on
          mount and Googlebot executes JavaScript, so a followed link here is a
          paid Anthropic call once per crawl. robots.txt disallows /chat as the
          backstop; this is the first line. */}
      <div className="mt-10 rounded-2xl bg-night p-6 text-center sm:p-8">
        <h3 className="display text-xl text-cream">
          רוצים את זה כמסלול אמיתי, מותאם לכם?
        </h3>
        <p className="mx-auto mt-2 max-w-xl text-sm leading-relaxed text-cream/75">
          ספרו לסוכן מתי אתם נוסעים, עם מי ומה חשוב לכם, והוא יבנה מסלול יום-אחרי-יום
          על מפה, מתוך אותם מקומות שבעמוד הזה.
        </p>
        <Link
          href={plannerHref(dest)}
          rel="nofollow"
          className="mt-5 inline-block rounded-full bg-sunset px-6 py-3 font-bold text-cream transition hover:bg-sunset-deep"
        >
          לתכנון טיול {toCity} עם הסוכן
        </Link>
      </div>

      {/*
        Back-links to the hubs this destination belongs to. This is the half of
        the internal linking that is easy to skip: hubs link down to
        destinations naturally, and without this the graph is a one-way fan-out.
        Membership is computed from the same predicates the hub pages use, so a
        destination can never appear on a hub that does not link back to it.
      */}
      {hubs.length > 0 && (
        <div className="mt-10 border-t border-night/10 pt-6">
          <h3 className="text-sm font-bold text-night/70">
            {dest.name} נמצאת גם באוספים האלה
          </h3>
          <ul className="mt-3 flex flex-wrap gap-2">
            {hubs.map((h) => (
              <li key={h.slug}>
                <Link
                  href={`/collections/${h.slug}`}
                  className="inline-block rounded-full bg-shell px-4 py-2 text-sm text-night/80 ring-1 ring-night/10 transition hover:ring-night/30"
                >
                  <span aria-hidden="true">{h.emoji}</span> {h.title}
                </Link>
              </li>
            ))}
          </ul>
        </div>
      )}

      <p className="mt-6 text-xs leading-relaxed text-night/65">
        המידע בעמוד נאסף ונערך על ידי צוות טיול+. שעות פתיחה, מחירים וכשרות משתנים -
        כדאי לוודא מול המקום עצמו לפני שיוצאים.
      </p>
    </section>
  );
}

/** A section heading. The rule under it is what makes nine sections easy to scan. */
function SectionHeading({ children }: { children: ReactNode }) {
  return <h3 className="display border-b border-night/10 pb-2 text-2xl text-night">{children}</h3>;
}

function Fact({ title, text, link }: { title: string; text: string; link?: { href: string; label: string } | null }) {
  return (
    <div className="rounded-2xl bg-shell p-4 ring-1 ring-night/10">
      <dt className="text-sm font-bold text-night">{title}</dt>
      <dd className="mt-1 text-sm leading-relaxed text-night/75">
        {text}
        {link && (
          <Link href={link.href} prefetch={false} className="ms-1 font-bold text-sunset-deep hover:underline">
            {link.label} ←
          </Link>
        )}
      </dd>
    </div>
  );
}

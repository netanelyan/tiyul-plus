import { quickServices } from "@/lib/services";
import Link from "next/link";
import { outboundAttrs } from "@/lib/outbound";
import { bundledGear, GEAR_COPY, HOME_KINDS } from "@/data/gear";

/**
 * Quick access to travel services - 4 cards (a row on desktop, a column on mobile) in the site's
 * card-pop/sticker language. Each card: an icon, a title, a short sentence and a button. The link
 * source comes from `src/lib/services.ts` (config), so a real affiliate link can be pasted in
 * later without touching this file.
 *
 * Honesty: there is no affiliate right now - the buttons point at the provider's public site (with
 * no tracking parameters), or show "coming soon" when no provider has been chosen yet.
 *
 * Which is also why `rel` comes from `outboundAttrs` and is not written by hand: the code here
 * marked all four links as `sponsored` while none of them was an affiliate link, and that is a
 * false declaration. Now the marking is derived from whether an `affiliateUrl` exists, i.e. it
 * will appear by itself the day there is an id - and not a moment before.
 */
export default function QuickServices() {
  return (
    <section className="py-10">
      <div className="mb-5 text-center">
        <h2 className="display text-2xl text-night sm:text-3xl">
          הכול לטיול, במקום אחד
        </h2>
        <p className="mt-1.5 text-sm text-night/70">
          נשארו הטיסות, הלינה, החוויות, הרכב והציוד. כאן משלימים אותם.
        </p>
      </div>

      {/* 2x2 on mobile, 4 across on desktop */}
      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        {quickServices.map((s) => {
          const href = s.affiliateUrl ?? s.publicUrl;
          const comingSoon = href === null;
          return (
            <div
              key={s.key}
              className="card-pop flex flex-col rounded-2xl bg-shell p-4 ring-1 ring-night/10 sm:p-5"
            >
              {/* No emoji tile since 2026-12-09 (the owner: classier, not a template). */}
              <h3 className="text-sm font-bold leading-snug text-night sm:text-base">
                {s.title}
              </h3>
              <p className="mt-1 flex-1 text-xs leading-relaxed text-night/70 sm:text-sm">
                {s.description}
              </p>

              {comingSoon ? (
                <span className="mt-3 inline-flex items-center justify-center rounded-xl bg-night/5 px-3 py-2.5 text-sm font-bold text-night/65 sm:mt-4 sm:px-4">
                  {s.cta}
                </span>
              ) : (
                <a
                  href={href}
                  {...outboundAttrs({ affiliate: s.affiliateUrl !== null })}
                  className="mt-3 inline-flex items-center justify-center rounded-xl px-3 py-2.5 text-sm font-bold text-night ring-1 ring-night/20 transition hover:bg-night hover:text-cream sm:mt-4 sm:px-4"
                >
                  {s.cta} ↗︎
                </a>
              )}

              {s.provider && !comingSoon && (
                <span className="mt-2 text-[11px] font-medium text-night/65">
                  דרך {s.provider}
                </span>
              )}
            </div>
          );
        })}
      </div>

      {/*
        The travel gear (2026-12-09), on the owner's request to put it in this
        section: one wide card under the four services, with the products'
        own photos. It opens /gear, where the affiliate links sit next to
        their disclosure, rather than linking out from the homepage. Six of the
        items and no prices: those are on /gear, with the day they were read.
      */}
      <Link
        href="/gear"
        prefetch={false}
        className="card-pop mt-3 flex flex-col gap-4 rounded-2xl bg-shell p-4 ring-1 ring-night/10 sm:mt-4 sm:p-5 lg:flex-row lg:items-center lg:gap-8"
      >
        <div className="lg:w-72 lg:shrink-0">
          <h3 className="text-sm font-bold text-night sm:text-base">
            ציוד לטיול מאליאקספרס
          </h3>
          <p className="mt-1 text-xs leading-relaxed text-night/70 sm:text-sm">
            מתאם לשקע של היעד, סוללה לתיק היד, משקל מזוודה ועוד כמה דברים שקל
            לשכוח עד שצריך אותם.
          </p>
          <span className="mt-3 inline-flex items-center justify-center rounded-xl px-4 py-2.5 text-sm font-bold text-night ring-1 ring-night/20 transition">
            לכל הציוד ←
          </span>
        </div>
        <ul className="grid flex-1 grid-cols-3 gap-2 sm:grid-cols-6 sm:gap-3">
          {bundledGear.items.filter((g) => HOME_KINDS.includes(g.kind)).map((g) => (
            <li key={g.kind} className="min-w-0">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={g.image}
                alt=""
                loading="lazy"
                width={120}
                height={120}
                className="aspect-square w-full rounded-lg bg-cream object-contain ring-1 ring-night/10"
              />
              <span className="mt-1.5 line-clamp-2 text-[11px] font-bold leading-snug text-night sm:text-xs">
                {GEAR_COPY[g.kind].title}
              </span>
            </li>
          ))}
        </ul>
      </Link>
    </section>
  );
}

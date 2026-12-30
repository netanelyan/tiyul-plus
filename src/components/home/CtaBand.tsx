import Link from 'next/link';

/**
 * Section 6 - a dark call-to-action band between the light sections.
 *
 * It exists for rhythm as much as for the click: after the flagship band the
 * page runs light for two sections, and a page that stays one value from top
 * to bottom is the thing that reads as thin. The copy is the product's own
 * sentence - tell the agent where, get a real trip - not a slogan.
 */
export default function CtaBand() {
  return (
    <section className="full-bleed bg-night">
      <div className="mx-auto flex max-w-6xl flex-col items-start gap-5 px-4 py-10 sm:flex-row sm:py-12 sm:items-center sm:justify-between">
        <div>
          <h2 className="display text-2xl text-cream sm:text-3xl">
            תגידו לי לאן, ואני אבנה לכם טיול אמיתי. חינם.
          </h2>
          <p className="mt-2 text-sm text-cream/70 sm:text-base">
            מסלול יום-אחרי-יום על מפה, מהמקומות שבדקנו. לא מצא חן בעיניכם? אומרים לי ואני משנה. גם בלי להירשם.
          </p>
        </div>
        <div className="flex shrink-0 flex-wrap gap-3">
          <Link
            href="/chat"
            className="inline-flex items-center justify-center rounded-xl bg-sunset px-5 py-3 text-sm font-extrabold text-cream transition hover:bg-sunset-deep"
          >
            לתכנן טיול עכשיו
          </Link>
          <Link
            href="/planner"
            className="inline-flex items-center justify-center rounded-xl bg-cream/10 px-5 py-3 text-sm font-bold text-cream ring-1 ring-cream/25 transition hover:bg-cream/20"
          >
            בלי צ׳אט, עם כפתורים
          </Link>
        </div>
      </div>
    </section>
  );
}

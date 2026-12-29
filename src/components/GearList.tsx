import Link from 'next/link';
import GearLink from '@/components/GearLink';
import { GEAR_COPY, gearCheckedLabel, gearPrice, type GearItem, type GearPlace } from '@/data/gear';

export interface GearSection {
  title?: string;
  rows: { item: GearItem; reason?: string | null }[];
}

/**
 * The recommended gear as a quiet list: a small photo, what it is for, the
 * price, and the link out. Used by the trip view's panel (one section, with a
 * reason per trip) and by /gear (a section per need).
 *
 * The disclosure is part of the component, not left to each caller, so the
 * affiliate links can never appear without it.
 */
export default function GearList({
  sections,
  checked,
  place,
}: {
  sections: GearSection[];
  /** The day the prices were read, YYYY-MM-DD */
  checked: string;
  place: GearPlace;
}) {
  const shown = sections.filter((s) => s.rows.length > 0);
  if (shown.length === 0) return null;
  return (
    <div>
      {shown.map((s, i) => (
        <section key={s.title ?? i} className={i > 0 ? 'mt-8' : ''}>
          {s.title && <h2 className="mb-3 text-lg font-bold text-night">{s.title}</h2>}
          <ul className="divide-y divide-night/10 border-y border-night/10">
            {s.rows.map(({ item: g, reason }) => {
              const copy = GEAR_COPY[g.kind];
              return (
                <li key={g.kind} id={g.kind} className="flex scroll-mt-24 items-start gap-4 py-4">
                  {/* A product photo from AliExpress's own CDN, on a neutral tile so
                      busy listing photos sit quietly. */}
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={g.image}
                    alt=""
                    loading="lazy"
                    width={72}
                    height={72}
                    className="h-[72px] w-[72px] shrink-0 rounded-lg bg-shell object-contain ring-1 ring-night/10"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-baseline justify-between gap-3">
                      <h3 className="text-sm font-bold text-night sm:text-base">{copy.title}</h3>
                      <span className="shrink-0 text-sm font-bold text-night">{gearPrice(g)}</span>
                    </div>
                    <p className="mt-1 text-sm leading-relaxed text-night/70">{reason ?? copy.why}</p>
                    <GearLink item={g} place={place} />
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
      <p className="mt-3 text-xs leading-relaxed text-night/70">
        הקישורים לאליאקספרס הם קישורי שותפים: אם קונים דרכם, טיול+ מקבל עמלה קטנה והמחיר בשבילכם לא
        משתנה. המחירים נבדקו ב-{gearCheckedLabel(checked)} ויכולים להשתנות, והמשלוח לישראל לוקח בדרך כלל כמה
        שבועות, אז כדאי להזמין מוקדם.{' '}
        <Link href="/affiliate-disclosure" className="underline underline-offset-2">
          על קישורי השותפים
        </Link>
      </p>
    </div>
  );
}

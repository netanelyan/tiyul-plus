import Link from 'next/link';
import { outboundAttrs } from '@/lib/outbound';
import { GEAR_COPY, gearCheckedLabel, gearPrice, type GearItem } from '@/data/gear';

/**
 * The recommended gear as a quiet list: a small photo, what it is for, the
 * price, and the link out. Used by the trip view's panel and by /gear.
 *
 * The disclosure is part of the component, not left to each caller, so the
 * affiliate links can never appear without it.
 */
export default function GearList({ items }: { items: GearItem[] }) {
  if (items.length === 0) return null;
  return (
    <div>
      <ul className="divide-y divide-night/10 border-y border-night/10">
        {items.map((g) => {
          const copy = GEAR_COPY[g.kind];
          return (
            <li key={g.kind} id={g.kind} className="flex items-start gap-4 py-4">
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
                <p className="mt-1 text-sm leading-relaxed text-night/70">{copy.why}</p>
                <a
                  href={g.url}
                  {...outboundAttrs({ affiliate: g.affiliate })}
                  className="mt-2 inline-block text-sm font-bold text-sunset-deep underline-offset-4 hover:underline"
                >
                  לצפייה באליאקספרס ↗︎
                </a>
              </div>
            </li>
          );
        })}
      </ul>
      <p className="mt-3 text-xs leading-relaxed text-night/70">
        הקישורים לאליאקספרס הם קישורי שותפים: אם קונים דרכם, טיול+ מקבל עמלה קטנה והמחיר בשבילכם לא
        משתנה. המחירים נבדקו ב-{gearCheckedLabel()} ויכולים להשתנות, והמשלוח לישראל לוקח בדרך כלל כמה
        שבועות, אז כדאי להזמין מוקדם.{' '}
        <Link href="/affiliate-disclosure" className="underline underline-offset-2">
          על קישורי השותפים
        </Link>
      </p>
    </div>
  );
}

'use client';

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { useAuth } from '@/lib/auth/AuthContext';
import { requestLogin } from '@/components/LoginGate';
import { useCheckout } from '@/lib/billing/useCheckout';
import {
  PLAN_FEATURE_ROWS,
  PREMIUM_PRICE_ILS,
  PRO_PRICE_ILS,
  PRO_TRIPS_PER_MONTH,
  ils,
  planAtLeast,
  type PaidPlan,
} from '@/lib/plans';
import { OFFER_WINDOW_DAYS, PRICE_ILS, priceLabel } from '@/lib/predeparture';
import { PASS_CHECK_REACH_DAYS, TRIP_PASS_DAYS, TRIP_PASS_PRICE_ILS, passRefund } from '@/lib/tripPass';
import InView from '@/components/InView';
import PassKept from '@/components/PassKept';
import AgentEnquiryForm from './AgentEnquiryForm';

/* `ils` moved to lib/plans.ts, next to the prices it formats: this page had it
   as a local helper while the trip screen's upsell printed the constant raw,
   so the same subscription read "19.90 ₪" here and "19.9 ₪" there. */

/** Thousands separator, with the agorot kept - a year of pro is 1,078.80 and not 1,078.8 */
const ilsBig = (n: number) =>
  n.toLocaleString('he-IL', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/**
 * The pricing page. **Four options**, and the layout is the argument.
 *
 * ## Why four is a layout problem before it is a copy problem
 *
 * Three consumer plans plus a business card plus a one-off product is five
 * things to buy, and at 390px five full-width slabs is a page nobody reaches
 * the bottom of. So:
 *
 * 1. **A "which one is you" strip, on the phone only** - four one-line rows,
 *    each an anchor into its own section, so somebody can skip the two plans
 *    they were never going to buy. **`sm:hidden` is the point**: at desktop
 *    width the three cards are already side by side, so the strip stopped being
 *    a shortcut and became the same four names and prices read twice before
 *    reaching a plan. That duplication was most of what made the page feel
 *    over-detailed.
 * 2. **The three consumer plans in one grid**, and on a phone the recommended
 *    one is ordered FIRST (`order-first sm:order-none`). On desktop the middle
 *    column is the privileged position; on a phone "middle" means nothing and
 *    first means everything. Nothing is hidden - free is immediately below.
 * 3. **The agent card is its own section below them**, because it is not a
 *    fourth column: it has no price, no button that charges anything, and it
 *    is aimed at a different reader entirely.
 * 4. **The full row-by-row comparison is a `<details>`.** Each plan card
 *    already carries what distinguishes it; ten rows times three columns is
 *    supplementary, and on a phone it is roughly a thousand pixels of it.
 *
 * ## The check is not buried, and that is a deliberate refusal
 *
 * Netanel: "for someone travelling once or twice a year it is genuinely the
 * best value, and the page should not bury it to push subscriptions." So it
 * keeps a full-width card of its own with the same visual weight as a plan,
 * and the open arithmetic below it states plainly which option wins at which
 * travel frequency - including the case where the answer costs us money (below
 * a couple of trips a month, buying passes per trip beats subscribing to pro,
 * and the page says so).
 *
 * ## The middle option is a trip PASS, not a monthly subscription
 *
 * It used to be premium at ₪19.90/month, and that was retired here because every
 * thing it gave was **per trip** - the check, the shared trip, the planning
 * capacity - while being billed **per month**, and ₪19.90 also sat BELOW the
 * ₪29.90 check it included without limit. The page therefore had to carry a
 * paragraph telling buyers to subscribe for a month and cancel, which was the
 * honest thing to do about an inverted ladder and is unnecessary now that the
 * ladder rises: check ₪29.90 -> pass ₪49 -> pro ₪89.90/month. See
 * `lib/tripPass.ts` for the full argument and the margin arithmetic.
 *
 * **The card links to a trip rather than to a checkout**, because a pass is bought
 * FOR a trip and this page has no trip in hand - the same shape the check card
 * already had.
 *
 * Every figure on this page is computed from `TRIP_PASS_PRICE_ILS`,
 * `PRO_PRICE_ILS` and `PRICE_ILS`. None is typed, so a price change cannot leave
 * a false sentence behind. `PREMIUM_PRICE_ILS` survives only inside the generic
 * `cta()` helper, which is still used for pro; nothing renders a monthly premium
 * price any more.
 *
 * That last claim used to rest on "a browser check asserts ₪19.90 appears
 * nowhere on the page", which was a one-off manual read and never a committed
 * test - and it was read against the rendered body, so it never covered the
 * `description` in `page.tsx`, which went on quoting ₪19.90/month to search
 * engines for days. `lib/retiredPrice.test.ts` is the real guard now: no typed
 * retired-price literal anywhere under app/ or components/, and no
 * `PREMIUM_PRICE_ILS` reference outside this file and `SubscribeButton`.
 *
 * ## What is deliberately NOT claimed for the agent card
 *
 * No white-label, no client billing, no CRM, no multi-seat accounts, no
 * branded export, no screenshots of an agent dashboard - none of those exist.
 * The card lists what the product does today and says plainly that the rest is
 * built to fit and priced per business.
 */
export default function PremiumClient() {
  const auth = useAuth();
  /*
    The checkout itself lives in `useCheckout`, because this page stopped being
    the only place that can take money: the paid section of a trip screen sells
    the same subscription through the same hook. Two copies of the eight
    outcomes of /api/billing/checkout is how one of them quietly becomes
    "something went wrong".

    What stays here is placement - this page renders the notice in its own spot
    below the plan grid, which the trip screen does not.
  */
  const { plan, busy, notice, needsLogin, upgrade } = useCheckout();
  const noticeRef = useRef<HTMLDivElement>(null);
  const [agentFormOpen, setAgentFormOpen] = useState(false);

  /*
    The arithmetic a buyer does in their head, from the constants themselves.
    Formatted through `ils` so a round price does not grow agorot it does not have.
  */
  const yearOfPro = PRO_PRICE_ILS * 12;
  /*
    A pass covers every trip for its 60 days, so passes are not counted per trip and
    pro is not compared with a number of passes: what pro adds is higher quotas.

    `yearOfPremium`, `twoChecks`, `breakEvenTripsPerYear`, `monthBeatsOneCheck` and
    `proPerTrip` all went with the monthly premium plan: every one of them existed
    to compare a recurring ₪19.90 against the ₪29.90 check, and that comparison is
    the arbitrage the trip pass removed. `monthBeatsOneCheck` in particular gated a
    paragraph that told buyers to subscribe for a month and cancel - true while the
    ladder was inverted, and meaningless now that the pass costs more than the check
    it contains.
  */

  /**
   * Bring the notice to the user rather than trusting them to find it. It
   * renders below the plan grid, which on a phone is well past the fold - the
   * reported symptom was that tapping subscribe "does absolutely nothing",
   * and this is the whole of why.
   *
   * focus() first with preventScroll, then scroll ourselves: letting focus do
   * the scrolling gives a jump, and it ignores the reduced-motion preference.
   */
  useEffect(() => {
    const el = noticeRef.current;
    if (!notice || !el) return;
    (el.querySelector<HTMLElement>('button') ?? el).focus({ preventScroll: true });
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    el.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'center' });
  }, [notice]);

  /**
   * The subscribe button for one plan. Three states, and the third is the one
   * worth having: somebody already ON a higher plan must not be invited to
   * "upgrade" downwards, so that button says what is true instead.
   */
  const cta = (wanted: PaidPlan, extraClass = '') => {
    if (plan === wanted)
      return (
        <p
          className={`rounded-xl bg-zest/25 px-3 py-2.5 text-center text-xs font-bold text-night ${extraClass}`}
        >
          ★ זו התוכנית שלכם. תודה שאתם איתנו
        </p>
      );
    if (planAtLeast(plan, wanted))
      return (
        <p
          className={`rounded-xl bg-night/5 px-3 py-2.5 text-center text-xs font-bold text-night/70 ${extraClass}`}
        >
          כבר כלול בתוכנית שלכם
        </p>
      );
    const price = wanted === 'pro' ? PRO_PRICE_ILS : PREMIUM_PRICE_ILS;
    const dark = wanted === 'pro';
    return (
      <div className={extraClass}>
        <button
          onClick={() => void upgrade(wanted)}
          disabled={busy !== null}
          className={`w-full rounded-xl px-5 py-3.5 font-bold text-cream transition disabled:opacity-60 ${
            dark ? 'bg-night hover:bg-night/85' : 'bg-sunset hover:bg-sunset-deep'
          }`}
        >
          {busy === wanted
            ? 'רגע…'
            : plan === 'free'
              ? `התחלת מנוי · ${ils(price)} ₪ לחודש`
              : `מעבר לפרו · ${ils(price)} ₪ לחודש`}
        </button>
        <p className="mt-2 text-center text-[11px] font-medium text-night/65">
          ביטול בלחיצה, בכל רגע · בלי התחייבות · התשלום דרך PayPal
        </p>
        {dark && <PassKept />}
      </div>
    );
  };

  return (
    <div className="rise-in mx-auto max-w-5xl">
      <div className="text-center">
        <p className="text-xs font-bold text-sunset-deep">מחירים</p>
        <h1 className="display mt-1 text-3xl text-night sm:text-4xl">
          התכנון חינם. משלמים רק על מה שבאמת צריך.
        </h1>
        <p className="mx-auto mt-3 max-w-lg text-sm leading-relaxed text-night/70">
          כל התכנון חינם, גם ביחד עם מי שנוסע איתכם. משלמים רק אם רוצים בדיקה לפני הנסיעה,
          מכסות גבוהות או סוכן שזמין גם כשהאתר עמוס.
        </p>
        {/*
          Stated once, here, where every price on the page is still ahead of
          the reader - rather than repeated on each card.

          It is not a guess: the margin model in plans.ts already treats these
          as gross amounts and deducts VAT from them before computing what a
          subscriber is worth, so an exclusive price would make every figure in
          that file wrong. The rate itself is deliberately not printed - it
          changes by legislation, and the sentence stays true when it does.
        */}
        <p className="mt-2 text-xs font-semibold text-night/65">כל המחירים באתר כוללים מע״מ.</p>
      </div>

      {/* ---------- Which one is you: four rows, four anchors ----------
          The whole point of this block is the phone. Four options is a lot of
          scrolling before you know which one is yours, and every row here
          carries its own price so the strip also answers "what does it cost"
          without anybody scrolling at all. */}
      <nav aria-label="בחירה מהירה" className="mt-7 grid gap-2 sm:hidden">
        {[
          {
            href: '#plan-premium',
            emoji: '🛫',
            title: 'כל הטיולים, עם הבדיקה',
            price: `${ils(TRIP_PASS_PRICE_ILS)} ₪ ל-${TRIP_PASS_DAYS} יום`,
            who: 'כרטיס טיול, למי שרוצה בדיקה לפני הנסיעה',
            highlight: true,
          },
          {
            href: '#plan-free',
            emoji: '🧭',
            title: 'מתכננים לבד או עם חברים',
            price: 'חינם',
            who: 'הסוכן, המפה, המסלול והטיול המשותף',
          },
          {
            href: '#plan-pro',
            emoji: '⚡',
            title: 'מתכננים כל הזמן',
            price: `${ils(PRO_PRICE_ILS)} ₪ לחודש`,
            who: `פרו, עד ${PRO_TRIPS_PER_MONTH} טיולים מלאים בחודש`,
          },
          {
            href: '#agents',
            emoji: '🧳',
            title: 'מתכננים לאחרים',
            price: 'לפי העסק',
            who: 'סוכני נסיעות ומארגני טיולים',
          },
        ].map((r) => (
          <a
            key={r.href}
            href={r.href}
            className={`flex items-center gap-3 rounded-xl px-4 py-2.5 ring-1 transition ${
              r.highlight
                ? 'bg-sunset/10 ring-sunset/40 hover:bg-sunset/15'
                : 'bg-shell ring-night/10 hover:bg-cream'
            }`}
          >
            <span aria-hidden>{r.emoji}</span>
            <span className="min-w-0 flex-1 truncate text-sm font-bold text-night">{r.title}</span>
            <span className="shrink-0 text-xs font-black text-sunset-deep">{r.price}</span>
          </a>
        ))}
      </nav>

      {/* ---------- The three consumer plans ----------
          Wrapped as one block rather than three: the cards carry `order-*` so the
          recommended one comes first on a phone, and a wrapper per card would
          become the grid item and take that ordering with it. */}
      <InView>
      <div className="mt-8 grid items-start gap-4 sm:grid-cols-3">
        {/*
          Premium first in the DOM, because on a phone it is first on the
          screen - and tab order follows the DOM, so the two used to disagree:
          the reader saw Premium, Free, Pro and tabbed Free, Premium, Pro. No
          order classes on the phone now; sm:order-* restores the desktop
          arrangement, where the middle column is the privileged one.
        */}
        <section
          id="plan-premium"
          className="relative h-full scroll-mt-24 rounded-3xl bg-night p-5 ring-2 ring-sunset sm:order-2 sm:-mt-3 sm:pb-7"
        >
          <span className="absolute -top-3 end-5 rounded-full bg-zest px-3 py-1 text-xs font-black text-night">
            למי שרוצה בדיקה לפני הנסיעה
          </span>
          <h2 className="mt-1 text-sm font-bold text-cream/70">כרטיס טיול</h2>
          <p className="mt-1 text-3xl font-black text-cream">
            {ils(TRIP_PASS_PRICE_ILS)} ₪
            <span className="text-sm font-semibold text-cream/60"> / ל-{TRIP_PASS_DAYS} יום</span>
          </p>
          <p className="mt-2 text-sm leading-relaxed text-cream/75">
            כל מה שבחינם, ועוד הבדיקה לפני הנסיעה וסוכן שזמין לכם גם כשהאתר עמוס.
            תשלום <b className="text-cream">חד-פעמי</b> שמכסה את{' '}
            <b className="text-cream">כל הטיולים שלכם במשך {TRIP_PASS_DAYS} יום</b> מאישור התשלום,
            בלי מנוי ובלי חיוב חוזר.
          </p>
          {/*
            Plain check-lines, not boxes inside a box. All three plan cards now
            have the identical shape - name, price, one line, a list - which is
            what lets a reader compare them by scanning across instead of
            reading each one. The nested cards here were the single busiest
            thing on the page and said nothing the list does not.
          */}
          <ul className="mt-4 space-y-2.5 text-sm text-cream/80">
            <li className="flex items-start gap-2">
              <span className="mt-0.5 text-zest">✓</span>
              <span>
                <b className="text-cream">מכסות יומיות גבוהות בהרבה</b> לשיחות ולבניית מסלולים, עם
                תקרת שימוש חודשית אישית בסוכן.
              </span>
            </li>
            <li className="flex items-start gap-2">
              <span className="mt-0.5 text-zest">✓</span>
              <span>
                <b className="text-cream">הבדיקה לפני הנסיעה כלולה</b>, פעם אחת לכל טיול שיוצא
                עד {PASS_CHECK_REACH_DAYS} יום מהקנייה. היא נפתחת רק {OFFER_WINDOW_DAYS} יום לפני היציאה,
                ולכן לטיול רחוק יותר כדאי לחכות עם הקנייה ({priceLabel()} לטיול בלי כרטיס).
              </span>
            </li>
            <li className="flex items-start gap-2">
              <span className="mt-0.5 text-zest">✓</span>
              <span>
                <b className="text-cream">מסלול אישי מובטח לסוכן</b>, בלי תלות בעומס באתר.
              </span>
            </li>
          </ul>
          {/*
            A link to the trip, not a checkout button - and that is the product's
            shape rather than a limitation. A pass is bought FOR a trip: the order
            carries the trip id, the receipt names the trip, and `/premium` has no
            trip in hand. The same reasoning the pre-departure check card already
            follows, which is why the two now read alike.
          */}
          <div className="mt-5">
            <Link
              href="/chat"
              className="block w-full rounded-xl bg-sunset px-5 py-3 text-center text-sm font-bold text-cream transition hover:bg-sunset-deep"
            >
              לפתוח טיול ולקנות כרטיס
            </Link>
            <p className="mt-1.5 text-center text-[11px] font-medium text-cream/60">
              נקנה מתוך מסך הטיול · תשלום דרך PayPal · בלי חיוב חוזר, הכרטיס נגמר מעצמו
            </p>
          </div>
        </section>

        {/* Free */}
        <section
          id="plan-free"
          className="h-full scroll-mt-24 rounded-3xl bg-shell p-5 ring-1 ring-night/10 sm:order-1"
        >
          <h2 className="text-sm font-bold text-night/70">חינם</h2>
          <p className="mt-1 text-3xl font-black text-night">
            0 ₪<span className="text-sm font-semibold text-night/65"> / לתמיד</span>
          </p>
          <p className="mt-2 text-sm leading-relaxed text-night/65">
            כל התכנון עצמו. בלי כרטיס אשראי ובלי הגבלת זמן.
          </p>
          <ul className="mt-4 space-y-2 text-sm text-night/70">
            {[
              'שיחה עם הסוכן ובניית מסלול מלא',
              'המפה, קטלוג היעדים ושכבת הכשרות',
              'קישור שיתוף לצפייה, הדפסה ו-PDF',
              'ניווט לכל יום, וייבוא מפה מ-Google My Maps',
              'טיול משותף: קישור לחברים, הצבעות, תגובות ותאריכים',
            ].map((t) => (
              <li key={t} className="flex items-start gap-2">
                <span className="mt-0.5 text-night/65">•</span>
                <span>{t}</span>
              </li>
            ))}
          </ul>
          {plan === 'free' && (
            <p className="mt-5 rounded-xl bg-night/5 px-3 py-2.5 text-center text-xs font-bold text-night/70">
              התוכנית הנוכחית שלכם
            </p>
          )}
        </section>

        {/* Pro */}
        <section
          id="plan-pro"
          className="h-full scroll-mt-24 rounded-3xl bg-shell p-5 ring-1 ring-night/15 sm:order-3"
        >
          <h2 className="text-sm font-bold text-night/70">פרו</h2>
          <p className="mt-1 text-3xl font-black text-night">
            {ils(PRO_PRICE_ILS)} ₪<span className="text-sm font-semibold text-night/65"> / לחודש</span>
          </p>
          <p className="mt-2 text-sm leading-relaxed text-night/65">
            <b className="text-night">הכול פתוח, בלי לספור.</b> זה לא פיצ׳ר נוסף. זה מקום לתכנן
            כמה שבא לכם.
          </p>
          <ul className="mt-4 space-y-2 text-sm text-night/70">
            <li className="flex items-start gap-2">
              <span className="mt-0.5 text-sunset-deep">✓</span>
              <span>
                <b className="text-night">
                  עד {PRO_TRIPS_PER_MONTH} טיולים מלאים בחודש
                </b>
                , עם כל השיחות והעריכות סביב כל אחד
              </span>
            </li>
            <li className="flex items-start gap-2">
              <span className="mt-0.5 text-sunset-deep">✓</span>
              <span>
                המכסות היומיות הגבוהות ביותר שיש: שיחות, בניות מהירות, תמונות ובדיקות חיות
              </span>
            </li>
            <li className="flex items-start gap-2">
              <span className="mt-0.5 text-sunset-deep">✓</span>
              <span>הבדיקה לפני הנסיעה כלולה בכל טיול</span>
            </li>
          </ul>
          {/* A quiet line, not a box - the last nested card in this grid, and the
              three columns only read as one system while none of them has one. */}
          <p className="mt-3 border-t border-night/10 pt-3 text-xs leading-relaxed text-night/70">
            למי שמארגן טיולים למשפחה ולחברים כל הזמן, או מתכנן מסע ארוך על פני כמה חודשים.{' '}
            <b className="text-night/75">מסתדרים בלי זה? אל תשדרגו.</b>
          </p>
          {cta('pro', 'mt-4')}
        </section>
      </div>
      </InView>

      {notice && (
        /*
          role="alert" so it is announced rather than merely appearing, and
          tabIndex so focus can land here when there is no button to take it.
        */
        <div
          ref={noticeRef}
          role="alert"
          tabIndex={-1}
          className="mt-4 rounded-xl bg-zest/15 px-4 py-3 text-center text-sm font-semibold text-night outline-none"
        >
          <p>{notice}</p>
          {needsLogin &&
            (auth.enabled ? (
              <button
                onClick={() => requestLogin(needsLogin === 'pro' ? 'checkout:pro' : 'checkout:premium')}
                className="mt-2.5 rounded-xl bg-sunset px-5 py-2.5 font-bold text-cream transition hover:bg-sunset-deep"
              >
                התחברות והמשך לתשלום
              </button>
            ) : (
              /* Auth is not configured in this environment - there is no modal
                 to open, so say where the button is instead of drawing a dead
                 one. */
              <p className="mt-1 text-xs font-medium text-night/70">
                כפתור ההתחברות נמצא למעלה בניווט.
              </p>
            ))}
        </div>
      )}

      {/* The check and the arithmetic that follows it read as one argument, so
          they arrive together rather than as two separate reveals. */}
      <InView>
      {/* ---------- The one-off check, kept prominent ---------- */}
      <section id="check" className="mt-10 scroll-mt-24 rounded-3xl bg-shell p-5 ring-2 ring-night/20 sm:p-6">
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <h2 className="display text-2xl text-night">🛫 בדיקה לפני הנסיעה</h2>
          <p className="text-2xl font-black text-night">
            {priceLabel()}
            <span className="text-sm font-semibold text-night/65"> / לטיול אחד</span>
          </p>
          <span className="rounded-full bg-lagoon/20 px-3 py-1 text-xs font-bold text-night">
            בלי מנוי, בלי התחייבות
          </span>
        </div>
        <p className="mt-2 max-w-2xl text-sm leading-relaxed text-night/70">
          תכננתם לפני חודשיים, והטיול בעוד שבועיים. מה השתנה מאז? הבדיקה עונה על זה בבת אחת, על כל
          הטיול. <b className="text-night">אם אתם טסים פעם-פעמיים בשנה, זו כנראה האפשרות הנכונה
          לכם</b>, וזה בסדר גמור מבחינתנו.
        </p>
        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <ul className="space-y-1.5 text-sm text-night/70">
            {[
              'כל עצירה נבדקת מחדש מול הקטלוג',
              'רשומות הכשרות נקראות שוב',
              'סגירות, חגים ואירועים מול התאריכים שלכם',
            ].map((t) => (
              <li key={t} className="flex items-start gap-2">
                <span className="mt-0.5 text-sunset-deep">✓</span>
                <span>{t}</span>
              </li>
            ))}
          </ul>
          <ul className="space-y-1.5 text-sm text-night/70">
            {['בדיקת סדר הימים והמסלול', 'מסמך אחד נקי לשמור, להדפיס או לשלוח'].map((t) => (
              <li key={t} className="flex items-start gap-2">
                <span className="mt-0.5 text-sunset-deep">✓</span>
                <span>{t}</span>
              </li>
            ))}
          </ul>
        </div>
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <Link
            href="/chat"
            className="rounded-xl bg-night px-6 py-3 text-center font-bold text-cream transition hover:bg-night/85"
          >
            למסך הטיול שלי
          </Link>
          <p className="text-[11px] font-medium leading-relaxed text-night/65">
            נקנית מתוך מסך הטיול, החל מ-21 יום לפני היציאה
          </p>
        </div>
      </section>

      {/* ---------- The arithmetic, in the open ---------- */}
      <div className="mt-4 rounded-2xl bg-cream p-4 ring-1 ring-night/10">
        <p className="text-sm font-bold text-night">החשבון בגלוי: מה משתלם למי</p>
        <ul className="mt-2 space-y-2 text-sm leading-relaxed text-night/70">
          <li className="flex items-start gap-2">
            <span className="mt-0.5 text-night/65">•</span>
            <span>
              <b className="text-night">רוצים רק את הבדיקה:</b> לטיול אחד קנו בדיקה, {priceLabel()},
              וזה הכול. הכרטיס משתלם אם תעשו בדיקה לשני טיולים בתוך {TRIP_PASS_DAYS} הימים (
              {ils(TRIP_PASS_PRICE_ILS)} ₪ במקום {ils(PRICE_ILS * 2)} ₪), או אם אתם צריכים גם מכסות
              גבוהות וסוכן שלא תלוי בעומס.
            </span>
          </li>
          <li className="flex items-start gap-2">
            <span className="mt-0.5 text-night/65">•</span>
            <span>
              <b className="text-night">מתכננים עם עוד אנשים:</b> על זה לא משלמים. הטיול המשותף
              חינמי, <b className="text-night">גם למי שפותח את הקישור וגם לחברים שמצטרפים</b>.
            </span>
          </li>
          <li className="flex items-start gap-2">
            <span className="mt-0.5 text-night/65">•</span>
            <span>
              <b className="text-night">טסים פעם-פעמיים בשנה:</b> כרטיס אחד מכסה את כל הטיולים
              ב-{TRIP_PASS_DAYS} הימים שלו. גם אם תקנו שניים, זה {ils(TRIP_PASS_PRICE_ILS * 2)} ₪ בשנה,
              ואתם משלמים רק כשאתם באמת מתכננים. אין מנוי שממשיך לרוץ כשאתם לא נוסעים.
            </span>
          </li>
          {/*
            The honest comparison in the direction that costs us money: both cover
            every trip, so pro is worth it only to somebody who needs its quotas.
          */}
          <li className="flex items-start gap-2">
            <span className="mt-0.5 text-night/65">•</span>
            <span>
              <b className="text-night">מתכננים כל הזמן:</b> פרו עולה {ils(PRO_PRICE_ILS)} ₪ לחודש (
              {ilsBig(yearOfPro)} ₪ בשנה), ומה שהוא מוסיף על הכרטיס הוא מכסות גבוהות יותר.{' '}
              <b className="text-night">
                אם המכסות של הכרטיס מספיקות לכם, הכרטיס זול יותר, ואנחנו אומרים את זה למרות שזה
                פחות כסף בשבילנו.
              </b>
            </span>
          </li>
        </ul>
      </div>
      </InView>

      {/* ---------- Travel agents: no price, a form ---------- */}
      <InView>
      <section
        id="agents"
        className="mt-10 scroll-mt-24 overflow-hidden rounded-3xl bg-night p-5 ring-1 ring-night sm:p-7"
      >
        <p className="text-xs font-bold text-zest">לעסקים</p>
        <h2 className="display mt-1 text-2xl text-cream sm:text-3xl">
          🧳 סוכני נסיעות ומארגני טיולים
        </h2>
        <p className="mt-2 max-w-2xl text-sm leading-relaxed text-cream/75">
          אתם מתכננים לאנשים אחרים: קבוצות, משפחות, לקוחות. זו עבודה אחרת מלתכנן טיול אחד לעצמכם,
          והתמחור אצלנו הוא <b className="text-cream">מותאם ומתומחר לפי העסק</b>: לפי כמה טיולים
          אתם מתכננים, כמה אנשים אצלכם עובדים על זה, ומה בדיוק אתם צריכים לקבל בסוף.
        </p>

        <div className="mt-5 grid gap-3 sm:grid-cols-3">
          <div className="rounded-2xl bg-cream/10 p-4 ring-1 ring-cream/15">
            <p className="text-sm font-black text-cream">🕯️ כשרות ושבת לקבוצות</p>
            <p className="mt-1 text-xs leading-relaxed text-cream/65">
              שכבת הכשרות בקטלוג מציינת את ההשגחה כפי שדווחה, לכל מקום. זמני כניסת שבת וצאתה
              מחושבים לכל יום ולכל עיר בטיול לפי השעון המקומי, ונכנסים גם לייצוא המודפס כנספח נפרד.
              קצב שומר-שבת הוא העדפה שהסוכן מכבד בתכנון.
            </p>
          </div>
          <div className="rounded-2xl bg-cream/10 p-4 ring-1 ring-cream/15">
            <p className="text-sm font-black text-cream">🗂️ כמה טיולי לקוחות במקביל</p>
            <p className="mt-1 text-xs leading-relaxed text-cream/65">
              כל טיול הוא עולם משלו: מסלול, מפה, תאריכים והשיחה עם הסוכן נשמרים בנפרד לכל אחד,
              ועוברים בין הטיולים בלחיצה. אפשר גם לשכפל טיול קיים כבסיס ללקוח הבא.
            </p>
          </div>
          <div className="rounded-2xl bg-cream/10 p-4 ring-1 ring-cream/15">
            <p className="text-sm font-black text-cream">📄 משהו לשלוח ללקוח</p>
            <p className="mt-1 text-xs leading-relaxed text-cream/65">
              ספר טיול מודפס או PDF עם תיאור לכל עצירה ונספחי שבת וכשרות, קישור צפייה שנשלח
              בוואטסאפ ונשאר מעודכן, וניווט מוכן לכל יום. ואם צריך לאסוף העדפות מהמשתתפים, קישור
              הזמנה עם הצבעות, תגובות וסקר תאריכים.
            </p>
          </div>
        </div>

        <p className="mt-4 rounded-xl bg-cream/5 px-4 py-3 text-xs leading-relaxed text-cream/70">
          <b className="text-cream">מה שכתוב כאן זה מה שקיים היום</b>, ואפשר להתחיל להשתמש בו
          מיד. מה שאין עדיין, כמו מיתוג משלכם על הייצוא, חשבון עם כמה משתמשים או חיבור למערכות
          שלכם, זה בדיוק מה שנבנה לפי מה שתגידו לנו שאתם צריכים. בלי הבטחות למסכים שעוד לא קיימים.
        </p>

        {agentFormOpen ? (
          <div className="mt-1 rounded-2xl bg-shell p-1">
            <AgentEnquiryForm onClose={() => setAgentFormOpen(false)} />
          </div>
        ) : (
          <button
            onClick={() => setAgentFormOpen(true)}
            className="mt-5 w-full rounded-xl bg-zest px-6 py-3.5 font-black text-night transition hover:bg-zest/85 sm:w-auto sm:px-10"
          >
            דברו איתנו · נחזור אליכם עם הצעה
          </button>
        )}
      </section>
      </InView>

      {/* ---------- The full comparison, one tap away ----------
          A `details` and not an open grid: each plan card above already carries
          what distinguishes it, and ten rows across three columns is about a
          thousand pixels on a phone for information that is supplementary. */}
      <details className="mt-10 rounded-2xl bg-shell ring-1 ring-night/10">
        {/* No caret glyph: the shared PanelSection owns that mark, and a guard
            test enforces it. The native summary marker is what the FAQ items
            below already use. */}
        <summary className="cursor-pointer px-5 py-4 text-sm font-bold text-night">
          השוואה מלאה בין התוכניות, שורה מול שורה
        </summary>
        <div className="grid gap-4 px-5 pb-5 sm:grid-cols-3">
          {(
            [
              { key: 'free', title: 'חינם', price: '0 ₪' },
              /*
                The key stays 'premium' because that is the column in
                PLAN_FEATURE_ROWS and the plan a pass actually grants - only the
                label and the price the reader sees changed. Renaming the key would
                have meant touching every row in that array for a presentation
                change.
              */
              { key: 'premium', title: 'כרטיס טיול', price: `${ils(TRIP_PASS_PRICE_ILS)} ₪ ל-${TRIP_PASS_DAYS} יום` },
              { key: 'pro', title: 'פרו', price: `${ils(PRO_PRICE_ILS)} ₪ לחודש` },
            ] as const
          ).map((col) => (
            <div
              key={col.key}
              className={`rounded-2xl p-4 ring-1 ${
                col.key === 'premium' ? 'bg-cream ring-sunset/40' : 'bg-cream ring-night/10'
              }`}
            >
              <h3 className="font-bold text-night">{col.title}</h3>
              <p className="text-xs font-semibold text-night/65">{col.price}</p>
              <ul className="mt-3 space-y-2 text-xs text-night/70">
                {PLAN_FEATURE_ROWS.map((row) => (
                  <li key={row.label} className="flex items-start gap-1.5">
                    {/* Decorative: the <li> already is the bullet */}
                    <span aria-hidden="true" className="mt-0.5 text-night/30">•</span>
                    <span>
                      {row.label}: <b className="text-night/85">{row[col.key]}</b>
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </details>

      {/* ---------- The questions people actually ask before paying ---------- */}
      <div className="mt-10">
        <h2 className="display text-center text-xl text-night">שאלות שנשאלות לפני שמשלמים</h2>
        <div className="mt-4 space-y-3">
          <details className="rounded-2xl bg-shell p-4 ring-1 ring-night/10">
            <summary className="cursor-pointer text-sm font-bold text-night">
              מה בעצם נשאר חינם?
            </summary>
            <p className="mt-2 text-sm leading-relaxed text-night/65">
              כמעט הכול: שיחה עם הסוכן, בניית מסלול, עריכה, המפה, קטלוג היעדים ושכבת הכשרות, קישור
              שיתוף לצפייה, הדפסה ו-PDF, ניווט לכל יום, וטיול משותף עם חברים: לפתוח קישור, להצביע,
              להגיב ולהציע מקומות. בתשלום רק הבדיקה לפני הנסיעה, ומכסות גבוהות עם סוכן שלא תלוי
              בעומס למי שצריך אותן.
            </p>
          </details>
          <details className="rounded-2xl bg-shell p-4 ring-1 ring-night/10">
            <summary className="cursor-pointer text-sm font-bold text-night">
              מה ההבדל האמיתי בין כרטיס טיול לפרו?
            </summary>
            <p className="mt-2 text-sm leading-relaxed text-night/65">
              כרטיס טיול הוא תשלום חד-פעמי שמכסה את כל הטיולים שלכם במשך {TRIP_PASS_DAYS} יום, וכולל
              את הבדיקה לפני הנסיעה, מכסות גבוהות וסוכן שלא תלוי בעומס. פרו הוא מנוי חודשי, ובתוכו מקום לתכנן עד {PRO_TRIPS_PER_MONTH} טיולים
              מלאים בחודש ומכסות יומיות גבוהות יותר. אם אתם מתכננים טיול או שניים בשנה, כרטיס
              יוצא לכם זול יותר. אנחנו מעדיפים לומר את זה כאן מאשר שתגלו אחרי חודש.
            </p>
          </details>
          <details className="rounded-2xl bg-shell p-4 ring-1 ring-night/10">
            <summary className="cursor-pointer text-sm font-bold text-night">
              קניתי כרטיס ואני רוצה לבטל. כמה כסף יחזור אליי?
            </summary>
            <p className="mt-2 text-sm leading-relaxed text-night/65">
              {ils(TRIP_PASS_PRICE_ILS)} ₪, פחות {priceLabel()} על כל בדיקה לפני הנסיעה שלקחתם עם הכרטיס. אם
              לא לקחתם בדיקה מוחזרים {ils(passRefund(0))} ₪, ואם לקחתם אחת מוחזרים {ils(passRefund(1))} ₪. אם
              לקחתם שתיים או יותר אין החזר, כי הן עולות יותר מהכרטיס, וגם לא תצטרכו להוסיף תשלום. זכויות
              הביטול שלכם לפי חוק הגנת הצרכן נשמרות בכל מקרה. הפרטים בעמוד{' '}
              <Link href="/refunds" className="font-bold text-sunset-deep underline">
                ביטולים והחזרים
              </Link>
              .
            </p>
          </details>
          <details className="rounded-2xl bg-shell p-4 ring-1 ring-night/10">
            <summary className="cursor-pointer text-sm font-bold text-night">
              החברים שלי צריכים לשלם או להירשם?
            </summary>
            <p className="mt-2 text-sm leading-relaxed text-night/65">
              לא לשלם, וגם אתם לא. הם כן מתחברים עם המייל שלהם (קוד חד-פעמי, בלי סיסמה), רק כדי שנדע מי הצביע
              מה, ושכל אחד יצביע פעם אחת.
            </p>
          </details>
          <details className="rounded-2xl bg-shell p-4 ring-1 ring-night/10">
            <summary className="cursor-pointer text-sm font-bold text-night">
              מה קורה לטיולים שלי אם אבטל?
            </summary>
            <p className="mt-2 text-sm leading-relaxed text-night/65">
              כלום. הטיולים נשארים, ממשיכים להיערך ולהישלח כרגיל, והחשבון חוזר לתוכנית החינמית. מה
              שנסגר הוא הבדיקה הכלולה והמכסות הגבוהות.
            </p>
          </details>
          <details className="rounded-2xl bg-shell p-4 ring-1 ring-night/10">
            <summary className="cursor-pointer text-sm font-bold text-night">
              המכסות יספיקו לי?
            </summary>
            <p className="mt-2 text-sm leading-relaxed text-night/65">
              המכסות של הכרטיס ושל פרו הן יומיות, כמו בחינם, פשוט גדולות בהרבה ומובטחות לכם בלי
              תלות בעומס באתר. בנוסף יש תקרת שימוש חודשית אישית בסוכן, שמתאפסת בתחילת כל חודש. הן קיימות כדי למנוע שימוש לרעה, לא כדי לעצור מישהו באמצע תכנון, ואם
              נתקלתם בקיר בתכנון אמיתי,{' '}
              <Link href="/contact" className="font-bold text-sunset-deep underline">
                כתבו לנו
              </Link>{' '}
              וזה ייפתר.
            </p>
          </details>
        </div>
      </div>

      <p className="mt-6 text-center text-xs leading-relaxed text-night/65">
        התשלום מאובטח דרך PayPal. אנחנו לא רואים ולא שומרים פרטי אשראי, ואת המנוי אפשר לבטל בכל רגע
        והתוכנית החינמית חוזרת לפעול כרגיל.{' '}
        <Link href="/refunds" className="underline hover:text-night/70">
          ביטולים והחזרים
        </Link>
        .
      </p>
    </div>
  );
}

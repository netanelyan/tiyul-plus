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
import Fold from '@/components/Fold';
import { CheckIcon } from '@/components/trip/icons';
import PassKept from '@/components/PassKept';
import AgentEnquiryForm from './AgentEnquiryForm';

/* `ils` moved to lib/plans.ts, next to the prices it formats: this page had it
   as a local helper while the trip screen's upsell printed the constant raw,
   so the same subscription read "19.90 ₪" here and "19.9 ₪" there. */

/** Thousands separator, with the agorot kept - a year of pro is 1,078.80 and not 1,078.8 */
const ilsBig = (n: number) =>
  n.toLocaleString('he-IL', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/**
 * The pricing page: four options side by side, in the order their prices rise, and
 * everything that explains them folded underneath.
 *
 * Until 2026-12-30 it was three cards, a separate card for the check, a written-out
 * calculation, a tall section for travel agents and six questions, all open. Netanel asked
 * for a page that is easier to read before choosing. Now:
 *
 * 1. **One comparison of four columns** (free, one check, pass, pro): a name, a price, one
 *    sentence, what is in it, a button. On a phone the same four stacked, in the same order,
 *    so the reading order and the tab order agree and no shortcut strip is needed.
 * 2. **What a buyer has to know stays open, next to the button**: how long, whether it
 *    renews, which trips the included check covers.
 * 3. **The calculation, the line-by-line table and the questions are `Fold`s.**
 * 4. **Travel agents** have a short section of their own: no price and a different reader.
 *
 * ## The check is not buried, and that is a deliberate refusal
 *
 * Netanel: "for someone travelling once or twice a year it is genuinely the best value, and
 * the page should not bury it to push subscriptions." So it is one of the four, and its
 * sentence says who it is for. The calculation says plainly which option wins at which
 * frequency, including where the answer costs us money.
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
 * **The check and the pass link to a trip rather than to a checkout**, because both are
 * bought on the trip screen and this page has no trip in hand.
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
          className={`min-h-12 w-full rounded-full px-4 text-sm font-bold text-cream transition disabled:opacity-60 ${
            dark ? 'bg-night hover:bg-night/85' : 'bg-sunset hover:bg-sunset-deep'
          }`}
        >
          {busy === wanted
            ? 'רגע…'
            : plan === 'free'
              ? 'התחלת מנוי'
              : 'מעבר לפרו'}
        </button>
        <p className="mt-2 text-center text-xs text-night/70">
          {ils(price)} ₪ בכל חודש עד שמבטלים, דרך PayPal
        </p>
        {dark && <PassKept />}
      </div>
    );
  };

  const tripButton =
    'flex min-h-12 w-full items-center justify-center rounded-full px-4 text-center text-sm font-bold transition';

  return (
    <div className="rise-in">
      <h1 className="display text-balance text-4xl text-night sm:text-5xl">
        התכנון חינם. משלמים רק על מה שבאמת צריך.
      </h1>
      {/*
        VAT is stated once, where every price is still ahead of the reader. The margin model in
        plans.ts treats these as gross amounts; the rate is not printed because it changes by law.
      */}
      <p className="mt-3 text-night/75">כל המחירים באתר כוללים מע״מ.</p>

      <div className="mt-8 grid overflow-hidden rounded-2xl bg-shell ring-1 ring-night/15 max-lg:divide-y max-lg:divide-night/15 lg:grid-cols-4 lg:divide-x lg:divide-x-reverse lg:divide-night/15">
        <Option
          id="plan-free"
          name="חינם"
          price="0 ₪"
          line="כל התכנון עצמו, גם ביחד עם חברים."
          points={['שיחה עם הסוכן ומסלול מלא', 'מפה, ניווט ושכבת כשרות', 'טיול משותף עם הצבעות ותאריכים', 'קישור לשליחה, הדפסה ו-PDF']}
        >
          <Link href="/planner" className={`${tripButton} text-night ring-1 ring-night/25 hover:ring-night/60`}>
            לתכנן טיול
          </Link>
          {plan === 'free' && (
            <p className="mt-2 text-center text-xs text-night/70">זו התוכנית שלכם היום</p>
          )}
        </Option>

        <Option
          id="check"
          name="בדיקה לפני הנסיעה"
          price={priceLabel()}
          per="לטיול אחד"
          line="למי שטס פעם או פעמיים בשנה, זו כנראה האפשרות הנכונה."
          points={['כל עצירה נבדקת שוב מול הקטלוג', 'כשרות, סגירות, חגים ואירועים בתאריכים שלכם', 'סדר הימים והמסלול', 'מסמך אחד לשמור או להדפיס']}
        >
          <Link href="/chat" className={`${tripButton} text-night ring-1 ring-night/25 hover:ring-night/60`}>
            למסך הטיול שלי
          </Link>
          <p className="mt-2 text-center text-xs text-night/70">
            תשלום אחד. נפתחת {OFFER_WINDOW_DAYS} יום לפני היציאה
          </p>
        </Option>

        <Option
          id="plan-premium"
          name="כרטיס טיול"
          price={`${ils(TRIP_PASS_PRICE_ILS)} ₪`}
          per={`ל-${TRIP_PASS_DAYS} יום`}
          line={`תשלום אחד שמכסה את כל הטיולים שלכם במשך ${TRIP_PASS_DAYS} יום.`}
          points={[
            <>
              בדיקה אחת לכל טיול שיוצא עד {PASS_CHECK_REACH_DAYS} יום מהקנייה
            </>,
            'מכסות יומיות גבוהות בהרבה, עם תקרה חודשית אישית',
            'סוכן שזמין גם כשהאתר עמוס',
          ]}
          dark
        >
          <Link href="/chat" className={`${tripButton} bg-sunset text-cream hover:bg-sunset-deep`}>
            לפתוח טיול ולקנות כרטיס
          </Link>
          <p className="mt-2 text-center text-xs text-cream/75">
            תשלום אחד, בכרטיס אשראי או ב-PayPal. הכרטיס נגמר מעצמו
          </p>
        </Option>

        <Option
          id="plan-pro"
          name="פרו"
          price={`${ils(PRO_PRICE_ILS)} ₪`}
          per="לחודש"
          line="למי שמתכנן טיולים כל הזמן. מסתדרים בלי זה? אל תשדרגו."
          points={[
            `עד ${PRO_TRIPS_PER_MONTH} טיולים מלאים בחודש`,
            'המכסות היומיות הגבוהות ביותר, עם תקרה חודשית אישית',
            'הבדיקה כלולה בכל טיול',
          ]}
        >
          {cta('pro')}
        </Option>
      </div>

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

      {/* ---------- Everything that explains the four, one line each ---------- */}
      <section className="mt-14">
        <h2 className="display text-3xl text-night">לפני שמשלמים</h2>
        <div className="mt-4 border-t border-night/15">
          <Fold title="מה משתלם לי?">
        <ul className="max-w-3xl space-y-3">
          <li>
              <b className="text-night">רוצים רק את הבדיקה:</b> לטיול אחד קנו בדיקה, {priceLabel()},
              וזה הכול. הכרטיס משתלם אם תעשו בדיקה לשני טיולים בתוך {TRIP_PASS_DAYS} הימים (
              {ils(TRIP_PASS_PRICE_ILS)} ₪ במקום {ils(PRICE_ILS * 2)} ₪), או אם אתם צריכים גם מכסות
              גבוהות וסוכן שלא תלוי בעומס.
          </li>
          <li>
              <b className="text-night">מתכננים עם עוד אנשים:</b> על זה לא משלמים. הטיול המשותף
              חינמי, <b className="text-night">גם למי שפותח את הקישור וגם לחברים שמצטרפים</b>.
          </li>
          <li>
              <b className="text-night">טסים פעם-פעמיים בשנה:</b> כרטיס אחד מכסה את כל הטיולים
              ב-{TRIP_PASS_DAYS} הימים שלו. גם אם תקנו שניים, זה {ils(TRIP_PASS_PRICE_ILS * 2)} ₪ בשנה,
              ואתם משלמים רק כשאתם באמת מתכננים. אין מנוי שממשיך לרוץ כשאתם לא נוסעים.
          </li>
          {/*
            The honest comparison in the direction that costs us money: both cover
            every trip, so pro is worth it only to somebody who needs its quotas.
          */}
          <li>
              <b className="text-night">מתכננים כל הזמן:</b> פרו עולה {ils(PRO_PRICE_ILS)} ₪ לחודש (
              {ilsBig(yearOfPro)} ₪ בשנה), ומה שהוא מוסיף על הכרטיס הוא מכסות גבוהות יותר.{' '}
              <b className="text-night">
                אם המכסות של הכרטיס מספיקות לכם, הכרטיס זול יותר, ואנחנו אומרים את זה למרות שזה
                פחות כסף בשבילנו.
              </b>
          </li>
        </ul>
          </Fold>
          <Fold title="השוואה מלאה, שורה מול שורה">
            {/* On a phone each row stacks, with the plan's name beside its value: nothing is cut off */}
            <div>
              <table className="w-full border-collapse text-start max-sm:block">
                <thead className="max-sm:sr-only">
                  <tr className="border-b border-night/15 text-night">
                    <th scope="col" className="py-2 pe-4 text-start font-bold">
                      <span className="sr-only">מה מקבלים</span>
                    </th>
                    <th scope="col" className="px-3 py-2 text-start font-bold">חינם</th>
                    <th scope="col" className="px-3 py-2 text-start font-bold">כרטיס טיול</th>
                    <th scope="col" className="px-3 py-2 text-start font-bold">פרו</th>
                  </tr>
                </thead>
                <tbody className="max-sm:block">
                  {/* The key stays 'premium': it is the plan a pass grants */}
                  {PLAN_FEATURE_ROWS.map((row) => (
                    <tr key={row.label} className="border-b border-night/10 align-top last:border-0 max-sm:block max-sm:py-3">
                      <th scope="row" className="py-2.5 pe-4 text-start font-bold text-night max-sm:block max-sm:py-1">{row.label}</th>
                      <td className="px-3 py-2.5 max-sm:flex max-sm:gap-3 max-sm:px-0 max-sm:py-1">
                        <span aria-hidden className="w-20 shrink-0 text-night/70 sm:hidden">חינם</span>
                        {row.free}
                      </td>
                      <td className="px-3 py-2.5 max-sm:flex max-sm:gap-3 max-sm:px-0 max-sm:py-1">
                        <span aria-hidden className="w-20 shrink-0 text-night/70 sm:hidden">כרטיס טיול</span>
                        {row.premium}
                      </td>
                      <td className="px-3 py-2.5 max-sm:flex max-sm:gap-3 max-sm:px-0 max-sm:py-1">
                        <span aria-hidden className="w-20 shrink-0 text-night/70 sm:hidden">פרו</span>
                        {row.pro}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Fold>
          <Fold title="מה בעצם נשאר חינם?">
            <p className="max-w-3xl">
              כמעט הכול: שיחה עם הסוכן, בניית מסלול, עריכה, המפה, קטלוג היעדים ושכבת הכשרות, קישור
              שיתוף לצפייה, הדפסה ו-PDF, ניווט לכל יום, וטיול משותף עם חברים: לפתוח קישור, להצביע,
              להגיב ולהציע מקומות. בתשלום רק הבדיקה לפני הנסיעה, ומכסות גבוהות עם סוכן שלא תלוי
              בעומס למי שצריך אותן.
            </p>
          </Fold>
          <Fold title="מה ההבדל האמיתי בין כרטיס טיול לפרו?">
            <p className="max-w-3xl">
              כרטיס טיול הוא תשלום חד-פעמי שמכסה את כל הטיולים שלכם במשך {TRIP_PASS_DAYS} יום, וכולל
              את הבדיקה לפני הנסיעה, מכסות גבוהות וסוכן שלא תלוי בעומס. פרו הוא מנוי חודשי, ובתוכו מקום לתכנן עד {PRO_TRIPS_PER_MONTH} טיולים
              מלאים בחודש ומכסות יומיות גבוהות יותר. אם אתם מתכננים טיול או שניים בשנה, כרטיס
              יוצא לכם זול יותר. אנחנו מעדיפים לומר את זה כאן מאשר שתגלו אחרי חודש.
            </p>
          </Fold>
          <Fold title="קניתי כרטיס ואני רוצה לבטל. כמה כסף יחזור אליי?">
            <p className="max-w-3xl">
              {ils(TRIP_PASS_PRICE_ILS)} ₪, פחות {priceLabel()} על כל בדיקה לפני הנסיעה שלקחתם עם הכרטיס. אם
              לא לקחתם בדיקה מוחזרים {ils(passRefund(0))} ₪, ואם לקחתם אחת מוחזרים {ils(passRefund(1))} ₪. אם
              לקחתם שתיים או יותר אין החזר, כי הן עולות יותר מהכרטיס, וגם לא תצטרכו להוסיף תשלום. זכויות
              הביטול שלכם לפי חוק הגנת הצרכן נשמרות בכל מקרה. הפרטים בעמוד{' '}
              <Link href="/refunds" className="font-bold text-sunset-deep underline">
                ביטולים והחזרים
              </Link>
              .
            </p>
          </Fold>
          <Fold title="החברים שלי צריכים לשלם או להירשם?">
            <p className="max-w-3xl">
              לא לשלם, וגם אתם לא. הם כן מתחברים עם המייל שלהם (קוד חד-פעמי, בלי סיסמה), רק כדי שנדע מי הצביע
              מה, ושכל אחד יצביע פעם אחת.
            </p>
          </Fold>
          <Fold title="מה קורה לטיולים שלי אם אבטל?">
            <p className="max-w-3xl">
              כלום. הטיולים נשארים, ממשיכים להיערך ולהישלח כרגיל, והחשבון חוזר לתוכנית החינמית. מה
              שנסגר הוא הבדיקה הכלולה והמכסות הגבוהות.
            </p>
          </Fold>
          <Fold title="המכסות יספיקו לי?">
            <p className="max-w-3xl">
              המכסות של הכרטיס ושל פרו הן יומיות, כמו בחינם, פשוט גדולות בהרבה ומובטחות לכם בלי
              תלות בעומס באתר. בנוסף יש תקרת שימוש חודשית אישית בסוכן, שמתאפסת בתחילת כל חודש. הן קיימות כדי למנוע שימוש לרעה, לא כדי לעצור מישהו באמצע תכנון, ואם
              נתקלתם בקיר בתכנון אמיתי,{' '}
              <Link href="/contact" className="font-bold text-sunset-deep underline">
                כתבו לנו
              </Link>{' '}
              וזה ייפתר.
            </p>
          </Fold>
        </div>
      </section>

      {/* ---------- Travel agents: no price, a form. Lists only what the product does today ---------- */}
      <section id="agents" className="mt-14 scroll-mt-24 rounded-2xl bg-night p-6 sm:p-10">
        <h2 className="display text-3xl text-cream">סוכני נסיעות ומארגני טיולים</h2>
        <p className="mt-3 max-w-2xl leading-relaxed text-cream/80">
          מתכננים לקבוצות וללקוחות? המחיר נקבע לפי העסק: כמה טיולים, כמה אנשים עובדים על זה ומה צריך
          לצאת בסוף.
        </p>
        <ul className="mt-5 max-w-2xl space-y-2 text-sm leading-relaxed text-cream/80">
          {[
            'זמני שבת לכל יום ולכל עיר, וההשגחה של כל מקום כפי שדווחה, גם בגרסה המודפסת.',
            'כל לקוח הוא טיול נפרד עם מסלול, מפה ושיחה משלו, ואפשר לשכפל טיול ללקוח הבא.',
            'ספר טיול מודפס או PDF, וקישור לוואטסאפ שנשאר מעודכן.',
          ].map((t) => (
            <li key={t} className="flex gap-2.5">
              <CheckIcon className="mt-0.5 h-4 w-4 text-zest" />
              {t}
            </li>
          ))}
        </ul>
        <p className="mt-5 max-w-2xl text-sm leading-relaxed text-cream/70">
          כל זה קיים היום. מיתוג שלכם, כמה משתמשים בחשבון או חיבור למערכות אחרות עוד לא קיימים, ואותם
          בונים לפי מה שתצטרכו.
        </p>
        {agentFormOpen ? (
          <div className="mt-5 rounded-2xl bg-shell p-1">
            <AgentEnquiryForm onClose={() => setAgentFormOpen(false)} />
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setAgentFormOpen(true)}
            className="mt-6 min-h-12 rounded-full bg-cream px-8 text-sm font-bold text-night transition hover:bg-zest"
          >
            לקבל הצעה
          </button>
        )}
      </section>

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

/** One column of the comparison: all four have the same shape, so they compare by eye. */
function Option({
  id,
  name,
  price,
  per,
  line,
  points,
  dark = false,
  children,
}: {
  id: string;
  name: string;
  price: string;
  per?: string;
  line: string;
  points: React.ReactNode[];
  dark?: boolean;
  children: React.ReactNode;
}) {
  return (
    <section id={id} className={`flex scroll-mt-24 flex-col p-6 ${dark ? 'bg-night' : ''}`}>
      <h2 className={`font-bold ${dark ? 'text-cream' : 'text-night'}`}>{name}</h2>
      <p className={`mt-2 text-4xl font-black ${dark ? 'text-cream' : 'text-night'}`}>
        {price}
        {per && (
          <span className={`ms-1.5 text-sm font-semibold ${dark ? 'text-cream/75' : 'text-night/70'}`}>{per}</span>
        )}
      </p>
      <p className={`mt-3 text-sm leading-relaxed lg:min-h-[4.5rem] ${dark ? 'text-cream/80' : 'text-night/75'}`}>
        {line}
      </p>
      <ul className={`mb-6 mt-4 space-y-2 text-sm leading-snug ${dark ? 'text-cream/85' : 'text-night/80'}`}>
        {points.map((p, i) => (
          <li key={i} className="flex gap-2">
            <CheckIcon className={`mt-px h-4 w-4 ${dark ? 'text-zest' : 'text-sunset-deep'}`} />
            <span>{p}</span>
          </li>
        ))}
      </ul>
      {/* The same height in all four, so the buttons line up whatever is written under them */}
      <div className="mt-auto lg:min-h-36">{children}</div>
    </section>
  );
}

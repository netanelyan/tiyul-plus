'use client';

import { useEffect, useState, type ReactNode } from 'react';
import { useAuth } from '@/lib/auth/AuthContext';
import TripPassButton from '@/components/TripPassButton';
import { planAtLeast } from '@/lib/plans';
import { openTripTab, returnsFromPayment } from '@/lib/trip/tripTabs';

/**
 * Asks this section to expand. A panel inside it that sent the user off to log
 * in dispatches this on the way back, because reopening itself inside a
 * collapsed section would mean reopening into something nobody can see.
 *
 * An event rather than a shared read of the pending intent, because effects
 * run child-first: a panel would have consumed the intent before this section
 * ever got to look at it. This way the order does not matter.
 */
export const PAID_TOOLS_OPEN_EVENT = 'tiyul:paid-tools-open';

export function openPaidTools() {
  // The part of the screen this section sits in, and then the section itself
  openTripTab('prep');
  window.dispatchEvent(new Event(PAID_TOOLS_OPEN_EVENT));
}

/**
 * The one place on the trip screen where things cost money.
 *
 * ## Why this exists
 *
 * Netanel: *"I don't think the premium features should be on top of the free
 * ones (which are very important). They should just be in a different place."*
 *
 * He is describing what the stack actually looked like. Nine blocks sat under
 * the plan, and the paid ones were sitting at positions three and four - a
 * locked "shared trip" panel wedged between the Shabbat times and the booking
 * layer. So a traveller scrolling their own free trip screen met an
 * advertisement halfway down, and the free tools around it read as the free
 * tier of something rather than as the product.
 *
 * ## Why it is at the top, collapsed
 *
 * It first went to the bottom, which fixed the interleaving and created a new
 * problem: *"instead of it being under everything, where people are less likely
 * to scroll, have a collapsed section in the top?"* - a thing nobody scrolls to
 * is not placed, it is buried.
 *
 * Collapsed is what makes the top position honest. One bar costs one row, so
 * the free tools underneath are not pushed down by something the traveller did
 * not ask for, and it is still the first thing they can choose to open.
 * Open-by-default here would be the original complaint again in a new position.
 *
 * ## The name of this file is not the name on the screen
 *
 * Internally this is the paid section, and it is called that so nobody editing
 * it is in any doubt about what lives here. On screen it is headed by what the
 * tools DO, because a price on the outside of a box is a reason to scroll past
 * it before ever finding out what is inside.
 *
 * The line that is not crossed: **the price is on the button that acts.** Not
 * leading with it is marketing; hiding it until somebody has committed is a
 * dark pattern. Nobody here can spend money, or put work into a feature, before
 * seeing what it costs.
 *
 * ## Same bar for a subscriber
 *
 * A premium traveller sees the identical bar in the identical position - only
 * the sub-line changes. A block that moves depending on who is looking is a
 * block nobody can learn.
 */
export default function PaidTools({
  children,
  tripId,
  startDate,
  endDate,
}: {
  children: ReactNode;
  /**
   * The trip this screen is showing. The pass is bought FOR a trip, so the buy
   * button needs it - and it is passed in rather than read from context because
   * this component is otherwise trip-agnostic and should stay that way.
   */
  tripId: string;
  /** The trip's dates: they decide whether a pass bought now includes its check. */
  startDate?: string;
  endDate?: string;
}) {
  const auth = useAuth();
  // Ordinal: every paid plan gets the paid tools, not only the one named 'premium'
  const isPremium = planAtLeast(auth.profile?.plan ?? 'free', 'premium');
  // Back from PayPal the outcome is written in here, so it must not be behind a closed bar
  const [open, setOpen] = useState(
    () => typeof window !== 'undefined' && returnsFromPayment(window.location.search),
  );

  useEffect(() => {
    const onOpen = () => setOpen(true);
    window.addEventListener(PAID_TOOLS_OPEN_EVENT, onOpen);
    return () => window.removeEventListener(PAID_TOOLS_OPEN_EVENT, onOpen);
  }, []);

  return (
    <section aria-labelledby="paid-tools-heading" className="mt-4">
      {/*
        A night bar, not a grey box - the first version got this backwards. It
        used a 3% night tint, which separated the section from the free stack
        correctly and then read as *duller* than everything above it. Netanel:
        "still, those are premium. also the gray feel is not it". Making the
        paid tools the quietest thing on the screen says they matter least,
        which is the opposite of what they are.

        Night + cream is the treatment this site already uses for its own good
        moments - the destinations band on the homepage, the closing card on a
        shared trip, the star card on /premium - and it is deliberately NOT the
        shell bar the free panels use, because this is a different kind of
        object and should not be mistaken for one more panel.

        The caret is the same glyph and size as those panels on purpose: the
        surface differs, the "this opens" language must not.
      */}
      <button
        type="button"
        data-paid-head
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-controls="paid-tools-body"
        className="flex w-full items-center gap-2 rounded-2xl bg-night px-4 py-3 text-start text-cream ring-1 ring-night transition hover:bg-night/90 print:hidden"
      >
        <span aria-hidden className="text-base leading-none text-zest">
          ★
        </span>
        <span id="paid-tools-heading" className="shrink-0 text-sm font-bold text-cream">
          כלים מתקדמים
        </span>
        {/*
          One truncating line, so it has to FIT at 390 rather than be cut there -
          the same lesson as the two panel meta lines, where the fuller sentence
          lost half of itself on exactly the device that needed it most. Measured
          on the narrow width, not judged on the wide one.
        */}
        <span data-paid-sub className="min-w-0 flex-1 truncate text-xs font-medium text-cream/55">
          {isPremium ? 'כלולים בתוכנית שלכם' : 'בדיקה לפני הנסיעה ועוד'}
        </span>
        <span aria-hidden className={`text-xs text-cream/70 transition ${open ? 'rotate-180' : ''}`}>
          ▾
        </span>
      </button>

      {/*
        `hidden print:block` rather than a conditional render, and the
        distinction is load-bearing: the pre-departure check's printable report
        lives in here, and a collapsed section that removed its children from
        the DOM would silently drop a report the traveller paid for out of their
        PDF. Collapsed hides it on screen only.
      */}
      <div
        id="paid-tools-body"
        role="region"
        aria-labelledby="paid-tools-heading"
        className={open ? 'mt-2 space-y-2' : 'hidden print:block'}
      >
        {/*
          Subscribing happens HERE, not on a page two navigations away.

          This used to be one line pointing at /premium, on the reasoning that a
          second advert inside a section already headed "these cost money" would
          be the interleaving complaint at a smaller scale. That reasoning holds
          for an *advert* and it was wrong for the *act*: somebody who has just
          opened the paid section of their own trip has already read the pitch,
          and sending them to re-read three plan cards is the longest path from
          wanting the feature to having it.

          So it is still one object rather than a card per feature - the whole
          section gets one button - and the link to the full comparison stays for
          anyone who wants to read before paying.

          The price is on the button, from the constant, so it cannot drift from
          /premium.

          `onResume` reopens this section: the button sits inside the collapsed
          body, so a user coming back from the login modal would otherwise land
          on a resume they cannot see - and any notice it produces with it.

          ## What sells here changed, and why

          This was `SubscribeButton plan="premium"` - a ₪19.90/month subscription.
          It is now the trip pass, because every single thing premium gave was
          **per trip** (the check, the shared trip, the planning capacity) while
          being billed **per month**, and ₪19.90 also sat BELOW the ₪29.90 check it
          included without limit. So a buyer who only wanted the ₪29.90 check paid
          less by taking a month of premium and cancelling, and `/premium` said so
          on purpose rather than letting people work it out and feel tricked.

          `TripPassButton` renders its own state for somebody who already has a
          pass (when it ends), and nothing at all for an unlimited subscriber - so
          unlike the old button it is not gated on `isPremium` here. Gating it
          would have hidden "your pass is active until X" from the person who
          bought one, which is the one fact a time-limited product must always show.
        */}
        <TripPassButton tripId={tripId} startDate={startDate} endDate={endDate} onResume={() => {
            setOpen(true);
            openTripTab('prep');
          }} />
        {children}
      </div>
    </section>
  );
}

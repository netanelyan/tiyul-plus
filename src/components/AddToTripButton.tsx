'use client';

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { useTrip } from '@/lib/trip/TripContext';
import { confirmSevere, severeAmong } from '@/lib/severeWarnings';

export default function AddToTripButton({
  citySlug,
  placeId,
}: {
  citySlug: string;
  placeId: string;
}) {
  /*
    **Which trip is meant is stated explicitly.** Ever since the open trip
    stopped surviving between visits, arriving at a destination page usually
    means no open trip - and then `addPlace` creates a new one. That is fine,
    but it has to be said: a button labeled "added to my trip" without saying
    to WHICH trip is exactly the silent assumption Netanel asked to get rid of.
  */
  const { addPlace, currentTrip, hydrated } = useTrip();
  const [justAdded, setJustAdded] = useState(false);
  const tripLink = useRef<HTMLAnchorElement>(null);

  /*
    Name and day are read back from the trip rather than from what `addPlace`
    returned: its day index is filled in by a state updater that may not have
    run yet, and then it says "day 1" whatever the day.
  */
  const dayIndex = currentTrip?.days.findIndex((d) => d.placeIds.includes(placeId)) ?? -1;
  const inTrip = dayIndex >= 0;

  // The pressed button is gone, so keyboard focus goes to the link that replaced it
  useEffect(() => {
    if (justAdded && inTrip) tripLink.current?.focus({ preventScroll: true });
  }, [justAdded, inTrip]);

  if (!hydrated) return null;

  if (currentTrip && inTrip) {
    return (
      <>
        <span
          role="status"
          className="rounded-full bg-night/10 px-3 py-1.5 text-xs font-semibold text-night/70"
        >
          {justAdded ? '✓ נוסף ל' : '✓ כבר ב'}״{currentTrip.name}״ · יום {dayIndex + 1}
        </span>
        {/* `?trip=` and not a bare /chat, which would open the empty "new trip" screen */}
        <Link
          ref={tripLink}
          href={`/chat?trip=${encodeURIComponent(currentTrip.id)}`}
          className="inline-flex min-h-9 items-center rounded-full bg-sunset px-4 text-xs font-bold text-cream transition hover:bg-sunset-deep"
        >
          לצפייה בטיול ←
        </Link>
      </>
    );
  }

  return (
    <button
      onClick={async () => {
        const severe = severeAmong([citySlug], currentTrip?.days.map((d) => d.citySlug));
        if (severe.length > 0 && !(await confirmSevere(severe))) return;
        addPlace(citySlug, placeId);
        setJustAdded(true);
      }}
      // Quiet on purpose: there is one per place, and the page has one primary button
      className="min-h-9 rounded-full px-3.5 text-xs font-bold text-night ring-1 ring-night/25 transition hover:bg-night hover:text-cream"
    >
      {currentTrip ? `+ הוספה ל״${currentTrip.name}״` : '+ הוספה לטיול חדש'}
    </button>
  );
}

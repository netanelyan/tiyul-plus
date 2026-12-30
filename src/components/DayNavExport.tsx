'use client';

import type { ReactNode } from 'react';
import { NavIcon } from '@/components/trip/icons';
import {
  dayLegs,
  dayTravel,
  isValidNavPoint,
  type DayTravel,
  type NavLeg,
  type NavPoint,
  type TravelMode,
  MAX_POINTS_PER_LEG,
} from '@/lib/trip/mapsExport';
import { trackEvent } from '@/lib/events';

/** How the day is traveled, in words - it has to match what the links below it open */
function describeTravel({ mode, ride, because }: DayTravel, legs: NavLeg[]): string {
  if (mode === 'city') {
    const by = ride === 'taxi' ? 'במונית' : 'בתחבורה ציבורית או במונית';
    const rides = legs.filter((l) => l.mode !== 'walking').length;
    if (rides === legs.length) return by;
    return `ברגל, ${rides === 1 ? 'ובקטע הארוך' : 'ובקטעים הארוכים'} ${by}`;
  }
  if (mode === 'driving') {
    // When the distances decided, say so: the traveler never told us about a car
    if (!because) return 'ברכב';
    return because.kind === 'hop'
      ? `ברכב, כי יש קטע של ${because.km} ק״מ לפחות`
      : `ברכב, כי ביום הזה יש ${because.km} ק״מ לפחות`;
  }
  return because ? `ברגל, ${because.km} ק״מ לפחות בסך הכול` : 'ברגל';
}

const cityLegLabel = (leg: NavLeg): string =>
  leg.mode === 'walking'
    ? `ברגל (${leg.count} נקודות)`
    : `${leg.mode === 'transit' ? 'תחבורה ציבורית' : 'מונית'} אל ${leg.to}`;

/**
 * "Navigate day N in Google Maps" - the day's stops, in the planned order.
 *
 * Three decisions that are the whole difference between this button and the link that was here before:
 *
 * 1. **It says what it will do before you click** - how many stops, on foot, by car, or
 *    on foot with a ride for the long hops.
 *    A button that opens another app has to be predictable.
 * 2. **A long day is split into legs, visibly.** Google accepts at most nine
 *    waypoints, and the previous version simply lost the excess silently.
 * 3. **The starting point is the lodging, if there is one** - that is what a real day
 *    looks like, and it is stated explicitly that the route starts from the hotel so
 *    it is not a surprising change.
 *
 * Mobile: a full-width button with a real touch height; on iOS and Android the link
 * opens in the Maps app itself. Ordinary RTL - the text is Hebrew and the URL is
 * inside the href.
 */
export default function DayNavExport({
  dayNumber,
  stops,
  start,
  mode: statedMode,
  children,
}: {
  dayNumber: number;
  /** The day's stops, in order */
  stops: NavPoint[];
  /** The lodging in this city, if it has a verified location */
  start?: NavPoint | null;
  /** From the traveler's car preference; the day's distances can still turn walking into driving */
  mode: TravelMode;
  /** Whatever else can be done with the day: sits first in the same row */
  children?: ReactNode;
}) {
  const points: NavPoint[] = start ? [start, ...stops] : stops;
  const row = 'mt-2 flex flex-wrap items-center gap-x-5 gap-y-1 border-t border-night/10 pt-2';
  if (points.length === 0) return children ? <div className={row}>{children}</div> : null;

  /*
    How many points will actually enter the navigation - `googleMapsLegs` silently
    filters out an invalid coordinate (`isValidNavPoint`), and that is exactly this bug
    in a smaller version: "5 points" in the label when only 4 really made it into the
    route. Precisely the same point as placeMapUrl - a link or route that "works" while
    silently omitting a stop is worse than a message that says so openly.
  */
  const excluded = points.length - points.filter(isValidNavPoint).length;
  const travel = dayTravel(points, statedMode);
  const legs = dayLegs(points, travel);

  if (legs.length === 0) {
    /*
      Two entirely different situations lead to the same legs.length === 0, and they
      need to be distinguished: a day with only one stop (excluded === 0) is the most
      ordinary state there is - there is nothing to build a route from, and nothing here
      to report. A day where some stop was excluded (excluded > 0) is a real data gap
      that should be seen, not vanish exactly as the button used to vanish.
    */
    return (
      <div className={row}>
        {children}
        {excluded > 0 && (
          <p className="text-xs font-medium text-night/65">
            אין עדיין מספיק עצירות עם מיקום מאומת כדי לבנות ניווט ליום הזה
          </p>
        )}
      </div>
    );
  }

  const modeLabel = describeTravel(travel, legs);
  const isCityDay = travel.mode === 'city';
  const navigable = points.length - excluded;
  const summary = `${navigable} נקודות · ${modeLabel}${start ? ' · מתחיל מהלינה' : ''}`;
  const excludedNote =
    excluded > 0
      ? ` · ${excluded} ${excluded === 1 ? 'עצירה אחת לא נכללה' : 'עצירות לא נכללו'} כי אין להן מיקום מאומת`
      : '';

  const link = (leg: NavLeg, label: ReactNode) => (
    <a
      key={leg.url}
      href={leg.url}
      target="_blank"
      rel="noreferrer"
      onClick={() => trackEvent('maps')}
      className="inline-flex min-h-10 items-center gap-1.5 text-sm font-semibold text-night/75 transition hover:text-sunset-deep"
    >
      <NavIcon /> {label}
    </a>
  );

  return (
    <div className={row}>
      {children}
      {legs.length === 1
        ? link(legs[0], `ניווט ליום ${dayNumber} ב-Google Maps`)
        : legs.map((leg, i) =>
            link(
              leg,
              isCityDay ? `ניווט ${i + 1}: ${cityLegLabel(leg)}` : `ניווט · קטע ${i + 1} מתוך ${legs.length} (${leg.count} נקודות)`,
            ),
          )}
      <p className="w-full text-xs font-medium text-night/65">
        {legs.length === 1 || isCityDay
          ? `${summary}${excludedNote}`
          : `${summary} · Google Maps מגבילה ${MAX_POINTS_PER_LEG} נקודות בניווט אחד, ולכן היום מחולק לקטעים רצופים${excludedNote}`}
      </p>
    </div>
  );
}

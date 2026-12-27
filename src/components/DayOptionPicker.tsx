'use client';

import type { Destination } from '@/lib/types';
import type { Trip, TripDay } from '@/lib/trip/types';
import { dayChoice, placesForOption, withOptionNote } from '@/lib/trip/dayOptions';

/**
 * "Montserrat, or Girona": the options of a day that is a choice. Picking one
 * replaces the option's stops, and everything else on the screen follows.
 * Renders nothing on an ordinary day.
 */
export default function DayOptionPicker({
  trip,
  day,
  dest,
  dayNumber,
  disabled,
  title,
  onPick,
}: {
  trip: Trip;
  day: TripDay;
  dest: Destination;
  dayNumber: number;
  disabled?: boolean;
  title?: string;
  onPick: (day: TripDay) => void;
}) {
  const choice = dayChoice(day, dest);
  if (!choice) return null;
  return (
    <div role="group" aria-label={`אפשרויות ליום ${dayNumber}`} className="mt-3 print:hidden">
      <p className="text-xs font-semibold text-night/70">בוחרים אפשרות אחת ליום הזה</p>
      <div className="mt-1.5 flex flex-wrap gap-2">
        {choice.options.map((o, i) => {
          const on = i === choice.chosen;
          return (
            <button
              key={o.label}
              type="button"
              aria-pressed={on}
              disabled={disabled}
              title={title}
              onClick={() => {
                if (on) return;
                const placeIds = placesForOption(trip, day, choice.options, o);
                onPick(withOptionNote({ ...day, placeIds }, dest));
              }}
              className={`min-h-11 rounded-full px-4 py-2 text-sm font-semibold ring-1 transition disabled:opacity-60 ${
                on
                  ? 'bg-night text-cream ring-night'
                  : 'bg-shell text-night/75 ring-night/15 hover:ring-night/35'
              }`}
            >
              {o.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}

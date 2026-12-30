'use client';

import type { Place } from '@/lib/types';
import { categoryMeta } from '@/lib/categories';
import { hePrefix } from '@/lib/hebrew';
import { formatHebrewDate } from '@/lib/trip/dates';
import { isoDay } from '@/lib/offline/online';
import { ZoomablePhoto } from '@/components/PhotoLightbox';
import Menu from './Menu';
import { ChevronIcon, DownIcon, TrashIcon, UpIcon } from './icons';

/**
 * One stop of a day: a photo, a name and two lines. A tap opens the whole text and what can be
 * done with the stop.
 *
 * Every stop used to show its full description and a menu of its own, so a four-day trip was
 * nineteen paragraphs and nineteen menus, and the plan itself (what, in which order) had to be
 * dug out of them. The actions are words here rather than a "..." because by the time the row is
 * open there is room to say what each one does.
 */
export default function StopRow({
  place,
  number,
  open,
  onToggle,
  offline,
  kosherSavedOn,
  onUp,
  onDown,
  moveTargets,
  onRemove,
}: {
  place: Place;
  number: number;
  open: boolean;
  onToggle: () => void;
  offline: boolean;
  /** Offline, a kosher stop says when its data was saved */
  kosherSavedOn: number | null;
  /** Unset on the first and the last stop, which have nowhere to go */
  onUp?: () => void;
  onDown?: () => void;
  moveTargets: { label: string; onClick: () => void }[];
  onRemove: () => void;
}) {
  const meta = categoryMeta[place.category];
  const bodyId = `stop-${place.id}-body`;
  return (
    <li className="border-t border-night/10 first:border-t-0">
      <div className="flex gap-4 py-3.5">
        <div className="relative shrink-0 self-start">
          <ZoomablePhoto place={place} className="h-16 w-16 sm:h-[4.5rem] sm:w-[4.5rem]" />
          {/* The number and colour of this stop's pin on the map */}
          <span
            className="pointer-events-none absolute -top-1.5 -start-1.5 flex h-5 min-w-5 items-center justify-center rounded-full px-1 text-[11px] font-bold text-white ring-2 ring-cream"
            style={{ backgroundColor: meta.color }}
          >
            {number}
          </span>
        </div>
        <div className="min-w-0 flex-1">
          <button
            type="button"
            onClick={onToggle}
            aria-expanded={open}
            aria-controls={open ? bodyId : undefined}
            className="group flex w-full items-start gap-2 text-start"
          >
            <span className="min-w-0 flex-1">
              <span className="block font-bold leading-snug text-night transition group-hover:text-sunset-deep">
                {place.name}
              </span>
              <span className="mt-0.5 block text-xs font-medium text-night/65">{meta.label}</span>
              {place.description && !open && (
                <span className="mt-1 line-clamp-2 text-sm leading-relaxed text-night/70">
                  {place.description}
                </span>
              )}
            </span>
            <ChevronIcon
              className={`mt-1 h-4 w-4 text-night/65 transition-transform group-hover:text-night ${open ? 'rotate-180' : ''}`}
            />
          </button>
          {open && (
            <div id={bodyId} className="pb-1 pt-1.5">
              {place.description && (
                <p className="text-sm leading-relaxed text-night/75">{place.description}</p>
              )}
              {!offline && (
                <div
                  role="group"
                  aria-label={`פעולות ${hePrefix('ל', place.name)}`}
                  className="mt-3 flex flex-wrap items-center gap-2"
                >
                  {onUp && (
                    <button type="button" onClick={onUp} className={ACTION}>
                      <UpIcon /> למעלה
                    </button>
                  )}
                  {onDown && (
                    <button type="button" onClick={onDown} className={ACTION}>
                      <DownIcon /> למטה
                    </button>
                  )}
                  {moveTargets.length > 0 && (
                    <Menu
                      ariaLabel={`העברת ${place.name} ליום אחר`}
                      label="ליום אחר"
                      buttonClassName={ACTION}
                      items={moveTargets}
                    />
                  )}
                  <button type="button" onClick={onRemove} className={`${ACTION} text-sunset-deep`}>
                    <TrashIcon /> הסרה
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/*
        Kashrut + offline = the date must be on screen. Shown only on kosher stops, and only
        offline: this is not a general note but a precise warning about the one item where
        "stale" can be unsafe and not merely out of date. Outside the opened part on purpose.
      */}
      {offline && place.category.startsWith('kosher') && kosherSavedOn !== null && (
        <p className="mb-3 rounded-lg bg-night/5 px-2.5 py-1.5 text-xs font-semibold text-night/70">
          מידע הכשרות נשמר במכשיר ב־{formatHebrewDate(isoDay(kosherSavedOn), { year: true })}
          <span className="font-medium text-night/65"> · לוודא מול המקום</span>
        </p>
      )}
    </li>
  );
}

const ACTION =
  'inline-flex min-h-10 items-center gap-1.5 rounded-full px-3.5 text-sm font-semibold text-night/75 ring-1 ring-night/15 transition hover:text-night hover:ring-night/35';

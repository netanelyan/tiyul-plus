'use client';

import type { KeyboardEvent } from 'react';
import type { TripTab } from '@/lib/trip/tripTabs';

const TABS: { id: TripTab; label: string }[] = [
  { id: 'plan', label: 'המסלול' },
  { id: 'prep', label: 'הכנות לטיול' },
  { id: 'share', label: 'חברים ושיתוף' },
];

/** The three parts of the trip screen. See lib/trip/tripTabs.ts for why there are three. */
export default function TripTabs({
  tab,
  onTab,
  openBookings,
}: {
  tab: TripTab;
  onTab: (tab: TripTab) => void;
  /** Things marked as still to book, shown on the tab where they are booked */
  openBookings: number;
}) {
  // Arrow keys follow the reading direction: left is forward in Hebrew
  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const step = e.key === 'ArrowLeft' ? 1 : e.key === 'ArrowRight' ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    const i = TABS.findIndex((x) => x.id === tab);
    const next = TABS[(i + step + TABS.length) % TABS.length];
    onTab(next.id);
    document.getElementById(`trip-tab-${next.id}`)?.focus();
  };
  return (
    <div
      role="tablist"
      aria-label="חלקי הטיול"
      onKeyDown={onKey}
      className="flex min-w-0 gap-6 border-b border-night/15 print:hidden sm:gap-8 lg:col-start-1 lg:row-start-1"
    >
      {TABS.map((x) => {
        const on = x.id === tab;
        return (
          <button
            key={x.id}
            id={`trip-tab-${x.id}`}
            type="button"
            role="tab"
            aria-selected={on}
            aria-controls={`trip-part-${x.id}`}
            tabIndex={on ? 0 : -1}
            onClick={() => onTab(x.id)}
            className={`-mb-px flex min-h-11 items-center gap-1.5 whitespace-nowrap border-b-2 pb-1 text-[15px] transition ${
              on
                ? 'border-sunset font-bold text-night'
                : 'border-transparent font-semibold text-night/65 hover:text-night'
            }`}
          >
            {x.label}
            {x.id === 'prep' && openBookings > 0 && (
              <span
                aria-label={`${openBookings} פתוחים`}
                className="flex h-5 min-w-5 items-center justify-center rounded-full bg-sunset/15 px-1.5 text-xs font-bold text-sunset-deep"
              >
                {openBookings}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

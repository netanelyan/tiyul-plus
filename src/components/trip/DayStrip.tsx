'use client';

import { useEffect, useRef, type ReactNode } from 'react';
import Flag from '@/components/Flag';

/**
 * The days of the trip on one line that stays in view: each city once, its days as numbers.
 *
 * The line scrolls sideways rather than wrapping, so a three-week trip costs the plan the same
 * height as a weekend. `action` sits outside the scrolling part, because it opens a list and a
 * scrolling box would cut that list off.
 */
export default function DayStrip({
  cities,
  activeId,
  onPick,
  action,
}: {
  cities: { key: string; name: string; flag?: string; days: { id: string; number: number; label: string }[] }[];
  activeId: string | null;
  onPick: (dayId: string) => void;
  action: ReactNode;
}) {
  const scroller = useRef<HTMLDivElement>(null);

  // Keep the day being read in sight. Moves the line only, never the page.
  useEffect(() => {
    const box = scroller.current;
    const el = box?.querySelector<HTMLElement>('[aria-current="true"]');
    if (!box || !el) return;
    const b = box.getBoundingClientRect();
    const r = el.getBoundingClientRect();
    if (r.left >= b.left && r.right <= b.right) return;
    box.scrollBy({ left: r.left + r.width / 2 - (b.left + b.width / 2) });
  }, [activeId]);

  return (
    <div className="sticky top-16 z-20 -mx-4 flex items-center gap-2 border-b border-night/10 bg-cream px-4 py-2 lg:top-[60px] lg:mx-0 lg:px-0">
      <div ref={scroller} className="no-scrollbar flex min-w-0 flex-1 items-center gap-4 overflow-x-auto">
        {cities.map((c) => (
          <div key={c.key} role="group" aria-label={c.name} className="flex shrink-0 items-center gap-1">
            <span className="flex items-center gap-1.5 pe-1.5 text-sm font-semibold text-night/70">
              <Flag flag={c.flag} label={c.name} size="sm" />
              {c.name}
            </span>
            {c.days.map((d) => {
              const active = d.id === activeId;
              return (
                <button
                  key={d.id}
                  type="button"
                  onClick={() => onPick(d.id)}
                  aria-label={d.label}
                  aria-current={active ? 'true' : undefined}
                  className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-sm font-bold transition ${
                    active ? 'bg-night text-cream' : 'text-night/70 hover:bg-night/5 hover:text-night'
                  }`}
                >
                  {d.number}
                </button>
              );
            })}
          </div>
        ))}
      </div>
      {action}
    </div>
  );
}

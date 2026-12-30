'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';

/**
 * A small menu: one button that opens a list of actions.
 *
 * Built to shrink the trip screen. The measurement that led to it: 54 clickable
 * controls on the first screen at 1440 and 32 at 390, with no ranking between
 * them - which is what made the founder describe the screen as "flying an
 * aeroplane". The menu holds the actions a first-time traveller does not need,
 * without removing them.
 *
 * A real button and not hover: hover does not exist on touch, and keyboard
 * navigation must reach every action. No new dependency - the same approach as
 * the dropdown in PromptChips.
 */
export default function Menu({
  label,
  ariaLabel,
  icon,
  items,
  compact = false,
  chip = false,
  chipActive = false,
  buttonClassName,
}: {
  label: ReactNode;
  ariaLabel: string;
  icon?: ReactNode;
  compact?: boolean;
  /** Looks like a preference chip rather than an action button */
  chip?: boolean;
  chipActive?: boolean;
  /** Replaces the button's look, for a menu that sits in a row of other buttons */
  buttonClassName?: string;
  items: {
    label: string;
    onClick: () => void;
    icon?: ReactNode;
    danger?: boolean;
    disabled?: boolean;
    /** Ticked as the current value */
    selected?: boolean;
    /** A separator rule above it - for destructive actions */
    separated?: boolean;
  }[];
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const usable = items.filter((it) => !it.disabled);
  if (usable.length === 0) return null;

  return (
    <div ref={ref} className="relative">
      <button
        onClick={() => setOpen((v) => !v)}
        aria-label={ariaLabel}
        aria-expanded={open}
        aria-haspopup="menu"
        title={ariaLabel}
        className={
          buttonClassName ??
          (compact
            ? 'flex h-10 w-10 items-center justify-center rounded-full text-night/65 transition hover:bg-night/5 hover:text-night'
            : chip
              ? `min-h-10 rounded-full px-4 text-sm font-semibold ring-1 transition ${
                  chipActive
                    ? 'bg-night text-cream ring-night'
                    : 'text-night/75 ring-night/15 hover:text-night hover:ring-night/35'
                }`
              : 'inline-flex items-center gap-1.5 rounded-xl bg-shell px-3.5 py-2 text-sm font-semibold text-night ring-1 ring-night/15 transition hover:bg-night/5 hover:ring-night/30')
        }
      >
        {icon && <span className="opacity-80">{icon}</span>}
        {label}
      </button>
      {open && (
        <div
          role="menu"
          className="absolute end-0 z-30 mt-1 min-w-[12rem] overflow-hidden rounded-xl bg-shell py-1 shadow-pop ring-1 ring-night/15"
        >
          {usable.map((it, i) => (
            <div key={it.label}>
              {it.separated && i > 0 && <div className="my-1 border-t border-night/10" />}
              <button
                role="menuitem"
                onClick={() => {
                  setOpen(false);
                  it.onClick();
                }}
                className={`flex w-full items-center gap-2 px-3.5 py-2 text-start text-sm font-semibold transition ${
                  it.danger
                    ? 'text-sunset-deep hover:bg-sunset/10'
                    : it.selected
                      ? 'bg-sunset/10 text-sunset-deep'
                      : 'text-night/80 hover:bg-night/5 hover:text-night'
                }`}
              >
                {it.icon && <span className="opacity-70">{it.icon}</span>}
                {it.label}
                {it.selected && (
                  <span aria-hidden className="ms-auto text-xs">
                    ✓
                  </span>
                )}
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

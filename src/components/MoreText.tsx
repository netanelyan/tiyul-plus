'use client';

import { useState } from 'react';

/**
 * A paragraph that shows its first lines on a phone and the rest on a tap. From `sm` up it is
 * whole, unless `long` texts are cut there too (a plan's stops, where the list matters more).
 *
 * The whole text is in the served HTML either way. Whether to cut is decided by length and not by
 * measuring, so the page does not move after it loads, and a text that is not cut never shows a
 * button that does nothing. The button sits at the end of the last line, fading into the page's cream.
 */
const CUTS = {
  2: { over: 100, clamp: 'line-clamp-2' },
  3: { over: 170, clamp: 'line-clamp-3' },
} as const;
/** Three lines of the plan column on a desktop */
const OVER_ON_DESKTOP = 270;

export default function MoreText({
  text,
  about,
  lines = 2,
  cutOnDesktop = false,
  className = '',
}: {
  text: string;
  /** What the text is about, so a screen reader hears more than "read more" */
  about: string;
  lines?: keyof typeof CUTS;
  cutOnDesktop?: boolean;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const { over, clamp } = CUTS[lines];
  const cut = text.length > over;
  const desktop = cutOnDesktop && text.length > OVER_ON_DESKTOP;
  return (
    <div className={`relative ${className}`}>
      <p className={cut && !open ? `${clamp} ${desktop ? 'sm:line-clamp-3' : 'sm:line-clamp-none'}` : undefined}>
        {text}
      </p>
      {cut && (
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          aria-label={open ? `פחות על ${about}` : `עוד על ${about}`}
          className={`font-semibold text-sunset-deep underline-offset-4 before:absolute before:-inset-x-4 before:-inset-y-3 hover:underline ${
            open ? 'relative mt-1' : 'absolute bottom-0 end-0 bg-gradient-to-r from-cream from-65% to-transparent ps-6'
          } ${desktop ? '' : 'sm:hidden'}`}
        >
          {open ? 'פחות' : '… עוד'}
        </button>
      )}
    </div>
  );
}

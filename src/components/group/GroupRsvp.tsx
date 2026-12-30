'use client';

import type { GroupRsvp as Rsvp } from '@/lib/trip/groupClient';

const OPTIONS: { value: Rsvp['status']; label: string; on: string }[] = [
  { value: 'going', label: 'מגיעים', on: 'bg-lagoon-deep text-cream ring-lagoon-deep' },
  { value: 'maybe', label: 'אולי', on: 'bg-zest text-night ring-zest' },
  { value: 'no', label: 'לא הפעם', on: 'bg-night text-cream ring-night' },
];

/**
 * Who is actually coming.
 *
 * Deliberately the smallest of the four planning pieces - most groups know who is
 * in before the link is sent, so it earns one row and no more. Its real job is the
 * headcount the organiser needs when booking, which is why the counts are shown
 * even to members: "4 going" changes how people answer.
 */
export default function GroupRsvp({
  rsvp,
  myId,
  onSet,
  disabled,
}: {
  rsvp: Rsvp[];
  myId: string | null;
  onSet?: (status: Rsvp['status']) => void;
  disabled?: boolean;
}) {
  const mine = rsvp.find((r) => r.member_id === myId)?.status;
  const count = (s: Rsvp['status']) => rsvp.filter((r) => r.status === s).length;

  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
      <span className="text-sm font-medium text-night/70">
        מגיעים: {count('going')}
        {count('maybe') > 0 && ` · אולי: ${count('maybe')}`}
        {count('no') > 0 && ` · לא הפעם: ${count('no')}`}
      </span>
      {onSet && (
        <span className="flex flex-wrap gap-2">
          {OPTIONS.map((o) => (
            <button
              key={o.value}
              onClick={() => onSet(o.value)}
              disabled={disabled}
              aria-pressed={mine === o.value}
              className={`min-h-11 rounded-full px-4 text-sm font-bold ring-1 transition active:scale-95 ${
                mine === o.value ? o.on : 'text-night/75 ring-night/15 hover:text-night hover:ring-night/40'
              }`}
            >
              {o.label}
            </button>
          ))}
        </span>
      )}
    </div>
  );
}

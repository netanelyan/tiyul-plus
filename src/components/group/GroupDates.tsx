'use client';

import { bestDays, tallyDates } from '@/lib/trip/dateOverlap';
import { formatHebrewDate } from '@/lib/trip/dates';
import type { GroupDateVote } from '@/lib/trip/groupClient';

/**
 * "Which day works for everyone" - the question groups actually fail on.
 *
 * Two roles, one component. A member taps yes/no per candidate day; the organiser
 * sees the tally and who is blocking. The arithmetic is in `dateOverlap.ts` and
 * tested there, because the organiser books flights on the number it prints.
 *
 * **A day nobody answered is shown as unanswered, never as agreed.** That is the
 * whole reason `pending` exists as a separate count rather than being folded into
 * either side.
 */
export default function GroupDates({
  options,
  votes,
  memberIds,
  myId,
  onMark,
  disabled,
}: {
  options: string[];
  votes: GroupDateVote[];
  memberIds: string[];
  myId: string | null;
  onMark?: (day: string, ok: boolean) => void;
  disabled?: boolean;
}) {
  if (options.length === 0) return null;

  const tallies = tallyDates(options, memberIds, votes);
  const best = bestDays(tallies, 1)[0];
  const mine = new Map(votes.filter((v) => v.member_id === myId).map((v) => [v.day, v.ok]));

  return (
    <div>
      {best && (
        <p className="text-sm font-medium text-night/70">
          {best.everyone ? (
            <>
              <b className="text-night">{formatHebrewDate(best.day, { weekday: true })}</b> מתאים לכולם
            </>
          ) : (
            <>
              הכי מתאים כרגע: <b className="text-night">{formatHebrewDate(best.day, { weekday: true })}</b> ·{' '}
              {best.yes} מתוך {memberIds.length}
              {best.pending > 0 && ` (${best.pending} עוד לא ענו)`}
            </>
          )}
        </p>
      )}

      <ul className="mt-3 border-t border-night/15">
        {tallies.map((t) => {
          const my = mine.get(t.day);
          return (
            <li
              key={t.day}
              className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-night/15 py-3"
            >
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-semibold text-night">
                  {formatHebrewDate(t.day, { weekday: true })}
                </span>
                <span className="block text-sm text-night/70">
                  יכולים: {t.yes} · לא: {t.no}
                  {t.pending > 0 && ` · לא ענו: ${t.pending}`}
                </span>
              </span>
              {onMark && (
                <span className="flex gap-2">
                  <button
                    onClick={() => onMark(t.day, true)}
                    disabled={disabled}
                    aria-pressed={my === true}
                    aria-label={`מתאים לי · ${formatHebrewDate(t.day, { weekday: true })}`}
                    className={`min-h-11 min-w-14 rounded-full px-4 text-sm font-bold ring-1 transition active:scale-95 ${
                      my === true
                        ? 'bg-lagoon-deep text-cream ring-lagoon-deep'
                        : 'text-night/75 ring-night/15 hover:text-night hover:ring-night/40'
                    }`}
                  >
                    מתאים
                  </button>
                  <button
                    onClick={() => onMark(t.day, false)}
                    disabled={disabled}
                    aria-pressed={my === false}
                    aria-label={`לא מתאים לי · ${formatHebrewDate(t.day, { weekday: true })}`}
                    className={`min-h-11 min-w-14 rounded-full px-4 text-sm font-bold ring-1 transition active:scale-95 ${
                      my === false
                        ? 'bg-night text-cream ring-night'
                        : 'text-night/75 ring-night/15 hover:text-night hover:ring-night/40'
                    }`}
                  >
                    לא
                  </button>
                </span>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

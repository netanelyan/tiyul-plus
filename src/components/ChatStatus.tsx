'use client';

import { useEffect, useState } from 'react';
import type { TripChat } from '@/lib/trip/useTripChat';
import { turnPhase, type TurnPhase } from '@/lib/trip/chatTurn';
import { OFFLINE_HINT, useOnline } from '@/lib/offline/online';
import TextShimmerWave from '@/components/TextShimmerWave';

/** Under this a running clock is noise; past it, it is the only thing that moves. */
const SHOW_CLOCK_AFTER_SEC = 4;

/**
 * What the agent is doing, and for how long.
 *
 * The status itself comes from the server and names a tool that is really running, so it can stand
 * still for twenty seconds during one long step. The clock is what says "not stuck" in that time,
 * without inventing steps to fill it. It is hidden from screen readers, which would otherwise be
 * read a number every second.
 */
export function WorkingLine({ status, since }: { status: string | null; since: number | null }) {
  const [sec, setSec] = useState(0);
  useEffect(() => {
    if (since === null) return;
    const id = setInterval(() => setSec(Math.floor((Date.now() - since) / 1000)), 1000);
    return () => clearInterval(id);
  }, [since]);
  return (
    <span className="inline-flex items-baseline gap-2">
      <span role="status">
        <TextShimmerWave>{status ?? 'שולח את ההודעה…'}</TextShimmerWave>
      </span>
      {sec >= SHOW_CLOCK_AFTER_SEC && (
        <span aria-hidden dir="ltr" className="text-xs tabular-nums text-night/65">
          {Math.floor(sec / 60)}:{String(sec % 60).padStart(2, '0')}
        </span>
      )}
    </span>
  );
}

/** Sends the unanswered message again. After a 429 it counts down first, as a tap only extends it. */
export function RetryButton({
  chat,
  onRetry,
  className = '',
}: {
  chat: TripChat;
  onRetry?: () => void;
  className?: string;
}) {
  const offline = !useOnline();
  const retryAt = chat.failure?.retryAt ?? null;
  // null = a wait that has not been measured yet, so the first paint is not a tappable button
  const [left, setLeft] = useState<number | null>(null);
  useEffect(() => {
    if (retryAt === null) return;
    const tick = () => setLeft(Math.max(0, Math.ceil((retryAt - Date.now()) / 1000)));
    const first = setTimeout(tick, 0);
    const id = setInterval(tick, 1000);
    return () => {
      clearTimeout(first);
      clearInterval(id);
    };
  }, [retryAt]);

  if (!chat.failure?.canRetry || !chat.retry) return null;
  const waiting = retryAt !== null && left !== 0;
  return (
    <button
      type="button"
      onClick={() => {
        chat.retry?.();
        onRetry?.();
      }}
      disabled={offline || waiting}
      title={offline ? OFFLINE_HINT : undefined}
      className={`min-h-[44px] rounded-xl bg-sunset px-5 py-2.5 text-sm font-bold text-cream transition enabled:hover:bg-sunset-deep disabled:cursor-not-allowed disabled:opacity-40 ${className}`}
    >
      {waiting && left ? `אפשר לשלוח שוב בעוד ${left} שנ׳` : 'לשלוח שוב'}
    </button>
  );
}

const TRIP_WILL_SHOW = 'כשהמסלול ייבנה הוא יופיע כאן, עם הימים, העצירות והמפה.';

const NEW_TRIP: Record<TurnPhase, { badge: string; title: string; body: string; open: string }> = {
  idle: {
    badge: 'עוד אין מסלול',
    title: 'עוד אין מסלול',
    body: 'כותבים לסוכן לאן, לכמה ימים ומי נוסע.',
    open: 'לכתוב לסוכן',
  },
  working: {
    badge: 'הסוכן עובד על זה…',
    title: 'הסוכן עובד על הבקשה שלכם',
    body: TRIP_WILL_SHOW,
    open: 'לשיחה',
  },
  question: {
    badge: 'מחכה לתשובה שלכם',
    title: 'הסוכן שאל אתכם שאלה',
    body: `עונים לו בשיחה. ${TRIP_WILL_SHOW}`,
    open: 'לענות לסוכן',
  },
  answered: {
    badge: 'עוד אין מסלול',
    title: 'הסוכן ענה לכם',
    body: `ממשיכים איתו בשיחה. ${TRIP_WILL_SHOW}`,
    open: 'לשיחה',
  },
  failed: {
    badge: 'לא הגיעה תשובה',
    title: 'ההודעה שלכם לא קיבלה תשובה',
    body: '',
    open: 'לשיחה',
  },
};

export const newTripBadge = (chat: TripChat) =>
  NEW_TRIP[turnPhase(chat.messages, chat.loading || chat.streaming)].badge;

/**
 * What stands where the itinerary will be, until there is one. It says who is waiting for whom:
 * it used to read "the agent is building the trip" also while the agent waited for an answer, and
 * after a request that had failed.
 */
export function NewTripStatus({ chat, onOpenChat }: { chat: TripChat; onOpenChat: () => void }) {
  const phase = turnPhase(chat.messages, chat.loading || chat.streaming);
  const { title, body, open } = NEW_TRIP[phase];
  return (
    <div className="rounded-2xl border-2 border-dashed border-night/15 p-6 text-center">
      <div aria-hidden className="text-2xl">
        🗺️
      </div>
      <div className="mt-2 font-bold text-night/70">{title}</div>
      <p className="mt-1.5 text-sm leading-relaxed text-night/65">
        {phase === 'failed' ? chat.failure?.message : body}
      </p>
      <div className="mt-3 flex flex-wrap justify-center gap-2">
        <RetryButton chat={chat} />
        {/* From lg the conversation is already on screen, beside this */}
        <button
          type="button"
          onClick={onOpenChat}
          className="min-h-[44px] rounded-xl bg-shell px-5 py-2.5 text-sm font-bold text-night ring-1 ring-night/15 transition hover:ring-night/30 lg:hidden"
        >
          {open}
        </button>
      </div>
    </div>
  );
}

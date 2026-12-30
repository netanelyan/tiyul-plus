'use client';

import { useEffect, useRef, useState } from 'react';
import type { Destination, Place, ReplyPhoto } from '@/lib/types';
import type { TripChat } from '@/lib/trip/useTripChat';
import { fileToChatImage, IMAGE_ACCEPT } from '@/lib/trip/imageAttach';
import { ClipIcon } from '@/components/trip/icons';
import CatalogImage from '@/components/CatalogImage';
import { cachedCity, fetchCities } from '@/lib/trip/cityData';
import PlacesMap from '@/components/PlacesMap';
import ThinkingIndicator from '@/components/ThinkingIndicator';
import { RetryButton, WorkingLine } from '@/components/ChatStatus';
import BookingSearchCardView from '@/components/BookingSearchCard';
import { OFFLINE_HINT, useOnline } from '@/lib/offline/online';

/**
 * The agent conversation panel - presentational only. The state lives in
 * useTripChat inside TripWorkspace, so exactly the same conversation is
 * rendered both in the desktop column and in the mobile drawer: a message
 * sent from here updates the same Trip drawn on the map and the itinerary.
 */

/**
 * The small map under a message draws a city the agent mentioned, so it
 * needs that city's data - but **without importing the catalog**, which is
 * exactly why `/chat` dropped 492kB compressed. It takes from the
 * `cityData` cache (the trip's cities are already there), and if the city
 * has not been loaded yet - it loads itself.
 */
function useCity(slug: string): Destination | undefined {
  const [, bump] = useState(0);
  const cached = cachedCity(slug);
  useEffect(() => {
    if (cachedCity(slug)) return;
    let alive = true;
    void fetchCities([slug]).then(() => alive && bump((n) => n + 1));
    return () => {
      alive = false;
    };
  }, [slug]);
  return cached;
}

/** Renders basic **bold** without libraries */
function renderText(text: string) {
  return text.split('\n').map((line, i) => (
    <p key={i} className="min-h-[0.5em]">
      {line.split(/(\*\*[^*]+\*\*)/g).map((part, j) =>
        part.startsWith('**') && part.endsWith('**') ? (
          <strong key={j}>{part.slice(2, -2)}</strong>
        ) : (
          <span key={j}>{part}</span>
        ),
      )}
    </p>
  ));
}

/**
 * The photographs of places a reply named. Everything here is built on the
 * server (`lib/server/replyPhotos.ts`) - name, city, photo URL and link - so
 * this renders and does not resolve: no catalog import, no extra fetch.
 *
 * A card whose photo fails to load removes itself. Five URLs in the catalog are
 * known dead and a broken-image icon beside a recommendation looks like a
 * broken product, so the honest fallback here is one card fewer.
 */
function ReplyPhotos({ photos }: { photos: ReplyPhoto[] }) {
  const [broken, setBroken] = useState<string[]>([]);
  const shown = photos.filter((p) => !broken.includes(p.id));
  if (shown.length === 0) return null;
  return (
    <ul className="mt-3 flex flex-wrap gap-2">
      {shown.map((p) => (
        <li key={p.id} className="min-w-[7.5rem] flex-1 basis-32">
          <a
            href={p.href}
            className="group block overflow-hidden rounded-xl bg-shell ring-1 ring-night/10 transition hover:ring-sunset/40"
          >
            <span className="relative block h-20 w-full overflow-hidden">
              <CatalogImage
                src={p.photo}
                alt={p.name}
                sizes="160px"
                onError={() => setBroken((b) => (b.includes(p.id) ? b : [...b, p.id]))}
                className="transition group-hover:scale-[1.03]"
              />
            </span>
            <span className="block px-2 py-1.5">
              <span className="block truncate text-xs font-bold text-night">{p.name}</span>
              <span className="block truncate text-[0.7rem] font-semibold text-night/65">
                {p.cityName}
              </span>
            </span>
          </a>
        </li>
      ))}
    </ul>
  );
}

function MessageMap({ slug, placeIds }: { slug: string; placeIds: string[] }) {
  const dest = useCity(slug);
  if (!dest) return null;
  const places = placeIds
    .map((id) => dest.places.find((p) => p.id === id))
    .filter((p): p is Place => Boolean(p));
  if (places.length === 0) return null;
  return (
    <div className="mt-3 h-48 overflow-hidden rounded-2xl ring-1 ring-night/10">
      <PlacesMap center={dest.center} zoom={dest.zoom} places={places} />
    </div>
  );
}

/** Up to this many changes are shown one by one; a whole trip being built is a dozen and more. */
const MAX_OPEN_ACTIONS = 3;

/**
 * What the agent did to the trip in this reply. One edit is worth reading; the sixteen lines of a
 * trip being built were a wall between the answer and the trip, so they fold into a count.
 */
function ActionList({ actions }: { actions: string[] }) {
  const chips = (
    <div className="mt-3 flex flex-wrap gap-1.5">
      {actions.map((a, k) => (
        <span
          key={k}
          className="rounded-full bg-sunset/10 px-2.5 py-1 text-xs font-semibold text-sunset-deep ring-1 ring-sunset/20"
        >
          ✓ {a}
        </span>
      ))}
    </div>
  );
  if (actions.length <= MAX_OPEN_ACTIONS) return chips;
  return (
    <details className="mt-3">
      <summary className="flex min-h-[44px] cursor-pointer list-none items-center gap-2 rounded-xl bg-sunset/10 px-3 text-xs font-semibold text-sunset-deep ring-1 ring-sunset/20 [&::-webkit-details-marker]:hidden">
        <span>✓ {actions.length} שינויים בטיול</span>
        <span className="ms-auto underline underline-offset-4">פירוט</span>
      </summary>
      {chips}
    </details>
  );
}

// Conversation starters for an existing trip - all are edit actions on the displayed plan
const STARTERS = ['תוסיף לי יום', 'תחליף מקום ביום הזה', 'מה כשר באזור?', 'תעשה לי יום רגוע יותר'];
const DEFAULT_EMPTY_HINT = 'כל שינוי בטיול נעשה כאן. פשוט כותבים מה לשנות, למשל:';
const DEFAULT_CLEAR_CONFIRM = 'לנקות את השיחה? הטיול עצמו יישאר בדיוק כמו שהוא.';

export default function ChatPanel({
  chat,
  className = '',
  autoFocus = false,
  onClose,
  starters = STARTERS,
  emptyHint = DEFAULT_EMPTY_HINT,
  clearConfirmMessage = DEFAULT_CLEAR_CONFIRM,
  headerLabel = 'הסוכן שלכם',
  headerHint = 'כותבים, והתוכנית משתנה',
  placeholder = 'תוסיף יום, תחליף מקום, מה כשר באזור…',
  clearsA11yCorner = true,
  fieldFirst = false,
  onViewTrip,
  tripReady,
}: {
  chat: TripChat;
  className?: string;
  autoFocus?: boolean;
  onClose?: () => void;
  /**
   * Five replaceable texts - so the same component also serves the free
   * conversation page (`/ask`, no trip) without copying it. All optional;
   * the default is exactly the existing wording of the trip conversation.
   */
  starters?: string[];
  emptyHint?: string;
  clearConfirmMessage?: string;
  headerLabel?: string;
  headerHint?: string;
  placeholder?: string;
  /**
   * Keep the composer clear of the accessibility button. On by default, because on /ask the two
   * really do meet; off in the trip screen's sheet, which covers that button - there the space was
   * kept for nothing, and left 138px to write in.
   */
  clearsA11yCorner?: boolean;
  /**
   * For a page that is nothing but the conversation (/ask). Until there is one, the panel is
   * a wide question field with the examples listed under it rather than an empty box with the
   * field at its foot; then it becomes the usual panel at a fixed height. The field also takes
   * the whole width, with its buttons on a line below: on a phone they left it room for two words.
   * It is the same field throughout, so what is being typed and the focus are never lost.
   */
  fieldFirst?: boolean;
  /** Given where the trip is behind this panel: how to get to it. */
  onViewTrip?: () => void;
  tripReady?: { created: string; summary: string };
}) {
  const panelRef = useRef<HTMLElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const { messages, loading, streaming, status, input, setInput, send, clearConversation } = chat;
  const { failure } = chat;
  /** A turn runs until its stream closes, not until its first word */
  const busy = loading || streaming;
  const last = messages[messages.length - 1];
  // An image waiting to be sent (a downscaled data URL) + a short pick error
  const [pending, setPending] = useState<string | null>(null);
  const [imgError, setImgError] = useState<string | null>(null);
  const [reading, setReading] = useState(false);

  const pickImage = async (file: File | undefined) => {
    if (!file) return;
    setImgError(null);
    setReading(true);
    const data = await fileToChatImage(file);
    setReading(false);
    if (!data) {
      setImgError('לא הצלחנו לקרוא את התמונה. נסו צילום מסך או JPG/PNG קטן יותר.');
      return;
    }
    setPending(data);
  };

  /**
   * The agent is the only thing on the site that cannot be served from the
   * cache: a model reply is created on the server fresh every time. No
   * queue, no spinner and no raw error - the composer looks disabled and
   * says in Hebrew that a connection is needed.
   */
  const online = useOnline();
  const offline = !online;

  const submit = () => {
    if (reading || offline || busy || (!input.trim() && !pending)) return;
    const image = pending ?? undefined;
    setPending(null);
    setImgError(null);
    send(input, undefined, image);
  };

  /** The unanswered message goes back to the field, along with anything typed there since. */
  const editFailed = () => {
    const msg = chat.takeBack?.();
    if (!msg) return;
    setInput([msg.content, input].filter((v) => v.trim()).join('\n'));
    if (msg.image) setPending(msg.image);
    inputRef.current?.focus();
  };

  /*
    Follow the conversation down, but never past the first line of the newest reply: a long answer
    used to end scrolled to its last line, and had to be read from the bottom up. Once that line is
    at the top the target stops moving, and the reader can scroll without being pulled back.
  */
  const scrollTargetRef = useRef<number | null>(null);
  useEffect(() => {
    const list = listRef.current;
    if (!list || list.clientHeight === 0) return;
    const bottom = list.scrollHeight - list.clientHeight;
    const reply = list.querySelector<HTMLElement>('[data-last-reply]');
    const replyTop = reply
      ? reply.getBoundingClientRect().top - list.getBoundingClientRect().top + list.scrollTop - 12
      : bottom;
    const target = Math.max(0, Math.min(bottom, replyTop));
    const from = scrollTargetRef.current;
    if (from !== null && Math.abs(from - target) < 2) return;
    scrollTargetRef.current = target;
    const jump = from === null || window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    list.scrollTo({ top: target, behavior: jump ? 'auto' : 'smooth' });
  }, [messages, loading, failure]);

  // Opened with a request already begun: the cursor belongs after it, not before
  useEffect(() => {
    const el = inputRef.current;
    if (autoFocus && el) el.setSelectionRange(el.value.length, el.value.length);
  }, [autoFocus]);

  // The field grows with what is written in it, up to about five lines
  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = 'auto';
    // 0 in the copy of the panel that is not displayed: leave that one at its natural height
    if (el.scrollHeight > 0 && input) el.style.height = `${Math.min(el.scrollHeight, 136)}px`;
  }, [input]);

  const blank = messages.length === 0 && !loading && !failure;
  const opening = fieldFirst && blank;

  return (
    // The display class comes from the caller (hidden lg:flex in the column, flex in the drawer)
    <section
      ref={panelRef}
      tabIndex={-1}
      className={`focus-landing min-h-0 flex-col ${
        opening ? '' : `overflow-hidden rounded-2xl bg-shell ring-1 ring-night/10 ${fieldFirst ? 'h-[70dvh] min-h-[480px]' : ''}`
      } ${className}`}
      aria-label="שיחה עם הסוכן"
    >
      {/*
        The header used to be 12px gray next to the agent label - the
        component that does all the work in the product was both the
        narrowest and the quietest of the three. Now a real heading.
      */}
      <header
        className={`shrink-0 items-center gap-2 border-b border-night/10 px-4 py-3 ${opening ? 'hidden' : 'flex'}`}
      >
        <span className="badge shrink-0 whitespace-nowrap text-base font-bold text-night">
          {headerLabel}
        </span>
        <span className="truncate text-xs font-medium text-night/65">{headerHint}</span>
        <div className="ms-auto flex shrink-0 items-center gap-1">
        {/*
          Clearing the conversation, without touching the trip. Added after
          a traveler got the "conversation too long" message with advice to
          refresh the page - and a refresh cleared nothing, because the
          history loads from localStorage on every load. Until this point
          there was no button that clears a conversation: "new trip" opens a
          different trip and loses the plan, which is an unreasonable price
          just to break free of a stuck conversation.
        */}
        {messages.length > 0 && (
          <button
            onClick={() => {
              if (window.confirm(clearConfirmMessage)) {
                clearConversation();
              }
            }}
            aria-label="ניקוי השיחה"
            disabled={offline}
            title={offline ? OFFLINE_HINT : 'ניקוי השיחה. הטיול נשאר'}
            className="flex h-8 shrink-0 items-center gap-1 rounded-full bg-night/5 px-2.5 text-xs font-semibold text-night/70 transition enabled:hover:bg-night/10 enabled:hover:text-night disabled:cursor-not-allowed disabled:opacity-45"
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="h-3.5 w-3.5" aria-hidden>
              <path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            ניקוי
          </button>
        )}
        {onClose && (
          <button
            onClick={onClose}
            aria-label="סגירת השיחה"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-night/5 text-night/65 transition hover:bg-night/10 hover:text-night"
          >
            ✕
          </button>
        )}
        </div>
      </header>

      {/*
        `justify-center` only when there are no messages: the panel was
        widened to promote the agent, and without this the widening created
        a big empty white area above the composer - the problem we started
        from, in the opposite direction. Once there is a conversation we go
        back to top-down flow.
      */}
      <div
        ref={listRef}
        className={
          opening
            ? 'order-last mt-7'
            : `flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-4 ${
                messages.length === 0 && !loading ? 'justify-center' : ''
              }`
        }
      >
        {messages.length === 0 && !loading && (
          <div>
            <p className={opening ? 'font-bold text-night' : 'text-sm leading-relaxed text-night/75'}>{emptyHint}</p>
            {starters.length > 0 && (
              <div className={opening ? 'mt-2 border-t border-night/15' : 'mt-3 flex flex-wrap gap-1.5'}>
                {starters.map((s) => (
                  <button
                    key={s}
                    onClick={() => send(s)}
                    disabled={offline}
                    title={offline ? OFFLINE_HINT : undefined}
                    className={
                      opening
                        ? 'block min-h-14 w-full border-b border-night/15 py-3 text-start text-base text-night/85 transition enabled:hover:text-sunset-deep disabled:cursor-not-allowed disabled:opacity-45'
                        : 'rounded-full bg-shell px-3 py-1.5 text-xs font-semibold text-night/70 ring-1 ring-sunset/30 transition enabled:hover:bg-sunset/10 enabled:hover:text-night disabled:cursor-not-allowed disabled:opacity-45'
                    }
                  >
                    {s}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        {messages.map((msg, i) => (
          <div
            key={i}
            className={msg.role === 'user' ? 'flex justify-start' : ''}
            data-last-reply={msg.role === 'assistant' && msg === last ? '' : undefined}
          >
            <div
              className={`max-w-[88%] rounded-2xl px-4 py-3 text-sm leading-relaxed ${
                msg.role === 'user'
                  ? 'rounded-tr-md bg-night font-medium text-cream'
                  : 'w-full max-w-full bg-cream text-night'
              }`}
            >
              {msg.image && (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={msg.image}
                  alt="תמונה שצורפה לשיחה"
                  loading="lazy"
                  decoding="async"
                  className={`max-h-56 w-auto rounded-xl object-contain ${msg.content ? 'mb-2' : ''}`}
                />
              )}
              {renderText(msg.content)}
              {/* Still receiving text from the server - without this a stalled message accidentally looks finished */}
              {streaming && msg.role === 'assistant' && i === messages.length - 1 && (
                <ThinkingIndicator label={status ?? undefined} className="text-night/65" />
              )}
              {msg.actions && msg.actions.length > 0 && <ActionList actions={msg.actions} />}
              {msg.photos && msg.photos.length > 0 && <ReplyPhotos photos={msg.photos} />}
              {msg.destinationSlug && msg.placeIds && msg.placeIds.length > 0 && (
                <MessageMap slug={msg.destinationSlug} placeIds={msg.placeIds} />
              )}
              {/*
                A prepared provider search. This is the real answer to a
                lodging/tickets request - the agent says it cannot check
                prices, and the card shows the real ones. All of its content
                is built on the server from the trip, not from the model.
              */}
              {msg.searches?.map((card, k) => (
                <BookingSearchCardView key={`${card.kind}-${card.cityLabel}-${k}`} card={card} />
              ))}
              {/* Quick replies - only on the last message, for non-sensitive questions */}
              {msg.role === 'assistant' &&
                i === messages.length - 1 &&
                !loading &&
                !streaming &&
                msg.quickReplies &&
                msg.quickReplies.length > 0 && (
                  <div className="mt-3 flex flex-wrap gap-2">
                    {msg.quickReplies.map((r) => (
                      <button
                        key={r}
                        onClick={() => send(r)}
                        className="rounded-full bg-shell px-3.5 py-1.5 text-sm font-semibold text-night/75 ring-1 ring-sunset/40 transition hover:bg-sunset/10 hover:text-night"
                      >
                        {r}
                      </button>
                    ))}
                  </div>
                )}
            </div>
          </div>
        ))}
        {loading && (
          <div className="w-fit rounded-2xl bg-cream px-4 py-3 text-sm font-medium text-night">
            {/*
              The status text itself carries the animation here, rather than
              standing still next to three dots. It is real progress - every
              line comes from a tool that actually ran - so it deserves to be
              the thing being read.
            */}
            <WorkingLine status={status} since={chat.workingSince ?? null} />
          </div>
        )}
        {/*
          Not a reply from the agent, because it is not one: written into the conversation it was
          sent back to the model as something it had said, and it had nowhere to put a button.
        */}
        {failure && (
          <div
            role="alert"
            className="rounded-2xl bg-sunset/10 px-4 py-3 text-sm leading-relaxed text-night ring-1 ring-sunset/25"
          >
            <p className="font-semibold">{failure.message}</p>
            <div className="mt-3 flex flex-wrap gap-2">
              {/* The button is gone once pressed; the panel takes the focus it held */}
              <RetryButton
                chat={chat}
                onRetry={() => panelRef.current?.focus({ preventScroll: true })}
              />
              <button
                type="button"
                onClick={editFailed}
                className="min-h-[44px] rounded-xl bg-shell px-4 py-2.5 text-sm font-bold text-night ring-1 ring-night/15 transition hover:ring-night/30"
              >
                לערוך את ההודעה
              </button>
            </div>
          </div>
        )}
      </div>

      {/*
        The way to the trip, outside the scrolling text so it is in sight wherever the reply was
        left. It stays for as long as the last answer is the one that changed the trip.
      */}
      {onViewTrip && !busy && last?.tripChange && (
        <div className="shrink-0 border-t border-night/10 bg-cream px-3 py-2.5">
          <button
            type="button"
            onClick={onViewTrip}
            className="flex min-h-[52px] w-full items-center gap-3 rounded-xl bg-sunset px-4 py-2 text-start text-cream transition hover:bg-sunset-deep"
          >
            <span className="min-w-0 flex-1">
              <span role="status" className="block text-sm font-bold">
                {last.tripChange === 'created' ? tripReady?.created : 'הטיול עודכן'}
              </span>
              <span className="block truncate text-xs font-semibold">{tripReady?.summary}</span>
            </span>
            <span className="shrink-0 text-sm font-bold">לצפייה בטיול ←</span>
          </button>
        </div>
      )}

      <form
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
        className={`shrink-0 bg-shell p-3 ${
          opening ? 'rounded-2xl ring-1 ring-night/20 focus-within:ring-2 focus-within:ring-night' : 'border-t border-night/10'
        }`}
      >
        {/* Preview of the image waiting to be sent - with an option to remove */}
        {pending && (
          <div className="mb-2 flex items-center gap-2 rounded-xl bg-cream p-2">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={pending} alt="תצוגה מקדימה" className="h-14 w-14 rounded-lg object-cover" />
            <span className="flex-1 truncate text-xs font-semibold text-night/70">
              התמונה תישלח עם ההודעה
            </span>
            <button
              type="button"
              onClick={() => setPending(null)}
              aria-label="הסרת התמונה"
              className="flex h-7 w-7 items-center justify-center rounded-full bg-night/5 text-night/65 transition hover:bg-night/10 hover:text-night"
            >
              ✕
            </button>
          </div>
        )}
        {imgError && <p className="mb-2 text-xs font-semibold text-sunset-deep">{imgError}</p>}

        {/* One quiet statement, instead of an input that looks fine and does nothing */}
        {offline && (
          <p
            role="status"
            className="mb-2 rounded-xl bg-night/[0.04] px-3 py-2 text-xs font-semibold leading-relaxed text-night/70"
          >
            הסוכן צריך חיבור לאינטרנט. אפשר לקרוא את השיחה השמורה, אבל לא לשלוח הודעה חדשה.
          </p>
        )}

        {/*
          clears-a11y-corner: the attach button is the first child, so in RTL it
          is the rightmost control in this row - directly under the accessibility
          button, which made it completely unclickable on /ask at phone widths.
          The panel is sized to the viewport there, so scrolling does not move it
          out of the way. Removed from lg up, where the chat is a side column,
          and by `clearsA11yCorner` where the panel covers that button anyway.
        */}
        <div className={`flex items-end gap-2 ${fieldFirst ? 'flex-wrap' : ''} ${
            clearsA11yCorner && !fieldFirst ? 'clears-a11y-corner' : ''
          }`}>
          <input
            ref={fileRef}
            type="file"
            accept={IMAGE_ACCEPT}
            className="hidden"
            onChange={(e) => {
              void pickImage(e.target.files?.[0]);
              e.target.value = ''; // so that re-picking the same file works
            }}
          />
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            disabled={busy || reading || offline}
            aria-label="צירוף תמונה (אישור הזמנה, כרטיס)"
            title={offline ? OFFLINE_HINT : 'צירוף תמונה: אישור הזמנה, כרטיס טיסה, צילום מסך'}
            className={`shrink-0 rounded-xl bg-cream px-3 py-3 text-base text-night/70 ring-1 ring-night/10 transition enabled:hover:bg-sunset/10 enabled:hover:text-night disabled:cursor-not-allowed disabled:opacity-40 ${
              fieldFirst && !opening ? 'ms-[var(--a11y-corner)] lg:ms-0' : ''
            }`}
          >
            {reading ? '…' : <ClipIcon className="h-5 w-5" />}
          </button>
          <textarea
            ref={inputRef}
            rows={opening ? 2 : 1}
            value={input}
            autoFocus={autoFocus}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              // Enter sends, as it did when this was a one-line field; Shift+Enter breaks the line
              if (e.key !== 'Enter' || e.shiftKey || e.nativeEvent.isComposing) return;
              e.preventDefault();
              submit();
            }}
            disabled={offline}
            placeholder={offline ? 'אין חיבור, השליחה מושבתת' : placeholder}
            aria-label="בקשה לסוכן"
            className={`resize-none rounded-xl px-3 py-3 text-night outline-none transition placeholder:truncate placeholder:text-night/65 disabled:cursor-not-allowed disabled:opacity-55 ${
              fieldFirst ? 'order-first w-full text-base' : 'min-w-0 flex-1 text-base sm:text-sm'
            } ${opening ? 'field-in-ring bg-transparent' : 'bg-cream ring-1 ring-night/10 focus:ring-2 focus:ring-sunset'}`}
          />
          <button
            type="submit"
            disabled={busy || reading || offline || (!input.trim() && !pending)}
            title={offline ? OFFLINE_HINT : undefined}
            className={`shrink-0 rounded-xl bg-sunset px-4 py-3 text-sm font-bold text-cream transition enabled:hover:bg-sunset-deep disabled:cursor-not-allowed disabled:opacity-40 ${fieldFirst ? 'ms-auto px-7' : ''}`}
          >
            שליחה
          </button>
        </div>
      </form>
    </section>
  );
}

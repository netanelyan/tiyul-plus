'use client';

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ComponentProps,
} from 'react';
import { inHe } from '@/lib/hebrew';
import type { Place } from '@/lib/types';
import type { TripDay, TripPin, TripPreferences } from '@/lib/trip/types';
import { categoryMeta } from '@/lib/categories';
import { useTrip } from '@/lib/trip/TripContext';
import { travelLeg } from '@/lib/trip/travel';
import { useTripChat } from '@/lib/trip/useTripChat';
import { useCityData } from '@/lib/trip/cityData';
import { dayDescription, dayPlaces } from '@/lib/trip/dayDescription';
import { dayColor } from '@/lib/trip/dayColors';
import { dayDate, formatHebrewDate, formatHebrewRange, todayISO } from '@/lib/trip/dates';
import TravelNotices from '@/components/TravelNotices';
import TripDates from '@/components/TripDates';
import { encodeTripShare } from '@/lib/trip/share';
import { travelModeFor } from '@/lib/trip/mapsExport';
import { rememberOwnShare, trackEvent } from '@/lib/events';
import PlacesMap from '@/components/PlacesMap';
import type { MapGroup, MapPin } from '@/components/MapInner';
import BookingPanel from '@/components/BookingPanel';
import TripGear from '@/components/TripGear';
import TripCost from '@/components/TripCost';
import PinsPanel from '@/components/PinsPanel';
import PublishTripPanel from '@/components/PublishTripPanel';
import ActivitiesPanel from '@/components/ActivitiesPanel';
import TripDateNotes from '@/components/TripDateNotes';
import { kashrutCaveat, kashrutSummary } from '@/lib/kashrut';
import ShabbatKosherPanel from '@/components/ShabbatKosherPanel';
import TripSkeleton from '@/components/TripSkeleton';
import { shabbatRowsFor } from '@/lib/trip/shabbatRows';
import TripGroupPanel from '@/components/TripGroupPanel';
import PreDepartureCheck from '@/components/PreDepartureCheck';
import PaidTools from '@/components/PaidTools';
import ChatPanel from '@/components/ChatPanel';
import { NewTripStatus, newTripBadge } from '@/components/ChatStatus';
import { turnPhase } from '@/lib/trip/chatTurn';
import Logo from '@/components/Logo';
import AddDayPicker from '@/components/AddDayPicker';
import ImportMapModal from '@/components/ImportMapModal';
import DayOptionPicker from '@/components/DayOptionPicker';
import DayNavExport from '@/components/DayNavExport';
import DayStrip from '@/components/trip/DayStrip';
import Menu from '@/components/trip/Menu';
import StopRow from '@/components/trip/StopRow';
import TripTabs from '@/components/trip/TripTabs';
import {
  ChatIcon,
  CopyIcon,
  LinkIcon,
  MoreIcon,
  NoteIcon,
  PinIcon,
  PlusIcon,
  PrinterIcon,
  SlidersIcon,
  TrashIcon,
} from '@/components/trip/icons';
import { TRIP_TAB_EVENT, returnsFromPayment, type TripTab } from '@/lib/trip/tripTabs';
import { openBookingCount } from '@/lib/trip/bookingStatus';
import { exploredNotice, isExploredSlug } from '@/lib/explore/adapter';
import SaveToAccountNote from '@/components/SaveToAccountNote';
import { OFFLINE_HINT, useOnline } from '@/lib/offline/online';
import { readOnlyIfOffline } from '@/lib/trip/readOnly';
import { cachedAt, pruneCities } from '@/lib/trip/cityStore';
import { daysHe } from '@/lib/duration';
import { PARTY_LABELS } from '@/lib/trip/label';
import { useFocusTrap } from '@/lib/useFocusTrap';
import { confirmSevere, severeAmong } from '@/lib/severeWarnings';

/**
 * The unified trip view - one screen for everything about the active trip:
 * the day's itinerary (fully editable by hand) + map + the agent conversation,
 * together. There is no separate "chat tab" versus "plan tab" any more: both
 * /chat and /planner render this component, and both work on the same Trip
 * object (TripContext) - a request in the conversation ("add a day") updates
 * the very trip drawn here, with no copy.
 *
 * Layout:
 * - Three parts behind tabs: the plan, what is left to arrange, friends and sharing.
 * - lg and up: the open part (right, the wide column), and beside it the map with the
 *   conversation under it, both always in view.
 * - mobile (~390px): the map on top of the plan, with the conversation in a sticky bottom
 *   bar that opens into a full drawer.
 */

/**
 * Until when the day list's scroll listener keeps its hands off the map's day: a
 * tab tap scrolls smoothly past other days, and each would otherwise take the map
 * on the way. Module scope, not a ref - one trip view is on screen at a time, and
 * the jump is called from controls the React compiler sees rendered during render.
 */
let scrollLockUntil = 0;

export default function TripWorkspace({
  onNewTrip,
  initialQuery,
  initialKosher,
  keepDraft,
}: {
  onNewTrip: () => void;
  initialQuery?: string;
  initialKosher?: boolean;
  /** The conversation has no trip yet: keep it in this tab, so a refresh does not lose it */
  keepDraft?: boolean;
}) {
  const online = useOnline();
  const offline = !online;
  /**
   * Offline the trip is read-only - see the reasoning in `lib/trip/readOnly.ts`.
   * The wrapper here replaces the whole API, so every call on this screen goes
   * through it and no control can be missed. The controls themselves are disabled
   * separately, so it looks switched off rather than broken.
   */
  const trip = readOnlyIfOffline(useTrip(), offline);
  const chat = useTripChat({ initialQuery, initialKosher, keepDraft });
  const [selectedDayId, setSelectedDayId] = useState<string | null>(null);
  /** 'day' = the selected day's map - 'trip' = every stop of every day together */
  const [mapMode, setMapMode] = useState<'day' | 'trip'>('day');
  /**
   * The phone's chat sheet. `tap` = the traveller opened it, so the field takes focus. `auto` = it
   * opened by itself, and then it does not: focusing a field raises the keyboard over the very
   * answer the sheet was opened to show.
   */
  const [chatOpen, setChatOpen] = useState<false | 'tap' | 'auto'>(false);
  const chatSheetRef = useRef<HTMLDivElement>(null);
  const chatBarRef = useRef<HTMLButtonElement>(null);
  const tripTopRef = useRef<HTMLDivElement>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [prefsOpen, setPrefsOpen] = useState(false);
  /** Id of the day whose notes field is open (a day with no note shows only a button) */
  const [noteOpenFor, setNoteOpenFor] = useState<string | null>(null);
  /** The stop whose text and actions are open. One at a time, so the list stays a list. */
  const [openStop, setOpenStop] = useState<string | null>(null);
  /** The day being read, for the day line. On phones it does not drive the map (see below). */
  const [readingDayId, setReadingDayId] = useState<string | null>(null);
  /** The open part of the screen, and the trip it was opened for: another trip starts at its plan */
  const [part, setPart] = useState<{ tripId: string | null; tab: TripTab }>(() => ({
    tripId: null,
    tab:
      typeof window !== 'undefined' && returnsFromPayment(window.location.search) ? 'prep' : 'plan',
  }));
  const sideRef = useRef<HTMLDivElement>(null);
  /**
   * What to tell the user about the last copy attempt. It replaced a plain
   * `linkCopied` flag whose only rendering was the label of the menu item that
   * had just closed - i.e. feedback nobody could see, which is why even a
   * successful copy felt like nothing had happened.
   */
  const [shareFeedback, setShareFeedback] = useState<
    { kind: 'copied' } | { kind: 'manual'; url: string } | null
  >(null);
  /**
   * The share link: we try for a short code via /api/share (Supabase); with no
   * backend configured we fall back silently to the long inline link (v1), which
   * always works. The result is kept in a ref keyed by trip content so a new code
   * is not minted on every click.
   *
   * **This ref must sit here, above the loading state's early `return`.**
   * It used to sit below it, which is a hooks-rule violation that simply never
   * blew up: the only early state was `!trip.hydrated`, which never actually
   * painted. The moment a real loading state was added (the cities), the next
   * render ran one more hook - React #310, and the whole trip screen went down.
   * A hook after a conditional `return` is a time bomb.
   */
  const shareUrlCache = useRef<{ sig: string; url: string } | null>(null);

  // Tab stays inside the sheet, Escape closes it, focus returns to the bar.
  useFocusTrap(chatSheetRef, chatOpen !== false, () => setChatOpen(false));

  /**
   * Show the conversation on a phone from the moment there is one.
   *
   * Submitting from the homepage lands on /chat with the itinerary and a
   * CLOSED sheet. The reply and the user's own message are in the DOM and
   * invisible - you have to already know the bottom bar opens them. Desktop
   * has no such problem: the transcript is a column. So a first-time mobile
   * user asks a question and never sees the answer.
   *
   * It opens when the first message goes out and not when its answer has
   * arrived: that wait is up to a minute, and all it showed was two empty boxes.
   *
   * Opened once and never again - the bar keeps a live preview from then on, so
   * the signal remains without the sheet taking over the screen every turn. And
   * never for a trip that is merely being reopened: that visit is for the trip.
   */
  const autoOpenedRef = useRef(false);
  // A plain call rather than useMemo: it returns a string, so it is already
  // stable by value for the effect below, and the loop is over a bounded
  // history. Wrapping it was also the one thing the React compiler could not
  // preserve in this file.
  const lastReply = lastAssistantReply(chat.messages);

  useEffect(() => {
    if (autoOpenedRef.current || chat.messages.length === 0) return;
    if (!chat.loading && trip.currentTrip) return;
    // Desktop renders the conversation as a column - nothing to reveal.
    if (window.matchMedia('(min-width: 1024px)').matches) return;
    autoOpenedRef.current = true;
    // A tick later: setting state synchronously in an effect body is the
    // cascading-render pattern the react-hooks rule rejects.
    setTimeout(() => setChatOpen((open) => open || 'auto'), 0);
  }, [chat.loading, chat.messages.length, trip.currentTrip]);

  /** "See the trip" in the sheet: one tap closes it and lands at the top of the plan. */
  const viewingTripRef = useRef(false);
  const viewTrip = () => {
    viewingTripRef.current = true;
    setPart({ tripId, tab: 'plan' });
    setChatOpen(false);
  };
  /*
    Where focus goes when the sheet opens by itself or closes. It runs after useFocusTrap's own
    effect, which returns focus to whatever opened the sheet - and there is no such element when it
    opened by itself, or when its field took focus on the way in. The bar is the fallback, or the
    next Tab would start from the top of the document.
  */
  const sheetWasOpenRef = useRef(false);
  useEffect(() => {
    if (chatOpen) {
      sheetWasOpenRef.current = true;
      if (chatOpen === 'auto') chatSheetRef.current?.focus({ preventScroll: true });
      return;
    }
    if (!sheetWasOpenRef.current) return;
    sheetWasOpenRef.current = false;
    if (viewingTripRef.current) {
      viewingTripRef.current = false;
      window.scrollTo({ top: 0 });
      tripTopRef.current?.focus({ preventScroll: true });
    } else if (!document.activeElement || document.activeElement === document.body) {
      chatBarRef.current?.focus({ preventScroll: true });
    }
  }, [chatOpen]);
  /** A pin the traveller chose to place by hand: the next click on the map sets its location */
  const [placingPinId, setPlacingPinId] = useState<string | null>(null);

  const t = trip.currentTrip;
  const tripId = t?.id ?? null;
  const tab: TripTab = part.tripId === null || part.tripId === tripId ? part.tab : 'plan';
  useEffect(() => {
    const onTab = (e: Event) => setPart({ tripId, tab: (e as CustomEvent<TripTab>).detail });
    window.addEventListener(TRIP_TAB_EVENT, onTab);
    return () => window.removeEventListener(TRIP_TAB_EVENT, onTab);
  }, [tripId]);
  // **Only this trip's cities are loaded**, from `/api/cities`, instead of
  // importing the whole catalog into this screen's bundle (492kB compressed for
  // a one-city trip). They are cached at module level, so switching between
  // trips or between /chat and /planner asks for nothing again.
  const tripCitySlugs = useMemo(
    () => [...new Set([...(t?.citySlugs ?? []), ...(t?.days ?? []).map((d) => d.citySlug)])],
    [t],
  );
  const { cities, loading: citiesLoading } = useCityData(tripCitySlugs);

  /**
   * "Do not cache the catalog" is a rule that has to be enforced, not merely
   * stated: here everything no saved trip touches any more is deleted from the
   * device - deleting a trip frees its content too. Runs only after hydration,
   * otherwise a momentarily empty trips array would wipe everything stored.
   */
  useEffect(() => {
    if (!trip.hydrated) return;
    const keep = new Set<string>();
    for (const tr of trip.trips) {
      for (const s of tr.citySlugs) keep.add(s);
      for (const d of tr.days) keep.add(d.citySlug);
    }
    pruneCities([...keep]);
  }, [trip.hydrated, trip.trips]);
  const destinations = useMemo(() => Object.values(cities), [cities]);
  // Curated first; automatically explored destinations (AI Explorer) as a
  // fallback, so a trip built on an explored destination still renders normally
  // on the canvas, the map and in print.
  const destOf = (slug: string) =>
    cities[slug] ?? chat.explored.find((d) => d.slug === slug);
  const placeOf = (slug: string, id: string): Place | undefined =>
    destOf(slug)?.places.find((p) => p.id === id);

  // Inter-city travel: computed from the real coordinates, and car-aware - so we
  // do not announce a "flight" for a two-hour drive inside one country.
  const carStatus = t?.preferences?.booking?.car;
  const hasCar = carStatus === 'have' || carStatus === 'need';
  const legOf = (fromSlug: string, toSlug: string) =>
    travelLeg(fromSlug, toSlug, {
      from: destOf(fromSlug),
      to: destOf(toSlug),
      hasCar,
    });

  /**
   * When the city of the displayed day was last saved to the device. Shown **only**
   * beside kashrut information and only when offline: a supervision badge cached a
   * week ago and presented as if checked now is the worst failure the offline mode
   * can produce. Read only when offline, to avoid touching localStorage on every
   * ordinary render.
   */
  const day = t ? (t.days.find((d) => d.id === selectedDayId) ?? t.days[0] ?? null) : null;
  const dayDest = day ? destOf(day.citySlug) : null;
  const dayIndex = t && day ? t.days.findIndex((d) => d.id === day.id) : -1;

  const places: Place[] = useMemo(
    () => (day ? dayPlaces(day, dayDest) : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [day, dayDest, t],
  );

  // Whole-trip view: each day as a group - its own colour and the day number in the pin.
  const tripGroups: MapGroup[] = useMemo(
    () =>
      (t?.days ?? [])
        .map((d, i) => ({
          badge: String(i + 1),
          color: dayColor(i),
          places: dayPlaces(d, destOf(d.citySlug)),
        }))
        .filter((g) => g.places.length > 0),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [t, cities, chat.explored],
  );

  /**
   * The trip's "today": the index of the day whose date is actually today - null
   * when there are no dates or the trip is not under way. This is what turns on
   * companion mode: auto-opening the right day + a "today" bar above the day picker.
   */
  const todayIdx = useMemo(() => {
    if (!t?.startDate || t.days.length === 0) return null;
    const today = todayISO();
    const idx = t.days.findIndex((_, i) => dayDate(t, i) === today);
    return idx >= 0 ? idx : null;
  }, [t]);

  /*
    Auto-open on today's day - once per trip, so we do not fight a user who chose
    a different day deliberately. Mid-trip, opening on day 1 hands the traveller a
    screen they are already done with.
  */
  const autoOpenedFor = useRef<string | null>(null);
  useEffect(() => {
    if (!t || todayIdx === null || autoOpenedFor.current === t.id) return;
    autoOpenedFor.current = t.id;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (todayIdx > 0) setSelectedDayId(t.days[todayIdx].id);
  }, [t, todayIdx]);

  /**
   * The traveller's pins on the map. Only those with a real location - a pin with
   * no coordinates is not drawn anywhere, because a guessed location is worse than
   * a missing one. The identity stays stable (useMemo) so the map does not jump on
   * every render, exactly like flat in MapInner.
   */
  const allPins: MapPin[] = useMemo(
    () =>
      (t?.pins ?? [])
        .filter((p): p is TripPin & { lat: number; lng: number } =>
          typeof p.lat === 'number' && typeof p.lng === 'number',
        )
        .map((p) => ({
          id: p.id,
          kind: p.kind,
          name: p.name,
          lat: p.lat,
          lng: p.lng,
          address: p.address,
          note: p.note,
        })),
    [t?.pins],
  );

  /** On the day map we show only that city's pins, plus those with no city. */
  const dayPins: MapPin[] = useMemo(() => {
    const citySlug = day?.citySlug;
    const byId = new Map((t?.pins ?? []).map((p) => [p.id, p]));
    return allPins.filter((p) => {
      const src = byId.get(p.id);
      return !src?.citySlug || src.citySlug === citySlug;
    });
  }, [allPins, day?.citySlug, t?.pins]);

  /*
    **Every day is in one list now, and the map follows the day being read.**
    Until 2026-12-12 the screen showed one day at a time behind the 1/2/3 tabs,
    while the public copy of the same trip showed all of them in one readable
    list - the owner's own view was the worse of the two. On wide screens the
    map is sticky beside the list, so the day whose heading has passed 40% of
    the window becomes the map's day. On phones it only marks the day line: their
    map sits above the list and scrolls away, so redrawing it buys nothing.
    A tap on a day tab scrolls there and holds the listener off for a moment,
    or the days it scrolls past would each take the map on the way.
  */
  const listRef = useRef<HTMLDivElement>(null);
  const dayIdsKey = t?.days.map((d) => d.id).join(',') ?? '';
  useEffect(() => {
    const root = listRef.current;
    if (!root) return;
    const wide = window.matchMedia('(min-width: 1024px)');
    let frame = 0;
    // The day being read: the last one whose top has passed 40% of the window
    const pick = () => {
      frame = 0;
      // Hidden behind another tab there is nothing to follow
      if (root.offsetParent === null || Date.now() < scrollLockUntil) return;
      const sections = root.querySelectorAll<HTMLElement>('[data-day-id]');
      if (sections.length < 2) return;
      const line = window.innerHeight * 0.4;
      let id = sections[0].dataset.dayId;
      for (const el of sections) {
        if (el.getBoundingClientRect().top > line) break;
        id = el.dataset.dayId;
      }
      if (!id) return;
      setReadingDayId(id);
      if (wide.matches) setSelectedDayId(id);
    };
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(pick);
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      window.removeEventListener('scroll', onScroll);
      if (frame) cancelAnimationFrame(frame);
    };
  }, [dayIdsKey, trip.hydrated, citiesLoading]);

  /** A day tab, the map legend and the "today" bar all jump to the day in the list. */
  const goToDay = useCallback(
    (id: string) => {
      setSelectedDayId(id);
      setReadingDayId(id);
      setPart({ tripId, tab: 'plan' });
      scrollLockUntil = Date.now() + 1200;
      const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      // A frame later: the plan may have been behind another tab, with nothing to scroll to
      requestAnimationFrame(() =>
        document
          .getElementById(`day-${id}`)
          ?.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' }),
      );
    },
    [tripId],
  );

  const showPart = (next: TripTab) => {
    setPart({ tripId, tab: next });
    const top = tripTopRef.current;
    if (top && top.getBoundingClientRect().bottom < 0) window.scrollTo({ top: 0 });
  };

  /**
   * Every change to the plan is asked for in the conversation. This opens it with the request
   * already begun, so the way to do it is learned by doing it - and never over a draft.
   */
  const askAgent = (start: string) => {
    if (!chat.input.trim()) chat.setInput(start);
    if (!window.matchMedia('(min-width: 1024px)').matches) return setChatOpen('tap');
    setTimeout(() => {
      const field = sideRef.current?.querySelector('textarea');
      field?.focus();
      field?.setSelectionRange(field.value.length, field.value.length);
    }, 0);
  };

  const totalStops = t?.days.reduce((n, d) => n + d.placeIds.length, 0) ?? 0;

  const phase = turnPhase(chat.messages, chat.loading || chat.streaming);

  /** "Ready" only when it is: a trip can also come back with days that have no stops yet. */
  const tripReady = t
    ? {
        created: t.days.every((d) => d.placeIds.length > 0) ? 'הטיול מוכן' : 'הטיול נפתח',
        summary: `${daysHe(t.days.length)} · ${totalStops} עצירות`,
      }
    : undefined;

  /** Until there is a trip the panel must not invite edits to one ("add a day") */
  const chatCopy = t
    ? {}
    : {
        starters: [],
        emptyHint: 'כתבו לי לאן, לכמה ימים ומי נוסע, ואבנה מסלול.',
        headerHint: 'כותבים, והמסלול נבנה',
        placeholder: 'כותבים כאן…',
      };

  /*
    The phone's conversation: the bar at the bottom and the sheet it opens. Built here, above the
    loading return, because that return happens in the middle of a conversation - the first trip
    arrives and its cities have to load. The sheet used to vanish at that moment and come back as a
    new one, losing focus and the place in the text.
  */
  const conversation = (
    <>
      {/* ---------- Mobile: sticky conversation bar + drawer ---------- */}
      <button
        ref={chatBarRef}
        onClick={() => setChatOpen('tap')}
        className="chat-bar-bottom fixed end-3 start-20 z-40 flex items-center gap-2 rounded-2xl bg-shell px-4 py-3 text-start shadow-[0_10px_30px_-12px_rgba(36,27,77,0.5)] ring-1 ring-night/15 lg:hidden print:hidden"
      >
        {/* The bar stays clickable offline too - the saved conversation is content
            worth reading. What changes is the invitation: it stops offering to
            write, and the circle loses its action colour so it does not look like
            an active button. */}
        {/*
          Once there is an answer the bar shows it, rather than a standing
          invitation to write. A bar that always reads "ask the agent" gives a
          first-time reader no sign that a reply is sitting behind it.
        */}
        <span className="truncate text-sm font-medium text-night/65">
          {phase === 'working'
            ? (chat.status ?? 'הסוכן עובד על זה…')
            : phase === 'failed'
              ? 'ההודעה לא קיבלה תשובה'
              : offline
                ? 'הסוכן דורש חיבור · אפשר לקרוא את השיחה'
                : (lastReply ??
                  (t ? 'בקשה לסוכן: תוסיף יום, תחליף מקום…' : 'לאן, לכמה ימים ומי נוסע?'))}
        </span>
        <span
          className={`ms-auto flex h-8 w-8 shrink-0 items-center justify-center rounded-full ${
            offline ? 'bg-night/10 text-night/65' : 'bg-sunset text-cream'
          }`}
        >
          <ChatIcon />
        </span>
      </button>

      {chatOpen && (
        <div className="fixed inset-0 z-[70] lg:hidden print:hidden">
          <button
            aria-label="סגירת השיחה"
            onClick={() => setChatOpen(false)}
            className="absolute inset-0 bg-night/40"
          />
          {/*
            A real modal, so it says so and behaves like one: it covers the
            page, the page behind it is inert to the eye, and without the trap
            Tab walked straight out of the sheet into the nav and the plan
            underneath while the reader still thought they were in the
            conversation. Escape closes, and focus goes back to the bar that
            opened it. See useFocusTrap.
          */}
          <div
            ref={chatSheetRef}
            role="dialog"
            tabIndex={-1}
            aria-modal="true"
            aria-label="שיחה עם הסוכן"
            className="absolute inset-x-0 bottom-0 h-[82vh] focus-landing rounded-t-3xl bg-shell p-2 shadow-[0_-10px_40px_-12px_rgba(36,27,77,0.5)]">
            <ChatPanel
              chat={chat}
              // The full list of examples does not fit in a phone's field
              placeholder="מה לשנות בטיול?"
              {...chatCopy}
              autoFocus={chatOpen === 'tap'}
              // The accessibility button is behind this sheet, so there is no corner to keep clear
              clearsA11yCorner={false}
              onClose={() => setChatOpen(false)}
              onViewTrip={t && t.days.length > 0 ? viewTrip : undefined}
              tripReady={tripReady}
              className="flex h-full ring-0"
            />
          </div>
        </div>
      )}
    </>
  );

  // **Waiting on the cities too, deliberately.** Without this the screen would
  // briefly draw a real trip with empty days and an empty map - because every
  // name, coordinate and description comes from the city data. A loading screen
  // beats a screen that looks like a deleted trip. This applies only to the first
  // wait: once one city is in hand we keep drawing (see useCityData).
  if (!trip.hydrated || (citiesLoading && (t?.days.length ?? 0) > 0)) {
    // A skeleton in the shape of the screen rather than a single "loading" box -
    // the structure appears immediately and the content fills into it, with no
    // jump from nothing to everything (see TripSkeleton).
    return (
      <>
        <TripSkeleton />
        {trip.hydrated && conversation}
      </>
    );
  }

  /**
   * The navigation start point: the lodging in the day's city, if the traveller
   * recorded it **and the location was verified**. A pin with no coordinates does
   * not qualify - navigating to a guessed point is exactly the kind of mistake
   * this site avoids everywhere else.
   */
  const startFor = (citySlug: string) => {
    const stay = (t?.pins ?? []).find(
      (p) =>
        p.kind === 'stay' &&
        typeof p.lat === 'number' &&
        typeof p.lng === 'number' &&
        (!p.citySlug || p.citySlug === citySlug),
    );
    return stay ? { name: stay.name, lat: stay.lat!, lng: stay.lng! } : null;
  };


  /** One day of the list: the travel leg into it, its heading, and its stops. */
  const renderDay = (d: TripDay, i: number) => {
    const dDest = destOf(d.citySlug);
    if (!t || !dDest) return null;
    const dPlaces = dayPlaces(d, dDest);
    const prev = i > 0 ? t.days[i - 1] : null;
    const leg = prev && prev.citySlug !== d.citySlug ? legOf(prev.citySlug, d.citySlug) : null;
    // Read only offline, to avoid touching localStorage on every ordinary render
    const cachedOn = offline ? cachedAt(d.citySlug) : null;
    const iso = dayDate(t, i);
    const hasNote = Boolean(d.notes) || noteOpenFor === d.id;
    return (
      <section
        key={d.id}
        id={`day-${d.id}`}
        data-day-id={d.id}
        aria-label={`יום ${i + 1} · ${dDest.name}`}
        className="scroll-mt-32"
      >
        {/* Inter-city travel */}
        {leg && prev && (
          <p className="mb-8 border-s-2 border-lagoon ps-4 text-sm font-semibold text-night/80">
            {destOf(prev.citySlug)?.name} ← {dDest.name} · {leg.label}
          </p>
        )}

        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <h2 className="display text-2xl leading-tight text-night">
              {/* The heading is the way to put this day on the map without scrolling to it */}
              <button
                type="button"
                onClick={() => setSelectedDayId(d.id)}
                className="text-start transition hover:text-sunset-deep"
              >
                יום {i + 1} · {dDest.name}
              </button>
            </h2>
            {iso && (
              <p className="mt-1 text-sm font-medium text-night/65">
                {formatHebrewDate(iso, { weekday: true })}
              </p>
            )}
          </div>
          <Menu
            compact
            ariaLabel={`פעולות ליום ${i + 1}`}
            label={<MoreIcon className="h-5 w-5" />}
            items={[
              {
                label: 'הוספת הערה',
                icon: <NoteIcon />,
                disabled: offline || hasNote,
                onClick: () => setNoteOpenFor(d.id),
              },
              {
                label: 'מחיקת היום',
                danger: true,
                icon: <TrashIcon />,
                disabled: offline || t.days.length < 2,
                onClick: () => {
                  trip.removeDay(d.id);
                  setSelectedDayId(null);
                },
              },
            ]}
          />
        </div>
        <DayOptionPicker
          trip={t}
          day={d}
          dest={dDest}
          dayNumber={i + 1}
          disabled={offline}
          title={offline ? OFFLINE_HINT : undefined}
          onPick={(next) => {
            trip.setDayPlaces(d.id, next.placeIds, next.notes);
            setSelectedDayId(d.id);
          }}
        />
        {/*
          The note is open whenever it has content, otherwise a traveller who wrote one would think
          it had been deleted. An empty one is a row in the day's menu: an empty field on every day
          reads like a form left unfilled. `noteOpenFor` is keyed by day.id so an open field is not
          dragged from one day to another.
        */}
        {hasNote && (
          <NoteField
            label={`הערות ליום ${i + 1}`}
            value={d.notes ?? ''}
            onChange={(v) => trip.setDayNotes(d.id, v)}
            readOnly={offline}
            title={offline ? OFFLINE_HINT : undefined}
            autoFocus={noteOpenFor === d.id && !d.notes}
          />
        )}

        {/* Stops */}
        {dPlaces.length > 0 ? (
          <ol className="mt-3">
            {dPlaces.map((place, j) => {
              const key = `${d.id}:${place.id}`;
              return (
                <StopRow
                  key={place.id}
                  place={place}
                  number={j + 1}
                  open={openStop === key}
                  onToggle={() => setOpenStop((cur) => (cur === key ? null : key))}
                  offline={offline}
                  kosherSavedOn={cachedOn}
                  onUp={j > 0 ? () => trip.movePlace(d.id, j, -1) : undefined}
                  onDown={j < dPlaces.length - 1 ? () => trip.movePlace(d.id, j, 1) : undefined}
                  moveTargets={t.days
                    .filter((x) => x.id !== d.id && x.citySlug === d.citySlug)
                    .map((x) => ({
                      label: `יום ${t.days.findIndex((y) => y.id === x.id) + 1}`,
                      onClick: () => trip.movePlaceToDay(d.id, place.id, x.id),
                    }))}
                  onRemove={() => trip.removePlace(d.id, place.id)}
                />
              );
            })}
          </ol>
        ) : (
          <p className="mt-3 text-sm leading-relaxed text-night/65">
            אין עדיין עצירות ביום הזה. אפשר לבקש מהסוכן, למשל &quot;תמלא לי את יום {i + 1}&quot;.
          </p>
        )}

        {/* What the day is for once it is planned: going out and walking it. How the links are
            built is in `lib/trip/mapsExport.ts`. */}
        <DayNavExport
          dayNumber={i + 1}
          stops={dPlaces.map((p) => ({ name: p.name, lat: p.lat, lng: p.lng }))}
          start={startFor(d.citySlug)}
          mode={travelModeFor(t.preferences?.booking?.car)}
        >
          {!offline && (
            <button
              type="button"
              onClick={() => askAgent(`תוסיף ליום ${i + 1} `)}
              className="inline-flex min-h-10 items-center gap-1.5 text-sm font-semibold text-night/75 transition hover:text-sunset-deep"
            >
              <PlusIcon /> עוד עצירה
            </button>
          )}
        </DayNavExport>
      </section>
    );
  };

  const setPrefs = (patch: Partial<TripPreferences>) => {
    if (!t) return;
    trip.upsertTrip({ ...t, preferences: { ...t.preferences, ...patch } });
  };

  /**
   * The traveller placed the pin themselves - by clicking the map or dragging it.
   * That is the most reliable source there is, so source becomes 'manual' and
   * placement mode closes.
   */
  const movePin = (id: string, lat: number, lng: number) => {
    if (!t) return;
    trip.upsertTrip({
      ...t,
      pins: (t.pins ?? []).map((p) =>
        p.id === id ? { ...p, lat, lng, source: 'manual' as const } : p,
      ),
    });
    setPlacingPinId(null);
  };

  const removePin = (id: string) => {
    if (!t) return;
    trip.upsertTrip({ ...t, pins: (t.pins ?? []).filter((p) => p.id !== id) });
    if (placingPinId === id) setPlacingPinId(null);
  };

  async function getShareUrl(): Promise<string> {
    if (!t) return '';
    const sig = JSON.stringify([t.name, t.days.map((d) => [d.citySlug, d.placeIds, d.notes ?? ''])]);
    if (shareUrlCache.current?.sig === sig) return shareUrlCache.current.url;
    const longToken = encodeTripShare(t);
    let url = `${window.location.origin}/t/${longToken}`;
    // Both tokens are recorded as "mine": a "shared link opens" counter should not
    // count the owner opening their own link - see lib/events.ts
    rememberOwnShare(longToken);
    try {
      const res = await fetch('/api/share', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ trip: t }),
      });
      const data = (await res.json()) as { code?: string | null };
      if (data.code) {
        url = `${window.location.origin}/t/${data.code}`;
        rememberOwnShare(data.code);
      }
    } catch {
      /* stay with the long link */
    }
    shareUrlCache.current = { sig, url };
    return url;
  }

  /**
   * Copy the share link, inside the click.
   *
   * The old version awaited /api/share and only then called writeText, and
   * Safari and iOS discard the user-gesture context across an await - so the
   * write was rejected with NotAllowedError, on the browsers most of this
   * site's traffic uses. There was no catch either, so it surfaced as an
   * unhandled rejection and the user saw the menu close and nothing else.
   *
   * clipboard.write() takes a ClipboardItem whose value may be a PROMISE,
   * which is precisely the API for "copy something I still have to fetch":
   * the call happens synchronously in the gesture, the data arrives later.
   *
   * Three layers, because none of them is universal:
   *   1. the promise-valued ClipboardItem (Safari, Chrome)
   *   2. plain writeText after the await (fine on desktop Chrome/Firefox,
   *      where the gesture requirement is laxer)
   *   3. show the link and let them copy it themselves
   * The third is the one that matters: it means a failure still ends with the
   * user holding the link, rather than with nothing at all.
   */
  function copyShareLink() {
    if (!t) return;
    setShareFeedback(null);
    const pending = getShareUrl();

    const succeeded = () => {
      trackEvent('share');
      setShareFeedback({ kind: 'copied' });
      // Only clear if it is still the message we set - a manual fallback that
      // arrived in the meantime must not be wiped out from under the user.
      setTimeout(
        () => setShareFeedback((f) => (f?.kind === 'copied' ? null : f)),
        3000,
      );
    };

    const manual = async () => {
      setShareFeedback({ kind: 'manual', url: await pending });
    };

    const writeTextFallback = async () => {
      try {
        await navigator.clipboard.writeText(await pending);
        succeeded();
      } catch {
        await manual();
      }
    };

    if (typeof ClipboardItem !== 'undefined' && typeof navigator.clipboard?.write === 'function') {
      navigator.clipboard
        .write([
          new ClipboardItem({
            'text/plain': pending.then((u) => new Blob([u], { type: 'text/plain' })),
          }),
        ])
        .then(succeeded)
        .catch(() => void writeTextFallback());
    } else {
      void writeTextFallback();
    }
  }

  function shareWhatsApp() {
    if (!t) return;
    trackEvent('whatsapp');
    // Open the window synchronously (survives popup blockers) and navigate once the link is ready
    const win = window.open('', '_blank');
    void getShareUrl().then((url) => {
      // A suitcase and not an aeroplane: the plane is an old Unicode character
      // (U+2708+VS16) that some platforms render as a replacement glyph - the
      // suitcase is a single modern codepoint that renders everywhere
      const when = formatHebrewRange(t.startDate, t.endDate);
      const text = `שיתפתי איתך את הטיול "${t.name}"${when ? ` · ${when}` : ''} שבניתי בטיול+ 🧳\n${url}`;
      const wa = `https://wa.me/?text=${encodeURIComponent(text)}`;
      if (win) win.location.href = wa;
      else window.open(wa, '_blank', 'noopener');
    });
  }

  /** Decided by code from the cities in the trip, so it does not depend on what the agent wrote */
  const notices = [
    ...new Set(
      tripCitySlugs.flatMap((slug) => {
        const city = destOf(slug);
        if (!city) return [];
        return isExploredSlug(slug) ? [exploredNotice(city.name)] : (city.travelNotice ?? []);
      }),
    ),
  ];

  // Share links are validated against the curated catalog only - a trip with an
  // automatically explored destination is not shareable yet (next step: a v2
  // payload carrying the places themselves)
  const hasExploredCity = Boolean(t?.days.some((d) => d.citySlug.startsWith('explored-')));

  /** Runs of days in the same city: what the day line draws */
  const dayRuns: ComponentProps<typeof DayStrip>['cities'] = [];
  for (const [i, d] of (t?.days ?? []).entries()) {
    const city = destOf(d.citySlug);
    const iso = t ? dayDate(t, i) : null;
    const label = `יום ${i + 1}${city ? ` ${inHe(city.name)}` : ''}${iso ? `, ${formatHebrewDate(iso)}` : ''}`;
    const item = { id: d.id, number: i + 1, label };
    if (i > 0 && t?.days[i - 1].citySlug === d.citySlug) dayRuns[dayRuns.length - 1].days.push(item);
    else dayRuns.push({ key: d.id, name: city?.name ?? '', flag: city?.flag, days: [item] });
  }

  /**
   * The preferences actually set, as text - so collapsing them hides no
   * information. The chips themselves open on click; what is already chosen stays
   * readable even when they are collapsed.
   */
  const prefSummary = t
    ? [
        t.preferences?.kosher === true ? 'כשר' : null,
        t.preferences?.pace === 'packed' ? 'קצב דחוס' : t.preferences?.pace === 'relaxed' ? 'קצב רגוע' : null,
        t.preferences?.party
          ? PARTY_LABELS[t.preferences.party]
          : null,
        t.preferences?.shopping
          ? { more: 'הרבה קניות', normal: 'קניות במידה רגילה', less: 'מעט קניות' }[
              t.preferences.shopping
            ]
          : null,
        t.preferences?.shabbatAware ? 'שומרי שבת' : null,
        t.preferences?.budget
          ? { low: 'תקציב נמוך', medium: 'תקציב בינוני', high: 'תקציב גבוה' }[t.preferences.budget]
          : null,
      ]
        .filter(Boolean)
        .join(' · ')
    : '';

  return (
    // The sticky bar and the drawer must sit outside .rise-in: an animation with
    // fill-mode both leaves a transform on the element, and that creates a
    // containing block which "breaks" position:fixed for descendants.
    <>
    <div className="rise-in clears-chat-bar">
      {/* Before the plan, on every screen size and in print */}
      <TravelNotices notices={notices} />
      {/* ---------- Trip header ---------- */}
      <div
        ref={tripTopRef}
        tabIndex={-1}
        role="group"
        aria-label={t ? 'הטיול' : 'הטיול החדש שלכם'}
        className="flex flex-wrap items-start justify-between gap-x-6 gap-y-4 focus-landing print:hidden"
      >
        <div className="min-w-0 flex-[1_1_20rem]">
          {t ? (
            <GrowingField
              value={t.name}
              onChange={(v) => trip.renameTrip(t.id, v.replace(/\n/g, ' '))}
              // A name is one line of text however many it takes on screen: Enter finishes it
              onKeyDown={(e) => {
                if (e.key !== 'Enter' || e.nativeEvent.isComposing) return;
                e.preventDefault();
                e.currentTarget.blur();
              }}
              readOnly={offline}
              title={offline ? OFFLINE_HINT : undefined}
              label="שם הטיול"
              className="display -mx-2 block w-[calc(100%+1rem)] rounded-xl bg-transparent px-2 py-1 text-3xl leading-tight text-night outline-none ring-sunset/50 transition hover:bg-night/[0.03] focus:ring-2 sm:text-4xl"
            />
          ) : (
            <span className="display text-3xl text-night sm:text-4xl">הטיול החדש שלכם</span>
          )}
          {/* The facts of the trip on one line. Dates and preferences open from it. */}
          <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm font-medium text-night/70">
            {t ? (
              <>
                <TripDates
                  disabled={offline}
                  trip={t}
                  summary={`${daysHe(t.days.length)} · ${totalStops} עצירות`}
                  onSet={(dates) => trip.setTripDates(t.id, dates)}
                  onAddDays={(n) => {
                    // Add in the trip's last city - the natural continuation of the route
                    const slug = t.days[t.days.length - 1]?.citySlug ?? t.citySlugs[0];
                    if (slug) for (let i = 0; i < n; i++) trip.addDay(slug);
                  }}
                />
                <button
                  type="button"
                  onClick={() => setPrefsOpen((v) => !v)}
                  id="trip-prefs-head"
                  aria-expanded={prefsOpen}
                  aria-controls="trip-prefs-body"
                  className="inline-flex min-h-10 items-center gap-1.5 text-start transition hover:text-night"
                >
                  <SlidersIcon className="h-4 w-4" />
                  {prefSummary ? (
                    <span>
                      <span className="sr-only">העדפות: </span>
                      {prefSummary}
                    </span>
                  ) : (
                    'העדפות'
                  )}
                </button>
              </>
            ) : (
              <span className="py-2">{newTripBadge(chat)}</span>
            )}
          </div>
        </div>
        {/*
          One button and one menu. **The button is sending the trip to the group, on purpose**:
          Israeli trips are planned in group chats, so a trip that reaches a WhatsApp group reaches
          three to six more people - it is the distribution channel, not one of several equal
          utilities, and it used to hide inside a "share" menu. It stays the one filled button here,
          in WhatsApp's own green because it hands off to that app. What lands in the group is a card
          with the trip's own name (`/t/[code]/opengraph-image.tsx`).

          Not shown for a trip with an auto-explored city: the share payload validates every id
          against the curated catalog, and a link that opens to nothing is worse than no button.
        */}
        <div className="flex w-full items-center gap-2 sm:w-auto sm:pt-1.5">
          {t && !hasExploredCity && (
            <button
              type="button"
              onClick={shareWhatsApp}
              disabled={offline}
              title={offline ? OFFLINE_HINT : undefined}
              className="inline-flex min-h-11 items-center justify-center gap-2 rounded-full bg-whatsapp px-5 text-sm font-bold text-whatsapp-ink transition hover:bg-whatsapp-deep disabled:opacity-60 sm:min-h-12 sm:px-6 sm:text-[15px]"
            >
              <ChatIcon className="h-5 w-5" />
              שלחו לקבוצת הטיול
            </button>
          )}
          {t ? (
            <Menu
              ariaLabel="עוד פעולות"
              label={<MoreIcon className="h-5 w-5" />}
              buttonClassName="flex h-12 w-12 items-center justify-center rounded-full text-night ring-1 ring-night/15 transition hover:bg-night/5 hover:ring-night/30"
              items={[
                { label: 'טיול חדש', icon: <PlusIcon />, onClick: onNewTrip, disabled: offline },
                {
                  label: 'שכפול הטיול',
                  onClick: () => trip.duplicateTrip(t.id),
                  icon: <CopyIcon />,
                  disabled: offline,
                },
                {
                  label: 'העתקת קישור',
                  icon: <LinkIcon />,
                  onClick: copyShareLink,
                  disabled: offline || hasExploredCity,
                },
                {
                  label: 'הדפסה / PDF',
                  onClick: () => {
                    // Sent before print, because print blocks the thread. keepalive does the rest.
                    trackEvent('print');
                    window.print();
                  },
                  icon: <PrinterIcon />,
                },
                {
                  label: 'ייבוא מפה מ-Google',
                  icon: <PinIcon />,
                  onClick: () => setImportOpen(true),
                  disabled: offline,
                },
                {
                  label: 'מחיקת הטיול',
                  danger: true,
                  disabled: offline,
                  separated: true,
                  icon: <TrashIcon />,
                  onClick: () => {
                    if (confirm('למחוק את הטיול הזה?')) {
                      trip.deleteTrip(t.id);
                      setSelectedDayId(null);
                    }
                  },
                },
              ]}
            />
          ) : (
            <>
              <Btn onClick={onNewTrip} disabled={offline} title={offline ? OFFLINE_HINT : undefined} icon={<PlusIcon />}>
                טיול חדש
              </Btn>
              <Btn onClick={() => setImportOpen(true)} disabled={offline} title={offline ? OFFLINE_HINT : undefined} icon={<PinIcon />}>
                ייבוא מפה
              </Btn>
            </>
          )}
        </div>
      </div>

      {/*
        Share feedback, outside the menu on purpose: the menu closes on click,
        so anything rendered inside it is feedback the user never sees.
      */}
      {shareFeedback?.kind === 'copied' && (
        <p
          role="status"
          className="mt-2 rounded-xl bg-lagoon/10 px-3 py-2 text-sm font-semibold text-lagoon-deep print:hidden"
        >
          ✓ הקישור הועתק. אפשר להדביק בוואטסאפ, במייל או בכל מקום אחר.
        </p>
      )}
      {shareFeedback?.kind === 'manual' && (
        <div
          role="alert"
          className="mt-2 rounded-xl bg-zest/15 px-3 py-2.5 print:hidden"
        >
          <p className="text-sm font-semibold text-night">
            הדפדפן לא נתן להעתיק אוטומטית. זה הקישור, אפשר לסמן ולהעתיק:
          </p>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <input
              readOnly
              dir="ltr"
              value={shareFeedback.url}
              // Selecting on mount and on every focus means one tap is enough
              // to get the whole link, which is the point of this fallback.
              ref={(el) => el?.select()}
              onFocus={(e) => e.currentTarget.select()}
              aria-label="קישור לשיתוף הטיול"
              className="min-w-0 flex-1 rounded-lg border border-night/15 bg-cream px-3 py-2 text-base text-night outline-none focus:border-sunset/50 focus:ring-4 focus:ring-sunset/15 sm:text-sm"
            />
            <button
              onClick={() => setShareFeedback(null)}
              className="rounded-lg bg-night/5 px-3 py-2 text-xs font-bold text-night/70 transition hover:bg-night/10"
            >
              סגירה
            </button>
          </div>
        </div>
      )}

      {t && prefsOpen && (
        <div
          id="trip-prefs-body"
          role="region"
          aria-labelledby="trip-prefs-head"
          className="mt-2 flex flex-wrap items-center gap-2 print:hidden"
        >
          <ToggleChip
            disabled={offline}
            active={t.preferences?.kosher === true}
            label="כשר"
            onClick={() => setPrefs({ kosher: t.preferences?.kosher === true ? undefined : true })}
          />
          {/*
            A preference is picked from a list, not cycled.
            Every chip here used to be a button that advanced to the next value on
            each click: reaching "shopping: less" took four clicks through two
            wrong values - **and every click writes to the trip and syncs to the
            account** - with no way to see the order or the options. Now you click
            and see all three options with the current one ticked.
          */}
          <PrefSelect
            disabled={offline}
            label="קצב"
            current={t.preferences?.pace}
            options={[
              { value: 'relaxed', label: 'רגוע' },
              { value: 'packed', label: 'דחוס' },
            ]}
            onPick={(v) => setPrefs({ pace: v })}
          />
          <PrefSelect
            disabled={offline}
            label="מי נוסע"
            current={t.preferences?.party}
            options={[
              { value: 'couple', label: 'זוג' },
              { value: 'family', label: 'משפחה' },
              { value: 'friends', label: 'חברים' },
              { value: 'solo', label: PARTY_LABELS.solo },
            ]}
            onPick={(v) => setPrefs({ party: v })}
          />
          <PrefSelect
            disabled={offline}
            label="קניות"
            current={t.preferences?.shopping}
            options={[
              { value: 'more', label: 'יותר' },
              { value: 'normal', label: 'רגיל' },
              { value: 'less', label: 'פחות' },
            ]}
            onPick={(v) => setPrefs({ shopping: v })}
          />
          {t.preferences?.shabbatAware && <PrefChip label="שומרי שבת" />}
          {t.preferences?.budget && (
            <PrefChip
              label={
                { low: 'תקציב נמוך', medium: 'תקציב בינוני', high: 'תקציב גבוה' }[
                  t.preferences.budget
                ]
              }
            />
          )}
        </div>
      )}

      {/* ---------- "Today": companion mode while the trip is under way ---------- */}
      {t && todayIdx !== null && (() => {
        const todayDay = t.days[todayIdx];
        const dst = destOf(todayDay.citySlug);
        const iso = dayDate(t, todayIdx);
        // The map opens on today by itself, the list does not: this is about the list
        const viewingToday = readingDayId === todayDay.id;
        return (
          <div className="mt-5 flex flex-wrap items-center gap-x-2.5 gap-y-1.5 border-s-2 border-sunset ps-4 print:hidden">
            <span className="text-sm font-bold text-night">
              היום · יום {todayIdx + 1} מתוך {t.days.length}
              {dst ? ` ${inHe(dst.name)}` : ''}
              {iso ? ` · ${formatHebrewDate(iso, { weekday: true })}` : ''}
            </span>
            <span className="min-w-0 flex-1 truncate text-xs font-semibold text-night/70">
              {dayDescription(todayDay, dst)}
            </span>
            {!viewingToday && (
              <button
                onClick={() => goToDay(todayDay.id)}
                className="rounded-full bg-sunset px-3 py-1 text-xs font-bold text-cream transition hover:bg-sunset-deep"
              >
                ליום של היום ←
              </button>
            )}
          </div>
        );
      })()}

      {/* ---------- The open part, and beside it the map and the conversation ---------- */}
      {/*
        The plan was the narrowest of three columns, 288px of the 1,120 there are, which is what
        turned every stop into a tall ribbon of text. It has the wide column now; the map and the
        conversation share the other one and stay in view. The conversation is on top: under the map
        its field was below the fold until the page was scrolled.
      */}
      <div className="mt-5 grid gap-x-8 gap-y-3 lg:grid-cols-[minmax(0,1fr)_minmax(0,22rem)] lg:grid-rows-[auto_1fr] xl:gap-x-10 xl:grid-cols-[minmax(0,1fr)_minmax(0,27rem)] print:block">
        {t && <TripTabs tab={tab} onTab={showPart} openBookings={openBookingCount(t)} />}
        {/* On phones the map belongs to the plan, and the conversation is the bar at the bottom */}
        <div
          ref={sideRef}
          className={`lg:col-start-2 lg:row-span-2 lg:row-start-1 lg:block print:hidden ${tab === 'plan' ? '' : 'hidden'}`}
        >
          <div className="lg:sticky lg:top-20 lg:flex lg:h-[calc(100vh-6.5rem)] lg:max-h-[56rem] lg:min-h-[34rem] lg:flex-col lg:gap-3">
            <ChatPanel
              chat={chat}
              {...chatCopy}
              className={`hidden lg:flex ${
                // Compact until there is a conversation, and then the larger share of the column
                chat.messages.length === 0 && !chat.loading ? 'lg:shrink-0' : 'lg:flex-[1.7]'
              }`}
            />
            {mapMode === 'trip' && tripGroups.length > 0 ? (
              <>
                <div className="relative isolate h-60 overflow-hidden rounded-2xl ring-1 ring-night/10 sm:h-80 lg:h-auto lg:min-h-0 lg:flex-1">
                {/*
                  The view switch sits on the map, not in a row of its own above
                  it. It is a control of the map, and as a separate row it cost
                  ~60px of the screen height where the trip needs to be visible -
                  in the screen Netanel photographed, almost half the height was
                  controls before the map even started. Physical `right`/`left` on
                  purpose: the Leaflet container is LTR and the zoom controls sit
                  at physical left, so the switch goes to physical right.
                */}
                {t && t.days.length > 1 && tripGroups.length > 0 && (
                  <MapModeSwitch
                    mode={mapMode}
                    dayLabel={`יום ${dayIndex + 1}`}
                    onMode={setMapMode}
                  />
                )}
                  <PlacesMap
                    center={{
                      lat: tripGroups[0].places[0].lat,
                      lng: tripGroups[0].places[0].lng,
                    }}
                    zoom={12}
                    places={[]}
                    groups={tripGroups}
                    pins={allPins}
                    onPinMove={movePin}
                    placingPinId={placingPinId}
                  />
                </div>
                {/* Day legend - clicking jumps to that day */}
                <div className="mt-1 flex shrink-0 flex-wrap justify-center gap-x-1.5 print:hidden">
                  {t!.days.map((d, i) => {
                    const g = tripGroups.find((gr) => gr.badge === String(i + 1));
                    if (!g) return null;
                    return (
                      <button
                        key={d.id}
                        onClick={() => {
                          goToDay(d.id);
                          setMapMode('day');
                        }}
                        className="flex items-center gap-1.5 rounded-full px-2 py-1 text-xs font-semibold text-night/70 transition hover:text-night"
                      >
                        <span
                          className="h-2.5 w-2.5 shrink-0 rounded-full"
                          style={{ background: g.color }}
                        />
                        יום {i + 1}
                      </button>
                    );
                  })}
                </div>
              </>
            ) : dayDest && places.length > 0 ? (
              <div className="relative isolate h-60 overflow-hidden rounded-2xl ring-1 ring-night/10 sm:h-80 lg:h-auto lg:min-h-0 lg:flex-1">
              {/*
                The view switch sits on the map, not in a row of its own above it.
                It is a control of the map, and as a separate row it cost ~60px of
                the screen height where the trip needs to be visible - in the
                screen Netanel photographed, almost half the height was controls
                before the map even started. Physical `right`/`left` on purpose:
                the Leaflet container is LTR and the zoom controls sit at physical
                left, so the switch goes to physical right.
              */}
              {t && t.days.length > 1 && tripGroups.length > 0 && (
                <MapModeSwitch
                  mode={mapMode}
                  dayLabel={`יום ${dayIndex + 1}`}
                  onMode={setMapMode}
                />
              )}
                <PlacesMap
                  center={dayDest.center}
                  zoom={dayDest.zoom}
                  places={places}
                  numbered
                  showRoute
                  pins={dayPins}
                  onPinMove={movePin}
                  placingPinId={placingPinId}
                />
              </div>
            ) : (
              <div className="flex h-40 items-center justify-center rounded-2xl border-2 border-dashed border-night/15 px-6 text-center text-sm font-medium leading-relaxed text-night/65 lg:h-auto lg:min-h-0 lg:flex-1">
                {t
                  ? 'אין עדיין עצירות ביום הזה. אפשר להוסיף מהרשימה או לבקש מהסוכן'
                  : 'כאן תופיע המפה של הטיול ברגע שהסוכן יבנה אותו'}
              </div>
            )}
            {/*
              The pins, the order and the route line are drawn from stored data and
              work with no network - the background tiles come from an external
              server and do not. Without this sentence, a grey map with floating
              pins reads exactly like a failure.
            */}
            {offline && (places.length > 0 || tripGroups.length > 0) && (
              <p className="mt-2 text-center text-xs font-medium text-night/65 print:hidden">
                מפת הרקע דורשת חיבור. העצירות, הסדר והמסלול מוצגים מהמידע השמור.
              </p>
            )}
          </div>
        </div>

        <div className={`min-w-0 lg:col-start-1 ${t ? 'lg:row-start-2' : 'lg:row-start-1'}`}>
          {/* ---------- The plan ---------- */}
          <div
            id="trip-part-plan"
            role={t ? 'tabpanel' : undefined}
            aria-labelledby={t ? 'trip-tab-plan' : undefined}
            className={`print:hidden ${tab === 'plan' ? '' : 'hidden'}`}
          >
            {t && t.days.length > 0 && (
              <DayStrip
                cities={dayRuns}
                activeId={t.days.some((d) => d.id === readingDayId) ? readingDayId : t.days[0].id}
                onPick={goToDay}
                action={
                  <AddDayPicker
                    disabled={offline}
                    tripCitySlugs={t.citySlugs}
                    onAddDay={async (slug) => {
                      const severe = severeAmong([slug], t.days.map((d) => d.citySlug));
                      if (severe.length > 0 && !(await confirmSevere(severe))) return;
                      trip.addDay(slug);
                    }}
                  />
                }
              />
            )}
            {/* Every day, one after the other (see `listRef` above) */}
            <div ref={listRef} className="mt-6 min-w-0 space-y-12">
              {t && day && dayDest ? (
                t.days.map((d, i) => renderDay(d, i))
              ) : t ? (
                <div className="py-8 text-center">
                  <p className="display text-xl text-night">הטיול עוד ריק</p>
                  <p className="mt-1.5 text-sm leading-relaxed text-night/65">
                    בוחרים עיר ליום הראשון, או מבקשים מהסוכן בשיחה.
                  </p>
                  <div className="mt-4 flex justify-center">
                    <AddDayPicker
                      disabled={offline}
                      tripCitySlugs={t.citySlugs}
                      onAddDay={async (slug) => {
                        const severe = severeAmong([slug], []);
                        if (severe.length > 0 && !(await confirmSevere(severe))) return;
                        trip.addDay(slug);
                      }}
                    />
                  </div>
                </div>
              ) : (
                <NewTripStatus chat={chat} onOpenChat={() => setChatOpen('tap')} />
              )}
            </div>

            {/* What the traveller already arranged. With the plan, because a pin is placed on the map */}
            {t && (
              <div className="mt-10">
                <PinsPanel
                  trip={t}
                  destinations={destinations}
                  placingPinId={placingPinId}
                  onStartPlacing={setPlacingPinId}
                  onRemovePin={removePin}
                />
              </div>
            )}

            {/* Not signed in: the trip lives in this browser only. After the plan, not above it. */}
            {totalStops > 0 && <SaveToAccountNote />}

            {totalStops > 0 && (
              <button
                type="button"
                onClick={() => showPart('prep')}
                className="group mt-10 flex w-full items-center justify-between gap-4 border-y border-night/15 py-5 text-start"
              >
                <span>
                  <span className="block font-bold text-night">המסלול מוכן? עוברים להכנות</span>
                  <span className="mt-0.5 block text-sm text-night/70">
                    טיסות, לינה, ביטוח, ציוד וכמה זה יעלה
                  </span>
                </span>
                <span aria-hidden className="text-lg text-sunset-deep transition group-hover:-translate-x-1">
                  ←
                </span>
              </button>
            )}
          </div>

          {/*
            ---------- What is left to arrange ----------

            Hidden and not removed while another part is open: the pre-departure check's printable
            report lives in here and has to reach the PDF, and a panel resuming after a login has to
            be there to resume.
          */}
          {t && (
            <div
              id="trip-part-prep"
              role="tabpanel"
              aria-labelledby="trip-tab-prep"
              className={tab === 'prep' ? '' : 'hidden print:block'}
            >
              {t.days.length === 0 && (
                <p className="py-6 text-sm leading-relaxed text-night/65">
                  קודם מוסיפים ימים למסלול, ואז יופיע כאן מה צריך להכין.
                </p>
              )}
              {/*
                The paid section: one closed bar, first. Netanel moved it here from the bottom,
                where it was buried, and out of the free stack, where it read as an advertisement
                between working tools. Closed, it costs what is under it a single row.
              */}
              {t.days.length > 0 && (
                <PaidTools tripId={t.id} startDate={t.startDate} endDate={t.endDate}>
                  <PreDepartureCheck trip={t} offline={offline} />
                </PaidTools>
              )}
              {t.days.length > 0 && (
                <>
                  {/* First of the free ones, because a closure on a chosen date changes the plan
                      itself. Renders nothing when there is nothing to report. */}
                  <TripDateNotes trip={t} destinations={destinations} />
                  {/* Only when the kashrut preference is on, never assumed */}
                  <ShabbatKosherPanel trip={t} destOf={destOf} />
                  <BookingPanel
                    trip={t}
                    destinations={destinations}
                    onSetPreferences={setPrefs}
                    offline={offline}
                  />
                  {/*
                    Partner content, which is why it never enters the trip itself: there is no path
                    by which a Viator activity becomes a stop. It loads only on click.
                  */}
                  {day && dayDest && !offline && (
                    <ActivitiesPanel citySlug={dayDest.slug} cityName={dayDest.name} />
                  )}
                  <TripCost
                    trip={t}
                    destinations={destinations}
                    onSetPreferences={setPrefs}
                    offline={offline}
                  />
                  <TripGear trip={t} destinations={destinations} />
                </>
              )}
            </div>
          )}

          {/* ---------- Friends and sharing ---------- */}
          {t && (
            <div
              id="trip-part-share"
              role="tabpanel"
              aria-labelledby="trip-tab-share"
              className={tab === 'share' ? '' : 'hidden print:block'}
            >
              {!hasExploredCity && (
                <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 py-5 print:hidden">
                  <div className="min-w-0 flex-[1_1_16rem]">
                    <p className="font-bold text-night">קישור לטיול</p>
                    <p className="mt-0.5 text-sm leading-relaxed text-night/70">
                      מי שמקבל אותו רואה את כל המסלול ויכול לשמור אותו אצלו.
                    </p>
                  </div>
                  <Btn
                    onClick={copyShareLink}
                    disabled={offline}
                    icon={<LinkIcon />}
                    title={offline ? OFFLINE_HINT : undefined}
                  >
                    העתקת קישור
                  </Btn>
                </div>
              )}
              {/* Free since 2026-11-24 (it was inside PaidTools before) */}
              {t.days.length > 0 && <TripGroupPanel trip={t} destOf={destOf} />}
              {/* Only a trip with real content: there is nothing to publish from an empty plan */}
              {t.days.length > 0 && <PublishTripPanel trip={t} offline={offline} />}
            </div>
          )}
        </div>
      </div>

      {/* ---------- Print / PDF export: branded cover + days + footer ---------- */}
      {t && (
        <div className="hidden print:block">
          {/* Cover page */}
          <div className="print-cover">
            <div className="print-cover-rule" aria-hidden />
            <div className="print-cover-center">
              <Logo className="print-logo" />
              <p className="print-brand">
                טיול<span>+</span>
              </p>
              <h1>{t.name}</h1>
              <p className="print-meta">
                {daysHe(t.days.length)} · {totalStops} עצירות
                {formatHebrewRange(t.startDate, t.endDate)
                  ? ` · ${formatHebrewRange(t.startDate, t.endDate)}`
                  : ''}
              </p>
              <div className="print-cities">
                {Array.from(new Set(t.days.map((d) => d.citySlug))).map((slug) => {
                  const dst = destOf(slug);
                  return dst ? (
                    <span key={slug} className="print-city-chip">
                      {dst.name}
                    </span>
                  ) : null;
                })}
              </div>
            </div>
            <p className="print-cover-foot">
              סוכן הנסיעות החכם · הופק {new Date().toLocaleDateString('he-IL')}
            </p>
          </div>

          {/* The days */}
          {t.days.map((d, i) => {
            const dst = destOf(d.citySlug);
            const prev = i > 0 ? t.days[i - 1] : null;
            const dayStops = d.placeIds
              .map((pid) => placeOf(d.citySlug, pid))
              .filter((p): p is Place => Boolean(p));
            return (
              <div key={d.id}>
                {prev && prev.citySlug !== d.citySlug && (
                  <p className="print-leg">
                    {legOf(prev.citySlug, d.citySlug).emoji} מעבר:{' '}
                    {destOf(prev.citySlug)?.name} ← {dst?.name} ·{' '}
                    {legOf(prev.citySlug, d.citySlug).label}
                  </p>
                )}
                <section className="print-day">
                  <header className="print-day-head">
                    <span className="print-day-num">{i + 1}</span>
                    <div>
                      <h2>
                        יום {i + 1} · {dst?.name}
                        {(() => {
                          const iso = dayDate(t, i);
                          return iso ? ` · ${formatHebrewDate(iso, { weekday: true })}` : '';
                        })()}
                      </h2>
                      <p className="print-day-desc">{dayDescription(d, dst)}</p>
                    </div>
                  </header>
                  {d.notes && <p className="print-day-notes">💡 {d.notes}</p>}
                  <ol className="print-stops">
                    {dayStops.map((p, j) => (
                      <li key={p.id} className="print-stop">
                        <span className="print-stop-num">{j + 1}</span>
                        <div className="print-stop-body">
                          <p className="print-stop-name">
                            {p.name}
                            {p.mustSee && (
                              <span className="print-stop-star" title="חובה לראות">
                                ★
                              </span>
                            )}
                            <span className="print-stop-local">{p.nameLocal}</span>
                          </p>
                          <p className="print-stop-cat">{categoryMeta[p.category].label}</p>
                          {p.description && (
                            <p className="print-stop-desc">{p.description}</p>
                          )}
                          {p.kosherNote && (
                            <p className="print-stop-kosher">✡️ {p.kosherNote}</p>
                          )}
                        </div>
                      </li>
                    ))}
                  </ol>
                  {dayStops.length === 0 && (
                    <p className="print-day-notes">אין עדיין עצירות ביום הזה</p>
                  )}
                </section>
              </div>
            );
          })}

          {/* Shabbat annex: exactly the same computation as the panel (shabbatRows.ts) */}
          {(() => {
            const rows = shabbatRowsFor(t, destOf);
            if (rows.length === 0) return null;
            return (
              <section className="print-annex">
                <h2>🕯️ זמני שבת במסלול</h2>
                <ul>
                  {rows.map((s) => (
                    <li key={s.fridayIso}>
                      <strong>
                        שבת {inHe(s.cityName)} · יום {s.dayNumber} · {formatHebrewDate(s.fridayIso)}
                      </strong>
                      {s.candles && s.havdalah
                        ? ` — הדלקת נרות ${s.candles} · צאת השבת ${s.havdalah} (שעון מקומי)`
                        : ' — בדקו לוח זמנים מקומי'}
                    </li>
                  ))}
                </ul>
                <p className="print-annex-note">
                  מחושב אסטרונומית: נרות 18 דק׳ לפני השקיעה, צאת השבת לפי 8.5 מעלות. אלה מנהגים
                  משתנים, בדקו עם הרב שלכם.
                </p>
              </section>
            );
          })()}

          {/* Kashrut annex: only when the preference is on - the same opt-in rule as the panel */}
          {t.preferences?.kosher === true &&
            (() => {
              const cities = Array.from(new Set(t.days.map((d) => d.citySlug)))
                .map((slug) => destOf(slug))
                .filter((d): d is NonNullable<typeof d> => Boolean(d))
                .map((dst) => ({
                  dst,
                  places: dst.places.filter((p) => p.category.startsWith('kosher')),
                }))
                .filter((c) => c.places.length > 0 || c.dst.practical?.kosherOverview);
              if (cities.length === 0) return null;
              return (
                <section className="print-annex">
                  <h2>✡️ כשרות בערי הטיול</h2>
                  {cities.map(({ dst, places }) => (
                    <div key={dst.slug} className="print-annex-city">
                      <h3>{dst.name}</h3>
                      {dst.practical?.kosherOverview && <p>{dst.practical.kosherOverview}</p>}
                      {places.length > 0 && (
                        <ul>
                          {places.map((p) => (
                            <li key={p.id}>
                              <strong>{p.name}</strong>
                              {/*
                                The printed annex carries the same three things
                                the badge does - what the supervision is, when
                                we read it, and the caveat - because a printed
                                page is the copy somebody actually carries to
                                the restaurant, and it is the one place they
                                cannot tap through for detail.
                              */}
                              {` — ${kashrutSummary(p.kashrut)} · ${kashrutCaveat(p.kashrut)}`}
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  ))}
                </section>
              );
            })()}

          {/* Footer: disclaimer + BlackZ signature */}
          <div className="print-footer">
            <p className="print-disclaimer">
              הטיול תוכנן בעזרת AI · לוודא כשרות, שעות ומחירים מול המקומות עצמם לפני הנסיעה
              <br />
              הופק ע&quot;י טיול+
            </p>
            <div className="print-signature">
              <blackz-signature></blackz-signature>
            </div>
          </div>
        </div>
      )}
    </div>

      {conversation}

      {/* Import a map from Google My Maps -> saved as an explored destination + a new trip */}
      <ImportMapModal
        open={importOpen}
        onClose={() => setImportOpen(false)}
        onImported={(dest, newTrip) => {
          chat.addExplored(dest);
          trip.createTripFrom(newTrip);
          setSelectedDayId(null);
          setMapMode('day');
        }}
      />

    </>
  );
}

function Btn({
  children,
  onClick,
  danger = false,
  icon,
  iconClassName = '',
  disabled = false,
  title,
}: {
  children: React.ReactNode;
  onClick: () => void;
  danger?: boolean;
  icon?: React.ReactNode;
  iconClassName?: string;
  disabled?: boolean;
  title?: string;
}) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      title={title}
      className={`inline-flex min-h-11 items-center gap-1.5 rounded-full px-4 text-sm font-semibold transition disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-shell disabled:hover:ring-night/15 ${
        danger
          ? 'bg-shell text-sunset-deep ring-1 ring-night/10 hover:bg-sunset hover:text-cream'
          : 'bg-shell text-night ring-1 ring-night/15 hover:bg-night/5 hover:ring-night/30'
      }`}
    >
      {icon && <span className={`opacity-80 ${iconClassName}`}>{icon}</span>}
      {children}
    </button>
  );
}

/** The most recent non-empty reply from the agent, or null if it has not spoken yet. */
function lastAssistantReply(messages: { role: string; content: string }[]): string | null {
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i];
    if (m.role === 'assistant' && m.content.trim()) return m.content.replaceAll('**', '').trim();
  }
  return null;
}

/**
 * A preference chip that opens into a list of values. `undefined` clears the
 * preference - an explicit row ("no preference") rather than another step around
 * a cycle, because "I did not choose" is a real state the agent reads and not
 * merely an absence.
 */
function PrefSelect<T extends string>({
  label,
  current,
  options,
  onPick,
  disabled = false,
}: {
  label: string;
  current: T | undefined;
  options: { value: T; label: string }[];
  onPick: (v: T | undefined) => void;
  disabled?: boolean;
}) {
  const currentLabel = options.find((o) => o.value === current)?.label;
  return (
    <Menu
      chip
      chipActive={Boolean(current)}
      ariaLabel={`בחירת ${label}`}
      label={currentLabel ? `${label}: ${currentLabel}` : label}
      items={[
        ...options.map((o) => ({
          label: o.label,
          selected: o.value === current,
          disabled,
          onClick: () => onPick(o.value),
        })),
        ...(current
          ? [{ label: 'בלי העדפה', separated: true, disabled, onClick: () => onPick(undefined) }]
          : []),
      ]}
    />
  );
}

function PrefChip({ label }: { label: string }) {
  return (
    <span className="px-1 text-sm font-medium text-night/70">
      {label}
    </span>
  );
}

function ToggleChip({
  active,
  label,
  onClick,
  disabled = false,
}: {
  active: boolean;
  label: string;
  onClick: () => void;
  disabled?: boolean;
}) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      title={disabled ? OFFLINE_HINT : undefined}
      aria-pressed={active}
      className={`min-h-10 rounded-full px-4 text-sm font-semibold ring-1 transition ${
        active
          ? 'bg-night text-cream ring-night'
          : 'text-night/75 ring-night/15 hover:text-night hover:ring-night/35'
      }`}
    >
      {label}
    </button>
  );
}

/**
 * The "this day / whole trip" switch - floating on the map in the corner,
 * because it is a control of the map. Rendered only when there is more than one
 * day to draw at all (the parent decides).
 */
function MapModeSwitch({
  mode,
  dayLabel,
  onMode,
}: {
  mode: 'day' | 'trip';
  dayLabel: string;
  onMode: (m: 'day' | 'trip') => void;
}) {
  return (
    <div className="pointer-events-none absolute right-2 top-2 z-[1001] print:hidden">
      <div className="pointer-events-auto inline-flex rounded-full bg-shell/95 p-0.5 shadow-[0_2px_10px_-4px_rgba(36,27,77,0.45)] ring-1 ring-night/10 backdrop-blur-[2px]">
        <button
          onClick={() => onMode('day')}
          aria-pressed={mode === 'day'}
          className={`rounded-full px-3 py-1 text-xs font-bold transition ${
            mode === 'day' ? 'bg-night/10 text-night' : 'text-night/65 hover:text-night'
          }`}
        >
          {dayLabel}
        </button>
        <button
          onClick={() => onMode('trip')}
          aria-pressed={mode === 'trip'}
          className={`rounded-full px-3 py-1 text-xs font-bold transition ${
            mode === 'trip' ? 'bg-night/10 text-night' : 'text-night/65 hover:text-night'
          }`}
        >
          כל הטיול
        </button>
      </div>
    </div>
  );
}

function fitToText(el: HTMLTextAreaElement) {
  if (el.clientWidth === 0) return;
  el.style.height = 'auto';
  el.style.height = `${el.scrollHeight + 2}px`;
}

/** A field as tall as the text in it, so nothing written in it is ever cut off */
function GrowingField({
  label,
  value,
  onChange,
  className,
  ...rest
}: Omit<ComponentProps<'textarea'>, 'value' | 'onChange' | 'ref' | 'rows' | 'aria-label'> & {
  /** Its accessible name: neither of these fields has room for a visible one */
  label: string;
  value: string;
  onChange: (v: string) => void;
}) {
  const ref = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    if (ref.current) fitToText(ref.current);
  }, [value]);
  // The width decides the number of lines, and behind another tab there is no width at all
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    let width = el.clientWidth;
    const watch = new ResizeObserver(() => {
      if (el.clientWidth === width) return;
      width = el.clientWidth;
      fitToText(el);
    });
    watch.observe(el);
    return () => watch.disconnect();
  }, []);
  return (
    <textarea
      ref={ref}
      aria-label={label}
      rows={1}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className={`resize-none overflow-hidden ${className ?? ''}`}
      {...rest}
    />
  );
}

/**
 * The day's note. One field per day, so a shared id would be a duplicate and a visible label would
 * repeat the day heading right above it - this is the case aria-label is actually for.
 */
function NoteField(props: ComponentProps<typeof GrowingField>) {
  return (
    <GrowingField
      placeholder="הערות ליום הזה…"
      className="mt-3 w-full rounded-e-lg border-s-2 border-zest bg-transparent py-1 pe-2 ps-4 text-base leading-relaxed text-night/80 outline-none transition placeholder:text-night/65 focus:bg-shell focus:ring-2 focus:ring-sunset/50 sm:text-sm"
      {...props}
    />
  );
}

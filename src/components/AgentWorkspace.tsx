'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useTrip } from '@/lib/trip/TripContext';
import { NEW_CHAT_EVENT } from '@/components/SiteNav';
import HeroPrompt from '@/components/HeroPrompt';
import TripWorkspace from '@/components/TripWorkspace';
import ResumeTrips from '@/components/ResumeTrips';
import { useAuth } from '@/lib/auth/AuthContext';
import { requestLogin } from '@/components/LoginGate';
import { usePullStatus } from '@/lib/trip/pullStatus';
import { clearDraft, loadDraft } from '@/lib/trip/chatStorage';

/**
 * The agent experience - the star of the site.
 *
 * Two states only:
 * 1. landing - one big input field centered on the screen + suggestion chips.
 *    Deliberately minimalist, and now also a "or continue an existing trip"
 *    row.
 * 2. The unified view (TripWorkspace) - one screen with the itinerary, the map
 *    and the conversation together. There is no longer a "chat tab" separate
 *    from a "plan tab": /planner renders exactly the same component, on the
 *    same Trip object.
 *
 * ## **The open trip lives in the URL, not in storage**
 *
 * This is a fix for a bug that touched every user: `currentId` was saved in
 * localStorage and never cleared, and the screen was chosen by it - so every
 * entry to /chat, from anywhere, fell into the previous trip. A question about
 * Norway was answered inside a Slovakia trip, because that trip was sent to
 * the server as context and edits were written into it.
 *
 * The rule now: a bare `/chat` is **always a new conversation** - and on such
 * an entry `currentId` is reset, so nothing gets dragged along.
 * `/chat?trip=<id>` is the only thing that opens an existing trip, and the
 * parameter **stays in the URL**, so a refresh stays in the same place. It
 * also follows that "continue" is always a link somebody clicked.
 */
/**
 * Writing the open trip to the URL, via the History API and not the router.
 *
 * `router.replace` is a soft navigation: when called only to drop a parameter
 * on the same page it did not actually update the URL (measured - the
 * parameter stayed). This screen reads its params from `window.location` and
 * not `useSearchParams` anyway, so there is no router state here that can get
 * out of sync.
 */
function writeTripParam(id: string | null) {
  writeChatUrl(id ? `/chat?trip=${encodeURIComponent(id)}` : '/chat');
}

/**
 * A conversation with no trip yet is held by the URL too. It used to be nowhere: a refresh before
 * the first trip existed came back to the empty landing screen, with the request gone. The words
 * are in this tab's storage (`chatStorage.ts`), and only this parameter brings them back, so a
 * bare `/chat` is still always a new conversation.
 */
const DRAFT_URL = '/chat?draft=1';

function writeChatUrl(url: string) {
  if (typeof window === 'undefined') return;
  if (window.location.pathname + window.location.search !== url)
    window.history.replaceState(null, '', url);
}

export default function AgentWorkspace() {
  const trip = useTrip();
  const auth = useAuth();
  const pull = usePullStatus();
  /** The trip the URL asked for - kept, so the account's copy can still open it after the pull. */
  const urlTripId = useRef<string | null>(null);
  const [started, setStarted] = useState(false);
  // The first request waiting to be sent inside the unified view (arriving from the homepage)
  const [pending, setPending] = useState<{ q?: string; kosher?: boolean }>({});
  /** This entry's conversation has no trip yet, and is kept in the tab until it does */
  const [draft, setDraft] = useState(false);
  const [pendingTripId, setPendingTripId] = useState<string | null>(null);
  const paramsHandled = useRef(false);
  /** We arrived with ?trip= - i.e. an explicit choice, not a new conversation */
  const resuming = useRef(false);
  /**
   * Whether this entry's trip has been decided (or that there is none).
   *
   * **This must block the workspace from rendering, not merely be a flag.** Child
   * effects run before parent effects, so `TripProvider` loads from storage only
   * after this screen has already mounted - meaning that without this block the
   * workspace would briefly load with the old trip and send the first question
   * along with it. Exactly the bug, in a fast version.
   */
  const [entryResolved, setEntryResolved] = useState(false);

  // Arriving from the homepage / from a trip tab in the nav: /chat?q=...&kosher=1
  // or /chat?trip=<id>. window.location rather than useSearchParams, so prerender
  // does not require a Suspense boundary.
  useEffect(() => {
    if (paramsHandled.current) return;
    paramsHandled.current = true;
    const params = new URLSearchParams(window.location.search);
    const q = params.get('q');
    const kosher = params.get('kosher') === '1';
    const tripId = params.get('trip');
    // ?q= and ?kosher= are dropped from the URL; ?trip= stays, it is what holds the screen
    if (q || kosher) writeTripParam(tripId);
    // Without the words behind it the parameter means nothing (a copied link, a closed tab)
    const resumeDraft = !q && !tripId && params.get('draft') === '1' && loadDraft() !== null;
    if (resumeDraft) {
      setDraft(true);
      setStarted(true);
    } else if (params.has('draft')) {
      writeTripParam(tripId);
    }
    if (tripId) {
      urlTripId.current = tripId;
      resuming.current = true;
      setPendingTripId(tripId);
      setStarted(true);
    }
    if (q && q.trim()) {
      setPending({ q: q.trim(), kosher });
      setStarted(true);
      if (!tripId) {
        setDraft(true);
        writeChatUrl(DRAFT_URL);
      }
    } else if (kosher) {
      setPending({ kosher });
    }
     
  }, []);

  // ?trip= is applied only after TripProvider has hydrated - otherwise the load
  // from storage (which runs after the children's effects) would overwrite the choice.
  useEffect(() => {
    if (!trip.hydrated) return;
    if (pendingTripId) {
      if (pendingTripId !== trip.currentId) trip.setCurrentId(pendingTripId);
      setPendingTripId(null);
      setEntryResolved(true);
      return;
    }
    /*
      **A clean entry = a clean conversation.** The trip that survived in storage was
      not chosen by anyone during this entry, so it is neither opened nor sent as
      context. It is not lost - it is in the "continue an existing trip" list and in
      the nav tabs.
    */
    if (!resuming.current && trip.currentId) trip.setCurrentId(null);
    setEntryResolved(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [trip.hydrated, pendingTripId]);

  /*
    Signing in as a different account than the one stored on this device clears
    the device's trips and with them `currentId` (see `switchAccount`) - while the
    URL still names the trip. Once the account's trips are in, open it if it is
    one of them.
  */
  useEffect(() => {
    const id = urlTripId.current;
    if (pull !== 'done' || !id || trip.currentId) return;
    if (trip.trips.some((x) => x.id === id)) trip.setCurrentId(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pull, trip.trips]);

  /*
    A trip created during the conversation goes into the URL. Without this, a refresh
    mid-planning would return to the landing screen - the URL is what holds the
    screen, so it has to know.
  */
  useEffect(() => {
    if (!trip.hydrated || !trip.currentId || pendingTripId) return;
    const now = new URLSearchParams(window.location.search).get('trip');
    if (now !== trip.currentId) {
      resuming.current = true;
      writeTripParam(trip.currentId);
    }
     
  }, [trip.hydrated, trip.currentId, pendingTripId]);

  /** Start a new conversation without abandoning the existing trip - it stays as a tab in SiteNav */
  function startNewTrip() {
    resuming.current = false;
    trip.setCurrentId(null);
    setPending({});
    setStarted(false);
    setDraft(false);
    clearDraft();
    writeTripParam(null);
  }

  /*
    Navigating to the same route does not remount: "plan a trip" from within
    /chat?trip=X changes the URL to /chat but the component stays - and the screen
    would have remained on the previous trip. SiteNav emits NEW_CHAT_EVENT for
    exactly this case; popstate covers the same gap for browser back/forward. The
    functions are called through a ref so the listeners register once and always
    see the current state.
  */
  const startNewTripRef = useRef(startNewTrip);
  useEffect(() => {
    startNewTripRef.current = startNewTrip;
  });
  useEffect(() => {
    const onNewChat = () => startNewTripRef.current();
    const onPop = () => {
      const tripId = new URLSearchParams(window.location.search).get('trip');
      if (tripId) {
        resuming.current = true;
        setPendingTripId(tripId);
        setStarted(true);
      } else {
        startNewTripRef.current();
      }
    };
    window.addEventListener(NEW_CHAT_EVENT, onNewChat);
    window.addEventListener('popstate', onPop);
    return () => {
      window.removeEventListener(NEW_CHAT_EVENT, onNewChat);
      window.removeEventListener('popstate', onPop);
    };
  }, []);

  /*
    **`trip.currentTrip` no longer decides the screen.** That was the bug: a value
    saved from a previous time determined where you landed. Now only an action in
    this entry opens a screen - a question that was sent, or a ?trip= someone clicked.
  */
  const showWorkspace = started;

  // At most one frame, until hydration has decided what this entry's trip is
  if (showWorkspace && !entryResolved) return null;

  /*
    Asked for a specific trip, and it is not on this device.

    Trips live in this browser's storage, so /chat?trip=<id> is a real URL for
    the person who built it and a dead one for everybody else - which is every
    user who clears their browser data, switches phone, or opens their own trip
    link in a second browser. They used to get the empty screen with an "the
    agent is building…" badge and "the map will appear here once the agent
    builds it", so the site sat there claiming to work on something forever.
    Waited 8+ seconds in the report; nothing was ever going to happen.

    The distinction that makes this safe: during a real build `currentId` is
    only set once the trip object exists, so a trip mid-creation is never
    mistaken for a missing one.
  */
  const requestedTripMissing =
    showWorkspace &&
    entryResolved &&
    trip.hydrated &&
    !!trip.currentId &&
    !trip.trips.some((x) => x.id === trip.currentId);

  /*
    **Not "missing" while the account may still have it.** A signed-in traveller
    opening their own link on a new device saw "not found" until the account's
    trips arrived, and a tap on "new trip" in that window lost the trip. So: wait
    for the sign-in state, and for a signed-in account, for its pull.
  */
  const accountPending = auth.enabled && (!auth.ready || (!!auth.user && pull !== 'done'));

  if (requestedTripMissing && accountPending) {
    return (
      <div className="mx-auto max-w-lg py-16 text-center" role="status">
        <div className="text-4xl" aria-hidden>
          🧳
        </div>
        <p className="mt-3 font-semibold text-night/70">פותחים את הטיול מהחשבון…</p>
      </div>
    );
  }

  if (requestedTripMissing) {
    const signedOut = auth.enabled && !auth.user;
    return (
      <div className="rise-in mx-auto flex max-w-lg flex-col items-center py-10 text-center">
        <div className="text-4xl" aria-hidden>
          🧳
        </div>
        <h1 className="display mt-3 text-2xl text-night">הטיול הזה לא נמצא במכשיר הזה</h1>
        <p className="mt-3 leading-relaxed text-night/65">
          הטיולים נשמרים בדפדפן שבו בנו אותם. אם בניתם אותו בטלפון אחר, בדפדפן אחר, או
          שניקיתם את נתוני הגלישה, הוא פשוט לא כאן. לא מחקנו אותו.
        </p>
        {signedOut ? (
          <>
            {/*
              The one thing that can actually bring the trip back, and the screen
              used to describe it without offering it: someone who built the trip
              while signed in gets it here by signing in, and AccountSync opens it.
            */}
            <p className="mt-2 text-sm leading-relaxed text-night/70">
              בניתם אותו כשהייתם מחוברים לחשבון? התחברו, והוא ייפתח כאן.
            </p>
            <div className="mt-5 flex flex-wrap justify-center gap-2">
              <button
                onClick={() => requestLogin('save-trips')}
                className="rounded-xl bg-sunset px-5 py-3 font-bold text-cream transition hover:bg-sunset-deep"
              >
                התחברות לחשבון
              </button>
              <button
                onClick={() => startNewTripRef.current()}
                className="rounded-xl bg-shell px-5 py-3 font-bold text-night ring-1 ring-night/15 transition hover:ring-night/30"
              >
                בניית טיול חדש
              </button>
            </div>
          </>
        ) : (
          <>
            <p className="mt-2 text-sm leading-relaxed text-night/70">
              {auth.user
                ? 'הוא גם לא בחשבון שאתם מחוברים אליו. אולי נבנה בחשבון אחר, או לפני שהתחברתם במכשיר שבו נבנה.'
                : 'עם חשבון זה לא קורה: הטיולים נשמרים אצלנו ונפתחים בכל מכשיר, גם אחרי ניקוי הדפדפן.'}
            </p>
            <button
              onClick={() => startNewTripRef.current()}
              className="mt-5 rounded-xl bg-sunset px-5 py-3 font-bold text-cream transition hover:bg-sunset-deep"
            >
              בניית טיול חדש
            </button>
          </>
        )}
        {/* The trips that ARE on this device - the likeliest thing they wanted */}
        <ResumeTrips className="mt-8" />
        <Link
          href="/countries"
          className="mt-6 text-sm font-semibold text-night/65 transition hover:text-sunset-deep"
        >
          או גולשים בקטלוג היעדים ←
        </Link>
      </div>
    );
  }

  if (!showWorkspace) {
    return (
      <div className="flex min-h-[calc(100vh-230px)] flex-col items-center justify-center py-10">
        <h1 className="display rise-in text-center text-4xl text-night sm:text-6xl">
          לאן טסים הפעם?
        </h1>
        <p className="rise-in mt-4 max-w-xl text-center leading-relaxed text-night/70">
          ספרו לי מה בא לכם, ואני אבנה מסלול אמיתי, יום-אחרי-יום, על מפה ובעברית.
        </p>

        {/* Shared input + chips - a chip fills the field for editing, submitting starts the conversation */}
        <div className="rise-in-late mt-8 w-full max-w-2xl">
          <HeroPrompt
            onSubmit={(text, kosher) => {
              setPending({ q: text, kosher });
              setStarted(true);
              setDraft(true);
              writeChatUrl(DRAFT_URL);
            }}
          />
        </div>

        <ResumeTrips className="rise-in-late mt-8" />

        <div className="rise-in-late mt-8 flex flex-wrap justify-center gap-x-5 gap-y-2 text-sm font-semibold text-night/65">
          <Link href="/countries" className="transition hover:text-sunset-deep">
            או גולשים בקטלוג היעדים ←
          </Link>
          <Link href="/planner" className="transition hover:text-sunset-deep">
            מעדיפים לבנות עם כפתורים? למתכנן ←
          </Link>
        </div>
      </div>
    );
  }

  return (
    <TripWorkspace
      onNewTrip={startNewTrip}
      initialQuery={pending.q}
      initialKosher={pending.kosher}
      keepDraft={draft}
    />
  );
}

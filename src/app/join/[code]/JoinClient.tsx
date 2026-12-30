'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useAuth } from '@/lib/auth/AuthContext';
import { track } from '@/lib/analytics';
import BuiltWithTiyul from '@/components/BuiltWithTiyul';
import { authHeader } from '@/lib/auth/client';
import ThinkingIndicator from '@/components/ThinkingIndicator';
import JoinSkeleton from './JoinSkeleton';
import TravelNotices from '@/components/TravelNotices';
import { InvitePreviewView, InviteProblemView } from './InvitePreviewView';
import PlanHero from '@/components/trip/PlanHero';
import MoreText from '@/components/MoreText';
import { ThumbUpIcon } from '@/components/trip/icons';
import { ZoomablePhoto } from '@/components/PhotoLightbox';
import GroupComments from '@/components/group/GroupComments';
import GroupDates from '@/components/group/GroupDates';
import GroupRsvp from '@/components/group/GroupRsvp';
import SuggestPlace from '@/components/group/SuggestPlace';
import { categoryMeta } from '@/lib/categories';
import { daysHe } from '@/lib/duration';
import type { EnrichedSnapshot, EnrichedStop } from '@/lib/server/tripSnapshot';
import type { VoteTally } from '@/lib/server/groupTrips';
import { applyVote, nextVote } from '@/lib/trip/voteTally';
import { commentsFor, type GroupPayload } from '@/lib/trip/groupClient';
import type { InvitePreview, InviteProblem } from '@/lib/trip/invitePreview';
import type { Place } from '@/lib/types';

/** The shape PlaceThumb needs, from a snapshot stop (photo/category resolved on the server). */
function asPlace(s: EnrichedStop): Place {
  return {
    id: s.id,
    name: s.name,
    nameLocal: s.name,
    category: s.category,
    lat: s.lat,
    lng: s.lng,
    description: s.description ?? '',
    ...(s.photo ? { photo: s.photo } : {}),
  };
}

const VOTE =
  'flex min-h-11 min-w-16 touch-manipulation items-center justify-center gap-2 rounded-full px-4 text-sm font-bold ring-1 transition active:scale-95';

type Planning = Omit<GroupPayload, 'votes' | 'trip'>;

const EMPTY_PLANNING: Planning = {
  comments: [],
  suggestions: [],
  dateOptions: [],
  dateVotes: [],
  rsvp: [],
  memberIds: [],
};

/** A route's error code as one of the screens we can show; anything unknown is 'failed'. */
function asProblem(error: unknown): InviteProblem {
  return error === 'not-found' || error === 'expired' || error === 'full' || error === 'rate-limited'
    ? error
    : 'failed';
}

/**
 * The friend's side: joining by code, seeing the trip live, and planning ON it -
 * voting, saying why, proposing places, answering dates, saying whether they are
 * coming. The trip is read from the server on every load, so the organizer's
 * edits show up on refresh.
 *
 * Everything here except the vote takes the server's answer as truth, because
 * every write returns the whole planning payload - one round trip, no second
 * fetch, and no chance of two halves of the screen disagreeing.
 *
 * The vote is the deliberate exception and is hand-rolled below: it has to paint
 * before the round trip, so it keeps its own refs and MERGES a reply rather than
 * replacing state with it.
 */
export default function JoinClient({ code }: { code: string }) {
  const auth = useAuth();
  const [phase, setPhase] = useState<'loading' | 'error' | 'ready'>('loading');
  const [problem, setProblem] = useState<InviteProblem>('failed');
  /** The signed-out view: the outline, or why there is none. Null while it loads. */
  const [guest, setGuest] = useState<InvitePreview | InviteProblem | null>(null);
  const [trip, setTrip] = useState<EnrichedSnapshot | null>(null);
  const [votes, setVotes] = useState<Map<string, VoteTally>>(new Map());
  const [planning, setPlanning] = useState<Planning>(EMPTY_PLANNING);
  /**
   * Has this visitor actually taken part yet - voted or written a comment.
   *
   * Gates the one promotional line on the page (see the footer). RSVP and the
   * date poll deliberately do not count: they are two taps somebody makes
   * before they have seen the itinerary do anything, and the line is meant to
   * arrive after the product has been useful to them, not after they confirmed
   * they are coming.
   */
  const [participated, setParticipated] = useState(false);

  /** What is on screen right now - read synchronously so a fast second tap builds on the first. */
  const votesRef = useRef<Map<string, VoteTally>>(new Map());
  /** The last tally the SERVER gave for a place - the only honest thing to roll back to. */
  const serverRef = useRef<Map<string, VoteTally>>(new Map());
  /** Per-place click counter, so a reply that a newer tap superseded is ignored. */
  const seqRef = useRef<Map<string, number>>(new Map());
  /** Places whose write has not come back yet - their local number survives a merge. */
  const pendingRef = useRef<Set<string>>(new Set());

  const myId = auth.user?.id ?? null;

  /** Every reply carries the whole planning payload; this is the one place it lands. */
  function absorb(data: Partial<GroupPayload>) {
    setPlanning({
      comments: data.comments ?? [],
      suggestions: data.suggestions ?? [],
      dateOptions: data.dateOptions ?? [],
      dateVotes: data.dateVotes ?? [],
      rsvp: data.rsvp ?? [],
      memberIds: data.memberIds ?? [],
    });
  }

  // Signed out: the outline only. Nothing here joins or writes.
  useEffect(() => {
    if (!auth.ready || auth.user) return;
    let alive = true;
    void (async () => {
      let next: InvitePreview | InviteProblem = 'failed';
      try {
        const res = await fetch(`/api/group/preview?code=${encodeURIComponent(code)}`);
        const data = (await res.json().catch(() => null)) as {
          preview?: InvitePreview;
          error?: string;
        } | null;
        next = data?.preview ?? asProblem(data?.error);
      } catch {
        /* no network - 'failed' offers another try */
      }
      if (alive) setGuest(next);
    })();
    return () => {
      alive = false;
    };
  }, [auth.ready, auth.user, code]);

  useEffect(() => {
    // The signed-out state is derived at render (auth.ready && !auth.user) - not state
    if (!auth.ready || !auth.user) return;
    let alive = true;
    void (async () => {
      try {
        const headers = { 'Content-Type': 'application/json', ...(await authHeader()) };
        // Joining is idempotent - 'already' is a success
        const joinRes = await fetch('/api/group', {
          method: 'POST',
          headers,
          body: JSON.stringify({ action: 'join', code }),
        });
        const join = (await joinRes.json().catch(() => null)) as {
          ok?: boolean;
          joined?: boolean;
          error?: string;
        } | null;
        // Before the `alive` check: the join happened even if this render is gone
        if (join?.joined) track('group_joined');
        if (!join?.ok) {
          if (!alive) return;
          setProblem(asProblem(join?.error));
          setPhase('error');
          return;
        }
        const res = await fetch(`/api/group?code=${encodeURIComponent(code)}`, { headers });
        const data = (await res.json().catch(() => null)) as Partial<GroupPayload> | null;
        if (!alive) return;
        if (!data?.trip) {
          setProblem(res.status === 404 ? 'not-found' : 'failed');
          setPhase('error');
          return;
        }
        setTrip(data.trip);
        const initial = new Map((data.votes ?? []).map((v) => [v.placeId, v] as const));
        votesRef.current = initial;
        serverRef.current = new Map(initial);
        setVotes(initial);
        absorb(data);
        setPhase('ready');
      } catch {
        if (alive) {
          setProblem('failed');
          setPhase('error');
        }
      }
    })();
    return () => {
      alive = false;
    };
  }, [auth.ready, auth.user, code]);

  /**
   * One poster for every non-vote action. The reply is the whole payload, so a
   * comment, an RSVP and a date answer all leave the screen holding one truth.
   * Votes that ride along are merged the same way the vote path merges them - a
   * comment must never roll back a tap that is still in flight.
   */
  async function act(
    action: string,
    extra: Record<string, unknown> = {},
  ): Promise<{ ok: boolean; error?: string }> {
    try {
      const res = await fetch('/api/group', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(await authHeader()) },
        body: JSON.stringify({ action, code, ...extra }),
      });
      const data = (await res.json().catch(() => null)) as
        | (Partial<GroupPayload> & { ok?: boolean; error?: string })
        | null;
      if (!data?.ok) return { ok: false, error: data?.error ?? 'failed' };
      // A comment that the server accepted. `uncomment` is not participation -
      // somebody deleting what they wrote has withdrawn it.
      if (action === 'comment') setParticipated(true);
      absorb(data);
      if (data.votes) {
        const merged = new Map(data.votes.map((v) => [v.placeId, v] as const));
        for (const v of data.votes) serverRef.current.set(v.placeId, v);
        for (const id of pendingRef.current) {
          const local = votesRef.current.get(id);
          if (local) merged.set(id, local);
        }
        votesRef.current = merged;
        setVotes(merged);
      }
      return { ok: true };
    } catch {
      return { ok: false, error: 'failed' };
    }
  }

  /**
   * Voting. **No click is ever dropped, and no response may undo one.**
   *
   * The first optimistic version still felt laggy and sometimes ignored a tap,
   * and both had the same root: it treated one in-flight request as a lock.
   *
   * 1. `if (inFlight.has(placeId)) return` **discarded** any click made while a
   *    request was open. That window is a few hundred ms on a real network (the
   *    route reads the trip, writes the vote, then re-tallies), so a second tap
   *    in that window simply did nothing.
   * 2. A reply replaced the WHOLE tally map. Voting on one stop and then quickly
   *    on another meant the first reply overwrote the second stop's optimistic
   *    paint until its own reply arrived - the click visibly un-happened.
   *
   * So: every click paints immediately; a per-place sequence number means a
   * superseded reply is ignored instead of overwriting a newer intent; and a
   * reply merges, keeping the local value for any place whose write is still
   * open. Refs rather than state because a rapid second tap must read what the
   * first one just painted, not the previous render's value.
   */
  async function vote(placeId: string, dir: 1 | -1) {
    const next = nextVote(votesRef.current.get(placeId)?.mine, dir);

    const painted = new Map(votesRef.current);
    painted.set(placeId, applyVote(votesRef.current.get(placeId), placeId, next));
    votesRef.current = painted;
    setVotes(painted);
    /*
      On the tap, not on the reply. They voted; whether our write succeeded is
      our problem, and a footer line that waits for the network would appear
      seconds later, apropos of nothing.
    */
    setParticipated(true);

    const seq = (seqRef.current.get(placeId) ?? 0) + 1;
    seqRef.current.set(placeId, seq);
    pendingRef.current.add(placeId);

    try {
      const res = await fetch('/api/group', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(await authHeader()) },
        body: JSON.stringify({ action: 'vote', code, placeId, vote: next }),
      });
      const data = (await res.json().catch(() => null)) as Partial<GroupPayload> | null;
      if (seqRef.current.get(placeId) !== seq) return; // a newer tap already won
      if (!data?.votes) throw new Error('no tallies');

      for (const v of data.votes) serverRef.current.set(v.placeId, v);
      pendingRef.current.delete(placeId);
      absorb(data);

      // The reply carries everyone's votes, so it is the truth for every place
      // EXCEPT those whose own write has not come back yet - those keep the
      // number the traveller just saw appear.
      const merged = new Map(data.votes.map((v) => [v.placeId, v] as const));
      for (const id of pendingRef.current) {
        const local = votesRef.current.get(id);
        if (local) merged.set(id, local);
      }
      votesRef.current = merged;
      setVotes(merged);
    } catch {
      if (seqRef.current.get(placeId) !== seq) return;
      pendingRef.current.delete(placeId);
      // Fall back to the last thing the server actually said about this place.
      // Keeping the optimistic number would leave a vote on screen that does
      // not exist anywhere else.
      const truth = serverRef.current.get(placeId);
      const rolled = new Map(votesRef.current);
      if (truth) rolled.set(placeId, truth);
      else rolled.delete(placeId);
      votesRef.current = rolled;
      setVotes(rolled);
    }
  }

  const citySlugs = useMemo(
    () => [...new Set((trip?.days ?? []).map((d) => d.citySlug).filter(Boolean))],
    [trip],
  );
  const alreadyIn = useMemo(
    () => new Set((trip?.days ?? []).flatMap((d) => d.stops.map((s) => s.id))),
    [trip],
  );
  const pendingSuggestions = planning.suggestions.filter((s) => s.status === 'pending');
  const generalCount = commentsFor(planning.comments, null).length;

  /*
    Three different waits, and they are not interchangeable. While the session
    is still resolving, and while a signed-out visitor's outline loads, this can
    still end on "the invite expired", so nothing is promised - just the dots. Once the visitor
    is known to be signed in, the trip IS what is coming, and the skeleton can
    draw it.
  */
  if (!auth.ready || (!auth.user && guest === null)) {
    return (
      <div className="py-20 text-center">
        <ThinkingIndicator label="רגע" className="justify-center text-night/65" />
      </div>
    );
  }

  if (!auth.user && guest !== null) {
    return typeof guest === 'string' ? (
      <InviteProblemView code={code} problem={guest} canSignIn={auth.enabled} />
    ) : (
      <InvitePreviewView code={code} preview={guest} canSignIn={auth.enabled} />
    );
  }

  if (phase === 'loading') {
    return <JoinSkeleton />;
  }

  if (phase === 'error' || !trip) {
    return <InviteProblemView code={code} problem={problem} canSignIn={false} />;
  }

  return (
    <div className="rise-in">
      <PlanHero
        photo={trip.photo}
        above="מתכננים ביחד"
        title={trip.name}
        facts={[daysHe(trip.days.length), [...new Set(trip.days.map((d) => d.cityName).filter(Boolean))].join(' + ')]
          .filter(Boolean)
          .join(' · ')}
      />
      <TravelNotices notices={trip.notices ?? []} className="mt-6" />

      {/*
        The plan has the wide column, as on every other page that shows one. Beside it is what a
        group settles before it argues about stops: who is coming, which days, what is missing.
      */}
      <div className="mt-8 grid gap-10 lg:grid-cols-[1.5fr_1fr] lg:gap-12">
        <aside className="space-y-8 lg:sticky lg:top-20 lg:order-last lg:max-h-[calc(100vh-6rem)] lg:self-start lg:overflow-y-auto lg:p-1">
          <section>
            <h2 className="font-bold text-night">מי בא?</h2>
            <div className="mt-3">
              <GroupRsvp rsvp={planning.rsvp} myId={myId} onSet={(status) => void act('rsvp', { status })} />
            </div>
          </section>

          {planning.dateOptions.length > 0 && (
            <section>
              <h2 className="font-bold text-night">אילו תאריכים מתאימים לכם?</h2>
              <div className="mt-2">
                <GroupDates
                  options={planning.dateOptions}
                  votes={planning.dateVotes}
                  memberIds={planning.memberIds}
                  myId={myId}
                  onMark={(day, ok) => void act('available', { day, ok })}
                />
              </div>
            </section>
          )}

          {/* Proposing a place - the difference between approving a plan and making one */}
          <section>
            <h2 className="font-bold text-night">חסר לכם מקום?</h2>
            <div className="mt-3">
              <SuggestPlace
                citySlugs={citySlugs}
                alreadyIn={alreadyIn}
                onSuggest={(citySlug, placeId, note) => act('suggest', { citySlug, placeId, note })}
              />
            </div>
            {pendingSuggestions.length > 0 && (
              <ul className="mt-3 border-t border-night/15">
                {pendingSuggestions.map((s) => (
                  <li key={s.id} className="border-b border-night/15 py-3 text-sm leading-relaxed text-night/75">
                    <span className="font-bold text-night">{s.name}</span>
                    {s.note && <span className="block">{s.note}</span>}
                    <span className="block text-night/65">הצעה של {s.author}, מחכה למארגן הטיול</span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </aside>

        <div>
          <ol className="space-y-10">
            {trip.days.map((d) => (
              <li key={d.dayNumber}>
                <h2 className="display text-2xl leading-tight text-night">
                  יום {d.dayNumber} · {d.cityName}
                </h2>
                <ul className="mt-3">
                  {d.stops.map((s) => {
                    const t = votes.get(s.id);
                    return (
                      <li key={s.id} className="flex gap-4 border-t border-night/10 py-4 first:border-t-0">
                        <ZoomablePhoto place={asPlace(s)} className="h-16 w-16 shrink-0 sm:h-[4.5rem] sm:w-[4.5rem]" />
                        <div className="min-w-0 flex-1">
                          <p className="font-bold leading-snug text-night">{s.name}</p>
                          <p className="mt-0.5 text-xs font-medium text-night/65">
                            {categoryMeta[s.category].label}
                            {s.mustSee && ' · חובה לראות'}
                          </p>
                          {s.description && (
                            <MoreText
                              text={s.description}
                              about={s.name}
                              cutOnDesktop
                              className="mt-1 text-sm leading-relaxed text-night/70"
                            />
                          )}
                          {/* 44px at least: smaller ones were being missed by a thumb */}
                          <div className="mt-3 flex flex-wrap items-center gap-2">
                            <button
                              onClick={() => void vote(s.id, 1)}
                              aria-pressed={t?.mine === 1}
                              aria-label={`אהבתי · ${s.name}`}
                              className={`${VOTE} ${
                                t?.mine === 1
                                  ? 'bg-sunset text-cream ring-sunset'
                                  : 'text-night/75 ring-night/15 hover:text-night hover:ring-night/40'
                              }`}
                            >
                              <ThumbUpIcon className="h-5 w-5" /> {t?.up ?? 0}
                            </button>
                            <button
                              onClick={() => void vote(s.id, -1)}
                              aria-pressed={t?.mine === -1}
                              aria-label={`פחות בשבילי · ${s.name}`}
                              className={`${VOTE} ${
                                t?.mine === -1
                                  ? 'bg-night text-cream ring-night'
                                  : 'text-night/75 ring-night/15 hover:text-night hover:ring-night/40'
                              }`}
                            >
                              <ThumbUpIcon className="h-5 w-5 rotate-180" /> {t?.down ?? 0}
                            </button>
                          </div>
                          <GroupComments
                            placeId={s.id}
                            comments={planning.comments}
                            onAdd={(body, placeId) => act('comment', { body, placeId })}
                            onDelete={(id) => void act('uncomment', { commentId: id })}
                          />
                        </div>
                      </li>
                    );
                  })}
                  {d.stops.length === 0 && <li className="text-sm text-night/65">יום חופשי</li>}
                </ul>
              </li>
            ))}
          </ol>

          {/* The general thread - everything that does not belong to one stop */}
          <section className="mt-12 border-t border-night/15 pt-8">
            <h2 className="display text-2xl text-night">
              שיחה כללית{generalCount > 0 && ` (${generalCount})`}
            </h2>
            <GroupComments
              placeId={null}
              comments={planning.comments}
              compact={false}
              onAdd={(body, placeId) => act('comment', { body, placeId })}
              onDelete={(id) => void act('uncomment', { commentId: id })}
            />
            <p className="mt-4 text-sm text-night/65">
              מארגן הטיול רואה את הכול. כדי לראות עדכונים של אחרים צריך לרענן את הדף.
            </p>
          </section>
        </div>
      </div>

      {/*
        The one invitation this screen makes, and only to somebody who has
        already taken part.

        **Deliberately not a bar, a banner or a button.** A person on this page
        is in the middle of doing the organiser a favour - voting on sixteen
        stops and arguing about a museum - and interrupting that to advertise is
        how a group-planning screen becomes a funnel nobody finishes. Gating it
        on a vote or a comment means it appears **after** the work, at the
        bottom, to a person who has just seen the product do something useful.
        Before that it is not rendered at all.
      */}
      {participated && (
        <div className="mt-10 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm font-semibold text-night/65">
          <BuiltWithTiyul surface="join" />
          <Link
            href="/planner"
            onClick={() => track('share_cta_click', { surface: 'join', element: 'footer' })}
            className="underline decoration-night/25 underline-offset-2 transition hover:text-night"
          >
            תכננו טיול משלכם
          </Link>
        </div>
      )}
    </div>
  );
}

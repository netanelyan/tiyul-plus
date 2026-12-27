import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  AgentTurnError,
  CUT_AFTER_TRIP_CHANGE,
  HttpError,
  TurnLock,
  currentFailure,
  failureFrom,
  settleLoaded,
  turnPhase,
} from './chatTurn.ts';
import { clearDraft, loadDraft, saveDraft, type StoredChatMessage } from './chatStorage.ts';

test('two sends in the same frame start one turn, and the next one can start after it', async () => {
  const lock = new TurnLock();
  let requests = 0;
  const send = async () => {
    if (!lock.take()) return;
    requests++;
    await new Promise((r) => setTimeout(r, 5));
    lock.release();
  };
  await Promise.all([send(), send()]);
  assert.equal(requests, 1);
  await send();
  assert.equal(requests, 2);
});

const user = (content: string, extra: Partial<StoredChatMessage> = {}): StoredChatMessage => ({
  role: 'user',
  content,
  ...extra,
});
const agent = (content: string, extra: Partial<StoredChatMessage> = {}): StoredChatMessage => ({
  role: 'assistant',
  content,
  ...extra,
});

const NOW = 1_000_000;

/* ---------- what the screen says is happening ---------- */

test('working, waiting for the traveler and failed are three different states', () => {
  assert.equal(turnPhase([], false), 'idle');
  assert.equal(turnPhase([user('שבוע בכרתים')], true), 'working');
  assert.equal(turnPhase([user('שבוע בכרתים'), agent('מי נוסע?')], false), 'question');
  assert.equal(turnPhase([user('שבוע בכרתים')], false), 'failed');
});

test('a reply that is still streaming is work in progress, even if it already has a question mark', () => {
  assert.equal(turnPhase([user('א'), agent('מי נוסע?')], true), 'working');
});

test('an answer that asks nothing is not described as a question', () => {
  // A quota or an off-topic message ends the turn too, and nobody is owed an answer there
  assert.equal(turnPhase([user('א'), agent('המכסה להיום נוצלה.')], false), 'answered');
  assert.equal(
    turnPhase([user('א'), agent('בחרו מספר ימים', { quickReplies: ['4', '7'] })], false),
    'question',
  );
});

/* ---------- when sending again is offered ---------- */

test('a network drop, a 5xx and a failed agent turn can be sent again as they are', () => {
  for (const err of [new TypeError('Failed to fetch'), new HttpError(502, 0), new AgentTurnError()]) {
    const f = failureFrom(err, false, NOW);
    assert.equal(f.canRetry, true, String(err));
    assert.equal(f.retryAt, null, String(err));
  }
});

test('a request that would fail the same way again offers no retry', () => {
  assert.equal(failureFrom(new HttpError(413, 0), false, NOW).canRetry, false);
  assert.equal(failureFrom(new HttpError(400, 0), false, NOW).canRetry, false);
});

test('a rate limit allows a retry only after the wait the server asked for', () => {
  const f = failureFrom(new HttpError(429, 25), false, NOW);
  assert.equal(f.canRetry, true);
  assert.equal(f.retryAt, NOW + 25_000);
  assert.match(f.message, /25/);
  assert.equal(failureFrom(new HttpError(429, 0), false, NOW).retryAt, NOW + 60_000);
});

test('a saved trip is mentioned only to somebody who has one', () => {
  for (const err of [new Error('x'), new AgentTurnError(), ...[400, 413, 429, 500].map((s) => new HttpError(s, 0))]) {
    assert.doesNotMatch(failureFrom(err, false, NOW).message, /הטיול שלכם/, String(err));
    assert.match(failureFrom(err, true, NOW).message, /הטיול שלכם שמור/, String(err));
  }
});

/* ---------- a message nobody answered ---------- */

test('a refresh in the middle of a turn leaves a message that can be sent again', () => {
  const f = currentFailure([user('שבוע בכרתים')], false, null);
  assert.equal(f?.canRetry, true);
});

test('nothing is failed while the turn is running, or once there is an answer', () => {
  const failed = failureFrom(new Error('x'), false, NOW);
  assert.equal(currentFailure([user('א')], true, failed), null);
  assert.equal(currentFailure([user('א'), agent('ב')], false, failed), null);
  assert.equal(currentFailure([], false, null), null);
});

test('a message that already changed the trip is never offered for sending again', () => {
  // "Add a day" whose answer was lost: the day is there, and a second send adds another
  const settled = settleLoaded([user('תוסיף יום', { changedTrip: true })]);
  assert.equal(settled.at(-1)?.content, CUT_AFTER_TRIP_CHANGE);
  assert.equal(currentFailure(settled, false, null), null);
});

test('settling leaves every other conversation exactly as it was', () => {
  const plain = [user('א')];
  const answered = [user('א', { changedTrip: true }), agent('ב')];
  assert.equal(settleLoaded(plain), plain);
  assert.equal(settleLoaded(answered), answered);
});

/* ---------- the conversation that has no trip yet ---------- */

function withSessionStorage(limit: number, run: () => void) {
  const data = new Map<string, string>();
  const g = globalThis as { window?: unknown };
  const before = g.window;
  g.window = {
    sessionStorage: {
      getItem: (k: string) => data.get(k) ?? null,
      setItem: (k: string, v: string) => {
        if (v.length > limit) throw new Error('QuotaExceededError');
        data.set(k, v);
      },
      removeItem: (k: string) => data.delete(k),
    },
  };
  try {
    run();
  } finally {
    g.window = before;
  }
}

test('a draft comes back with its text and its kosher choice, and is gone once cleared', () => {
  withSessionStorage(10_000, () => {
    assert.equal(loadDraft(), null);
    saveDraft({ messages: [user('שבוע בכרתים')], kosher: true });
    assert.deepEqual(loadDraft(), { messages: [user('שבוע בכרתים')], kosher: true });
    clearDraft();
    assert.equal(loadDraft(), null);
    saveDraft({ messages: [user('א')], kosher: false });
    saveDraft({ messages: [], kosher: false });
    assert.equal(loadDraft(), null, 'an emptied conversation must not come back');
  });
});

test('an image too big for storage costs the image, not the words', () => {
  withSessionStorage(500, () => {
    const image = `data:image/png;base64,${'A'.repeat(1000)}`;
    saveDraft({ messages: [user('', { image }), user('המלון שלנו', { image })], kosher: false });
    assert.deepEqual(
      loadDraft()?.messages.map((m) => m.content),
      ['המלון שלנו'],
    );
  });
});

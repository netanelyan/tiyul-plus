/**
 * What the conversation with the agent is doing right now, and what may be done about it when it
 * fails. Pure logic, with no React and no storage, so every rule here is pinned by a test.
 *
 * The trip screen used to know only "there is no trip yet" and printed "the agent is building" for
 * all of it: while the agent was waiting for an answer, and after a request that had failed.
 */

import type { StoredChatMessage } from './chatStorage';

/** A non-ok HTTP response - the status is kept so the message to the user is accurate. */
export class HttpError extends Error {
  // Written out, not as constructor parameters: node's type stripping, which runs the tests,
  // does not support those
  readonly status: number;
  readonly retryAfterSec: number;
  constructor(status: number, retryAfterSec: number) {
    super(`http ${status}`);
    this.name = 'HttpError';
    this.status = status;
    this.retryAfterSec = retryAfterSec;
  }
}

/**
 * The server answered 200, streamed nothing useful, and said so with a `failed` event. It cannot be
 * a status code: the stream is already open by the time the model call fails.
 */
export class AgentTurnError extends Error {
  constructor() {
    super('agent turn failed');
    this.name = 'AgentTurnError';
  }
}

/** How long to wait after a 429 that did not say. */
const DEFAULT_RETRY_AFTER_SEC = 60;

/**
 * A failure message based on the real cause.
 *
 * A generic "oops, something went wrong" on a rate limit is not just inaccurate - it is harmful: the
 * traveler reads it as "worth retrying immediately", which is exactly what extends the block.
 *
 * `hasTrip` decides whether the saved trip is mentioned. It used to be mentioned always, so somebody
 * whose very first message failed was told that a trip they never had was safe.
 */
export function failureMessage(err: unknown, hasTrip: boolean): string {
  const saved = hasTrip ? ' הטיול שלכם שמור.' : '';
  if (err instanceof HttpError) {
    if (err.status === 429) {
      return `נשלחו יותר מדי הודעות בזמן קצר. אפשר לשלוח שוב בעוד ${retryAfterSec(err)} שניות.${saved}`;
    }
    if (err.status === 413) {
      return `ההודעה כבדה מדי בשבילי. נסו בלי התמונה, או עם תמונה קטנה יותר.${saved}`;
    }
    if (err.status >= 500) return `השרת שלי לא זמין כרגע. נסו שוב בעוד רגע.${saved}`;
    return `משהו בבקשה לא היה תקין. נסו לנסח אותה מחדש, או לרענן את הדף אם זה חוזר.${saved}`;
  }
  if (err instanceof AgentTurnError) return `משהו השתבש אצלי ולא הצלחתי לענות.${saved}`;
  // Network/stream error - no status
  return `החיבור נקטע לפני שהגיעה תשובה. בדקו את האינטרנט ונסו שוב.${saved}`;
}

function retryAfterSec(err: HttpError): number {
  return err.retryAfterSec > 0 ? err.retryAfterSec : DEFAULT_RETRY_AFTER_SEC;
}

export interface ChatFailure {
  message: string;
  /** Whether sending the very same message again can work. A 413 or a 400 will fail identically. */
  canRetry: boolean;
  /** Epoch ms before which a retry only extends the block (429). Null when it may go out now. */
  retryAt: number | null;
}

export function failureFrom(err: unknown, hasTrip: boolean, now: number): ChatFailure {
  const status = err instanceof HttpError ? err.status : 0;
  return {
    message: failureMessage(err, hasTrip),
    canRetry: status === 0 || status === 429 || status >= 500,
    retryAt: status === 429 ? now + retryAfterSec(err as HttpError) * 1000 : null,
  };
}

/** A message that was never answered: the page was refreshed or closed while it was on its way. */
const UNANSWERED: ChatFailure = {
  message: 'לא הגיעה תשובה להודעה הזאת. אפשר לשלוח אותה שוב.',
  canRetry: true,
  retryAt: null,
};

/**
 * The failure to show, if any. A conversation that ends in the traveler's own message while nothing
 * is running is one nobody answered - which is what a refresh in the middle of a turn leaves behind.
 */
export function currentFailure(
  messages: StoredChatMessage[],
  busy: boolean,
  failure: ChatFailure | null,
): ChatFailure | null {
  if (busy || messages[messages.length - 1]?.role !== 'user') return null;
  return failure ?? UNANSWERED;
}

/**
 * - `idle` - nothing was asked yet
 * - `working` - a request is running, including tools that run after the first words arrived
 * - `question` - the agent answered with a question, and is waiting for the traveler
 * - `answered` - the agent answered and nothing is running
 * - `failed` - the last message has no answer
 */
/**
 * One turn at a time. `take` answers and locks in the same step, so of two taps in one
 * frame only the first gets a turn; checking first and locking later let both through.
 */
export class TurnLock {
  private held = false;
  get busy(): boolean {
    return this.held;
  }
  take(): boolean {
    if (this.held) return false;
    this.held = true;
    return true;
  }
  release(): void {
    this.held = false;
  }
}

export type TurnPhase = 'idle' | 'working' | 'question' | 'answered' | 'failed';

export function turnPhase(messages: StoredChatMessage[], busy: boolean): TurnPhase {
  if (busy) return 'working';
  const last = messages[messages.length - 1];
  if (!last) return 'idle';
  if (last.role === 'user') return 'failed';
  return last.quickReplies?.length || last.content.includes('?') ? 'question' : 'answered';
}

/** What the traveler reads when the trip was changed but the answer about it never arrived. */
export const CUT_AFTER_TRIP_CHANGE =
  'התשובה שלי נקטעה באמצע. מה שהספקתי לשנות בטיול שמור. כדאי לעבור עליו, ואפשר לבקש ממני להמשיך.';

/** Added under a reply that stopped in the middle. */
export const CUT_MID_REPLY = '\n\nהתשובה נקטעה כאן. אפשר לבקש ממני להמשיך.';

/**
 * A conversation read back from storage. A message whose turn had already changed the trip must not
 * be offered for sending again - "add a day" would add a second one - so it is closed with a plain
 * explanation instead of being left unanswered.
 */
export function settleLoaded(messages: StoredChatMessage[]): StoredChatMessage[] {
  const last = messages[messages.length - 1];
  if (last?.role !== 'user' || !last.changedTrip) return messages;
  return [
    ...messages,
    { role: 'assistant', content: CUT_AFTER_TRIP_CHANGE, tripChange: 'updated' },
  ];
}

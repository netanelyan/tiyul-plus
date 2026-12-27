/**
 * Which invite to go back to after signing in through the link in the email.
 *
 * Typing the six-digit code (or using Google) signs in on the page itself, so
 * the invite is still on screen. The one-tap link in the email instead opens the
 * site's homepage, usually in a new tab, and the invite would be lost. So the
 * code is written down when the login opens, and read back only by a page that
 * was opened from that email.
 *
 * localStorage and not sessionStorage because the new tab has its own session
 * storage. It expires after an hour and is read once. A link opened in a
 * different browser cannot be helped from here: the friend opens the invite again.
 */
const KEY = 'tiyul-plus:pending-invite';
const TTL_MS = 60 * 60_000;

/** The shape of an invite code (see `isInviteCode`); anything else never becomes a URL. */
const CODE = /^gr[a-z2-9]{8,12}$/;

export function rememberInvite(code: string): void {
  if (!CODE.test(code)) return;
  try {
    localStorage.setItem(KEY, JSON.stringify({ code, at: Date.now() }));
  } catch {
    /* no storage: signing in with the typed code still returns to the invite */
  }
}

export function forgetInvite(): void {
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* nothing to clear */
  }
}

/** The remembered code, once. Null when there is none, or it is too old. */
export function takeInvite(): string | null {
  try {
    const raw = localStorage.getItem(KEY);
    localStorage.removeItem(KEY);
    const saved = JSON.parse(raw ?? 'null') as { code?: unknown; at?: unknown } | null;
    if (typeof saved?.code !== 'string' || !CODE.test(saved.code)) return null;
    if (typeof saved.at !== 'number' || Date.now() - saved.at > TTL_MS) return null;
    return saved.code;
  } catch {
    return null;
  }
}

/** Whether this URL fragment is the one Auth adds when the email link is opened. */
export const isEmailLinkHash = (hash: string): boolean => /[#&]access_token=/.test(hash);

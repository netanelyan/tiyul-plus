'use client';

import { useState } from 'react';
import { formatHebrewDate, toISODate } from '@/lib/trip/dates';
import type { InviteStatus } from '@/lib/trip/groupClient';

const BUTTON =
  'min-h-[44px] rounded-xl bg-sunset px-4 py-2 text-sm font-bold text-cream transition hover:bg-sunset-deep disabled:opacity-50';

/**
 * The organizer's invite link: until when it works, and the button that extends
 * it. An expired link is not shown at all - copying it would send friends to a
 * page that refuses them.
 *
 * The button appears in the last week and after expiry. For an old-style code it
 * makes a new link instead, and says what that means before it is pressed.
 */
export default function InviteLink({
  invite,
  busy,
  onExtend,
}: {
  invite: InviteStatus;
  busy: boolean;
  onExtend: () => Promise<{ ok: boolean; error?: string; replaced?: boolean }>;
}) {
  const [copied, setCopied] = useState(false);
  const [result, setResult] = useState<'extended' | 'replaced' | 'limited' | 'failed' | null>(null);

  const expired = invite.state === 'expired';
  const url = `${window.location.origin}/join/${invite.code}`;
  const until = formatHebrewDate(toISODate(new Date(invite.expiresAt)), { year: true });

  async function extend() {
    setResult(null);
    setCopied(false);
    const res = await onExtend();
    if (res.ok) setResult(res.replaced ? 'replaced' : 'extended');
    else setResult(res.error === 'rate-limited' ? 'limited' : 'failed');
  }

  return (
    <div>
      {!expired && (
        <div className="flex flex-wrap items-center gap-2">
          <code
            className="min-w-0 flex-1 truncate rounded-lg bg-cream px-3 py-2 text-xs text-night/70"
            dir="ltr"
          >
            {url}
          </code>
          <button
            onClick={() => {
              void navigator.clipboard?.writeText(url).then(() => {
                setCopied(true);
                setTimeout(() => setCopied(false), 2000);
              });
            }}
            className="rounded-xl bg-sunset px-3.5 py-2 text-xs font-bold text-cream transition hover:bg-sunset-deep"
          >
            {copied ? '✓ הועתק' : 'העתקה'}
          </button>
        </div>
      )}

      <p className={`text-sm leading-relaxed text-night/75 ${expired ? 'font-semibold' : 'mt-2'}`}>
        {expired
          ? `קישור ההזמנה פג ב-${until}, ואי אפשר להצטרף דרכו. מי שכבר הצטרף ממשיך להיכנס כרגיל.`
          : `אפשר להצטרף דרך הקישור עד ${until}.`}
      </p>

      {invite.state !== 'active' && (
        <>
          {invite.extendReplaces && (
            <p className="mt-2 text-sm leading-relaxed text-night/75">
              הקישור הזה מסוג ישן, אז במקום להאריך אותו ניצור קישור חדש. הישן יפסיק לקבל מצטרפים
              חדשים, ואת החדש צריך לשלוח למי שעוד לא הצטרף.
              {!expired && ' מי שכבר הצטרף ימשיך להיכנס כרגיל.'}
            </p>
          )}
          <button onClick={() => void extend()} disabled={busy} className={`${BUTTON} mt-3`}>
            {busy ? 'רגע…' : invite.extendReplaces ? 'יצירת קישור חדש ל-30 יום' : 'הארכה ל-30 יום מהיום'}
          </button>
        </>
      )}

      {result && (
        <p role="status" className="mt-2 text-sm font-semibold leading-relaxed text-night">
          {result === 'extended' && 'הקישור הוארך. מה ששלחתם לחברים ממשיך לעבוד.'}
          {result === 'replaced' &&
            'זה הקישור החדש. שלחו אותו למי שעוד לא הצטרף, כי הקישור הקודם כבר לא מקבל מצטרפים חדשים.'}
          {result === 'limited' && 'היו יותר מדי ניסיונות. נסו שוב בעוד שעה.'}
          {result === 'failed' && 'לא הצלחנו להאריך את הקישור, ושום דבר לא השתנה. נסו שוב עוד רגע.'}
        </p>
      )}
    </div>
  );
}

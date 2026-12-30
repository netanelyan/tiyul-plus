'use client';

import { useEffect, useState } from 'react';
import { useAuth } from '@/lib/auth/AuthContext';
import { PhoneIcon } from '@/components/trip/icons';
import { requestLogin } from '@/components/LoginGate';

const DISMISSED_KEY = 'tiyul-plus:save-note-dismissed';

/**
 * One quiet line on the trip view for a traveller who is not signed in: the trip
 * lives in this browser only, and signing in keeps it on every device.
 *
 * Sync has worked for signed-in accounts since 2026-07, and by 2026-12 two
 * accounts existed, one of them the owner's. Nothing on the trip screen said the
 * trip could be lost or how to keep it; the promise sat inside the sign-in
 * dialog, which only people already signing in ever saw. So someone who planned
 * on a laptop opened the link on their phone on the trip and got "not found".
 *
 * Dismissible for good (per browser): a nag on every visit is how a useful line
 * becomes noise.
 */
export default function SaveToAccountNote() {
  const { enabled, ready, user } = useAuth();
  const [dismissed, setDismissed] = useState(true);

  useEffect(() => {
    try {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setDismissed(localStorage.getItem(DISMISSED_KEY) === '1');
    } catch {
      setDismissed(false);
    }
  }, []);

  if (!enabled || !ready || user || dismissed) return null;

  const dismiss = () => {
    setDismissed(true);
    try {
      localStorage.setItem(DISMISSED_KEY, '1');
    } catch {
      // No storage: hidden for this visit only.
    }
  };

  return (
    <div className="mt-8 flex items-start gap-3 rounded-2xl bg-shell px-4 py-3 ring-1 ring-night/10 print:hidden">
      <PhoneIcon className="h-6 w-6 text-night/65" />
      <p className="min-w-0 flex-1 text-sm leading-relaxed text-night/75">
        הטיול שמור כרגע רק בדפדפן הזה.{' '}
        <button
          type="button"
          onClick={() => requestLogin('save-trips')}
          className="font-bold text-sunset-deep underline-offset-2 transition hover:underline"
        >
          התחברו
        </button>{' '}
        והוא יחכה לכם גם בטלפון ובכל מכשיר אחר.
      </p>
      <button
        type="button"
        onClick={dismiss}
        aria-label="סגירה"
        className="-me-1 shrink-0 rounded-lg px-1.5 text-lg leading-6 text-night/65 transition hover:text-night"
      >
        ×
      </button>
    </div>
  );
}

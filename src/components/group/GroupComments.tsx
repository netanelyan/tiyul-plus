'use client';

import { useId, useState } from 'react';
import { ChatIcon } from '@/components/trip/icons';
import { commentsFor, type GroupComment } from '@/lib/trip/groupClient';

/**
 * The thread - per stop, or the general one when `placeId` is null.
 *
 * This is the piece that makes the shared trip worth using: voting says THAT
 * somebody objected, a comment says why ("we were there, it is closed on
 * Mondays"), and that sentence is what the group actually argues about. Without
 * it the conversation happens in WhatsApp and the plan and the discussion live in
 * two different places.
 *
 * Collapsed to a count until opened, because a trip has 20 stops and 20 open
 * threads is the wall this screen has been kept clear of.
 */
export default function GroupComments({
  placeId,
  comments,
  onAdd,
  onDelete,
  disabled,
  compact = true,
}: {
  placeId: string | null;
  comments: GroupComment[];
  onAdd: (body: string, placeId: string | null) => Promise<{ ok: boolean; error?: string }>;
  onDelete: (id: string) => void;
  disabled?: boolean;
  compact?: boolean;
}) {
  // Several threads can be open at once, so the field cannot have a fixed id
  const fieldId = useId();
  const mine = commentsFor(comments, placeId);
  const [open, setOpen] = useState(!compact);
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  async function submit() {
    const body = text.trim();
    if (!body || sending) return;
    setSending(true);
    setErr(null);
    const res = await onAdd(body, placeId);
    setSending(false);
    if (res.ok) setText('');
    else setErr(res.error === 'too-many' ? 'הגעתם למגבלת התגובות בטיול הזה.' : 'לא נשלח - נסו שוב.');
  }

  if (compact && !open) {
    return (
      <button
        onClick={() => setOpen(true)}
        className="mt-1 flex min-h-11 items-center gap-1.5 text-sm font-semibold text-night/70 transition hover:text-sunset-deep"
      >
        <ChatIcon />
        {mine.length === 0 ? 'הוספת תגובה' : mine.length === 1 ? 'תגובה אחת' : `${mine.length} תגובות`}
      </button>
    );
  }

  return (
    <div className="mt-3">
      {mine.length === 0 && (
        <p className="pb-1.5 text-sm text-night/65">
          {placeId === null ? 'עוד לא נכתב כאן כלום.' : 'אף אחד לא הגיב על העצירה הזאת עדיין.'}
        </p>
      )}
      <ul className="space-y-1.5">
        {mine.map((c) => (
          <li key={c.id} className="border-s-2 border-night/15 py-1 ps-3">
            <p className="text-sm font-bold text-night">
              {c.author}
              {c.mine && (
                <button
                  onClick={() => onDelete(c.id)}
                  className="ms-2 font-medium text-night/65 transition hover:text-night/70"
                  aria-label="מחיקת התגובה שלי"
                >
                  מחיקה
                </button>
              )}
            </p>
            <p className="whitespace-pre-wrap text-sm leading-relaxed text-night/80">{c.body}</p>
          </li>
        ))}
      </ul>

      <div className="mt-2 flex items-end gap-2">
        <label htmlFor={fieldId} className="sr-only">
          כתיבת תגובה
        </label>
        <textarea
          id={fieldId}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            // Enter sends, Shift+Enter is a new line - the messaging convention
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              void submit();
            }
          }}
          disabled={disabled}
          rows={1}
          maxLength={500}
          placeholder={placeId === null ? 'משהו כללי על הטיול…' : 'מה דעתכם על העצירה הזאת?'}
          // 16px on mobile or iOS zooms the whole page on focus (session log, entry n)
          className="min-h-[44px] flex-1 resize-y rounded-lg border border-night/15 bg-shell px-3 py-2 text-base leading-relaxed text-night outline-none placeholder:text-night/65 focus:ring-4 focus:ring-sunset/15 disabled:opacity-50 sm:text-sm"
        />
        <button
          onClick={() => void submit()}
          disabled={disabled || sending || !text.trim()}
          className="min-h-11 shrink-0 rounded-full bg-sunset px-5 text-sm font-bold text-cream transition hover:bg-sunset-deep disabled:opacity-40"
        >
          {sending ? '…' : 'שליחה'}
        </button>
      </div>
      {err && <p className="mt-1 text-xs font-semibold text-sunset-deep">{err}</p>}
      {compact && (
        <button
          onClick={() => setOpen(false)}
          className="mt-1 min-h-10 text-sm font-semibold text-night/65 transition hover:text-night/70"
        >
          סגירה
        </button>
      )}
    </div>
  );
}

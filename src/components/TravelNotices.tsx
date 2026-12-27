/**
 * Travel warnings and entry limits, before the plan on every screen that shows one: the
 * trip itself, a shared link, a published trip and the quick planner. The sentences come
 * from `lib/server/travelNotice.ts`; this only draws them.
 */
export default function TravelNotices({
  notices,
  className = 'mb-4',
  live = false,
}: {
  notices: string[];
  className?: string;
  /** Appears while the visitor is choosing, so a screen reader should say it */
  live?: boolean;
}) {
  const box = notices.length > 0 && (
    <div
      role="note"
      aria-label="לפני שמזמינים"
      className={`${className} space-y-2 rounded-2xl bg-sunset/10 px-4 py-3 text-sm font-medium leading-relaxed text-night ring-1 ring-sunset/40`}
    >
      {notices.map((n) => (
        <p key={n}>{n}</p>
      ))}
    </div>
  );
  return live ? <div aria-live="polite">{box}</div> : box || null;
}

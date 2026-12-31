'use client';

import { useState } from 'react';
import type { Plan } from '@/lib/plans';
import { Skeleton } from '@/components/Skeleton';
import { DownIcon, UpIcon, icon } from '@/components/trip/icons';

/** The pieces the admin screens are built from. Every control is at least 44px: this is used from a phone. */

export const HomeIcon = icon(<path d="m4 11 8-7 8 7v9h-5v-6H9v6H4v-9Z" />);
export const ChartIcon = icon(<path d="M4 20h16M7 16v-5M12 16V6M17 16v-8" />);
export const PeopleIcon = icon(
  <path d="M9 11a3.500 3.500 0 1 0 0-7 3.500 3.500 0 0 0 0 7ZM2.500 20a6.500 6.500 0 0 1 13 0M16 4.300a3.500 3.500 0 0 1 0 6.400M18 14.200a6.500 6.500 0 0 1 3.500 5.800" />,
);
export const MoneyIcon = icon(<path d="M3 7h18v12H3V7ZM3 7l12-3v3M16 13h2" />);
export const GearIcon = icon(<path d="M4 7h10M18 7h2M4 17h2M10 17h10M16 5v4M8 15v4" />);
export const RefreshIcon = icon(<path d="M20 11a8 8 0 1 0-2.300 6.200M20 5v6h-6" />);

export const PRIMARY =
  'inline-flex min-h-11 items-center justify-center rounded-full bg-sunset px-5 text-sm font-bold text-cream transition hover:bg-sunset-deep disabled:opacity-50';
export const SECONDARY =
  'inline-flex min-h-11 items-center justify-center rounded-full px-5 text-sm font-bold text-night ring-1 ring-night/20 transition hover:ring-night/50 disabled:opacity-50';
export const FIELD =
  'block min-h-11 w-full rounded-xl bg-cream px-3 text-base text-night outline-none ring-1 ring-night/15 focus:ring-2 focus:ring-sunset sm:text-sm';

export const PLAN_LABEL_HE: Record<Plan, string> = { free: 'חינם', premium: 'פרימיום', pro: 'פרו' };

export const hebrewDate = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleDateString('he-IL', { day: 'numeric', month: 'short', year: 'numeric' }) : '—';

export const usd = (n: number) => `$${n > 0 && n < 1 ? n.toFixed(3) : n.toFixed(2)}`;
export const num = (n: number) => n.toLocaleString('he-IL');

/** "2026-12-31" as "31.12" */
export const shortDay = (iso: string) => `${Number(iso.slice(8, 10))}.${Number(iso.slice(5, 7))}`;

export function Card({
  title,
  note,
  side,
  loud = false,
  children,
}: {
  title: string;
  note?: string;
  side?: React.ReactNode;
  /** Something in it needs a person */
  loud?: boolean;
  children: React.ReactNode;
}) {
  return (
    <section
      className={`min-w-0 rounded-2xl p-4 ring-1 sm:p-6 ${loud ? 'bg-sunset/10 ring-sunset/40' : 'bg-shell ring-night/10'}`}
    >
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <h2 className="text-lg font-bold text-night">{title}</h2>
        {side}
      </div>
      {note && <p className="mt-1 text-sm leading-relaxed text-night/70">{note}</p>}
      <div className="mt-4">{children}</div>
    </section>
  );
}

/** A card whose answer has not arrived, or did not arrive */
export function Waiting({ title, failed, retry }: { title: string; failed: boolean; retry: () => Promise<void> }) {
  return (
    <Card title={title}>
      {failed ? (
        <div className="flex flex-wrap items-center gap-3">
          <p className="text-sm text-night/75">לא הצלחנו לקרוא את הנתונים.</p>
          <button type="button" onClick={() => void retry()} className={SECONDARY}>
            לנסות שוב
          </button>
        </div>
      ) : (
        <div role="status" aria-label={`טוען: ${title}`}>
          <Skeleton className="h-8 w-28 rounded-lg" />
          <Skeleton className="mt-3 h-4 w-full rounded-full" />
          <Skeleton className="mt-2 h-4 w-2/3 rounded-full" />
        </div>
      )}
    </Card>
  );
}

/** A line about the numbers themselves: partial, not collected, old */
export function Notice({ children, loud = false }: { children: React.ReactNode; loud?: boolean }) {
  return (
    <p
      className={`mt-4 rounded-xl px-3 py-2.5 text-sm leading-relaxed ${
        loud ? 'bg-sunset/15 font-semibold text-sunset-deep' : 'bg-night/5 text-night/75'
      }`}
    >
      {children}
    </p>
  );
}

export interface Figure {
  label: string;
  value: string;
  under?: React.ReactNode;
}

/** Numbers in a grid with hairlines, no box inside the box */
export function Figures({ items, wide = false }: { items: Figure[]; wide?: boolean }) {
  return (
    <dl className={`grid grid-cols-2 gap-x-5 ${wide ? 'sm:grid-cols-4' : 'sm:grid-cols-3'}`}>
      {items.map((x) => (
        <div key={x.label} className="flex flex-col border-t border-night/10 py-3">
          <dt className="order-last text-sm leading-snug text-night/70">
            {x.label}
            {x.under && <span className="block">{x.under}</span>}
          </dt>
          <dd className="text-2xl font-bold leading-tight text-night">{x.value}</dd>
        </div>
      ))}
    </dl>
  );
}

/** Up or down against the period before, or why there is no comparison */
export function Change({ now, before, word }: { now: number; before: number | null; word: string }) {
  if (before === null) return <span className="text-night/65">אין עדיין השוואה</span>;
  const d = now - before;
  return (
    <span className="inline-flex flex-wrap items-center gap-x-1.5 text-night/65">
      {d !== 0 && (
        <span className={`inline-flex items-center gap-0.5 font-bold ${d > 0 ? 'text-lagoon-deep' : 'text-sunset-deep'}`}>
          {d > 0 ? <UpIcon className="h-3.5 w-3.5" /> : <DownIcon className="h-3.5 w-3.5" />}
          <span className="sr-only">{d > 0 ? 'עלייה של' : 'ירידה של'}</span>
          {num(Math.abs(d))}
        </span>
      )}
      <span>
        {word} {num(before)}
      </span>
    </span>
  );
}

/**
 * Bars by day. The column has a height of its own (`h-full`): a bar in percent inside a column
 * without one is zero pixels tall, which is how four charts here stood empty.
 */
export function Bars({
  title,
  data,
  format = num,
  tall = false,
}: {
  title: string;
  data: { day: string; n: number }[];
  format?: (n: number) => string;
  tall?: boolean;
}) {
  const max = Math.max(0, ...data.map((d) => d.n));
  const [at, setAt] = useState<number | null>(null);
  const shown = at === null ? null : data[at];
  if (data.length === 0) return <p className="text-sm text-night/65">אין עדיין נתונים.</p>;
  return (
    <figure>
      <figcaption className="flex items-baseline justify-between gap-3 text-sm text-night/70">
        <span className="font-semibold">{title}</span>
        <span aria-hidden>{shown ? `${shortDay(shown.day)} · ${format(shown.n)}` : `שיא: ${format(max)}`}</span>
      </figcaption>
      <div
        dir="ltr"
        aria-hidden
        onPointerLeave={() => setAt(null)}
        className={`mt-3 flex border-b border-night/20 ${tall ? 'h-36' : 'h-20'}`}
      >
        {data.map((d, i) => (
          <div
            key={d.day}
            onPointerEnter={() => setAt(i)}
            onPointerDown={() => setAt(i)}
            className="flex h-full flex-1 items-end px-px"
          >
            <div
              data-bar
              className={`w-full rounded-t-sm transition-colors ${
                at === i || (at === null && i === data.length - 1) ? 'bg-sunset' : 'bg-night/30'
              }`}
              style={{ height: d.n > 0 ? `${Math.max(4, (d.n / max) * 100)}%` : '1px' }}
            />
          </div>
        ))}
      </div>
      <div dir="ltr" aria-hidden className="mt-1.5 flex justify-between text-xs text-night/65">
        <span>{shortDay(data[0].day)}</span>
        {data.length > 1 && <span>{shortDay(data[data.length - 1].day)}</span>}
      </div>
      <ul className="sr-only">
        {data.map((d) => (
          <li key={d.day}>
            {shortDay(d.day)}: {format(d.n)}
          </li>
        ))}
      </ul>
    </figure>
  );
}

/** Named rows, longest first, each with its bar */
export function BarList({
  title,
  note,
  rows,
  empty = 'אין נתונים בתקופה הזאת.',
}: {
  /** Left out when the card around it already says it */
  title?: string;
  note?: string;
  rows: { key: string; label: string; n: number; extra?: string }[];
  empty?: string;
}) {
  const max = Math.max(1, ...rows.map((r) => r.n));
  return (
    <div className="min-w-0">
      {title && <h3 className="font-bold text-night">{title}</h3>}
      {note && <p className="text-sm text-night/65">{note}</p>}
      {rows.length === 0 ? (
        <p className="mt-2 text-sm text-night/65">{empty}</p>
      ) : (
        <ul className="mt-3 space-y-2.5">
          {rows.map((r) => (
            <li key={r.key} className="text-sm text-night">
              <div className="flex items-baseline justify-between gap-3">
                <span className="min-w-0 break-words">{r.label}</span>
                <span className="flex items-baseline gap-3 whitespace-nowrap">
                  {r.extra && <span className="text-night/65">{r.extra}</span>}
                  <span className="min-w-8 text-end font-bold">{num(r.n)}</span>
                </span>
              </div>
              <div className="mt-1 h-1.5 rounded-full bg-night/10">
                <div className="h-full rounded-full bg-lagoon" style={{ width: `${(r.n / max) * 100}%` }} />
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** How much of a limit is used */
export function Meter({ label, used, limit, note }: { label: string; used: number; limit: number; note?: string }) {
  const pct = limit > 0 ? Math.min(100, Math.round((used / limit) * 100)) : 100;
  return (
    <div>
      <div className="flex items-baseline justify-between gap-3 text-sm">
        <span className="font-semibold text-night">{label}</span>
        <span className="text-night/70">
          <span dir="ltr">
            {usd(used)} / {usd(limit)}
          </span>{' '}
          · {pct}%
        </span>
      </div>
      <div className="mt-1.5 h-2 rounded-full bg-night/10">
        <div className={`h-full rounded-full ${pct >= 80 ? 'bg-sunset' : 'bg-lagoon'}`} style={{ width: `${pct}%` }} />
      </div>
      {note && <p className="mt-1 text-sm text-night/65">{note}</p>}
    </div>
  );
}

export function Choice<T extends string | number>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: { value: T; label: string }[];
  onChange: (v: T) => void;
}) {
  return (
    <div role="group" aria-label={label} className="flex flex-wrap gap-1.5">
      {options.map((o) => (
        <button
          key={String(o.value)}
          type="button"
          aria-pressed={value === o.value}
          onClick={() => onChange(o.value)}
          className={`min-h-11 rounded-full px-4 text-sm font-bold transition ${
            value === o.value ? 'bg-night text-cream' : 'text-night/75 ring-1 ring-night/15 hover:ring-night/40'
          }`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Labeled({ label, className = '', children }: { label: string; className?: string; children: React.ReactNode }) {
  return (
    <label className={`block text-sm font-semibold text-night/75 ${className}`}>
      {label}
      <span className="mt-1 block">{children}</span>
    </label>
  );
}

/** For what takes something away: the first press asks, the second does it. */
export function ConfirmButton({
  children,
  ask,
  yes,
  onYes,
  disabled,
}: {
  children: React.ReactNode;
  ask: string;
  yes: string;
  onYes: () => void;
  disabled?: boolean;
}) {
  const [asking, setAsking] = useState(false);
  if (!asking) {
    return (
      <button
        type="button"
        onClick={() => setAsking(true)}
        disabled={disabled}
        className="inline-flex min-h-11 items-center justify-center rounded-full px-5 text-sm font-bold text-sunset-deep ring-1 ring-sunset/40 transition hover:bg-sunset/10 disabled:opacity-50"
      >
        {children}
      </button>
    );
  }
  return (
    <span role="group" aria-label={ask} className="flex flex-wrap items-center gap-2">
      <span className="text-sm font-semibold text-night">{ask}</span>
      <button
        type="button"
        autoFocus
        onClick={() => {
          setAsking(false);
          onYes();
        }}
        className={PRIMARY}
      >
        {yes}
      </button>
      <button type="button" onClick={() => setAsking(false)} className={SECONDARY}>
        ביטול
      </button>
    </span>
  );
}

export function Tag({ children, tone = 'quiet' }: { children: React.ReactNode; tone?: 'quiet' | 'good' | 'loud' | 'dark' }) {
  const look = {
    quiet: 'bg-night/10 text-night/75',
    good: 'bg-lagoon/15 text-lagoon-deep',
    loud: 'bg-sunset/15 text-sunset-deep',
    dark: 'bg-night text-cream',
  }[tone];
  return <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-bold ${look}`}>{children}</span>;
}

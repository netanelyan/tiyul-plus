'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { inHe } from '@/lib/hebrew';
import { OFFLINE_HINT } from '@/lib/offline/online';
import { PlusIcon } from '@/components/trip/icons';
import Flag from '@/components/Flag';
import { SkeletonRows, SkeletonScreen } from '@/components/Skeleton';
import { filterCities, type CityOption } from '@/lib/citySearch';

/**
 * Adding a day to the trip: a "+ day..." button that opens a searchable list, instead of
 * a native <select> listing all 45+ cities in the catalog. Cities already in the trip
 * appear at the top ("another day in ..."), with the rest of the catalog beneath them.
 *
 * The component touches no logic: it only calls onAddDay(slug) - exactly what the select
 * did before with trip.addDay.
 *
 * **The city list is loaded only when it is opened.** Previously it came from the full
 * catalog imported into the trip screen's bundle; now it is one small request
 * (`/api/cities?options=1`, slug/name/country/flag) on first open, and that list is kept
 * for the whole lifetime of the tab. Anyone who does not add a day pays nothing for it.
 */
let optionsCache: CityOption[] | null = null;
export default function AddDayPicker({
  tripCitySlugs,
  onAddDay,
  disabled = false,
}: {
  /** Offline: the city list comes from the server, so the control is disabled */
  disabled?: boolean;
  /** The cities already in the trip - shown as a separate group at the top of the list */
  tripCitySlugs: string[];
  onAddDay: (citySlug: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [options, setOptions] = useState<CityOption[]>(optionsCache ?? []);
  /*
    The list is fetched, so "empty" has three different meanings and they must
    not share one message. While the request was in flight the picker rendered
    the no-results state, i.e. it told the traveler the catalog does not contain
    the city they were about to search for, every single time, for as long as
    the fetch took. That is the one thing this product does not do: state
    something untrue about the data.
  */
  const [status, setStatus] = useState<'loading' | 'ready' | 'failed'>(
    optionsCache ? 'ready' : 'loading',
  );
  const rootRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open || optionsCache) return;
    let alive = true;
    void fetch('/api/cities?options=1')
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error('bad response'))))
      .then((d: { options?: CityOption[] }) => {
        optionsCache = d.options ?? [];
        if (!alive) return;
        setOptions(optionsCache);
        setStatus('ready');
      })
      .catch(() => {
        // The network failed. Say so - do not let it read as an empty catalog,
        // and do not cache the failure, so the next open tries again.
        if (alive) setStatus('failed');
      });
    return () => {
      alive = false;
    };
  }, [open]);
  const filtered = useMemo(() => filterCities(options, query), [options, query]);

  const inTrip = useMemo(
    () => tripCitySlugs.map((s) => filtered.find((o) => o.slug === s)).filter(Boolean) as typeof filtered,
    [filtered, tripCitySlugs],
  );
  const rest = useMemo(
    () => filtered.filter((o) => !tripCitySlugs.includes(o.slug)),
    [filtered, tripCitySlugs],
  );

  useEffect(() => {
    if (!open) return;
    inputRef.current?.focus();
    const onOutside = (e: MouseEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onOutside);
    document.addEventListener('keydown', onEsc);
    return () => {
      document.removeEventListener('mousedown', onOutside);
      document.removeEventListener('keydown', onEsc);
    };
  }, [open]);

  const add = (slug: string) => {
    onAddDay(slug);
    setQuery('');
    setOpen(false);
  };

  const Row = ({ o, label }: { o: (typeof options)[number]; label: string }) => (
    <button
      type="button"
      role="option"
      aria-selected={false}
      onClick={() => add(o.slug)}
      className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-start transition hover:bg-sunset/10"
    >
      <Flag flag={o.flag} label={o.name} size="md" />
      <span className="truncate font-semibold text-night">{label}</span>
      <span className="ms-auto truncate ps-2 text-xs font-medium text-night/65">{o.country}</span>
    </button>
  );

  return (
    <div ref={rootRef} className="relative shrink-0">
      <button
        type="button"
        onClick={() => {
          const next = !open;
          setOpen(next);
          // Reset here rather than in the effect: re-opening after a failed
          // fetch has to go back to the loading shapes, and doing it in an
          // event handler keeps the effect free of synchronous setState.
          if (next && !optionsCache) setStatus('loading');
        }}
        disabled={disabled}
        aria-expanded={open}
        aria-haspopup="listbox"
        aria-controls="add-day-listbox"
        aria-label="הוספת יום לטיול"
        title={disabled ? OFFLINE_HINT : 'הוספת יום'}
        className="flex h-10 items-center justify-center gap-1 rounded-full px-3.5 text-sm font-semibold text-night/75 ring-1 ring-night/15 transition hover:text-night hover:ring-night/35"
      >
        <PlusIcon /> יום
      </button>

      {open && (
        <div
          id="add-day-listbox"
          role="listbox"
          aria-label="בחירת עיר ליום חדש"
          className="absolute end-0 top-full z-40 mt-2 w-72 max-w-[calc(100vw-2rem)] rounded-2xl bg-shell p-2 shadow-[var(--shadow-pop)] ring-1 ring-night/10"
        >
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="חיפוש עיר או מדינה…"
            aria-label="חיפוש עיר להוספת יום"
            className="w-full rounded-xl bg-cream px-3 py-2.5 text-base sm:text-sm text-night outline-none ring-1 ring-night/10 transition placeholder:text-night/65 focus:ring-2 focus:ring-sunset"
          />

          <div className="mt-1.5 max-h-64 overflow-y-auto">
            {inTrip.length > 0 && (
              <>
                <div className="px-3 pb-1 pt-2 text-xs font-bold text-night/65">כבר בטיול</div>
                {inTrip.map((o) => (
                  <Row key={`in-${o.slug}`} o={o} label={`עוד יום ${inHe(o.name)}`} />
                ))}
              </>
            )}
            {rest.length > 0 && (
              <>
                {inTrip.length > 0 && (
                  <div className="px-3 pb-1 pt-2 text-xs font-bold text-night/65">עיר חדשה</div>
                )}
                {rest.map((o) => (
                  <Row key={`new-${o.slug}`} o={o} label={o.name} />
                ))}
              </>
            )}
            {/*
              Row-shaped shapes at the height of a real city row, so the list
              does not resize under the pointer when the names arrive.
            */}
            {status === 'loading' && (
              <SkeletonScreen label="טוען את רשימת הערים" className="px-1 pt-2">
                <SkeletonRows rows={5} height="h-11" />
              </SkeletonScreen>
            )}
            {status === 'failed' && (
              <p className="px-3 py-3 text-sm font-medium text-night/65">
                לא הצלחנו לטעון את רשימת הערים. אפשר לסגור ולנסות שוב.
              </p>
            )}
            {status === 'ready' && filtered.length === 0 && (
              <p className="px-3 py-3 text-sm font-medium text-night/65">
                אין עיר כזו בקטלוג. אפשר לנסות שם מדינה.
              </p>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

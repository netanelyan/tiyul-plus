'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { BUILD_ANYWAY, OTHER_PLACE, confirmLevel4On, registerSevereAsk } from '@/lib/severeWarnings';
import { fetchCities } from '@/lib/trip/cityData';
import { useFocusTrap } from '@/lib/useFocusTrap';
import TravelNotices from './TravelNotices';

const NO_WARNING_LOADED =
  'לא הצלחתי לטעון את נוסח האזהרה, ולכן לא פתחתי את הטיול. בדקו את החיבור לאינטרנט ונסו שוב.';

/** Screens where a destination is already being chosen, so "another place" just closes */
const CHOOSING = /^\/(planner|start|chat)?$/;

/**
 * The question before a trip to a place under a level 4 warning, see `lib/severeWarnings.ts`.
 * One dialog in the layout for every button that opens a trip. Renders nothing and
 * registers nothing while the switch is off.
 */
export default function SevereConfirm() {
  const [notices, setNotices] = useState<string[] | null>(null);
  /** The warning could not be loaded, and without it there is nothing to agree to */
  const [blocked, setBlocked] = useState(false);
  const answer = useRef<((yes: boolean) => void) | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const router = useRouter();
  const path = usePathname();

  const close = useCallback((yes: boolean) => {
    answer.current?.(yes);
    answer.current = null;
    setNotices(null);
  }, []);

  useEffect(() => {
    if (!confirmLevel4On()) return;
    registerSevereAsk(async (slugs, given) => {
      let texts: string[] = given;
      try {
        if (slugs.length > 0) texts = [...given, ...(await fetchCities(slugs)).flatMap((c) => c.travelNotice ?? [])];
      } catch {
        /* handled below */
      }
      // A button that does nothing looks broken, so say why the trip did not open
      setBlocked(texts.length === 0);
      if (texts.length === 0) texts = [NO_WARNING_LOADED];
      answer.current?.(false);
      return new Promise<boolean>((resolve) => {
        answer.current = resolve;
        setNotices([...new Set(texts)]);
      });
    });
    return () => registerSevereAsk(null);
  }, []);

  useFocusTrap(box, notices !== null, () => close(false));

  if (!notices) return null;
  return (
    <div className="fixed inset-0 z-[1300] flex items-center justify-center bg-night/60 p-4">
      <div
        ref={box}
        role="dialog"
        aria-modal="true"
        aria-labelledby="severe-title"
        className="max-h-[90vh] w-full max-w-md overflow-y-auto rounded-3xl bg-shell p-6 ring-1 ring-night/10"
      >
        <h2 id="severe-title" className="display text-2xl text-night">
          יש אזהרת מסע חמורה ליעד הזה
        </h2>
        <TravelNotices notices={notices} className="mt-4" />
        <div className="mt-5 flex flex-col gap-2 sm:flex-row-reverse">
          <button
            type="button"
            onClick={() => {
              close(false);
              if (!CHOOSING.test(path)) router.push('/planner');
            }}
            className="flex-1 rounded-xl bg-sunset px-5 py-3 font-bold text-cream transition hover:bg-sunset-deep"
          >
            {OTHER_PLACE}
          </button>
          {!blocked && <button
            type="button"
            onClick={() => close(true)}
            className="flex-1 rounded-xl bg-night/5 px-5 py-3 font-bold text-night transition hover:bg-night/10"
          >
            {BUILD_ANYWAY}
          </button>}
        </div>
      </div>
    </div>
  );
}

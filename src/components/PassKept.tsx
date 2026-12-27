'use client';

import { useState } from 'react';
import { useAuth } from '@/lib/auth/AuthContext';
import { daysHe } from '@/lib/duration';
import { PASS_DAY_SOURCES, PASS_KEPT_LINE, daysIn } from '@/lib/tripPass';

/**
 * What happens to a running pass when Pro starts, next to every button that buys Pro.
 * Somebody who has a pass sees their own number of days.
 */
export default function PassKept() {
  const { profile } = useAuth();
  const [now] = useState(() => Date.now());
  const mine = profile?.planUntil && PASS_DAY_SOURCES.includes(profile.planSource ?? '');
  const days = mine ? daysIn(Date.parse(profile.planUntil!) - now) : 0;
  return (
    <p className={`mt-2 text-center text-night/75 ${days ? 'text-xs font-bold' : 'text-[11px] font-medium'}`}>
      {days
        ? `בכרטיס הטיול שלכם יש עוד ${daysHe(days)}. אם תצטרפו לפרו, הזמן הזה יישמר וימשיך אחרי שהמנוי ייגמר.`
        : PASS_KEPT_LINE}
    </p>
  );
}

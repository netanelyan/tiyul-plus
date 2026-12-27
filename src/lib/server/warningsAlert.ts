import { postAlert } from '@/lib/server/alert';
import { MAX_WARNING_AGE_DAYS, warningDaysLeft } from '@/lib/server/travelNotice';

/**
 * Tells the owner that our copy of the travel warnings is about to be too old, and again
 * every day once it is. Called from the two routes that something already calls around the
 * clock (`/api/health` by the uptime monitor, `/api/internal/warm` by the server's timer),
 * so there is no new job to set up. A log line alone was not an alert: nobody reads it.
 */
const SOON_DAYS = 7;
let sent = '';

export function alertIfWarningsAge(now = new Date()): void {
  const left = warningDaysLeft(now);
  if (left > SOON_DAYS) return;
  // Once when the week starts, then once a day after the limit
  const key = left >= 0 ? 'soon' : `expired ${now.toISOString().slice(0, 10)}`;
  if (sent === key) return;
  sent = key;
  const how = 'לרענון: node scripts/fetch-travel-warnings.mjs, ואחריו פריסה.';
  postAlert(
    left >= 0
      ? `טיול+ · אזהרות המסע באתר יתיישנו בעוד ${left} ימים. ${how}`
      : `טיול+ · אזהרות המסע באתר בנות יותר מ-${MAX_WARNING_AGE_DAYS} ימים. הסוכן לא בונה עכשיו טיולים ליעדים שמחוץ למאגר, ובטיולים מהמאגר כתוב שהאזהרה אולי לא עדכנית. ${how}`,
    { kind: 'travel-warnings', daysLeft: left },
  );
}

/** Test seam */
export const resetWarningsAlertForTest = (): void => {
  sent = '';
};

/**
 * Group trips are free for the organiser too since 2026-11-24 (`api/group`
 * asks only for a sign-in). A month later the pricing page still opened with
 * "you pay to plan together" beside the pass price, and two emails and the
 * refunds page still listed the group trip as something the pass unlocks.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const read = (p: string) => readFileSync(p, 'utf8').replace(/\s+/g, ' ');

test('the invite route does not check a plan', () => {
  assert.ok(!/planAtLeast|premium-required/.test(read('src/app/api/group/route.ts')));
});

test('no page or email sells the group trip as part of a paid product', () => {
  const claims: [string, RegExp][] = [
    ['src/app/premium/PremiumClient.tsx', /משלמים רק כדי לתכנן ביחד/],
    ['src/app/premium/PremiumClient.tsx', /title: 'מתכננים עם עוד אנשים'/],
    ['src/app/refunds/page.tsx', /שפותח את הטיול המשותף/],
    ['src/app/refunds/page.tsx', /נפתח טיול משותף/],
    ['emails/trip-pass-receipt.html', /הטיול המשותף/],
    ['emails/subscription-activated.html', /טיול משותף/],
    ['emails/subscription-ended.html', /מה שנסגר: יצירת קישור/],
  ];
  for (const [file, claim] of claims) assert.ok(!claim.test(read(file)), `${file}: ${claim}`);
});

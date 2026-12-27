/**
 * The ₪49 pass covers every trip the buyer has for 60 days: the grant is written on
 * the profile, not on a trip. Until 2026-12-27 the pages, the receipt and the PayPal
 * line sold it as a pass for one trip. These fail if that claim comes back.
 */
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { PLAN_FEATURE_ROWS } from './plans.ts';
import { PASS_CHECK_REACH_DAYS, TRIP_PASS_PRICE_ILS, passCheckTiming, passRefund, tripPassGrant } from './tripPass.ts';
import { addDays } from './trip/dates.ts';
import { PRICE_ILS, checkOfferEligibility } from './predeparture.ts';

const flat = (s: string) => s.replace(/<[^>]*>|\{' '\}/g, ' ').replace(/\s+/g, ' ');
const read = (p: string) => flat(readFileSync(p, 'utf8'));

const files = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory()
      ? files(join(dir, e.name))
      : /\.(tsx?|html)$/.test(e.name) && !/\.test\./.test(e.name)
        ? [join(dir, e.name)]
        : [],
  );

/** The pass named or priced, and tied to a single trip a few words later. */
const ONE_TRIP = [
  /כרטיס לטיול הזה/,
  /כרטיס (ה)?טיול[^.]{0,60}(לטיול אחד|לטיול ספציפי|לטיול הזה)/,
  /כרטיס הטיול ל ?\{\{TRIP_NAME/,
  /כרטיס(ים)? (לכל|לפי) טיול/,
  /TRIP_PASS_PRICE_ILS\)\} ₪[ `'"/]*לטיול/,
  /חד-פעמי לטיול אחד/,
  /★ כרטיס טיול/,
];

test('nothing sells the pass as a pass for one trip', () => {
  const all = [...files('src'), ...files('emails'), 'scripts/build-emails.mjs'];
  assert.ok(all.length > 100);
  for (const f of all) {
    const text = read(f);
    for (const claim of ONE_TRIP) assert.ok(!claim.test(text), `${f}: ${claim}`);
  }
});

test('the claims above still match the sentences they replaced', () => {
  for (const old of [
    'כרטיס לטיול הזה · 49 ₪',
    'כרטיס טיול הוא תשלום חד-פעמי לטיול אחד',
    'כרטיס הטיול ל<strong>{{TRIP_NAME}}</strong> פעיל',
    'price: `${ils(TRIP_PASS_PRICE_ILS)} ₪ לטיול`',
    '{ils(TRIP_PASS_PRICE_ILS)} ₪ <span> / לטיול</span>',
    'מתחת לזה, כרטיסים לפי טיול זולים יותר',
    "title: '★ כרטיס טיול'",
  ])
    assert.ok(ONE_TRIP.some((c) => c.test(flat(old))), old);
});

test('every place that sells or confirms the pass says it covers all trips', () => {
  for (const f of [
    'src/app/premium/page.tsx',
    'src/app/premium/PremiumClient.tsx',
    'src/app/refunds/page.tsx',
    'src/app/api/pass/create-order/route.ts',
    'emails/trip-pass-receipt.html',
  ])
    assert.match(read(f), /כל הטיולים שלכם/, f);
  assert.match(read('src/components/TripPassButton.tsx'), /כרטיס לכל הטיולים/);
});

test('the grant names no trip, and the table names the limits that still apply', () => {
  assert.deepEqual(Object.keys(tripPassGrant(null, 0)!).sort(), ['plan', 'plan_source', 'plan_until']);
  assert.ok(!PLAN_FEATURE_ROWS.some((r) => /בלי הגבלה/.test(r.premium + r.pro)));
  assert.ok(PLAN_FEATURE_ROWS.some((r) => /תקרת שימוש חודשית/.test(r.premium)));
});

test('the buyer is told before paying when the pass will not include this trip’s check', () => {
  const today = '2026-12-27';
  const at = (n: number) => addDays(today, n)!;
  const kind = (n: number) => passCheckTiming(at(n), undefined, today).kind;
  assert.deepEqual([-3, 0, 21, 22, 80, 81, 200].map(kind), ['started', 'open', 'open', 'later', 'later', 'too-late', 'too-late']);
  assert.equal(passCheckTiming(undefined, undefined, today).kind, 'no-date');

  // The promise and the advice, checked against the rule the check itself uses.
  assert.ok(checkOfferEligibility({ startDate: at(PASS_CHECK_REACH_DAYS) }, at(59)).eligible);
  const late = passCheckTiming(at(100), undefined, today);
  assert.ok(late.kind === 'too-late');
  assert.equal(passCheckTiming(at(100), undefined, late.buyFrom).kind, 'later');
  assert.ok(!checkOfferEligibility({ startDate: at(100) }, late.ends).eligible);

  const button = readFileSync('src/components/TripPassButton.tsx', 'utf8');
  assert.ok(button.indexOf('<CheckTiming') < button.indexOf('tripPassPriceLabel()}`'), 'above the button');
  for (const f of ['src/app/premium/PremiumClient.tsx', 'src/app/refunds/page.tsx', 'src/app/api/pass/create-order/route.ts'])
    assert.match(readFileSync(f, 'utf8'), /\{PASS_CHECK_REACH_DAYS\}/, f);
  assert.ok(PLAN_FEATURE_ROWS.some((r) => r.premium.includes(`עד ${PASS_CHECK_REACH_DAYS} יום`)));
});

test('the refund rule is the price minus each check taken, and every place that states it agrees', () => {
  assert.deepEqual([0, 1, 2, 3].map(passRefund), [49, 19.1, 0, 0]);
  assert.ok(PRICE_ILS * 2 > TRIP_PASS_PRICE_ILS, 'the pages say two checks cost more than the pass');
  for (const f of ['src/app/refunds/page.tsx', 'src/app/premium/PremiumClient.tsx']) {
    assert.match(read(f), /passRefund\(0\).*passRefund\(1\)/, f);
    assert.match(read(f), /אין החזר/, f);
  }
  // The receipt is a built file and cannot compute the numbers
  const mail = read('emails/trip-pass-receipt.html');
  assert.ok(mail.includes(`${TRIP_PASS_PRICE_ILS} ₪ פחות ${PRICE_ILS.toFixed(2)} ₪`));
  assert.ok(mail.includes(`${passRefund(1).toFixed(2)} ₪ אחרי בדיקה אחת`));
});

test('no screen says a payment arrived unless PayPal said so', () => {
  const pass = readFileSync('src/components/TripPassButton.tsx', 'utf8');
  assert.match(pass, /outcome === 'captured'\s*\?\s*'התשלום התקבל/);
  assert.equal(pass.split('התשלום התקבל').length, 2);
  for (const f of ['src/components/TripPassButton.tsx', 'src/components/PreDepartureCheck.tsx'])
    assert.doesNotMatch(readFileSync(f, 'utf8'), /תשלום קודם על [^.]*עוד מאומת|כבר יש תשלום/, f);
});

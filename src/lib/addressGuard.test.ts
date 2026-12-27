/**
 * What may reach Google Analytics. The email sign-in link puts the session
 * tokens in the page address, and an invite code opens a trip's outline.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { afterEach, test } from 'node:test';
import { addressForReport, hasSignInValues, withoutSignInValues } from './addressGuard';

const SITE = 'https://www.tiyulplus.com';
const TOKENS = 'access_token=FAKEACCESS&expires_in=7200&refresh_token=FAKEREFRESH&token_type=bearer&type=magiclink';

test('nothing but the path and the campaign is reported', () => {
  for (const [address, expected] of [
    [`${SITE}/#${TOKENS}`, `${SITE}/`],
    [`${SITE}/#days`, `${SITE}/`],
    [`${SITE}/?${TOKENS}`, `${SITE}/`],
    [`${SITE}/newsletter/confirm?token=FAKE`, `${SITE}/newsletter/confirm`],
    [`${SITE}/?token_hash=FAKE&code=FAKE&utm_source=mail`, `${SITE}/?utm_source=mail`],
    [`${SITE}/?a_parameter_nobody_thought_of=FAKE&gclid=1`, `${SITE}/?gclid=1`],
    [`${SITE}/join/grabcdefghjkmn?utm_source=x#a`, `${SITE}/join/[code]?utm_source=x`],
    ['/join/grabcdefghjkmn?q=FAKE', '/join/[code]'],
    [`${SITE}/t/FAKESHARE`, `${SITE}/t/[code]`],
    ['/trips/athens-4-days', '/trips/athens-4-days'],
    ['android-app://com.google.android.gm/', 'android-app://com.google.android.gm/'],
    ['', ''],
    ['http://[', ''],
  ])
    assert.equal(addressForReport(address), expected, address);
});

test('the gate closes on sign-in values and not on ordinary addresses', () => {
  for (const a of [`/#${TOKENS}`, '/#error=access_denied&error_code=otp_expired', '/?code=x', '/newsletter/confirm?token=x'])
    assert.ok(hasSignInValues(SITE + a), a);
  for (const a of ['/', '/#', '/#days', '/planner?dest=crete&trip=1', '/chat?q=token'])
    assert.ok(!hasSignInValues(SITE + a), a);
});

test('cleaning removes sign-in values only, and leaves the newsletter page its token', () => {
  assert.equal(withoutSignInValues(`${SITE}/?a=1#${TOKENS}`), `${SITE}/?a=1`);
  assert.equal(withoutSignInValues(`${SITE}/#`), `${SITE}/`);
  assert.equal(withoutSignInValues(`${SITE}/chat?trip=1&passReturn=1&token=EC&purchaseId=2`), `${SITE}/chat?trip=1&passReturn=1&purchaseId=2`);
  assert.equal(withoutSignInValues(`${SITE}/newsletter/confirm?token=x`), `${SITE}/newsletter/confirm?token=x`);
  assert.equal(withoutSignInValues(`${SITE}/collections#itineraries`), `${SITE}/collections#itineraries`);
});

/* The gate itself, in a page small enough to hold in a test. */
let copies = 0;
async function pageAt(href: string) {
  const location = { href };
  const history = { replaceState: (_: unknown, __: string, to: string) => { location.href = to; } };
  Object.assign(globalThis, { window: { location, history } });
  // A query makes a fresh copy: the module reads the address once, when it loads.
  const guard = (await import(`./addressGuard.ts?page=${copies++}`)) as typeof import('./addressGuard');
  let opened = 0;
  guard.onceAddressIsClean(() => { opened++; });
  return { location, guard, opened: () => opened };
}
afterEach(() => { delete (globalThis as { window?: unknown }).window; });

test('an ordinary page does not wait', async () => {
  assert.equal((await pageAt(`${SITE}/planner?dest=crete`)).opened(), 1);
});

test('an email link waits for Auth, even after supabase-js emptied the fragment', async () => {
  const p = await pageAt(`${SITE}/#${TOKENS}`);
  p.guard.recheckAddress();
  assert.equal(p.opened(), 0);
  p.location.href = `${SITE}/#`;
  p.guard.recheckAddress();
  assert.equal(p.opened(), 0, 'opened before the session was read');
  p.guard.authHasReadAddress(true);
  assert.equal(p.location.href, `${SITE}/`);
  assert.equal(p.opened(), 1);
  // Back returns to the entry supabase-js left behind
  p.location.href = `${SITE}/#${TOKENS}`;
  assert.ok(!p.guard.addressIsClean());
  p.guard.cleanAfterBack();
  assert.equal(p.location.href, `${SITE}/`);
});

test('a failed sign-in keeps the link for a refresh, and stays closed until the page changes', async () => {
  const p = await pageAt(`${SITE}/#${TOKENS}`);
  p.guard.authHasReadAddress(false);
  assert.ok(p.location.href.includes(TOKENS));
  assert.equal(p.opened(), 0);
  p.location.href = `${SITE}/planner`;
  p.guard.recheckAddress();
  assert.equal(p.opened(), 1);
});

test('an expired link is cleaned, and the newsletter page stays closed', async () => {
  const expired = await pageAt(`${SITE}/#error=access_denied&error_code=otp_expired`);
  expired.guard.authHasReadAddress(false);
  assert.equal(expired.location.href, `${SITE}/`);
  assert.equal(expired.opened(), 1);
  const news = await pageAt(`${SITE}/newsletter/confirm?token=x`);
  news.guard.authHasReadAddress(true);
  assert.ok(news.location.href.endsWith('?token=x'));
  assert.equal(news.opened(), 0);
});

test('every address in analytics goes through the guard, and the tag waits for it', () => {
  const read = (p: string) => readFileSync(p, 'utf8');
  const analytics = read('src/lib/analytics.ts');
  for (const field of ['page_location: ', 'page_path: ', 'page_referrer: '])
    for (const [, value] of analytics.matchAll(new RegExp(`${field}([^,}\\n]+)`, 'g')))
      assert.match(value, /^(location|addressForReport\()/, field + value);
  assert.match(analytics, /const location = addressForReport\(window\.location\.href\)/);
  assert.match(read('src/components/Analytics.tsx'), /whenTagMayRun\(idle\)/);
  assert.match(analytics, /onceAddressIsClean\(\(\) => \{[^}]*holdTag\(\);/, 'the tag would stay off after the address is clean');
  // The automatic events that send the raw page address are switched off before the tag runs
  const tag = read('src/components/Analytics.tsx');
  for (const name of ['ccd_em_page_view', 'ccd_em_site_search', 'ccd_em_form'])
    assert.ok(tag.indexOf(`'${name}'`) > 0 && tag.indexOf(`'${name}'`) < tag.indexOf("gtag('config'"), name);
  const auth = read('src/lib/auth/AuthContext.tsx');
  assert.ok(auth.indexOf('authHasReadAddress(Boolean(data.session))') < auth.indexOf('setUser(data.session'));
  assert.ok(auth.indexOf('authHasReadAddress(Boolean(session))') < auth.indexOf('setUser(session'));
});

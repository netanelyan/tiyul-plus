/**
 * Sign-in tokens, invite codes and share codes stay out of our own log and alerts.
 * All values here are made up.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { afterEach, test } from 'node:test';
import { maskSecrets } from './logSafe';
import { reportClientError } from './reportClientError';
import { reportError, resetErrorAlertsForTest } from './server/errorAlert';

const JWT = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJGQUtFIn0.RkFLRXNpZw';
const SECRET = /FAKE|grfakecode|eyJ/;

/* ---------------- the proxy's access log ---------------- */

const FILES = ['deploy/Caddyfile.tiyulplus', 'deploy/db/Caddyfile.tiyulplus-db'];

test('both Caddy blocks hide the same things, in every field that holds an address', () => {
  const rules = FILES.map((f) => {
    const src = readFileSync(f, 'utf8');
    for (const field of ['request>uri', 'request>headers>Referer', 'request>headers>Next-Url'])
      assert.ok(src.includes(`${field} regexp \``), `${f}: ${field}`);
    // The Auth redirect carries the session tokens in its Location header
    assert.match(src, /resp_headers>Location delete/, f);
    assert.match(src, /Next-Router-State-Tree delete/, f);
    return [...src.matchAll(/ regexp `([^`]+)` `([^`]+)`/g)].map((m) => m[1] + m[2]);
  });
  assert.equal(new Set(rules.flat()).size, 1);
});

test('the proxy pattern hides values and keeps the rest of the address', () => {
  const [, pattern, to] = / regexp `\(\?i\)([^`]+)` `([^`]+)`/.exec(readFileSync(FILES[0], 'utf8'))!;
  const mask = (s: string) => s.replace(new RegExp(pattern, 'gi'), to.replace(/\$\{(\d)\}/g, '$$$1'));
  for (const [line, expected] of [
    ['/join/grfakecode99', '/join/[hidden]'],
    ['/t/v1FAKESHARE/opengraph-image?x=1', '/t/[hidden]/opengraph-image?x=1'],
    ['/api/group/preview?code=grfakecode99&a=1', '/api/group/preview?code=[hidden]&a=1'],
    ['/newsletter/confirm?token=FAKE&utm_source=mail', '/newsletter/confirm?token=[hidden]&utm_source=mail'],
    ['/auth/v1/verify?token=FAKE&type=magiclink&redirect_to=https%3A%2F%2Fa.com%2Fjoin%2Fgrfakecode99', '/auth/v1/verify?token=[hidden]&type=magiclink&redirect_to=https%3A%2F%2Fa.com%2Fjoin%2F[hidden]'],
    [`/?access_token=${JWT}&refresh_token=FAKE&token_hash=FAKE`, '/?access_token=[hidden]&refresh_token=[hidden]&token_hash=[hidden]'],
    ['/destinations/athens?place=ath-1', '/destinations/athens?place=ath-1'],
    ['/trips/athens-4-days', '/trips/athens-4-days'],
  ])
    assert.equal(mask(line), expected);
});

/* ---------------- alerts ---------------- */

const REAL_FETCH = globalThis.fetch;
const HOOKS = ['PURCHASE_ALERT_WEBHOOK', 'AI_BUDGET_ALERT_WEBHOOK'] as const;
const SAVED = HOOKS.map((k) => process.env[k]);
afterEach(() => {
  globalThis.fetch = REAL_FETCH;
  HOOKS.forEach((k, i) => { if (SAVED[i] === undefined) delete process.env[k]; else process.env[k] = SAVED[i]; });
});
const capture = () => {
  const sent: string[] = [];
  globalThis.fetch = (async (_: unknown, init?: RequestInit) => {
    sent.push(String(init?.body));
    return new Response();
  }) as typeof fetch;
  return sent;
};

const MESSAGE =
  `Failed to load https://www.tiyulplus.com/join/grfakecode99?q=FAKETYPED#refresh_token=FAKE, ` +
  `/t/v1FAKESHARE, code=grfakecode99 and ${JWT}`;

test('masking keeps ordinary text and paths', () => {
  assert.equal(maskSecrets('/join/grfakecode99'), '/join/[code]');
  assert.equal(maskSecrets('/destinations/athens'), '/destinations/athens');
  assert.equal(maskSecrets("Cannot read properties of undefined (reading 'days')"), "Cannot read properties of undefined (reading 'days')");
  assert.equal(maskSecrets('רכישה שולמה, 49 ש״ח? לבדוק'), 'רכישה שולמה, 49 ש״ח? לבדוק');
  assert.doesNotMatch(maskSecrets(MESSAGE), SECRET);
});

test('the browser masks a report before sending it', () => {
  const sent = capture();
  reportClientError({ kind: 'client', message: MESSAGE, path: '/join/grfakecode99' });
  assert.doesNotMatch(sent[0], SECRET);
  assert.equal(JSON.parse(sent[0]).path, '/join/[code]');
});

test('the server masks again, in the alert and in its own log line', () => {
  const sent = capture();
  process.env.PURCHASE_ALERT_WEBHOOK = 'https://hook.example/x';
  const lines: string[] = [];
  const warn = console.warn;
  console.warn = (...a: unknown[]) => { lines.push(a.join(' ')); };
  try {
    resetErrorAlertsForTest();
    assert.ok(reportError({ kind: 'client', message: MESSAGE, path: '/join/grfakecode99' }).sent);
    // Another invite with the same failure is the same failure
    assert.ok(!reportError({ kind: 'client', message: MESSAGE, path: '/join/grfakecode22' }).sent);
  } finally {
    console.warn = warn;
    resetErrorAlertsForTest();
  }
  assert.equal(sent.length, 1);
  assert.doesNotMatch(sent.join() + lines.join(), SECRET);
  assert.ok(sent[0].includes('/join/[code]'));
});

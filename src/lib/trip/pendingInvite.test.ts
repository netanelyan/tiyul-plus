import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { isEmailLinkHash, rememberInvite, takeInvite } from './pendingInvite';
import { redactCodes } from '@/lib/addressGuard';

const CODE = 'grabcdefghjkmn';
const KEY = 'tiyul-plus:pending-invite';
const real = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
let store: Map<string, string>;

beforeEach(() => {
  store = new Map();
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
      removeItem: (k: string) => void store.delete(k),
    },
  });
});
afterEach(() => {
  if (real) Object.defineProperty(globalThis, 'localStorage', real);
  else delete (globalThis as { localStorage?: unknown }).localStorage;
});

test('an invite is remembered once', () => {
  rememberInvite(CODE);
  assert.equal(takeInvite(), CODE);
  assert.equal(takeInvite(), null);
});

test('an old or tampered value never becomes a redirect', () => {
  rememberInvite('../admin');
  assert.equal(store.size, 0);
  for (const value of [
    JSON.stringify({ code: CODE, at: Date.now() - 2 * 60 * 60_000 }),
    JSON.stringify({ code: '//evil.example', at: Date.now() }),
    'not json',
  ]) {
    store.set(KEY, value);
    assert.equal(takeInvite(), null);
  }
});

test('only the login email link counts as arriving from it', () => {
  assert.ok(isEmailLinkHash('#access_token=x&type=magiclink'));
  assert.ok(!isEmailLinkHash('#days'));
  assert.ok(!isEmailLinkHash(''));
});

test('analytics never receives an invite code', () => {
  assert.equal(
    redactCodes(`https://www.tiyulplus.com/join/${CODE}?utm_source=x`),
    'https://www.tiyulplus.com/join/[code]?utm_source=x',
  );
  assert.equal(redactCodes('/planner?q=1'), '/planner?q=1');
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

/*
  The service worker fetches photos itself (cache-first), and a worker's fetch
  is governed by connect-src. A photo host missing there made the worker answer
  every photo it intercepted with an error (2026-12-10).
*/
test('every photo host the service worker caches is allowed in connect-src', () => {
  const sw = readFileSync('public/sw.js', 'utf8');
  const config = readFileSync('next.config.ts', 'utf8');
  const hosts = JSON.parse(sw.match(/const PHOTO_HOSTS = (\[[^\]]*\])/)![1].replace(/'/g, '"')) as string[];
  const connect = config.slice(config.indexOf('"connect-src'), config.indexOf("].join(' ')", config.indexOf('"connect-src')));
  for (const h of hosts) assert.ok(connect.includes(`'https://${h}'`), `connect-src does not allow ${h}`);
});

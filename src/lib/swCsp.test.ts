import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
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

/* An installed worker keeps its old policy until the bytes of sw.js change (2026-12-27). */
test('sw.js changes whenever connect-src does, so installed workers pick the new policy up', () => {
  const sw = readFileSync('public/sw.js', 'utf8');
  const config = readFileSync('next.config.ts', 'utf8');
  const start = config.indexOf('"connect-src');
  const block = config.slice(start, config.indexOf("].join(' ')", start)).replace(/\/\*[\s\S]*?\*\//g, '');
  const sources = [...block.matchAll(/'(https:\/\/[^']+)'/g)].map((m) => m[1]);
  assert.ok(sources.length > 5, 'connect-src was not found in next.config.ts');
  const want = createHash('sha256').update(sources.join('\n')).digest('hex').slice(0, 12);
  const got = sw.match(/connect-src fingerprint: (\w+)/)?.[1];
  assert.equal(got, want, `connect-src changed: write "connect-src fingerprint: ${want}" in public/sw.js`);
});

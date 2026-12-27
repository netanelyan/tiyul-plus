import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('/destinations redirects permanently, as its own comment says', () => {
  // `redirect()` answers 307, which tells a search engine to keep the old URL.
  const src = readFileSync('src/app/destinations/page.tsx', 'utf8');
  assert.match(src, /permanentRedirect\('\/countries'\)/);
  assert.doesNotMatch(src, /[^a-zA-Z]redirect\(/);
});

/** The build must not depend on Google's servers. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';

test('no file loads a font through next/font/google, which downloads it on every build', () => {
  const files = readdirSync('src', { recursive: true, encoding: 'utf8' });
  const users = files
    .filter((f) => /\.(tsx?|css)$/.test(f) && !f.endsWith('.test.ts'))
    .filter((f) =>
      /from 'next\/font\/google'|url\(['"]?https?:/.test(readFileSync(`src/${f}`, 'utf8')),
    );
  assert.deepEqual(users, []);
});

test('globals.css joins every family that fonts.ts defines, and every file exists', () => {
  const source = readFileSync('src/app/fonts.ts', 'utf8');
  const css = readFileSync('src/app/globals.css', 'utf8');
  const variables = [...source.matchAll(/variable: '(--[\w-]+)'/g)].map((m) => m[1]);
  const paths = [...source.matchAll(/src: '\.\/(fonts\/[\w-]+\.woff2)'/g)].map((m) => m[1]);
  assert.equal(variables.length, 8);
  assert.equal(paths.length, 8);
  for (const v of variables)
    assert.ok(css.includes(`var(${v})`), `${v} is not used in globals.css`);
  for (const p of paths) assert.ok(existsSync(`src/app/${p}`), `${p} is missing`);
});

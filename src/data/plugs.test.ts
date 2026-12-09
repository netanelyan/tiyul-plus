import { test } from 'node:test';
import assert from 'node:assert/strict';
import { countryPower } from './plugs.ts';
import { countries } from '@/data/countries';

/**
 * The plug table answers "does my Israeli charger fit?" for every country in the
 * catalog. These run against the real data, because what is asserted is what ships:
 * a catalog country with no entry silently loses its plug line, and an entry that
 * says "adapter" without naming one recommends nothing.
 */

test('every country in the catalog has a plug entry', () => {
  const missing = countries.map((c) => c.slug).filter((slug) => !countryPower[slug]);
  assert.deepEqual(missing, [], 'add these to src/data/plugs.ts');
});

test('adapter is set exactly when the Israeli plug does not simply fit', () => {
  const wrong = Object.entries(countryPower)
    .filter(([, p]) => (p.fit !== 'fits') !== (p.adapter !== undefined))
    .map(([slug, p]) => `${slug} (fit=${p.fit}, adapter=${p.adapter ?? 'none'})`);
  assert.deepEqual(wrong, []);
});

test('every source is an IEC page', () => {
  const wrong = Object.entries(countryPower)
    .filter(([, p]) => {
      const url = new URL(p.source);
      return url.protocol !== 'https:' || !(url.hostname === 'iec.ch' || url.hostname.endsWith('.iec.ch'));
    })
    .map(([slug, p]) => `${slug}: ${p.source}`);
  assert.deepEqual(wrong, []);
});

test("a 'mostly' entry says where the plug does not fit", () => {
  const silent = Object.entries(countryPower)
    .filter(([, p]) => p.fit === 'mostly' && !p.noteHe)
    .map(([slug]) => slug);
  assert.deepEqual(silent, []);
});

test('the Hebrew notes carry no em or en dashes', () => {
  const dashed = Object.entries(countryPower)
    .filter(([, p]) => p.noteHe && /[–—]/.test(p.noteHe))
    .map(([slug]) => slug);
  assert.deepEqual(dashed, []);
});

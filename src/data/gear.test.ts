import { test } from 'node:test';
import assert from 'node:assert/strict';
import { adapterFor, GEAR_COPY, gearForCountries, gearItems, powerSentence } from './gear.ts';

test('every recommended kind has a product, and every product has our copy', () => {
  for (const kind of Object.keys(GEAR_COPY)) assert.ok(gearItems.find((g) => g.kind === kind), `no product for ${kind}`);
  for (const g of gearItems) assert.ok(GEAR_COPY[g.kind], `no copy for ${g.kind}`);
});

test('the gear links are AliExpress affiliate links with a price', () => {
  for (const g of gearItems) {
    assert.ok(g.affiliate, `${g.kind} has a plain link`);
    assert.match(g.url, /^https:\/\/s\.click\.aliexpress\.com\//);
    assert.ok(g.priceIls > 0);
  }
});

test('the adapter follows the socket: British for the UK, none where the Israeli plug fits', () => {
  assert.equal(adapterFor('united-kingdom'), 'adapter-G');
  assert.equal(adapterFor('cyprus'), 'adapter-G');
  assert.equal(adapterFor('usa'), 'adapter-universal');
  assert.equal(adapterFor('italy'), null);
  assert.equal(adapterFor('germany'), null);
});

test('a trip through two kinds of foreign socket gets one universal adapter, not two', () => {
  const kinds = gearForCountries(['united-kingdom', 'usa']).map((g) => g.kind);
  assert.ok(kinds.includes('adapter-universal'));
  assert.ok(!kinds.includes('adapter-G'));
});

test('Israel has no plug line', () => {
  assert.equal(powerSentence('israel'), null);
  assert.ok(powerSentence('united-kingdom'));
});

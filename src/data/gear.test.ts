import { test } from 'node:test';
import assert from 'node:assert/strict';
import { countryPower } from './plugs.ts';
import {
  adapterFor,
  adapterLink,
  bundledGear,
  GEAR_COPY,
  GEAR_GROUPS,
  HOME_KINDS,
  parseGearCatalog,
  powerSentence,
} from './gear.ts';
import { GEAR, usable } from '../../scripts/gear-refresh.mjs';

const kinds = Object.keys(GEAR_COPY).sort();

test('every recommended kind has our copy, a product, chosen ids and one place on /gear', () => {
  assert.deepEqual(bundledGear.items.map((g) => g.kind).sort(), kinds);
  assert.deepEqual(GEAR.map((g: { kind: string }) => g.kind).sort(), kinds);
  assert.deepEqual(GEAR_GROUPS.flatMap((g) => g.kinds).sort(), kinds);
  for (const k of HOME_KINDS) assert.ok(kinds.includes(k));
});

test('the gear links are AliExpress affiliate links with a price', () => {
  for (const g of bundledGear.items) {
    assert.ok(g.affiliate, `${g.kind} has a plain link`);
    assert.match(g.url, /^https:\/\/s\.click\.aliexpress\.com\//);
    assert.ok(g.priceIls > 0);
  }
  // The bundle passes its own gate, so nothing is lost when the live file replaces it
  assert.equal(parseGearCatalog(bundledGear)?.items.length, bundledGear.items.length);
});

test('what a product pays is not in the data, so nothing can rank by it', () => {
  for (const g of bundledGear.items) {
    assert.deepEqual(Object.keys(g).filter((k) => /commission|payout|rate$/i.test(k)), []);
  }
});

test('a broken or foreign catalog is refused, and one bad item only costs itself', () => {
  for (const bad of [null, 'x', {}, { checked: '2026-12-29', items: [] }, { checked: 'today', items: bundledGear.items }]) {
    assert.equal(parseGearCatalog(bad), null);
  }
  const [a, b, c, ...rest] = bundledGear.items;
  const mixed = parseGearCatalog({
    checked: '2026-12-30',
    items: [
      { ...a, url: 'https://evil.example/e/_x' },
      { ...b, image: 'https://evil.example/x.jpg' },
      { ...c, priceIls: 0 },
      { ...c, kind: 'constructor' },
      ...rest,
    ],
  });
  assert.deepEqual(mixed?.items.map((g) => g.kind), rest.map((g) => g.kind));
});

test('the refresh falls to the backup when a product is gone, badly rated or free', () => {
  const p = (id: string, over = {}) => ({
    product_id: id,
    target_sale_price: '10.5',
    evaluate_rate: '97.0%',
    product_main_image_url: 'https://ae-pic-a1.aliexpress-media.com/kf/x.jpg',
    ...over,
  });
  const first = (found: object[]) => usable(['1', '2'], found)[0]?.product_id;
  assert.equal(first([p('2'), p('1')]), '1');
  assert.equal(first([p('2')]), '2');
  assert.equal(first([p('1', { evaluate_rate: '89.0%' }), p('2')]), '2');
  assert.equal(first([p('1', { evaluate_rate: undefined }), p('2')]), '2');
  assert.equal(first([p('1', { target_sale_price: '0' }), p('2')]), '2');
  assert.equal(first([p('1', { product_main_image_url: 'https://other.example/x.jpg' })]), undefined);
});

test('the adapter follows the socket: British for the UK, none where the Israeli plug fits', () => {
  assert.equal(adapterFor('united-kingdom'), 'adapter-G');
  assert.equal(adapterFor('cyprus'), 'adapter-G');
  assert.equal(adapterFor('usa'), 'adapter-universal');
  assert.equal(adapterFor('italy'), null);
  assert.equal(adapterFor('germany'), null);
});

test('a page links to an adapter exactly where its own sentence says one is needed', () => {
  for (const slug of Object.keys(countryPower)) {
    if (slug === 'israel') continue;
    assert.equal(adapterLink(slug) !== null, countryPower[slug].fit !== 'fits', slug);
  }
  assert.equal(adapterLink('cyprus')?.href, '/gear#adapter-G');
  assert.equal(adapterLink('israel'), null);
});

test('Israel has no plug line', () => {
  assert.equal(powerSentence('israel'), null);
  assert.ok(powerSentence('united-kingdom'));
});

/**
 * One city, more than one Hebrew spelling.
 *
 * The Batumi page never contained the spelling most Israeli travel sites use for it, and
 * neither did any search box, so a visitor who typed that spelling was told the site has
 * no such city.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { destinations } from '@/data/destinations';
import { countries } from '@/data/countries';
import { buildDestinationCards } from '@/lib/destinationCards';
import { buildSearchIndex, searchSite } from '@/lib/siteSearch';
import { sampleProvider } from '@/lib/providers/sample';
import {
  buildCityOptions,
  buildCityOptionsFromSummaries,
  citySearchNames,
  filterCities,
} from './citySearch.ts';

const withAlt = destinations.filter((d) => d.altSpellings);

test('every search box finds a city by its other spelling', async () => {
  assert.ok(withAlt.some((d) => d.slug === 'batumi' && d.altSpellings!.includes('בטומי')));
  const index = buildSearchIndex();
  const pickers = [
    buildCityOptions(destinations, countries),
    buildCityOptionsFromSummaries(await sampleProvider.getDestinations()),
  ];
  const cards = buildDestinationCards();
  for (const d of withAlt) {
    for (const alt of d.altSpellings!) {
      assert.equal(searchSite(index, alt)[0]?.href, `/destinations/${d.slug}`, `site search: ${alt}`);
      for (const options of pickers) {
        assert.deepEqual(filterCities(options, alt).map((o) => o.slug), [d.slug], `city picker: ${alt}`);
      }
      assert.ok(cards.find((c) => c.slug === d.slug)!.haystack.includes(alt), `catalog filter: ${alt}`);
      assert.ok(citySearchNames(d).includes(alt), `kosher search: ${alt}`);
    }
  }
});

test('an extra spelling is a short, real alternative and belongs to one city', () => {
  const names = new Set(destinations.map((d) => d.name));
  const seen = new Set<string>();
  for (const d of withAlt) {
    assert.ok(d.altSpellings!.length >= 1 && d.altSpellings!.length <= 2, `${d.slug}: keep it to two`);
    for (const alt of d.altSpellings!) {
      assert.match(alt, /^[א-ת׳״ -]+$/, `${d.slug}: ${alt}`);
      assert.ok(!names.has(alt) && !seen.has(alt), `${alt} already names a city`);
      seen.add(alt);
    }
  }
});

test('the destination page shows the other spellings, in one place', () => {
  const src = readFileSync('src/app/destinations/[slug]/DestinationClient.tsx', 'utf8');
  assert.equal(src.match(/altSpellings\.join/g)?.length, 1);
});

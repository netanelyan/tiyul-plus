import { test } from 'node:test';
import assert from 'node:assert/strict';
import { destinations } from '@/data/destinations';
import { isKosher } from './categories';
import { cityHighlights } from './cityHighlights';
import { groupByKashrut } from './kashrutGroups';

test('a city opens with pictured places that are not kosher listings, must-sees first', () => {
  for (const d of destinations) {
    const top = cityHighlights(d.places);
    assert.ok([0, 3, 5].includes(top.length), `${d.slug}: ${top.length}`);
    assert.ok(top.every((p) => p.photo && !isKosher(p.category)), d.slug);
    const firstOther = top.findIndex((p) => !p.mustSee);
    if (firstOther !== -1) assert.ok(top.slice(firstOther).every((p) => !p.mustSee), d.slug);
  }
  const vienna = destinations.find((d) => d.slug === 'vienna')!;
  assert.equal(cityHighlights(vienna.places)[0].id, 'vie-schonbrunn');
});

test('grouping keeps every kosher place once, and only joins identical records', () => {
  for (const d of destinations) {
    const kosher = d.places.filter((p) => isKosher(p.category));
    const groups = groupByKashrut(kosher);
    assert.deepEqual(groups.flat().map((p) => p.id).sort(), kosher.map((p) => p.id).sort());
    for (const g of groups) {
      for (const p of g) {
        assert.equal(p.kashrut?.knowledge, g[0].kashrut?.knowledge, p.id);
        assert.equal(p.kashrut?.arrangement, g[0].kashrut?.arrangement, p.id);
        assert.deepEqual(p.kashrut?.certifications, g[0].kashrut?.certifications, p.id);
        assert.equal(p.kashrut?.provenance.checked, g[0].kashrut?.provenance.checked, p.id);
      }
    }
  }
});

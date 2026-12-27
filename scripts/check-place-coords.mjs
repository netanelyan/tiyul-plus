// Compares places with Wikidata and records the ones that agree.
//
// `validate-catalog.mjs` is offline and can only compare a pin with
// scripts/coord-reference.json. This script fills that file. It looks up each
// place by its `nameLocal`, and prints the places whose Wikidata coordinate is
// too far away. Those need a person: a common name can match another place, so
// a disagreement is a question and not a verdict.
//
// Needs network. Read-only without --write, and never edits the catalog.
//
// Run: node --experimental-strip-types --import ./scripts/alias-loader.mjs \
//        scripts/check-place-coords.mjs [--write] [--all]
//   --write  add the places that agree to coord-reference.json
//   --all    check every place, not only those without a reference
import { readFileSync, writeFileSync } from 'node:fs';
import { destinations } from '../src/data/destinations.ts';
import { referenceLimitKm } from '../src/lib/coordReference.ts';
import { haversineKm } from '../src/lib/trip/travel.ts';

const FILE = new URL('./coord-reference.json', import.meta.url);
const WRITE = process.argv.includes('--write');
const ALL = process.argv.includes('--all');
const BATCH = 150;
const PAUSE_MS = 2000;

const reference = JSON.parse(readFileSync(FILE, 'utf8'));
const places = destinations
  .flatMap((d) => d.places)
  .filter((p) => ALL || !reference[p.id]);

/** "Kyiv / Київ (centre)" can be listed under any of its parts. */
function names(nameLocal) {
  const parts = [nameLocal, ...nameLocal.split(/\s*[/|]\s*/)];
  const all = parts.flatMap((x) => {
    const bare = x.replace(/\s*\(.*?\)/g, '').trim();
    return [x.trim(), bare, bare.split(',')[0].trim()];
  });
  return [...new Set(all)].filter((n) => n.length > 2 && !/["\\\n]/.test(n));
}

async function lookup(batch) {
  const values = batch.map((n) => `"${n}"@en "${n}"@mul`).join(' ');
  const query = `SELECT ?l ?item ?c WHERE { VALUES ?l {${values}} ?item rdfs:label|skos:altLabel ?l ; wdt:P625 ?c . }`;
  const res = await fetch('https://query.wikidata.org/sparql', {
    method: 'POST',
    headers: {
      'User-Agent': 'catalog-coordinate-check/1.0',
      Accept: 'application/sparql-results+json',
    },
    body: new URLSearchParams({ query }),
  });
  if (!res.ok) throw new Error(`Wikidata answered ${res.status}. Wait and run again.`);
  return (await res.json()).results.bindings;
}

const found = new Map();
const wanted = [...new Set(places.flatMap((p) => names(p.nameLocal)))];
for (let i = 0; i < wanted.length; i += BATCH) {
  if (i) await new Promise((r) => setTimeout(r, PAUSE_MS));
  for (const row of await lookup(wanted.slice(i, i + BATCH))) {
    const point = row.c.value.match(/^Point\((\S+) (\S+)\)$/);
    if (!point) continue;
    const hit = { lat: +point[2], lng: +point[1], id: row.item.value.split('/').pop() };
    found.set(row.l.value, [...(found.get(row.l.value) ?? []), hit]);
  }
}

let agree = 0;
let missing = 0;
for (const p of places) {
  const hits = names(p.nameLocal)
    .flatMap((n) => found.get(n) ?? [])
    .map((h) => ({ ...h, km: haversineKm(p, h) }))
    .sort((a, b) => a.km - b.km);
  if (!hits.length) {
    missing++;
  } else if (hits[0].km <= referenceLimitKm(p.category)) {
    agree++;
    reference[p.id] ??= [+hits[0].lat.toFixed(5), +hits[0].lng.toFixed(5), `Wikidata ${hits[0].id}`];
  } else {
    const h = hits[0];
    console.log(`${Math.round(h.km)} km  ${p.id} (${p.nameLocal}) ${p.lat},${p.lng} -> ${h.id} ${h.lat},${h.lng}`);
  }
}
console.log(`\n${places.length} checked: ${agree} agree, ${missing} not found on Wikidata`);

if (WRITE) {
  const rows = Object.entries(reference)
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([id, ref]) => `  ${JSON.stringify(id)}: ${JSON.stringify(ref)}`);
  writeFileSync(FILE, `{\n${rows.join(',\n')}\n}\n`);
  console.log(`wrote ${rows.length} references`);
}

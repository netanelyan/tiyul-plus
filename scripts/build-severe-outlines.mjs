/**
 * Outlines of the countries with a level 4 warning, for maps imported from Google My Maps:
 * their points come with coordinates and no country.
 *
 *   node scripts/build-severe-outlines.mjs <ne_10m_admin_0_countries.geojson>
 *
 * Source: Natural Earth 1:10m (public domain),
 * https://github.com/nvkelso/natural-earth-vector/tree/master/geojson
 * Run it again when a country joins level 4 in travelWarnings.json; a test says when.
 * Israel and Singapore are in the file too: they lie within a kilometre or two of such a
 * border, and a point inside them is never counted.
 */
import { readFileSync, writeFileSync } from 'node:fs';

const root = new URL('../src/data/', import.meta.url);
const warnings = JSON.parse(readFileSync(new URL('travelWarnings.json', root), 'utf8'));
const severe = Object.entries(warnings.nsc.countries).filter(([, v]) => v.level.includes(4)).map(([iso]) => iso);
const world = JSON.parse(readFileSync(process.argv[2], 'utf8'));
/** Countries with visitors from here, or right next to us, are drawn to about 600 m; the rest to 3 km */
const FINE = new Set(['IL', 'SG', 'EG', 'JO', 'LB', 'SY', 'TR', 'MY', 'OM', 'TN', 'BH', 'QA']);

/** Douglas-Peucker without recursion */
function simplify(ring, tolerance) {
  const keep = new Set([0, ring.length - 1]);
  // A closed ring starts where it ends, so it is cut at its farthest point first
  let far = 0;
  ring.forEach((p, i) => {
    if (Math.hypot(p[0] - ring[0][0], p[1] - ring[0][1]) > Math.hypot(ring[far][0] - ring[0][0], ring[far][1] - ring[0][1])) far = i;
  });
  keep.add(far);
  const todo = [[0, far], [far, ring.length - 1]];
  while (todo.length) {
    const [a, b] = todo.pop();
    const [ax, ay] = ring[a];
    const [dx, dy] = [ring[b][0] - ax, ring[b][1] - ay];
    let [worst, at] = [0, -1];
    for (let i = a + 1; i < b; i++) {
      const d = Math.abs((ring[i][0] - ax) * dy - (ring[i][1] - ay) * dx) / (Math.hypot(dx, dy) || 1);
      if (d > worst) [worst, at] = [d, i];
    }
    if (worst > tolerance) {
      keep.add(at);
      todo.push([a, at], [at, b]);
    }
  }
  return [...keep].sort((a, b) => a - b).map((i) => ring[i].map((n) => Math.round(n * 1000) / 1000));
}

const out = {};
for (const iso of [...severe, 'IL', 'SG'].sort()) {
  const f = world.features.find((x) => x.properties.ISO_A2_EH === iso);
  if (!f) throw new Error(`no outline for ${iso}`);
  const polygons = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates;
  // Outer rings only: no enclave of another country matters here
  out[iso] = polygons.map((p) => simplify(p[0], iso === 'IL' ? 0.001 : FINE.has(iso) ? 0.006 : 0.03)).filter((r) => r.length > 3);
}
writeFileSync(new URL('severeOutlines.json', root), `${JSON.stringify(out).replace(/"([A-Z]{2})":/g, '\n"$1":')}\n`);

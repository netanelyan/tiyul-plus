import outlines from '@/data/severeOutlines.json' with { type: 'json' };
import { isLevel4, level4Notice } from '@/lib/server/travelNotice';
import { confirmLevel4On } from '@/lib/severeWarnings';

/**
 * The warnings of an imported Google map. Its points have coordinates and no country, so
 * they are placed on country outlines (scripts/build-severe-outlines.mjs).
 */

type Point = { lat: number; lng: number };
type Ring = number[][];
const OUTLINES = outlines as unknown as Record<string, Ring[]>;
/** Neighbours a point may really be in, though it is a few hundred metres from the line */
const NEVER = ['IL', 'SG'];
/** The outlines are simplified, and a beach or a pier falls just off the coast */
const NEAR_KM = 1;

function inside(p: Point, ring: Ring): boolean {
  let odd = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if (yi > p.lat !== yj > p.lat && p.lng < ((xj - xi) * (p.lat - yi)) / (yj - yi) + xi) odd = !odd;
  }
  return odd;
}

function near(p: Point, ring: Ring, within = NEAR_KM): boolean {
  const kx = 111 * Math.cos((p.lat * Math.PI) / 180);
  return ring.some(([x2, y2], i) => {
    const [x1, y1] = ring[i === 0 ? ring.length - 1 : i - 1];
    const [ax, ay, bx, by] = [(x1 - p.lng) * kx, (y1 - p.lat) * 111, (x2 - p.lng) * kx, (y2 - p.lat) * 111];
    const [dx, dy] = [bx - ax, by - ay];
    const t = Math.max(0, Math.min(1, -(ax * dx + ay * dy) / (dx * dx + dy * dy || 1)));
    return Math.hypot(ax + t * dx, ay + t * dy) <= within;
  });
}

/** The countries under level 4 that these points are in */
export function severeCountriesOf(points: Point[]): string[] {
  const found = new Set<string>();
  for (const p of points) {
    if (NEVER.some((iso) => OUTLINES[iso].some((r) => inside(p, r)))) continue;
    // The source puts Metula on the wrong side by more than a kilometre, so a point within
    // two of Israel is not called abroad. The price: Taba, on the line itself, is not asked about.
    if (OUTLINES.IL.some((r) => near(p, r, 2))) continue;
    const isos = Object.keys(OUTLINES).filter((iso) => !NEVER.includes(iso) && isLevel4(iso, p));
    const at =
      isos.find((iso) => OUTLINES[iso].some((r) => inside(p, r))) ??
      isos.find((iso) => OUTLINES[iso].some((r) => near(p, r)));
    if (at) found.add(at);
  }
  return [...found];
}

/** What to show before an imported map becomes a trip. Always empty while the switch is off. */
export const importWarnings = (points: Point[]): string[] =>
  confirmLevel4On() ? severeCountriesOf(points).map(level4Notice) : [];

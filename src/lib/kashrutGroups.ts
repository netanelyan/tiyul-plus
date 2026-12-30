import { describeCertifications, kashrutCaveat } from './kashrut';
import type { Place } from './types';

/**
 * Places in groups whose kashrut badge would read exactly the same, in catalog order.
 * The key covers everything `KosherBadge` prints, so a shared badge is never untrue of a
 * place under it.
 */
export function groupByKashrut(places: Place[]): Place[][] {
  const groups = new Map<string, Place[]>();
  for (const p of places) {
    const k = p.kashrut;
    const key = JSON.stringify(
      k && [
        k.knowledge,
        describeCertifications(k),
        k.diet,
        k.arrangement,
        k.provenance.checked,
        kashrutCaveat(k),
      ],
    ) ?? '';
    groups.set(key, [...(groups.get(key) ?? []), p]);
  }
  return [...groups.values()];
}

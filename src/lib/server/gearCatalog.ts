import { readFile } from 'node:fs/promises';
import { bundledGear, parseGearCatalog, type GearCatalog } from '@/data/gear';

/**
 * Server only - the gear list as of this morning.
 *
 * `tiyulplus-gear.timer` rewrites the file every day (scripts/gear-refresh.mjs).
 * It is read here, and not imported, so new prices and swapped products show up
 * without a release. A missing, broken or older file is not an error: the list
 * that came with the release is shown instead, with its own date.
 */
const LIVE_FILE = '/opt/tiyulplus-web/shared/gear/gear.json';

export async function readGear(file = process.env.GEAR_FILE || LIVE_FILE): Promise<GearCatalog> {
  try {
    const live = parseGearCatalog(JSON.parse(await readFile(/* turbopackIgnore: true */ file, 'utf8')));
    if (live && live.checked >= bundledGear.checked) return live;
  } catch {
    /* no live file: a developer's machine, or the first release */
  }
  return bundledGear;
}

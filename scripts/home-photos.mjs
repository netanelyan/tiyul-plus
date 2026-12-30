/**
 * Makes the homepage's own copies of its photos (see src/lib/server/homePhotos.ts):
 *
 *   npm run home:photos
 *
 * Run it after changing a photo or a city on the homepage; a test names what is missing.
 * Files that already exist are left alone. One download at a time, as Wikimedia asks.
 */
import fs from 'node:fs';
import sharp from 'sharp';
import { homePagePhotos } from '../src/lib/server/homeSections.ts';
import { homePhoto } from '../src/lib/server/homePhotos.ts';
import { widestThumb } from '../src/lib/server/photoCredit.ts';

fs.mkdirSync('public/home/photos', { recursive: true });
for (const url of homePagePhotos()) {
  const out = `public${homePhoto(url)}`;
  if (fs.existsSync(out)) continue;
  const res = await fetch(widestThumb(url, 1920), { headers: { 'user-agent': 'home-photos/1.0' } });
  if (!res.ok) throw new Error(`${res.status} ${url}`);
  const bytes = Buffer.from(await res.arrayBuffer());
  for (const w of [640, 1280]) {
    const file = out.replace('-1280.webp', `-${w}.webp`);
    await sharp(bytes).resize({ width: w, withoutEnlargement: true }).webp({ quality: 74 }).toFile(file);
    console.log(file, Math.round(fs.statSync(file).size / 1024) + 'KB');
  }
}

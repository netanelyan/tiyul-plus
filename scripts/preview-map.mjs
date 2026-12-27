/**
 * Make the still map behind the homepage trip preview.
 *
 *   node --experimental-strip-types scripts/preview-map.mjs
 *
 * Run it by hand, only when `ROME_PREVIEW_MAP` changes. It fetches about twenty
 * OpenStreetMap tiles once, one at a time, and writes a single small file that we serve
 * ourselves, so the homepage makes no tile requests. Map data (c) OpenStreetMap
 * contributors, ODbL - the card prints that credit on the picture.
 *
 * `sharp` is already installed with Next; this adds no dependency.
 */
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import { ROME_PREVIEW_MAP as frame, worldPixel } from '../src/lib/trip/staticRoute.ts';

const [cx, cy] = worldPixel(frame.lat, frame.lng, frame.zoom);
const left = Math.round(cx - frame.tileWidth / 2);
const top = Math.round(cy - frame.tileHeight / 2);
const x0 = Math.floor(left / 256);
const y0 = Math.floor(top / 256);
const x1 = Math.floor((left + frame.tileWidth - 1) / 256);
const y1 = Math.floor((top + frame.tileHeight - 1) / 256);

const tiles = [];
for (let y = y0; y <= y1; y++) {
  for (let x = x0; x <= x1; x++) {
    const url = `https://tile.openstreetmap.org/${frame.zoom}/${x}/${y}.png`;
    const res = await fetch(url, { headers: { 'User-Agent': 'static-map-build/1.0' } });
    if (!res.ok) throw new Error(`${res.status} ${url}`);
    tiles.push({
      input: Buffer.from(await res.arrayBuffer()),
      left: (x - x0) * 256,
      top: (y - y0) * 256,
    });
  }
}

const sheet = await sharp({
  create: {
    width: (x1 - x0 + 1) * 256,
    height: (y1 - y0 + 1) * 256,
    channels: 3,
    background: '#ffffff',
  },
})
  .composite(tiles)
  .png()
  .toBuffer();

const out = path.join('public', frame.src);
await mkdir(path.dirname(out), { recursive: true });
const info = await sharp(sheet)
  .extract({
    left: left - x0 * 256,
    top: top - y0 * 256,
    width: frame.tileWidth,
    height: frame.tileHeight,
  })
  .resize(frame.width * 2, frame.height * 2)
  // Faded, so the route is what the eye lands on.
  .modulate({ saturation: 0.9 })
  .linear(0.8, 50)
  .webp({ quality: 35 })
  .toFile(out);
console.log(`${out}: ${info.width}x${info.height}, ${info.size} bytes, ${tiles.length} tiles`);

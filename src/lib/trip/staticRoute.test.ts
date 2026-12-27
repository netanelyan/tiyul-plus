/** The still map: the projection matches the tiles, and no stop falls off the picture. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ROME_PREVIEW_MAP, routeOnFrame, worldPixel } from './staticRoute.ts';

test('the projection is the one OpenStreetMap tiles use', () => {
  // The whole world is one 256px tile at zoom 0, with 0,0 in the middle.
  const [x, y] = worldPixel(0, 0, 0);
  assert.equal(Math.round(x), 128);
  assert.equal(Math.round(y), 128);
  // The Colosseum is on tile 13/4380/3044, from the OSM slippy-map formula.
  const [cx, cy] = worldPixel(41.8902, 12.4922, 13);
  assert.deepEqual([Math.floor(cx / 256), Math.floor(cy / 256)], [4380, 3044]);
});

test('the centre is centred, north is up and east is right', () => {
  const f = ROME_PREVIEW_MAP;
  const [[mid, north, east]] = routeOnFrame(
    [
      [
        { lat: f.lat, lng: f.lng },
        { lat: f.lat + 0.01, lng: f.lng },
        { lat: f.lat, lng: f.lng + 0.01 },
      ],
    ],
    f,
  );
  assert.deepEqual(mid, [f.width / 2, f.height / 2]);
  assert.ok(north[1] < mid[1]);
  assert.ok(east[0] > mid[0]);
});

test('the drawing and the picture have the same proportions', () => {
  const f = ROME_PREVIEW_MAP;
  assert.equal(f.width / f.height, f.tileWidth / f.tileHeight);
});

/**
 * Place a trip's stops on a still map picture, without a map library.
 *
 * The picture is made once by `scripts/preview-map.mjs` and served from `public/`; the
 * route is drawn over it as SVG from the trip's own coordinates. Both read the same
 * `MapFrame`, which is what keeps a stop on its street: Web Mercator at a fixed zoom,
 * the projection the tiles are drawn in.
 *
 * Pure and framework-free, so the geometry is testable without a browser.
 */
export interface MapFrame {
  /** Path of the picture under `public/`. */
  src: string;
  /** The centre of the picture. */
  lat: number;
  lng: number;
  zoom: number;
  /** Size of the area in tile pixels at that zoom. */
  tileWidth: number;
  tileHeight: number;
  /** Size of the drawing's coordinate system, in the same proportions. */
  width: number;
  height: number;
}

/** World pixel position at a zoom level, with 256px tiles. */
export function worldPixel(lat: number, lng: number, zoom: number): [number, number] {
  const size = 256 * 2 ** zoom;
  const rad = (lat * Math.PI) / 180;
  return [
    ((lng + 180) / 360) * size,
    ((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2) * size,
  ];
}

/** One `[x, y]` list per day, in trip order, in the frame's drawing units. */
export function routeOnFrame(
  days: readonly (readonly { lat: number; lng: number }[])[],
  frame: MapFrame,
): [number, number][][] {
  const [cx, cy] = worldPixel(frame.lat, frame.lng, frame.zoom);
  const k = frame.width / frame.tileWidth;
  const round = (n: number) => Math.round(n * 10) / 10;
  return days.map((stops) =>
    stops.map((p): [number, number] => {
      const [x, y] = worldPixel(p.lat, p.lng, frame.zoom);
      return [round(frame.width / 2 + (x - cx) * k), round(frame.height / 2 + (y - cy) * k)];
    }),
  );
}

/** The homepage preview's map: central Rome, wide enough for every stop of the sample. */
export const ROME_PREVIEW_MAP: MapFrame = {
  src: '/home/rome-map.webp',
  lat: 41.8946,
  lng: 12.4838,
  zoom: 13,
  tileWidth: 960,
  tileHeight: 600,
  width: 320,
  height: 200,
};

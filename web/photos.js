/* Square cuttings from the yearly photos, for the cards and the poster. Plain 2D, so they also work without WebGL. */
import { merc, clamp } from './world.js';

export const SIZE = 1024, DEEPEST = 12, SHALLOWEST = 9;                       // photo tiles, as cut by engine/pictures.py
export const lines = g => g.type === 'Polygon' ? g.coordinates : g.type === 'MultiPolygon' ? g.coordinates.flat() : (g.geometries || []).flatMap(lines);

const PHOTO = [80.0199, 12.7802, 80.3407, 13.2599];                            // west, south, east, north: every photo is full in here
const pictures = new Map();
const picture = src => {
  if (!pictures.has(src)) pictures.set(src, new Promise(done => { const i = new Image(); i.onload = () => done(i); i.onerror = () => done(null); i.src = src; }));
  return pictures.get(src);
};
const pixel = (lon, lat, z) => { const [x, y] = merc(lon, lat), side = 2 ** z * SIZE; return [x * side, y * side]; };

/* Draws the box (west, south, east, north) from one day's photo, with some land around it. canvas.spot(0…1 across, 0…1 down)
   then gives the place on the ground: latitude, longitude. */
export async function cut(canvas, day, [w, s, e, n], outline, ink = '#ffd21f') {
  let z = DEEPEST, a, b, half;
  const tall = canvas.height / canvas.width;
  for (; ; z--) {
    a = pixel(w, n, z); b = pixel(e, s, z);
    half = Math.max(b[0] - a[0], (b[1] - a[1]) / tall, 60 / 2 ** (DEEPEST - z)) * .62;
    if (2 * half <= canvas.width * 1.7 || z === SHALLOWEST) break;
  }
  const [l, t] = pixel(PHOTO[0], PHOTO[3], z), [r, d] = pixel(PHOTO[2], PHOTO[1], z), keep = (v, from, to) => to < from ? v : clamp(v, from, to);     // slide the frame, so that no edge stays black
  const left = keep((a[0] + b[0]) / 2 - half, l, r - 2 * half), top = keep((a[1] + b[1]) / 2 - half * tall, t, d - 2 * half * tall), k = canvas.width / (2 * half), g = canvas.getContext('2d'), jobs = [];
  for (let x = Math.floor(left / SIZE); x <= (left + 2 * half) / SIZE; x++) for (let y = Math.floor(top / SIZE); y <= (top + 2 * half * tall) / SIZE; y++)
    jobs.push(picture(`photos/${day}/${z}/${x}/${y}.webp`).then(i => i && [i, x, y]));
  canvas.spot = (u, v) => [Math.atan(Math.sinh(Math.PI * (1 - 2 * (top + 2 * half * tall * v) / (2 ** z * SIZE)))) * 180 / Math.PI, (left + 2 * half * u) / (2 ** z * SIZE) * 360 - 180];
  const got = (await Promise.all(jobs)).filter(Boolean);
  g.fillStyle = '#101614';
  g.fillRect(0, 0, canvas.width, canvas.height);
  for (const [i, x, y] of got) g.drawImage(i, (x * SIZE - left) * k, (y * SIZE - top) * k, SIZE * k + .6, SIZE * k + .6);
  if (outline) {
    g.strokeStyle = ink; g.lineWidth = Math.max(2, canvas.width / 130); g.lineJoin = 'round';
    for (const ring of lines(outline)) {
      g.beginPath();
      for (const [lon, lat] of ring) { const p = pixel(lon, lat, z); g.lineTo((p[0] - left) * k, (p[1] - top) * k); }
      g.closePath(); g.stroke();
    }
  }
  return got.length > 0;
}

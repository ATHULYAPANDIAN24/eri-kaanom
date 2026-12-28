/* Runs beside the page, so that flying never stutters: turns one square of buildings (written by engine/city.py)
   into walls and roofs. A wall is one record of 12 bytes: both corners, then year, height, in-a-lake, a steady random number.
   A roof corner is 8 bytes: its place, then the same four. */
import earcut from './vendor/earcut.js';

export function unpack(buffer) {
  const v = new DataView(buffer), n = v.getUint32(4, true), m = v.getUint32(8, true);
  if (v.getUint32(0, false) !== 0x45524931) throw Error('not a square of buildings');
  let at = 12;
  const first = new Int16Array(buffer.slice(at, at += 4 * n)), pairs = new Uint16Array(buffer.slice(at, at += 4 * m));
  const count = new Uint8Array(buffer, at, n), year = new Uint8Array(buffer, at += n, n), height = new Uint8Array(buffer, at += n, n), steps = new Int8Array(buffer, at + n);
  const lake = new Uint16Array(n);
  for (let i = 0; i < m; i++) lake[pairs[2 * i]] = pairs[2 * i + 1];
  return { n, first, count, year, height, steps, lake };
}

export function build(buffer) {
  const { n, first, count, year, height, steps, lake } = unpack(buffer);
  let corners = 0;
  for (let i = 0; i < n; i++) corners += count[i];
  const walls = new ArrayBuffer(12 * corners), wall16 = new Int16Array(walls), wall8 = new Uint8Array(walls);
  const roofs = new ArrayBuffer(8 * corners), roof16 = new Int16Array(roofs), roof8 = new Uint8Array(roofs), order = new Uint32Array(3 * corners);
  let step = 0, at = 0, tri = 0;
  for (let i = 0; i < n; i++) {
    const c = count[i], ring = new Array(2 * c);
    let x = first[2 * i], y = first[2 * i + 1], turn = 0;
    for (let k = 0; k < c; k++) {
      ring[2 * k] = x; ring[2 * k + 1] = y;
      if (k < c - 1) { x += steps[step++]; y += steps[step++]; }
    }
    for (let k = 0, j = c - 1; k < c; j = k++) turn += ring[2 * j] * ring[2 * k + 1] - ring[2 * k] * ring[2 * j + 1];
    const seed = (Math.imul(ring[0] * 73856093 ^ ring[1] * 19349663, 2654435761) >>> 24), base = at;
    for (let k = 0; k < c; k++, at++) {
      const a = turn > 0 ? k : c - 1 - k, b = turn > 0 ? (k + 1) % c : (2 * c - 2 - k) % c;               // all rings the same way round: the outside is known
      wall16.set([ring[2 * a], ring[2 * a + 1], ring[2 * b], ring[2 * b + 1]], 6 * at);
      wall8.set([year[i], height[i], lake[i] ? 1 : 0, seed], 12 * at + 8);
      roof16.set([ring[2 * k], ring[2 * k + 1]], 4 * at);
      roof8.set([year[i], height[i], lake[i] ? 1 : 0, seed], 8 * at + 4);
    }
    for (const k of c === 4 ? [0, 1, 2, 0, 2, 3] : earcut(ring)) order[tri++] = base + k;
  }
  return { walls, roofs, order: order.slice(0, tri), corners, buildings: n };
}

if (typeof WorkerGlobalScope !== 'undefined' && self instanceof WorkerGlobalScope) self.onmessage = ({ data: { name, buffer } }) => {
  try { const b = build(buffer); self.postMessage({ name, ...b }, [b.walls, b.roofs, b.order.buffer]); } catch (e) { self.postMessage({ name, error: e.message }); }
};

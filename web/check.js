/* "Was there a lake here?" Pure sums, no network: a spot, the lake outlines, and one small picture of old water. */
const Check = (() => {
  const RAD = Math.PI / 180, M_LAT = 110574;
  const rings = g => g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : (g.geometries || []).flatMap(rings);

  function inside([x, y], polygon) {
    let odd = false;
    for (const ring of polygon) for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [a, b] = ring[i], [c, d] = ring[j];
      if ((b > y) !== (d > y) && x < (c - a) * (y - b) / (d - b) + a) odd = !odd;
    }
    return odd;
  }

  /* Metres from a spot to an outline; 0 when inside it. */
  function metres(lat, lon, geometry) {
    const kx = M_LAT * 1.0067 * Math.cos(lat * RAD), all = rings(geometry);
    if (all.some(p => inside([lon, lat], p))) return 0;
    let best = Infinity;
    for (const p of all) for (const ring of p) for (let i = 1; i < ring.length; i++) {
      const ax = (ring[i - 1][0] - lon) * kx, ay = (ring[i - 1][1] - lat) * M_LAT, bx = (ring[i][0] - lon) * kx, by = (ring[i][1] - lat) * M_LAT;
      const dx = bx - ax, dy = by - ay, t = Math.max(0, Math.min(1, -(ax * dx + ay * dy) / (dx * dx + dy * dy || 1)));
      best = Math.min(best, Math.hypot(ax + t * dx, ay + t * dy));
    }
    return best;
  }

  /* Column and row of a spot in ground.png. */
  function cell(lat, lon, frame) {
    const side = 256 * 2 ** frame.z;
    return [Math.floor((lon + 180) / 360 * side) - frame.left, Math.floor((1 - Math.asinh(Math.tan(lat * RAD)) / Math.PI) / 2 * side) - frame.top];
  }

  /* Highest share of looks with water within one cell (about 28 m) of the spot. `pixels` is RGBA. */
  function waterSeen(lat, lon, frame, pixels) {
    const [c, r] = cell(lat, lon, frame);
    let most = 0;
    for (let y = r - 1; y <= r + 1; y++) for (let x = c - 1; x <= c + 1; x++)
      if (x >= 0 && y >= 0 && x < frame.cols && y < frame.rows) most = Math.max(most, pixels[4 * (y * frame.cols + x)]);
    return most;
  }

  /* inside > water > close > none. Sewage-thin signals (under 5 looks in 100) are not called a lake. */
  function verdict(seen, nearest) {
    if (nearest && nearest.metres === 0) return 'inside';
    if (seen >= 5) return 'water';
    if (nearest && nearest.metres <= 150) return 'close';
    return 'none';
  }

  function nearestLake(lat, lon, lakes, outlineOf, reach = 1500) {
    const dLat = reach / M_LAT, dLon = dLat / Math.cos(lat * RAD);
    let best = null;
    for (const l of lakes) {
      const [w, s, e, n] = l.box;
      if (lon < w - dLon || lon > e + dLon || lat < s - dLat || lat > n + dLat) continue;
      const m = metres(lat, lon, outlineOf(l.id));
      if (m <= reach && (!best || m < best.metres || (m === 0 && l.ha < best.lake.ha))) best = { lake: l, metres: m };
    }
    return best;
  }

  /* Every lake within `reach` metres, nearest first, as [metres, lake]. */
  function lakesWithin(lat, lon, lakes, outlineOf, reach = 1000) {
    const dLat = reach / M_LAT, dLon = dLat / Math.cos(lat * RAD);
    return lakes.filter(({ box: [w, s, e, n] }) => lon >= w - dLon && lon <= e + dLon && lat >= s - dLat && lat <= n + dLat)
      .map(l => [metres(lat, lon, outlineOf(l.id)), l]).filter(([m]) => m <= reach).sort((a, b) => a[0] - b[0]);
  }
  return { metres, cell, waterSeen, verdict, nearestLake, lakesWithin, inside, rings };
})();
if (typeof module !== 'undefined') module.exports = Check;

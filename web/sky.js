/* The view from space: one photo a year, streets, names, living water and the 3D city, and the camera that flies
   between them. Everything on the map follows one number, world.year. */
import * as maps from './vendor/maplibre-gl.js';
import { world, local, merc, METRES, EDGE, clamp, mix, ease, run, yearOf } from './world.js';
import { SIZE, DEEPEST, SHALLOWEST, lines as rings } from './photos.js';
import { Water } from './water.js';
import { City } from './city.js';
import { Lights } from './lights.js';

const [S, W, N, E] = [12.7802, 80.0199, 13.2599, 80.3407];                    // the largest box that every photo fills
const root = new URL('.', document.baseURI).href;

let map, water, city, data, days = [], times = [], months, series, pin, stop = () => {}, moving = 0, ready = false, chosen = null;
let said = { onDay() {}, onTap() {}, onMove() {}, onCrawl() {} }, costs = [], spent = 0, crawls = 0;
const wants = new Map();                                                      // photo number -> how visible

/* ---- the camera ---- */

/* The smoothest way from one view to another: zoom out, travel, zoom in (van Wijk and Nuij, 2003). */
export function path(a, b, wide = 800) {
  const [x0, y0] = merc(a.lon, a.lat), [x1, y1] = merc(b.lon, b.lat), rho = 1.3, r2 = rho * rho, r4 = r2 * r2;
  const w0 = wide / 512 * 2 ** -a.zoom, w1 = wide / 512 * 2 ** -b.zoom, dx = x1 - x0, dy = y1 - y0, d2 = dx * dx + dy * dy, d1 = Math.sqrt(d2);
  let long, at;
  if (d1 < 1e-8) { const k = w1 < w0 ? -1 : 1; long = Math.abs(Math.log(w1 / w0)) / rho; at = s => [x0 + dx * s, y0 + dy * s, w0 * Math.exp(k * rho * s * long)]; } else {
    const b0 = (w1 * w1 - w0 * w0 + r4 * d2) / (2 * w0 * r2 * d1), b1 = (w1 * w1 - w0 * w0 - r4 * d2) / (2 * w1 * r2 * d1);
    const q0 = Math.log(Math.sqrt(b0 * b0 + 1) - b0), q1 = Math.log(Math.sqrt(b1 * b1 + 1) - b1), c = Math.cosh(q0);
    long = (q1 - q0) / rho;
    at = s => { const v = rho * s * long + q0, u = w0 / (r2 * d1) * (c * Math.tanh(v) - Math.sinh(q0)); return [x0 + u * dx, y0 + u * dy, w0 * c / Math.cosh(v)]; };
  }
  const turn = ((b.bearing || 0) - (a.bearing || 0) + 540) % 360 - 180, pa = a.pad || {}, pb = b.pad || {};
  return { long, at(s) {
    const [x, y, w] = at(s), pad = {};
    for (const k of ['top', 'bottom', 'left', 'right']) pad[k] = mix(pa[k] || 0, pb[k] || 0, s);
    return { lon: x * 360 - 180, lat: Math.atan(Math.sinh(Math.PI * (1 - 2 * y))) * 180 / Math.PI, zoom: -Math.log2(w * 512 / wide), pitch: mix(a.pitch || 0, b.pitch || 0, s), bearing: (a.bearing || 0) + turn * s, pad };
  } };
}

const here = () => { const c = map.getCenter(), p = map.getPadding(); return { lon: c.lng, lat: c.lat, zoom: map.getZoom(), pitch: map.getPitch(), bearing: map.getBearing(), pad: { top: p.top, bottom: p.bottom, left: p.left, right: p.right } }; };
const put = v => map.jumpTo({ center: [v.lon, v.lat], zoom: v.zoom, pitch: v.pitch || 0, bearing: v.bearing || 0, padding: { top: 0, bottom: 0, left: 0, right: 0, ...v.pad } });

/* ---- the moment that is shown ---- */

/* Share of every lake under water at `year`, between the monthly averages; months without a clear photo are bridged. */
function fillStates() {
  const s = world.states, at = clamp((world.year - 2017) * 12 - .5, 0, months - 1.001), i = Math.floor(at), k = at - i;
  for (const [id, v] of series) s[4 * id] = 255 * mix(v[i], v[i + 1], k);
}

/* The photo for this moment, melting into the next one half way between their dates. */
function photosFor(film) {
  if (typeof film === 'object') {
    const i = days.indexOf(photosFor(film.a).day), j = days.indexOf(photosFor(film.b).day), k = ease.soft(clamp(film.k));
    const want = new Map(i === j || k === 0 ? [[i, 1]] : k === 1 ? [[j, 1]] : [[Math.min(i, j), 1], [Math.max(i, j), i < j ? k : 1 - k]]);
    return { want, day: days[k > .5 ? j : i] };
  }
  let i = times.length - 1;
  while (i > 0 && times[i] > film) i--;
  const next = i < times.length - 1 ? ease.soft(clamp(((film - times[i]) / (times[i + 1] - times[i]) - .42) / .3)) : 0;
  const want = new Map([[i, 1]]);
  if (i < times.length - 1) want.set(i + 1, next);
  return { want, day: days[next > .5 ? i + 1 : i] };
}

function showPhotos() {
  const { want, day } = photosFor(world.film ?? world.year);
  for (const [i, on] of want) {
    if (wants.get(i) === on) continue;
    if (!wants.has(i)) map.setLayoutProperty(`photo-${i}`, 'visibility', 'visible');
    map.setPaintProperty(`photo-${i}`, 'raster-opacity', on);
    wants.set(i, on);
  }
  const base = Math.max(...want.keys()), full = [...want].filter(e => e[1] === 1).map(e => e[0]), top = Math.max(...full);
  for (const i of [...wants.keys()]) if (!want.has(i)) {
    if (i < top && !map.isSourceLoaded(`photo-${top}`)) continue;             // keep the old photo until the new one has arrived
    if (i > base) map.setPaintProperty(`photo-${i}`, 'raster-opacity', 0);
    map.setLayoutProperty(`photo-${i}`, 'visibility', 'none');
    wants.delete(i);
  }
  if (day !== Sky.day) { Sky.day = day; said.onDay(day); }
}

/* ---- start ---- */
const byZoom = (high, low) => ['interpolate', ['linear'], ['zoom'], 11.6, high, 14, low];                // calmer from high up, clearer near the ground
const GRADE = { story: { 'raster-brightness-max': byZoom(.60, .84), 'raster-saturation': byZoom(-.42, -.02), 'raster-contrast': byZoom(-.06, .16) }, explore: { 'raster-brightness-max': byZoom(.76, .96), 'raster-saturation': byZoom(-.26, .06), 'raster-contrast': byZoom(.02, .14) } };
const lineWide = (...stops) => ['interpolate', ['exponential', 1.6], ['zoom'], ...stops];

function look(lang) {
  const name = lang === 'ta' ? ['coalesce', ['get', 'ta'], ['get', 'en']] : ['get', 'en'];
  const box = { minzoom: SHALLOWEST, maxzoom: DEEPEST, bounds: [W, S, E, N], tileSize: 512 };
  const points = (rows, f) => ({ type: 'geojson', data: { type: 'FeatureCollection', features: rows.map(r => ({ type: 'Feature', ...f(r) })) } });
  const text = (color, halo = 'rgba(3,12,15,.85)') => ({ 'text-color': color, 'text-halo-color': halo, 'text-halo-width': 1.4, 'text-halo-blur': .6 });
  const byId = new Map(data.lakes.map(l => [l.id, l]));
  return {
    version: 8,
    sources: {
      ...Object.fromEntries(days.map((d, i) => [`photo-${i}`, { type: 'raster', tiles: [`${root}photos/${d}/{z}/{x}/{y}.webp`], ...box }])),
      roads: { type: 'geojson', data: data.roads }, streets: { type: 'vector', tiles: [`${root}data/streets/{x}-{y}.pbf`], minzoom: 14, maxzoom: 14, bounds: EDGE },
      outlines: { type: 'geojson', data: { ...data.outlines, features: data.outlines.features.map(f => ({ ...f, properties: { status: byId.get(f.id).status } })) } },
      chosen: { type: 'geojson', lineMetrics: true, data: { type: 'FeatureCollection', features: [] } },
      areas: points(data.areas.filter(a => !/Metropolitan/.test(a[0])), a => ({ geometry: { type: 'Point', coordinates: [a[3], a[2]] }, properties: { en: a[0], ta: a[1] || a[0], big: a[4] === 1 } })),
      names: points(data.lakes.filter(l => l.en), l => ({ geometry: { type: 'Point', coordinates: [l.lon, l.lat] }, properties: { en: l.en, ta: l.ta || l.en, ha: l.ha } })),
    },
    layers: [
      { id: 'night', type: 'background', paint: { 'background-color': '#040a0d' } },
      ...days.map((d, i) => ({ id: `photo-${i}`, type: 'raster', source: `photo-${i}`, layout: { visibility: 'none' }, paint: { 'raster-fade-duration': 0, 'raster-opacity': 0, 'raster-opacity-transition': { duration: 0 }, 'raster-resampling': 'linear', ...GRADE.story } })),
      { id: 'streets', type: 'line', source: 'streets', 'source-layer': 'streets', minzoom: 14, layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': '#f3ead9', 'line-opacity': ['interpolate', ['linear'], ['zoom'], 14, 0, 14.6, ['match', ['get', 'rank'], [1, 2, 3, 4], .5, 5, .34, .2], 17, ['match', ['get', 'rank'], [1, 2, 3, 4], .62, .5]],
          'line-width': lineWide(14, ['match', ['get', 'rank'], 1, 2.6, 2, 2.2, 3, 1.8, 4, 1.3, .7], 18, ['match', ['get', 'rank'], 1, 30, 2, 26, 3, 22, 4, 16, 5, 11, 6]) } },
      { id: 'roads', type: 'line', source: 'roads', maxzoom: 14.6, layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': '#ffe2b0', 'line-opacity': ['interpolate', ['linear'], ['zoom'], 9, ['match', ['get', 'rank'], 1, .34, 2, .24, .12], 13.8, ['match', ['get', 'rank'], 1, .55, 2, .48, .4], 14.6, 0],
          'line-width': lineWide(9, ['match', ['get', 'rank'], 1, .9, 2, .7, .5], 14, ['match', ['get', 'rank'], 1, 2.6, 2, 2.2, 1.8]) } },
      { id: 'edges', type: 'line', source: 'outlines', minzoom: 11, layout: { 'line-join': 'round' },
        paint: { 'line-color': ['match', ['get', 'status'], 'missing', '#ff5a36', ['partly', 'shrinking'], '#ffc24d', '#9fe4ee'], 'line-width': lineWide(11, .8, 16, 2.4), 'line-opacity': 0, 'line-opacity-transition': { duration: 700 } } },
      { id: 'chosen-glow', type: 'line', source: 'chosen', layout: { 'line-join': 'round' }, paint: { 'line-color': '#ffd21f', 'line-width': lineWide(10, 8, 16, 22), 'line-blur': lineWide(10, 8, 16, 20), 'line-opacity': 0, 'line-opacity-transition': { duration: 900 } } },
      { id: 'chosen-line', type: 'line', source: 'chosen', layout: { 'line-join': 'round', 'line-cap': 'round' }, paint: { 'line-width': lineWide(10, 2, 16, 4), 'line-gradient': ['step', ['line-progress'], '#ffd21f', 1, '#ffd21f'] } },
      { id: 'street-names', type: 'symbol', source: 'streets', 'source-layer': 'streets', minzoom: 15, filter: ['has', 'name'],
        layout: { 'symbol-placement': 'line', 'text-field': ['get', 'name'], 'text-font': ['Anek SemiBold'], 'text-size': ['interpolate', ['linear'], ['zoom'], 15, 12.5, 18, 17], 'text-max-angle': 30, 'symbol-spacing': 340, 'symbol-sort-key': ['get', 'rank'] }, paint: text('#fff4de') },
      { id: 'areas', type: 'symbol', source: 'areas', minzoom: 10, layout: { 'text-field': name, 'text-font': ['Anek SemiBold'], 'text-size': ['interpolate', ['linear'], ['zoom'], 10, 13, 15, 19], 'text-letter-spacing': .02, 'text-padding': 8, 'symbol-sort-key': ['case', ['get', 'big'], 0, 1] },
        filter: ['any', ['get', 'big'], ['>=', ['zoom'], 12.6]], paint: { ...text('#ffffff'), 'text-opacity': 0, 'text-opacity-transition': { duration: 700 } } },
      { id: 'names', type: 'symbol', source: 'names', minzoom: 11, filter: ['step', ['zoom'], ['>', ['get', 'ha'], 60], 12.6, ['>', ['get', 'ha'], 12], 13.6, ['>', ['get', 'ha'], 2], 14.6, true],
        layout: { 'text-field': name, 'text-font': ['Anek SemiBold'], 'text-size': ['interpolate', ['linear'], ['zoom'], 11, 13, 16, 18], 'text-max-width': 7, 'text-padding': 6, 'symbol-sort-key': ['-', 0, ['get', 'ha']] },
        paint: { ...text('#aef2ff'), 'text-opacity': 0, 'text-opacity-transition': { duration: 700 } } },
    ],
  };
}

function frame(now) {
  if (Sky.flat) return;
  requestAnimationFrame(frame);
  const gap = now - frame.last, idle = !moving && !world.busy;
  if (document.hidden || world.rest || !ready || (idle && gap < world.gap)) return;
  frame.last = now;
  const dt = Math.min(gap, 100) / 1000;
  if (!world.calm) world.clock += dt;
  for (const job of Sky.jobs) job(dt, now);
  fillStates(); showPhotos();
  map.triggerRepaint();
  Sky.pace(idle ? gap - world.gap : gap);
}
frame.last = 0;

export const Sky = {
  day: null, jobs: [], flat: false,

  /* `d`: lakes, outlines, areas, roads, sea, basins, sheet, turned, city, water, days. False means: no WebGL here. */
  async start(box, d, callbacks) {
    Object.assign(said, callbacks);
    data = d; days = d.days; times = days.map(yearOf);
    months = d.water.months.length;
    series = Object.entries(d.water.lakes).map(([id, v]) => [+id, bridge(v)]);
    world.states = new Uint8Array(4 * (d.lakes.length + 1));
    for (const l of d.lakes) world.states.set([l.water ? 2.55 * l.water.share : l.status === 'missing' ? 0 : 60, 255, { missing: 255, shrinking: 92, partly: 92 }[l.status] || 0, 0], 4 * l.id);
    maps.setWorkerUrl(new URL('./vendor/maplibre-gl-worker.js', import.meta.url).href);
    const slow = software(), asked = /[?&]quality=(high|low)\b/.exec(location.search)?.[1], soft = asked ? asked === 'low' : slow, ratio = Math.min(devicePixelRatio || 1, innerWidth < 700 ? 2 : 1.75);
    if (slow === null) return !(this.flat = true);
    world.quality = soft ? .5 : 1; world.gap = soft ? 160 : 30; this.fixed = !!asked; this.ratio = soft ? 1 : ratio;
    try {
      map = new maps.Map({ container: box, style: look('en'), attributionControl: false, center: [80.17, 12.99], zoom: 9.6, minZoom: 8.6, maxZoom: 17.6, maxPitch: 72, renderWorldCopies: false, pixelRatio: this.ratio,
        fadeDuration: 250, dragRotate: true, pitchWithRotate: true, clickTolerance: 6, validateStyle: false, canvasContextAttributes: { antialias: !soft && ratio < 1.6, powerPreference: 'high-performance' }, maxTileCacheSize: 40 });
    } catch (e) { console.warn(e); return !(this.flat = true); }
    this.map = map; this.water = water = new Water({ ...d, box: [W, S, E, N] }); this.city = city = new City({ names: d.city.squares, read: d.square });
    map.on('click', e => said.onTap(e.lngLat.lat, e.lngLat.lng, e.point));
    map.on('error', e => console.warn(e.error?.message || e));
    for (const name of ['mousedown', 'touchstart', 'wheel']) map.on(name, () => stop());
    map.on('movestart', () => { moving++; }); map.on('moveend', () => { moving = 0; said.onMove(); });
    await new Promise(done => map.once('style.load', done));
    map.addLayer(water, 'edges'); map.addLayer(new Lights(d.roads), 'edges'); map.addLayer(city, 'chosen-glow');
    water.shade = (gl, m) => city.shade(gl, m);
    ready = true;
    requestAnimationFrame(frame);
    return true;
  },

  /* Too slow for this phone? Draw fewer points, then calm the water. If even the lightest drawing crawls, say so, and
     the page shows photos instead. `took`: milliseconds for one picture. The middle one of many counts, so a single
     hiccup changes nothing. ?quality=high or ?quality=low in the address keeps one quality and never gives up. */
  pace(took) {
    if (this.fixed) return;
    const again = () => { costs = []; spent = 0; };
    if (took > 3000) return again();                                            // the phone slept, or the page was behind another one
    costs.push(took); spent += took;
    if (costs.length > 400) return again();                                     // four hundred quick ones: all is well
    if (spent < 1500 || (costs.length < 8 && spent < 4000)) return;
    const usual = costs.sort((a, b) => a - b)[costs.length >> 1], light = this.ratio <= 1.1 && world.quality <= .61;
    again();
    crawls = usual > 125 && light ? crawls + 1 : 0;
    if (crawls > 2) return said.onCrawl();
    if (usual <= 40 || light) return;
    if (usual > 125) { this.ratio = 1; world.quality = .5; map.setPixelRatio(1); }
    else if (this.ratio > 1.1) map.setPixelRatio(this.ratio = Math.max(1, this.ratio * .75));
    else world.quality = Math.max(.5, world.quality - .2);
  },

  /* Take the map down for good: photos take its place. */
  quit() {
    stop(); pin?.remove(); pin = null;
    ready = false; this.flat = true; this.jobs.length = 0;
    try { map.remove(); } catch (e) { console.warn(e); }
    map.getContainer?.()?.replaceChildren();
  },

  ready: () => ready,
  here: () => ready ? here() : {}, put, path,
  size: () => ({ w: map.getContainer().clientWidth, h: map.getContainer().clientHeight }),

  /* The view that shows a box (west, south, east, north), leaving room for the text. */
  fit([w, s, e, n], { pitch = 0, bearing = 0, pad = {}, most = 16.4, least = 0, room = 1.25 } = {}) {
    const { w: wide, h: high } = this.flat ? { w: innerWidth, h: innerHeight } : this.size(), x = Math.max(120, wide - (pad.left || 0) - (pad.right || 0)), y = Math.max(120, high - (pad.top || 0) - (pad.bottom || 0));
    const [x0, y0] = merc(w, n), [x1, y1] = merc(e, s), a = bearing * Math.PI / 180, dx = x1 - x0, dy = y1 - y0;
    const across = Math.abs(dx * Math.cos(a)) + Math.abs(dy * Math.sin(a)), along = (Math.abs(dx * Math.sin(a)) + Math.abs(dy * Math.cos(a))) * Math.cos(pitch * Math.PI / 180) * 1.1;
    const zoom = Math.log2(Math.min(x / Math.max(across, 1e-7), y / Math.max(along, 1e-7)) / 512 / room);
    return { lon: (w + e) / 2, lat: Math.atan(Math.sinh(Math.PI * (1 - (y0 + y1)))) * 180 / Math.PI, zoom: clamp(zoom, least, most), pitch, bearing, pad };
  },

  fly(view, { ms, curve = ease.inOut } = {}) {
    stop();
    if (this.flat) return Promise.resolve();
    const way = path(here(), view, Math.min(this.size().w, 1100));
    return new Promise(done => {
      let over = false, end = () => {};
      moving++;
      end = run(ms ?? clamp(700 + way.long * 850, 900, 4600), k => put(way.at(k)), finish, curve);
      function finish() { if (over) return; over = true; moving = 0; stop = () => {}; done(); }
      if (!over) stop = () => { end(); finish(); };
    });
  },
  halt: () => stop(),

  /* Story: the page scrolls and the map only follows. Explore: the map is yours. */
  mode(name) {
    if (this.flat) return;
    for (const h of ['scrollZoom', 'dragPan', 'dragRotate', 'touchZoomRotate', 'touchPitch', 'doubleClickZoom', 'keyboard', 'boxZoom']) map[h][name === 'explore' ? 'enable' : 'disable']();
    map.setMaxBounds(name === 'explore' ? [[79.86, 12.64], [80.52, 13.4]] : null);
    for (let i = 0; i < days.length; i++) for (const [k, v] of Object.entries(GRADE[name])) map.setPaintProperty(`photo-${i}`, k, v);
    map.setPaintProperty('edges', 'line-opacity', name === 'explore' ? .75 : 0);
    this.names(name === 'explore' ? 1 : 0);
  },
  names(on) { if (this.flat) return; map.setPaintProperty('areas', 'text-opacity', on); map.setPaintProperty('names', 'text-opacity', on); map.setPaintProperty('street-names', 'text-opacity', on === 1 ? 1 : 0); },

  /* A yellow line runs around the lake you chose, and the light falls on it. */
  choose(id, light = true) {                                                  // light null: leave the light alone
    chosen = id;
    if (this.flat) return;
    const l = id && data.lakes[data.at.get(id)], shape = id && data.shape.get(id);
    map.getSource('chosen').setData({ type: 'FeatureCollection', features: shape ? rings(shape).map(r => ({ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: r } })) : [] });
    map.setPaintProperty('chosen-glow', 'line-opacity', id ? .55 : 0);
    if (l && light !== null) {
      const [x0, y0] = local(l.box[0], l.box[3]), [x1, y1] = local(l.box[2], l.box[1]);
      this.light((x0 + x1) / 2, (y0 + y1) / 2, Math.max(260, Math.hypot(x1 - x0, y1 - y0) * .56), light ? 1 : 0);
    } else if (light !== null) this.light(world.focus.x, world.focus.y, world.focus.r, 0);
    if (l) run(1700, k => ready && map.setPaintProperty('chosen-line', 'line-gradient', k >= 1 ? ['step', ['line-progress'], '#ffd21f', 1, '#ffd21f'] : ['step', ['line-progress'], '#ffd21f', Math.max(k, .001), 'rgba(255,210,31,0)']));
  },
  light(x, y, r, on) {
    const f = world.focus, from = { ...f };
    if (from.on < .02) Object.assign(from, { x, y, r: r * 2.4 });
    Sky.dim?.();
    Sky.dim = run(1300, k => Object.assign(f, { x: mix(from.x, x, k), y: mix(from.y, y, k), r: mix(from.r, r, k), on: mix(from.on, on, k) }));
  },

  pin(lat, lon) {
    pin?.remove(); pin = null;
    if (lat == null || this.flat) return;
    const e = document.createElement('div');
    e.className = 'pin';
    e.innerHTML = '<i></i><b></b>';
    pin = new maps.Marker({ element: e, anchor: 'bottom' }).setLngLat([lon, lat]).addTo(map);
  },

  splash(lat, lon, { reach = 90, power = 1, life = 2.6 } = {}) {
    if (this.flat || world.calm) return;
    const [x, y] = local(lon, lat), mpp = METRES / (512 * 2 ** map.getZoom());
    world.ripples.push({ x, y, born: world.clock, reach: reach * mpp, power, life });
  },
  under(x, y) { const p = map.unproject([x, y]); return { lat: p.lat, lon: p.lng }; },
  near: () => !!map && map.getZoom() >= 15,
  zoom(by) { if (!this.flat) { stop(); map.easeTo({ zoom: map.getZoom() + by, duration: world.calm ? 0 : 350 }); } },

  /* Fetch what a coming scene will need, so that nothing pops in: every year's photo of one box, and its buildings. */
  warm([w, s, e, n]) {
    if (this.flat) return;
    const [x0, y0] = merc(w, n), [x1, y1] = merc(e, s), each = (z, f) => { for (let x = Math.floor(x0 * 2 ** z); x <= x1 * 2 ** z; x++) for (let y = Math.floor(y0 * 2 ** z); y <= y1 * 2 ** z; y++) f(x, y); };
    each(DEEPEST, (x, y) => days.forEach(d => fetch(`${root}photos/${d}/${DEEPEST}/${x}/${y}.webp`, { priority: 'low' }).catch(() => {})));
    each(14, (x, y) => city.want(`${x}-${y}`));
  },

  speak(lang) {
    if (this.flat || !map) return;
    const go = () => { if (ready) for (const id of ['areas', 'names']) map.setLayoutProperty(id, 'text-field', lang === 'ta' ? ['coalesce', ['get', 'ta'], ['get', 'en']] : ['get', 'en']); };
    lang === 'ta' && document.fonts ? document.fonts.load('600 48px "Anek SemiBold"', 'ஏரி').then(go, go) : go();
  },

  /* Red where satellites saw water once and the ground is hard today. */
  past(on, f) {
    if (this.flat) return;
    if (!map.getSource('past')) {
      const side = 256 * 2 ** f.z, lon = c => (f.left + c) / side * 360 - 180, lat = r => Math.atan(Math.sinh(Math.PI * (1 - 2 * (f.top + r) / side))) * 180 / Math.PI;
      map.addSource('past', { type: 'image', url: `${root}data/old-water.png`, coordinates: [[lon(0), lat(0)], [lon(f.cols), lat(0)], [lon(f.cols), lat(f.rows)], [lon(0), lat(f.rows)]] });
      map.addLayer({ id: 'old-water', type: 'raster', source: 'past', paint: { 'raster-resampling': 'nearest', 'raster-fade-duration': 0, 'raster-opacity': 0, 'raster-opacity-transition': { duration: 500 } } }, 'edges');
    }
    map.setPaintProperty('old-water', 'raster-opacity', on ? .85 : 0);
  },

  seen: () => ready && map.areTilesLoaded(),                                   // are the photos of this view here?
  /* Has everything in view arrived? For the camera of the tests and the film. */
  still: () => ready && map.areTilesLoaded() && !city.busy && !moving,
};

function bridge(v) {
  const have = v.map((x, i) => [i, x]).filter(p => p[1] != null), out = new Float32Array(v.length);
  for (let i = 0, k = 0; i < v.length; i++) {
    while (k < have.length - 1 && have[k + 1][0] <= i) k++;
    const [a, x] = have[k], [b, y] = have[Math.min(k + 1, have.length - 1)];
    out[i] = (i <= a || a === b ? x : mix(x, y, clamp((i - a) / (b - a)))) / 100;
  }
  return out;
}

/* null: no WebGL 2 at all. true: drawn by the processor, so everything has to be light. */
function software() {
  const g = document.createElement('canvas').getContext('webgl2');
  if (!g) return null;
  const e = g.getExtension('WEBGL_debug_renderer_info'), who = e ? g.getParameter(e.UNMASKED_RENDERER_WEBGL) : '';
  g.getExtension('WEBGL_lose_context')?.loseContext();
  return /swiftshader|llvmpipe|software|basic render/i.test(who);
}


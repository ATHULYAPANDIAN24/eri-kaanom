/* The story: one flight over Chennai that follows your thumb. Every chapter says where the camera stands, which year it
   is and how strong each light burns; between two chapters everything glides from one to the next. */
import { $, h, svg, icon, tongue, fill, ha, date, month, upper, wide } from './ui.js';
import { world, local, clamp, mix, ease, run, FIRST, NOW } from './world.js';
import { Sky, aim, glide } from './stage.js';

const MARSH = 20;                                                             // the marsh near Karanai
const GROUND = .714;                                                          // hectares in one football ground, 105 x 68 m
const LOOP = 40;                                                              // seconds for all the years in the opening
let D, scenes = [], soft = null, now = -1, begun = null, from = null, city = null, inside = null, sweep = 0;

/* Views were chosen on a 390 x 844 phone and a 1366 x 768 laptop; other screens come closer or step back. */
function framed(phone, laptop) {
  const w = innerWidth, high = innerHeight, small = !wide(), [lon, lat, zoom, pitch, bearing, pad] = small ? phone : laptop;
  const fit = clamp(Math.log2(small ? Math.min(w / 390, high / 780) : Math.min(w / 1366, high / 768)), -.5, .9);
  return { lon, lat, zoom: zoom + fit, pitch, bearing, pad: pad ? small ? { top: 60, bottom: high * pad } : { left: w * pad } : {} };
}

/* year: what the ground shows. film: the photo. stars, red, heat, beams, lights: see stage.js. */
const SCENES = {
  hero: { view: () => framed([80.205, 12.925, 11.35, 62, -12], [80.2, 12.945, 11.75, 64, -14]), year: () => looped(), stars: .9, lights: 1 },
  all: { view: p => framed([80.165, 13.0, 9.95 + .15 * p, 46, -6 + 4 * p, .36], [80.17, 13.02, 10.5 + .15 * p, 48, -8 + 5 * p, .36]), stars: 1.25, lights: .7 },
  breathe: { view: p => framed([80.075, 13.03, 11.0 + .2 * p, 58, 14 - 8 * p, .4], [80.085, 13.045, 11.35 + .2 * p, 60, 16 - 8 * p, .34]), year: p => clamp((p - .16) / .62) * (city.high - city.low) + city.low, stars: .5, lights: .6 },
  gone: { view: p => framed([80.18, 13.0, 10.35 + .15 * p, 58, -10 + 6 * p, .34], [80.17, 13.0, 10.85 + .15 * p, 58, -12 + 6 * p, .34]), stars: .9, red: 1, beams: p => ease.inOut(clamp(p / .55)), lights: .25 },
  marsh: { view: p => framed([80.2172, 12.8628, 14.15 + .4 * p, 58, -30 + 26 * p, .42], [80.2166, 12.8632, 14.55 + .4 * p, 60, -30 + 28 * p, .34]), year: p => mix(FIRST, 2026.2, clamp((p - .06) / .8)), film: 'year', heat: 1, spot: 1, stars: 0 },
  grounds: { view: p => framed([80.215, 12.925, 11.5 - .5 * p, 50, 8 - 10 * p, .4], [80.205, 12.935, 12.0 - .5 * p, 52, 10 - 12 * p, .34]), year: p => mix(2018.2, NOW, clamp(p / .8)), heat: 1.35, stars: .35, red: .6, lights: .25 },
  robot: { view: p => framed([80.17, 12.985, 10.2, 40, -4 + 4 * p, .4], [80.17, 13.0, 10.6, 44, -6 + 5 * p, .36]), stars: 1, red: .5, heat: .5, sweep: 1, lights: .4 },
  proof: { view: p => framed([80.2863, 13.2385, 14.2 + .2 * p, 58, 24 - 22 * p, .5], [80.2863, 13.2385, 14.45 + .2 * p, 60, 26 - 24 * p, .38]), heat: 1, stars: 0 },
  end: { view: () => framed([80.222, 12.953, 12.9, 62, -20], [80.222, 12.95, 13.1, 62, -20, .3]), heat: .8, red: .7, stars: .8, lights: 1 },
};
const DIALS = ['stars', 'red', 'heat', 'beams', 'sweep', 'spot', 'lights'];
const at = (value, p, other = 0) => typeof value === 'function' ? value(p) : value ?? other;

/* The opening shows today, winds back to 2017, and then runs forward through every measured month. */
function looped() {
  if (world.calm || begun == null) return NOW;
  const t = (world.clock - begun) % LOOP;
  return t < 5.5 ? mix(NOW, FIRST, ease.inOut(clamp((t - 3.4) / 2.1))) : mix(FIRST, NOW, clamp((t - 5.5) / (LOOP - 8.5)));
}

/* ---- where the scroll stands ---- */
function layout() {
  scenes = [...document.querySelectorAll('.scene')].map(box => ({ id: box.id, box, pane: box.firstElementChild, ...SCENES[box.id] }));
  for (const s of scenes) { s.top = s.box.offsetTop; s.long = s.box.offsetHeight - s.pane.offsetHeight; }
}
function where(y) {
  let i = 0;
  while (i < scenes.length - 1 && y >= scenes[i + 1].top) i++;
  const s = scenes[i], next = scenes[i + 1], done = y - s.top;
  if (done <= s.long || !next) return { i, p: clamp(done / Math.max(1, s.long)), k: 0 };
  return { i, p: 1, k: clamp((done - s.long) / (next.top - s.top - s.long)) };
}

/* ---- numbers for the chapters ---- */

/* Share of all measured lake area under water, month by month, and its driest and fullest months. */
function breathing({ months, lakes }, places) {
  const size = new Map(places.map(l => [l.id, l.ha])), rows = Object.entries(lakes).map(([id, v]) => [size.get(+id), v]), all = rows.reduce((a, r) => a + r[0], 0);
  const share = months.map((_, i) => {
    let wet = 0, seen = 0;
    for (const [area, v] of rows) if (v[i] != null) { wet += area * v[i]; seen += area; }
    return seen > .75 * all ? wet / seen : null;
  });
  const known = share.map((v, i) => [v, i]).filter(e => e[0] != null), least = known.reduce((a, b) => b[0] < a[0] ? b : a), most = known.filter(e => e[1] > least[1]).reduce((a, b) => b[0] > a[0] ? b : a);
  const when = i => 2017 + (i + .5) / 12;
  return { months, share, least, most, low: when(least[1]), high: when(most[1]) };
}
export function shareAt(year) {
  const i = clamp((year - 2017) * 12 - .5, 0, city.months.length - 1), a = Math.floor(i), before = [...city.share.slice(0, a + 1)].reverse().find(v => v != null), after = city.share.slice(a + 1).find(v => v != null);
  const near = city.share[a] ?? before ?? after, next = city.share[Math.min(a + 1, city.share.length - 1)] ?? after ?? near;
  return { month: city.months[Math.round(i)], n: Math.round(mix(near, next, i - a)) };
}

/* Hectares of today's hard ground inside one lake, by the year each piece turned (turned.bin, written by engine/publish.py). */
function grown(buffer, lake, outline) {
  const view = new DataView(buffer), n = view.getUint32(4, true), [w, north, e, s] = [0, 1, 2, 3].map(i => view.getFloat64(8 + 8 * i, true));
  const ends = new Uint16Array(buffer.slice(40, 40 + 8 * n)), year = new Uint8Array(buffer, 40 + 8 * n, n), sum = new Float64Array(12), polygons = Check.rings(outline);
  const lon = v => (w + v / 65535 * (e - w)) * 360 - 180, lat = v => Math.atan(Math.sinh(Math.PI * (1 - 2 * (north + v / 65535 * (s - north))))) * 180 / Math.PI;
  for (let i = 0; i < n; i++) {
    const a = [lon(ends[4 * i]), lat(ends[4 * i + 1])], b = [lon(ends[4 * i + 2]), lat(ends[4 * i + 3])];
    if (b[0] < lake.box[0] || a[0] > lake.box[2] || a[1] < lake.box[1] || a[1] > lake.box[3]) continue;
    if (!polygons.some(p => Check.inside([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], p))) continue;
    const [x0] = local(...a), [x1] = local(...b);
    sum[year[i] - 16] += (x1 - x0) * 10 / 1e4;
  }
  for (let i = 1; i < sum.length; i++) sum[i] += sum[i - 1];
  return year_ => { const k = clamp(year_ - 2016.6, 0, 10.99), i = Math.floor(k); return mix(sum[i], sum[Math.min(11, i + 1)], k - i); };
}

/* ---- the words and drawings of each chapter ---- */
const text = (words, cls) => h('p', { className: cls }, words);
/* A heading whose number counts up when its chapter arrives. */
function counting(words, n, show = v => Math.round(v).toLocaleString('en-IN')) {
  const [before, after] = words.split('{n}'), b = h('span', null, show(n));
  const title = h('h2', null, before, b, after);
  title.count = () => run(1500, k => { b.textContent = show(n * k); }, null, ease.out);
  return title;
}

function curve() {
  const w = clamp(innerWidth - 40, 300, 560), high = 128, low = high - 26, x = year => clamp((year - 2017) / (NOW - 2017)) * w, y = v => low - v / 100 * (low - 14);
  const spots = city.share.map((v, i) => v == null ? null : [x(2017 + (i + .5) / 12), y(v)]).filter(Boolean), path = spots.map(p => p.map(v => v.toFixed(1)).join(' ')).join('L');
  const dot = svg('circle', { class: 'now', r: 6 }), stem = svg('line', { y1: 8, y2: low }), label = svg('text', { class: 'big', y: 6 });
  const box = svg('svg', { viewBox: `0 -8 ${w} ${high + 8}`, class: 'curve', 'aria-hidden': 'true' },
    svg('path', { class: 'area', d: `M${spots[0][0]} ${low}L${path}L${spots.at(-1)[0]} ${low}Z` }), svg('path', { class: 'edge', d: `M${path}` }), svg('line', { x1: 0, x2: w, y1: low, y2: low }),
    [2017, 2020, 2023, 2026].map(t => svg('text', { x: x(t), y: high - 4 }, String(t))), stem, dot, label);
  box.show = year => {
    const { month: m, n } = shareAt(year), cx = x(year), words = `${month(`${m}-15`)}: ${n}%`;
    dot.setAttribute('cx', cx); dot.setAttribute('cy', y(n)); stem.setAttribute('x1', cx); stem.setAttribute('x2', cx);
    label.setAttribute('x', clamp(cx, 60, w - 62)); label.setAttribute('text-anchor', 'middle');
    if (label.textContent !== words) label.textContent = words;
  };
  return box;
}

function visits() {
  const t = tongue.t, s = D.status, when = d => date(d, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
  const did = e => e.photo ? `${t.logDid}, ${t.logPhoto}` : e.season ? t.logDid : e.new.length ? t.logCloud : t.logNo;
  const full = date(s.checked, { day: 'numeric', month: 'long', hour: 'numeric', minute: '2-digit' }), late = Date.now() - new Date(s.checked) > 3 * 864e5;
  return [text(fill(late ? t.late : t.lastLook, { when: full, day: date(s.newest_pass) }), 'small'),
    h('table', { className: 'log' }, h('tbody', null, s.log.filter((e, i) => i === 0 || e.new.length).slice(0, 3).map(e => h('tr', null, h('td', null, when(e.at)), h('td', null, e.new.length ? `${fill(t.logGot, { n: e.new.length })} ${upper(did(e))}` : upper(did(e)))))))];
}

const DRAW = {
  all(t) { return [counting(t.all[0], D.status.totals.places), text(t.all[1])]; },
  breathe(t) {
    const of = e => month(`${city.months[e[1]]}-15`), line = curve();
    this.tick = (p, year) => line.show(year);
    return [h('h2', null, t.breathe[0]), text(fill(t.breathe[1], { low: of(city.least), a: Math.round(city.least[0]), high: of(city.most), b: Math.round(city.most[0]) })), line];
  },
  gone(t) { const s = D.status.totals.status; return [counting(t.gone[0], s.missing), text(fill(t.gone[1], { m: s.shrinking + s.partly }))]; },
  marsh(t) {
    const l = D.byId.get(MARSH), year = h('b', { className: 'year' }), area = h('b'), when = [h('div', { className: 'count' }, h('div', null, year), h('div', null, area, h('span', null, t.marshHard)))];
    this.tick = (p, y) => { const a = String(Math.min(2026, Math.floor(y))), b = inside(y).toFixed(1); if (year.textContent !== a) year.textContent = a; if (area.textContent !== b) area.textContent = b; };
    return [h('h2', null, t.marsh[0]), text(fill(t.marsh[1], { near: tongue.code === 'ta' ? l.near_ta : l.near })), ...when, text(fill(t.marshHomes, { a: l.homes[1], b: l.homes.at(-1) }), 'small')];
  },
  grounds(t) {
    const lost = D.status.totals.lost_ha, n = Math.round(lost / GROUND), box = h('div', { className: 'fields', 'aria-hidden': 'true' }, Array.from({ length: n }, () => h('i')));
    let lit = 0;
    this.tick = p => { const want = Math.round(n * clamp(p / .8)); while (lit < want) box.children[lit++].className = 'hit'; while (lit > want) box.children[--lit].className = ''; };
    return [counting(t.grounds[0], lost, ha), text(fill(t.grounds[1], { m: n })), box];
  },
  robot(t) { return [h('h2', null, t.robot[0]), text(t.robot[1]), ...visits()]; },
  proof(t) {
    const { total, years } = D.proof;
    return [h('h2', null, t.proof[0]), text(fill(t.proof[1], { a: total.alarms, b: total.came_true, c: total.alarms - total.came_true })),
      h('div', { className: 'tries' }, years.map(y => h('div', null, h('strong', null, y.year), h('ul', { 'aria-hidden': 'true' }, Array.from({ length: y.alarms }, (_, i) => h('li', { className: i < y.came_true ? 'yes' : 'no', style: `--i:${i}` }))), h('span', null, fill(t.proofRow, { a: y.alarms, b: y.came_true })))))];
  },
  end(t) { return [h('h2', null, t.end[0]), text(t.end[1]), h('p', { className: 'row' }, h('button', { type: 'button', className: 'loud', onclick: () => Story.ask() }, icon('search'), t.search), h('a', { className: 'btn', href: '#map' }, t.explore))]; },
};

function hero(t) {
  const tick = $('tick'), when = h('b'), share = h('span');
  tick.replaceChildren(when, share, h('span', { className: 'down' }, icon('go'), t.down));
  SCENES.hero.tick = (p, year) => {
    const { month: m, n } = shareAt(year), a = month(`${m}-15`), b = fill(t.heroTick, { n });
    if (when.textContent !== a) when.textContent = a;
    if (share.textContent !== b) { share.textContent = b; $('ask').style.setProperty('--level', n / 100); }        // the word "lake" is a gauge: it fills and dries with the real ones
  };
}

/* ---- every frame ---- */
export const Story = {
  on: true, ask() {}, share: () => city,

  start(data) {
    D = data;
    city = breathing(D.water, D.lakes);
    inside = grown(D.turned, D.byId.get(MARSH), D.outline.get(MARSH));
    this.speak();
    addEventListener('resize', layout);
    addEventListener('scroll', () => this.turn(), { passive: true });
    this.turn();
  },

  speak() {
    if (!D) return;
    const t = tongue.t;
    hero(t);
    for (const [id, draw] of Object.entries(DRAW)) $(id).firstElementChild.replaceChildren(...draw.call(SCENES[id], t));
    for (const pane of document.querySelectorAll('.pane')) [...pane.children].forEach((e, i) => e.style.setProperty('--i', i));
    layout(); now = -1; this.turn();
  },

  /* Which chapter's words are up. Follows the thumb itself, not the gliding camera. */
  turn() {
    if (!scenes.length || !this.on) return;
    const { i, k } = where(scrollY), up = k > .5 ? i + 1 : i, end = scenes.at(-1), clear = (k > .3 && k < .62) || scrollY > end.top + end.long + innerHeight * .34;
    document.documentElement.classList.toggle('past', scrollY > scenes[0].long + innerHeight * .4);
    scenes.forEach((s, j) => { s.pane.classList.toggle('on', j === up && !clear); s.pane.classList.toggle('over', j < up || (j === up && k > .3 && up === i)); s.pane.classList.toggle('lit', j === up && !clear); });
    if (up !== now && !clear) { now = up; this.picture(scenes[up].id); scenes[up].pane.querySelectorAll('h2').forEach(e => e.count?.()); if (scenes[up].id === 'gone') this.near(); }
    world.rest = !Sky.flat && covered();
    const yellow = $('before').getBoundingClientRect();
    document.documentElement.classList.toggle('solid', yellow.top < 40 && yellow.bottom > 30);
  },
  near() { Sky.warm(D.byId.get(MARSH).box); },
  /* The map is gone: put up the still picture of the chapter you are in. */
  still() { if (!scenes.length) return; const { i, k } = where(scrollY); this.picture(scenes[k > .5 ? i + 1 : i].id); now = -1; this.turn(); },
  /* Without WebGL every chapter has one still picture (tools/stills.js takes them). */
  picture(name) { if (document.documentElement.classList.contains('flat')) $('sky').style.backgroundImage = `url(stills/${name}-${innerWidth > innerHeight ? 'wide' : 'tall'}.webp)`; },

  /* The camera and the lights for this moment. */
  step(dt) {
    if (!this.on || !scenes.length) return;
    const y = scrollY;
    soft = soft == null || world.calm || Math.abs(y - soft) > 4 * innerHeight ? y : soft + (y - soft) * (1 - Math.exp(-6.5 * dt));
    let { i, p, k } = where(soft);
    if (world.calm) { if (k > .5) { i++; p = 0; } k = 0; }
    const a = scenes[i], b = scenes[i + 1], blend = ease.soft(k), dial = name => k ? mix(at(a[name], 1), at(b[name], 0), blend) : at(a[name], p);
    for (const d of DIALS) if (d in aim) aim[d] = dial(d);
    const years = [at(a.year, k ? 1 : p, NOW), k && at(b.year, 0, NOW)], film = [a.film ? years[0] : NOW, k && (b.film ? years[1] : NOW)];
    world.year = k ? mix(years[0], years[1], blend) : years[0];
    world.film = k ? { a: film[0], b: film[1], k: (k - .3) / .35 } : film[0];
    (k > .5 ? b : a).tick?.(k > .5 ? 0 : p, world.year);
    this.watch(dial('sweep'), dt);
    glide(dt);
    if (Sky.flat || !Sky.ready()) return;

    let view = k ? this.path(a, b).at(ease.inOut(k)) : a.view(p);
    if (!world.calm) view = { ...view, bearing: view.bearing + 1.6 * Math.sin(world.clock * .13), pitch: view.pitch + .7 * Math.sin(world.clock * .09) };
    if (from) {
      if (!from.held) from.t += dt / from.s;
      if (from.t >= 1 || world.calm) from = null; else view = Sky.path(from.view, view, Math.min(innerWidth, 1100)).at(from.curve(from.t));
    }
    Sky.put(view);
    world.busy = !!from || Math.abs(y - soft) > .4;
    const spot = k ? blend > .5 ? b.id : a.id : a.id;
    this.light(spot === 'marsh', k);
  },

  path(a, b) {
    const size = `${a.id}${innerWidth}x${innerHeight}`;
    if (this.kept?.size !== size) this.kept = { size, way: Sky.path(a.view(1), b.view(0), Math.min(innerWidth, 1100)) };
    return this.kept.way;
  },

  /* In the marsh chapter the light falls on the marsh, and a yellow line runs around it. */
  light(on, k) {
    if (on === this.lit) return;
    this.lit = on;
    const l = D.byId.get(MARSH), [x0, y0] = local(l.box[0], l.box[3]), [x1, y1] = local(l.box[2], l.box[1]);
    Sky.light((x0 + x1) / 2, (y0 + y1) / 2, Math.hypot(x1 - x0, y1 - y0) * .6, on ? .9 : 0);
    Sky.choose(on ? MARSH : null, null);
    Sky.names(on ? .5 : 0);
  },

  /* The satellite passes from north to south, and every lake flashes as it is measured. */
  watch(on, dt) {
    const s = world.states;
    if (!s) return;
    sweep = on > .02 ? (sweep + dt / 8) % 1.25 : 0;
    const line = mix(-29000, 31000, sweep);
    world.sweep.at = line; world.sweep.on = on * clamp((1.12 - sweep) * 8);
    if (on <= .02 && !this.flashed) return;
    this.flashed = on > .02;
    for (const l of D.lakes) { const [x, y] = l.at ??= local(l.lon, l.lat), d = line - (x * -.158 + y * .987); s[4 * l.id + 3] = on > .02 && d > 0 ? 255 * on * Math.exp(-d / 2600) : 0; }
  },

  /* The curtain opens high above the city: hold() waits up there until the photos are in, open() starts the flight.
     Coming back from the map, the camera flies home from where it was. */
  first() { const v = SCENES.hero.view(0); return { ...v, zoom: v.zoom - 1.25, pitch: 34, bearing: v.bearing - 34 }; },
  hold() { if (scrollY < 40 && !world.calm) from = { view: this.first(), t: 0, s: 4.2, curve: ease.out, held: true }; },
  open() { if (!from?.held) this.hold(); begun = world.clock; if (from) from.held = false; },
  leave() { this.on = false; world.rest = false; soft = null; if (this.flashed) this.watch(0, 0); this.lit = undefined; aim.beams = 0; aim.spot = 1; world.film = null; },
  back() { this.on = true; layout(); if (Sky.ready()) from = { view: Sky.here(), t: 0, s: 2, curve: ease.inOut }; now = -1; this.turn(); },
};

/* Is the map completely hidden behind a solid part of the page? Then it can rest. */
function covered() {
  return ['before', 'foot'].some(id => { const r = $(id).getBoundingClientRect(); return r.top <= 0 && r.bottom >= innerHeight; });
}

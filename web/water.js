/* The living water. One layer on the map, three steps for every frame:
     1 mask   every lake, every patch of lost ground and every building's shadow, drawn as plain numbers
     2 blur   the same picture small and soft: that becomes the glow
     3 paint  water, heat, glow, ripples, the satellite's sweep, and the fade at the edge of the photo
   Where the water stands inside a lake comes from basins.png, so the blue area is exactly the measured share. */
import earcut, { flatten } from './vendor/earcut.js';
import { world, local, merc, ORIGIN, METRES, matrixAt, groundFrom, program, texture, mesh, clamp, mix } from './world.js';

const RIPPLES = 8;
const FULL = `out vec2 v_at; void main() { v_at = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2); gl_Position = vec4(v_at * 2. - 1., 0., 1.); }`;

const LAKE = [`in vec2 a_pos; in vec2 a_uv; in float a_id;
uniform mat4 u_m; uniform sampler2D u_states; out vec2 v_uv; flat out vec4 v_state;
void main() { gl_Position = u_m * vec4(a_pos, 0., 1.); v_uv = a_uv; v_state = texelFetch(u_states, ivec2(int(a_id), 0), 0); }`,
`in vec2 v_uv; flat in vec4 v_state; uniform sampler2D u_basins; out vec4 o;
void main() {                                          // v_state: share under water, visible, how red, flash
  if (v_state.g < .01) discard;
  float wet = texture(u_basins, v_uv).r - (1. - v_state.r);
  o = vec4(clamp(.5 + .5 * wet, .02, 1.), 0., 0., v_state.g);
}`];

const LOST = [`in vec2 a_pos; in vec2 a_info;                 // a_info: year it turned hard, a steady random number
uniform mat4 u_m; uniform float u_year, u_heat; out float v_heat;
void main() {
  gl_Position = u_m * vec4(a_pos, 0., 1.);
  float old = step(a_info.x, 2017.5), age = u_year - (a_info.x + .25 + .75 * a_info.y);
  v_heat = mix(smoothstep(0., .2, age) * mix(1., .5, smoothstep(.3, 1.8, age)), .46, old) * u_heat;
}`, `in float v_heat; out vec4 o; void main() { if (v_heat < .01) discard; o = vec4(0., v_heat, 0., 0.); }`];

const SMALL = `in vec2 v_at; uniform sampler2D u_from; uniform vec2 u_step; out vec4 o;
void main() {
  vec4 s = vec4(0.);
  for (int i = 0; i < 4; i++) {
    vec4 t = texture(u_from, v_at + u_step * vec2(float(i & 1) - .5, float(i >> 1) - .5));
    s += vec4(smoothstep(.49, .52, t.r) * step(.02, t.a) * t.a, t.g, t.b, t.a);
  }
  o = s / 4.;
}`;
const BLUR = `in vec2 v_at; uniform sampler2D u_from; uniform vec2 u_step; out vec4 o;
void main() {
  o = texture(u_from, v_at) * .227 + (texture(u_from, v_at + u_step * 1.385) + texture(u_from, v_at - u_step * 1.385)) * .3162
    + (texture(u_from, v_at + u_step * 3.231) + texture(u_from, v_at - u_step * 3.231)) * .0703;
}`;

const PAINT = `in vec2 v_at; out vec4 o;
uniform sampler2D u_mask, u_near, u_far, u_noise, u_coast;
uniform mat3 u_ground; uniform vec4 u_box; uniform vec2 u_px, u_view;
uniform vec4 u_waves; uniform vec2 u_waveA, u_waveB; uniform float u_wave, u_t, u_mpp, u_glow, u_sea, u_night, u_reach, u_lift;
uniform vec4 u_focus; uniform vec4 u_sweep; uniform vec4 u_ripple[${RIPPLES}]; uniform vec2 u_ripple2[${RIPPLES}];

vec3 C; float A;
void over(vec3 c, float a) { C = mix(C, c, a); A += (1. - A) * a; }       // C is premultiplied: see main
float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }

const vec3 INK = vec3(.016, .040, .050), DEEP = vec3(.010, .150, .200), MID = vec3(.035, .430, .520), PALE = vec3(.420, .900, .930);
uniform vec3 u_haze;

void main() {
  C = vec3(0.); A = 0.;
  vec2 ndc = v_at * 2. - 1.;
  vec3 g = u_ground * vec3(ndc, 1.);
  bool sky = g.z <= 0.;
  vec2 p = sky ? vec2(1e7) : g.xy / g.z;                                      // metres from the middle of the view
  float far = clamp(length(p) / u_reach, 0., 1.);
  vec4 m = texture(u_mask, v_at), near = texture(u_near, v_at), wide = texture(u_far, v_at);

  /* Moving water: two sizes of the same noise, swapped slowly as you zoom, so waves keep their size on the screen. */
  vec2 a = p * u_waves.x + u_waveA, b = p * u_waves.y + u_waveB;
  float t = u_t * .016;
  vec4 n1 = mix(texture(u_noise, a + vec2(t, t * .6)), texture(u_noise, b + vec2(t, t * .6)), u_wave);
  vec4 n2 = mix(texture(u_noise, a * 1.7 + vec2(-t * .8, t * .9)), texture(u_noise, b * 1.7 + vec2(-t * .8, t * .9)), u_wave);
  vec2 slope = (n1.rg + n2.rg - 1.) * 1.5;

  /* Ripples: rings that run out from a touch. */
  float ring = 0.;
  for (int i = 0; i < ${RIPPLES}; i++) {
    vec4 r = u_ripple[i];
    if (r.w <= 0.) continue;
    vec2 d = p - r.xy;
    float at = length(d), k = (at - r.z) / u_ripple2[i].x, w = exp(-k * k) * r.w;
    ring += w; slope += (at > 0. ? d / at : vec2(0.)) * w * (k > 0. ? -1.4 : 1.4);
  }

  /* Past the photo the land sinks into the night, with round corners; the sea runs on to the east. */
  vec2 middle = (u_box.xy + u_box.zw) * .5, half_ = (u_box.zw - u_box.xy) * .5, away = abs(p - middle) - half_ + 7000.;
  float past = length(max(away, 0.)) + min(max(away.x, away.y), 0.) - 7000., ns = away.y - 7000.;
  float coast = texture(u_coast, (p - u_box.xy) / (u_box.zw - u_box.xy)).r, soft = max(fwidth(coast), .02);
  float sea = max(smoothstep(.5 - soft, .5 + soft, coast), step(u_box.z - 60., p.x)) * u_sea * (1. - smoothstep(-5200., -300., ns + n1.a * 900.));
  float out_ = smoothstep(-3800., -150., past + n1.a * 700.) * (1. - sea);

  if (!sky && sea > 0.) {
    vec3 s = mix(vec3(.010, .066, .090), vec3(.030, .190, .235), clamp(.5 + slope.y * .9, 0., 1.));
    vec4 fine = texture(u_noise, a * 3.7 + vec2(t * 1.3, -t)) * texture(u_noise, b * 2.3 + vec2(-t, t * .7));
    s += PALE * .10 * n1.b * n2.b + vec3(1., .84, .64) * .55 * pow(clamp(fine.b * 1.5 - .12 - slope.x * .25, 0., 1.), 2.);
    over(s, sea * .90);
  }
  over(vec3(.010, .016, .024), .58 * m.b + .22 * near.b);                      // the shadows of the buildings
  vec3 dusk = mix(INK, u_haze, .55 + .45 * smoothstep(.1, .8, far)) + vec3(.050, .020, .006) * smoothstep(.45, 1., far) * u_night;
  over(dusk, out_);
  float spot = length(p - u_focus.xy) / u_focus.z;
  over(INK * .6, u_focus.w * .62 * smoothstep(.95, 2.1, spot));

  float in_ = smoothstep(.2, .6, m.a), level = (m.r - .5) * 2.;
  float w = in_ * smoothstep(0., .035, level + slope.x * .008);
  over(vec3(.035, .095, .100), in_ * (1. - w) * .46);                          // the bed: part of the lake, not under water now
  float deep = smoothstep(0., .5, level), shore = 1. - smoothstep(0., .10, level);
  vec3 light = normalize(vec3(-.40, .34, .85)), n = normalize(vec3(-slope * .55, 1.));
  float shine = pow(clamp(dot(n, light), 0., 1.), 60.), lines = pow(clamp(n1.b * n2.b * 2.4 - .22, 0., 1.), 1.6);
  vec3 water = mix(MID, DEEP, .35 + .65 * deep);
  water += vec3(.05, .34, .40) * (slope.y * .30 - slope.x * .16) + PALE * lines * (.16 + .20 * shore);
  water += vec3(1., .84, .62) * smoothstep(.55, 1., shine) * .22 + vec3(.03, .10, .11) * far;
  water = mix(water, PALE, shore * (.34 + .22 * sin(level * 130. - u_t * 1.3 + n1.a * 7.)));
  water = mix(water, mix(vec3(.16, .80, .88), vec3(.03, .42, .54), deep) + PALE * (.55 * lines + .18 * n2.b), u_lift * .78);     // from high up a lake is small: let it shine
  water += PALE * ring * .55;
  over(water, w * .94);

  float heat = m.g, ember = n1.a * .6 + n2.a * .4;                             // ground that turned hard
  vec3 hot = mix(vec3(.62, .085, .035), vec3(1., .30, .10), smoothstep(.45, .8, heat + ember * .22));
  hot = mix(hot, vec3(1., .80, .52), smoothstep(.82, 1., heat));
  over(hot, smoothstep(.02, .3, heat) * (.46 + .40 * heat) * (.80 + .35 * ember));

  /* Glow is added light: it has colour but covers nothing. */
  vec3 add = vec3(.05, .42, .50) * (near.r * .34 + wide.r * .62) * (1. + u_lift * .7) * (1. - w) + vec3(1., .20, .06) * (near.g * .34 + wide.g * .85) * (1. - .6 * smoothstep(.02, .3, heat));
  add += vec3(.45, .80, .82) * ring * .16;
  if (u_sweep.w > 0. && !sky) {
    float s = dot(p, normalize(vec2(-.16, 1.))) - u_sweep.x, trail = exp(-max(-s, 0.) / u_sweep.z) * step(s, 0.);
    vec2 cell = abs(fract((p + u_waves.zw) / (u_mpp * 26.)) - .5);
    add += u_sweep.w * (vec3(.95, .98, .90) * exp(-pow(s / u_sweep.y, 2.)) + vec3(.55, .85, .75) * trail * (.10 + .34 * smoothstep(.44, .5, max(cell.x, cell.y)) + .8 * w));
  }
  C += add * u_glow * (1. - far * .7) * (1. - out_);

  /* Far away the evening air takes over, up to a warm line where the ground ends. */
  float line_ = -g.z / max(length(vec2(dFdx(g.z), dFdy(g.z))), 1e-12) / u_view.y;                 // screens above the horizon
  vec3 air = mix(u_haze + vec3(.20, .095, .03) * exp(-max(line_, 0.) * 16.), INK * .8, smoothstep(0., .42, line_));
  over(sky ? air : dusk, sky ? 1. : smoothstep(.45, 1., far));

  vec2 v = (v_at - .5) * vec2(1.1, 1.);
  over(INK * .5, clamp(dot(v, v) * 1.15 - .16, 0., .6) * u_night);
  C += (hash(gl_FragCoord.xy + fract(u_t) * 61.) - .5) * .022 * max(A, .35);  // a little grain: no bands in the dark
  o = vec4(max(C, 0.), A);
}`;

/* One soft dot per lake, so that ponds a few pixels wide still show from high up. */
const STAR = [`in vec3 a_at; in float a_id; uniform mat4 u_m; uniform sampler2D u_states; uniform float u_mpp, u_px, u_on, u_red, u_t; out vec4 v_col;
void main() {
  vec4 s = texelFetch(u_states, ivec2(int(a_id), 0), 0);
  gl_Position = u_m * vec4(a_at.xy, 0., 1.);
  float real = a_at.z / u_mpp, red = s.b * u_red;
  float size = mix(2.4, 5.4, red) + 6. * s.a + red * 1.2 * sin(u_t * 2.4 + a_id);
  gl_PointSize = size * 2.4 * u_px;
  vec3 c = mix(mix(vec3(.16, .42, .47), vec3(.40, .95, 1.), s.r), vec3(1., .27, .10), smoothstep(.3, .9, red));
  c = mix(c, vec3(1., .84, .38), smoothstep(.2, .45, red) * (1. - smoothstep(.55, .8, red)));
  float hide = mix(1. - smoothstep(3., 9., real), 1. - smoothstep(9., 26., real), red);
  v_col = vec4(c, s.g * u_on * hide * mix(.30 + .45 * s.r, .9, max(red, s.a)));
}`, `in vec4 v_col; out vec4 o;
void main() { float d = length(gl_PointCoord - .5) * 2.; if (d > 1.) discard;
  float k = smoothstep(.46, .30, d) + .55 * pow(1. - d, 2.4); o = vec4(v_col.rgb * v_col.a * k, 0.); }`];

/* A beam of light over a place. Its foot is on the ground, its width stays the same on the screen. */
const BEAM = [`in vec2 a_at; in vec3 a_info; uniform mat4 u_m; uniform vec2 u_view; uniform float u_high, u_on, u_px, u_t; out vec2 v_uv; flat out float v_kind; out float v_on;
void main() {
  float side = float(gl_VertexID & 1) * 2. - 1., up = float(gl_VertexID >> 1);
  float on = clamp((u_on * 1.25 - a_info.y * .85) * 4., 0., 1.); on = on * on * (3. - 2. * on);
  vec4 c = u_m * vec4(a_at, up * u_high * a_info.x * on, 1.);
  c.x += side * (3.4 + 1.6 * up) * u_px / u_view.x * c.w;
  gl_Position = c; v_uv = vec2(side, up); v_kind = a_info.z; v_on = on * (.82 + .18 * sin(u_t * 1.8 + a_info.y * 40.));
}`, `in vec2 v_uv; flat in float v_kind; in float v_on; out vec4 o;
void main() {
  float a = pow(1. - abs(v_uv.x), 1.6) * pow(1. - v_uv.y, 1.35) * v_on;
  vec3 c = mix(vec3(1., .22, .07), vec3(1., .66, .16), v_kind);
  o = vec4((c + vec3(.9, .8, .7) * pow(1. - abs(v_uv.x), 7.)) * a, 0.);
}`];

/* A square of noise that repeats without a seam: slope x, slope y, bright lines like light on water, height. */
function noise(size = 256) {
  const layer = (cells, seed) => {
    const at = new Float32Array(cells * cells);
    let s = seed;
    for (let i = 0; i < at.length; i++) { s = (s * 16807) % 2147483647; at[i] = s / 2147483647; }
    return (x, y) => {
      const fx = x * cells / size, fy = y * cells / size, x0 = Math.floor(fx), y0 = Math.floor(fy), k = v => v * v * v * (v * (v * 6 - 15) + 10), u = k(fx - x0), v = k(fy - y0);
      const q = (i, j) => at[((y0 + j) % cells) * cells + (x0 + i) % cells];
      return (q(0, 0) * (1 - u) + q(1, 0) * u) * (1 - v) + (q(0, 1) * (1 - u) + q(1, 1) * u) * v;
    };
  };
  const a = layer(6, 11), b = layer(13, 47), c = layer(27, 101), d = layer(55, 223), e = layer(9, 313), f = layer(21, 577);
  const high = new Float32Array(size * size), out = new Uint8Array(size * size * 4);
  for (let y = 0, i = 0; y < size; y++) for (let x = 0; x < size; x++, i++) high[i] = a(x, y) * .5 + b(x, y) * .27 + c(x, y) * .15 + d(x, y) * .08;
  const at = (x, y) => high[((y + size) % size) * size + (x + size) % size];
  for (let y = 0, i = 0; y < size; y++) for (let x = 0; x < size; x++, i++) {
    const line = (1 - Math.abs(2 * (e(x, y) * .68 + f(x, y) * .32) - 1)) ** 7;
    out[4 * i] = clamp(.5 + (at(x + 1, y) - at(x - 1, y)) * 9) * 255; out[4 * i + 1] = clamp(.5 + (at(x, y + 1) - at(x, y - 1)) * 9) * 255;
    out[4 * i + 2] = line * 255; out[4 * i + 3] = clamp((high[i] - .2) * 1.7) * 255;
  }
  return out;
}

const rings = g => g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : (g.geometries || []).flatMap(rings);

/* All lake outlines as one mesh: metres east and south, place on the basin sheet, lake number. */
export function lakeMesh(outlines, basins, boxes) {
  const spots = [], corners = [];
  for (const f of outlines.features) {
    const [w, s, e, n] = boxes.get(f.id), [bx, by, bw, bh] = basins.at[f.id], [x0, y0] = merc(w, n), [x1, y1] = merc(e, s);
    for (const polygon of rings(f.geometry)) {
      const { vertices, holes } = flatten(polygon), base = spots.length / 5;
      for (const [lon, lat] of polygon.flat()) {
        const [x, y] = merc(lon, lat);
        spots.push((x - ORIGIN[0]) * METRES, (y - ORIGIN[1]) * METRES, (bx + clamp((x - x0) / (x1 - x0 || 1)) * bw) / basins.size[0], (by + clamp((y - y0) / (y1 - y0 || 1)) * bh) / basins.size[1], f.id);
      }
      for (const i of earcut(vertices, holes, 2)) corners.push(base + i);
    }
  }
  return { spots: new Float32Array(spots), corners: new Uint32Array(corners) };
}

/* turned.bin -> one thin rectangle per run of cells: x, y, year, random */
export function lostMesh(buffer) {
  const view = new DataView(buffer), n = view.getUint32(4, true), box = [0, 1, 2, 3].map(i => view.getFloat64(8 + 8 * i, true));
  const at = new Uint16Array(buffer.slice(40, 40 + 8 * n)), year = new Uint8Array(buffer, 40 + 8 * n, n), spots = new Float32Array(16 * n), corners = new Uint32Array(6 * n);
  const x = v => (box[0] + v / 65535 * (box[2] - box[0]) - ORIGIN[0]) * METRES, y = v => (box[1] + v / 65535 * (box[3] - box[1]) - ORIGIN[1]) * METRES;
  for (let i = 0; i < n; i++) {
    const [x0, y0, x1, y1] = [x(at[4 * i]), y(at[4 * i + 1]), x(at[4 * i + 2]), y(at[4 * i + 3])], seed = Math.abs(Math.sin(i * 12.9898) * 43758.5453) % 1, born = 2000 + year[i];
    [[x0, y0 - 5.2], [x1, y1 - 5.2], [x0, y0 + 5.2], [x1, y1 + 5.2]].forEach((p, k) => spots.set([p[0], p[1], born, seed], 16 * i + 4 * k));
    corners.set([0, 1, 2, 2, 1, 3].map(k => 4 * i + k), 6 * i);
  }
  return { spots, corners };
}

export class Water {
  id = 'water'; type = 'custom'; renderingMode = '2d';

  /* `data`: lakes, outlines, basins, sheet (picture), turned (bytes), sea (outline), box (west, south, east, north) */
  constructor(data) { this.data = data; this.shade = null; }

  onAdd(map, gl) {
    const { lakes, outlines, basins, sheet, turned, sea, box } = this.data;
    this.map = map; this.gl = gl;
    const float = [2, 'FLOAT', false, 0];
    this.p = {
      lake: program(gl, ...LAKE, ['a_pos', 'a_uv', 'a_id']), lost: program(gl, ...LOST, ['a_pos', 'a_info']), small: program(gl, FULL, SMALL), blur: program(gl, FULL, BLUR),
      paint: program(gl, FULL, PAINT), star: program(gl, ...STAR, ['a_at', 'a_id']), beam: program(gl, ...BEAM, ['a_at', 'a_info']),
    };
    const l = lakeMesh(outlines, basins, new Map(lakes.map(k => [k.id, k.box]))), h = lostMesh(turned);
    this.lakes = mesh(gl, l.spots, 20, [float, [2, 'FLOAT', false, 8], [1, 'FLOAT', false, 16]], l.corners);
    this.lost = mesh(gl, h.spots, 16, [float, [2, 'FLOAT', false, 8]], h.corners);
    this.stars = mesh(gl, new Float32Array(lakes.flatMap(k => [...local(k.lon, k.lat), Math.sqrt(k.ha * 1e4), k.id])), 16, [[3, 'FLOAT', false, 0], [1, 'FLOAT', false, 12]]);
    this.empty = gl.createVertexArray();
    this.basins = texture(gl, { width: sheet.width, height: sheet.height, data: sheet, format: 'R8' });
    this.noise = texture(gl, { width: 256, height: 256, data: noise(), wrap: 'REPEAT', mip: true });
    this.size = lakes.length + 1;
    world.states ??= new Uint8Array(4 * this.size);
    this.states = texture(gl, { width: this.size, height: 1, data: world.states, filter: 'NEAREST' });
    const [x0, y0] = local(box[0], box[3]), [x1, y1] = local(box[2], box[1]);
    this.box = [x0, y0, x1, y1];
    this.coast = texture(gl, { data: this.coastline(sea), format: 'R8' });
    this.frames = null; this.beams = null;
    if (this.places) this.setBeams(this.places);
  }

  /* The sea as a small soft picture; the shader sharpens its edge at any zoom. */
  coastline(sea) {
    const c = document.createElement('canvas'), [x0, y0, x1, y1] = this.box;
    c.width = 700; c.height = 1040;
    const g = c.getContext('2d');
    g.fillStyle = '#000'; g.fillRect(0, 0, 700, 1040);
    g.fillStyle = '#fff'; g.filter = 'blur(1.2px)';
    g.beginPath();
    for (const ring of sea.coordinates) ring.forEach(([lon, lat], i) => { const [x, y] = local(lon, lat); g[i ? 'lineTo' : 'moveTo']((x - x0) / (x1 - x0) * 700, (y - y0) / (y1 - y0) * 1040); });
    g.fill('evenodd');
    return c;
  }

  setBeams(places) {                                                         // [{lon, lat, high 0-1, wait 0-1, kind 0 red | 1 amber}]
    this.places = places;
    if (!this.gl) return;
    this.beams?.free();
    this.beams = null;
    if (!places.length) return;
    const gl = this.gl;
    this.beams = mesh(gl, new Float32Array(places.flatMap(b => [...local(b.lon, b.lat), b.high, b.wait, b.kind || 0])), 20, [[2, 'FLOAT', false, 0], [3, 'FLOAT', false, 8]]);
    gl.bindVertexArray(this.beams.vao);
    gl.vertexAttribDivisor(0, 1); gl.vertexAttribDivisor(1, 1);
    gl.bindVertexArray(null);
    this.beams.n = places.length;
  }

  resize(w, h) {
    const gl = this.gl, k = Math.min(1, Math.sqrt(1.4e6 / (w * h))) * world.quality, wide = Math.max(2, Math.round(w * k)), high = Math.max(2, Math.round(h * k));
    if (this.frames && this.frames.w === wide && this.frames.h === high) return;
    this.free();
    const target = (tw, th) => {
      const t = texture(gl, { width: tw, height: th }), f = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, f);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
      return { t, f, w: tw, h: th };
    };
    const samples = world.quality < .8 ? 0 : Math.min(4, gl.getParameter(gl.MAX_SAMPLES)), f = { w: wide, h: high, mask: target(wide, high) };
    if (samples > 1) {
      f.raw = gl.createRenderbuffer();
      gl.bindRenderbuffer(gl.RENDERBUFFER, f.raw);
      gl.renderbufferStorageMultisample(gl.RENDERBUFFER, samples, gl.RGBA8, wide, high);
      f.draw = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, f.draw);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, f.raw);
      gl.bindRenderbuffer(gl.RENDERBUFFER, null);
    }
    const part = n => [Math.max(2, Math.ceil(wide / n)), Math.max(2, Math.ceil(high / n))];
    f.near = [target(...part(4)), target(...part(4))]; f.far = [target(...part(12)), target(...part(12))];
    this.frames = f;
  }

  free() {
    const gl = this.gl, f = this.frames;
    if (!f) return;
    for (const t of [f.mask, ...f.near, ...f.far]) { gl.deleteTexture(t.t); gl.deleteFramebuffer(t.f); }
    if (f.raw) { gl.deleteRenderbuffer(f.raw); gl.deleteFramebuffer(f.draw); }
    this.frames = null;
  }

  onRemove() { this.free(); }

  /* Steps 1 and 2: happens before the map draws anything. */
  prerender(gl, args) {
    const { width, height } = gl.canvas, c = this.map.getCenter(), m = args.defaultProjectionData.mainMatrix;
    this.resize(width, height);
    const f = this.frames, near = f.near, far = f.far;
    this.at = local(c.lng, c.lat);
    this.m = matrixAt(m); this.m32 = new Float32Array(this.m);
    gl.disable(gl.DEPTH_TEST); gl.disable(gl.STENCIL_TEST); gl.disable(gl.CULL_FACE); gl.disable(gl.SCISSOR_TEST); gl.depthMask(false);
    gl.bindFramebuffer(gl.FRAMEBUFFER, f.draw || f.mask.f);
    gl.viewport(0, 0, f.w, f.h);
    gl.colorMask(true, true, true, true); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
    gl.enable(gl.BLEND); gl.blendEquation(gl.MAX);

    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.states);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, this.size, 1, gl.RGBA, gl.UNSIGNED_BYTE, world.states);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, this.basins);
    this.draw(this.p.lake, this.lakes, p => { gl.uniformMatrix4fv(p.u_m, false, this.m32); gl.uniform1i(p.u_states, 0); gl.uniform1i(p.u_basins, 1); });
    this.draw(this.p.lost, this.lost, p => { gl.uniformMatrix4fv(p.u_m, false, this.m32); gl.uniform1f(p.u_year, world.year); gl.uniform1f(p.u_heat, world.heat); });
    if (this.shade) this.shade(gl, m);
    gl.blendEquation(gl.FUNC_ADD); gl.disable(gl.BLEND);
    if (f.draw) {
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, f.draw); gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, f.mask.f);
      gl.blitFramebuffer(0, 0, f.w, f.h, 0, 0, f.w, f.h, gl.COLOR_BUFFER_BIT, gl.NEAREST);
    }
    const pass = (p, from, to, step) => {
      gl.bindFramebuffer(gl.FRAMEBUFFER, to.f); gl.viewport(0, 0, to.w, to.h);
      p.use(); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, from.t); gl.uniform1i(p.at.u_from, 0); gl.uniform2f(p.at.u_step, ...step);
      gl.bindVertexArray(this.empty); gl.drawArrays(gl.TRIANGLES, 0, 3);
    };
    const { small, blur } = this.p;
    pass(small, f.mask, near[0], [2 / f.w, 2 / f.h]);
    pass(blur, near[0], near[1], [1 / near[0].w, 0]); pass(blur, near[1], near[0], [0, 1 / near[0].h]);
    pass(blur, near[0], far[0], [1.2 / far[0].w, 0]); pass(blur, far[0], far[1], [0, 1.2 / far[0].h]);
    pass(blur, far[1], far[0], [2.2 / far[0].w, 0]); pass(blur, far[0], far[1], [0, 2.2 / far[0].h]); pass(blur, far[1], far[0], [.8 / far[0].w, .8 / far[0].h]);
    gl.bindVertexArray(null);
  }

  draw({ use, at }, shape, set, mode) {
    const gl = this.gl;
    use(); set(at);
    gl.bindVertexArray(shape.vao);
    gl.drawElements(mode ?? gl.TRIANGLES, shape.count, gl.UNSIGNED_INT, 0);
  }

  /* Step 3: over the photo and the streets, under the buildings. */
  render(gl, args) {
    const { width, height } = gl.canvas, f = this.frames, p = this.p.paint, u = p.at, map = this.map, zoom = map.getZoom(), px = width / map.getContainer().clientWidth;
    const mpp = METRES / (512 * 2 ** zoom), here = matrixAt(args.defaultProjectionData.mainMatrix, this.at), [cx, cy] = this.at;
    const size = Math.log2(mpp * 210), k = Math.floor(size), sizes = [2 ** -k, 2 ** -(k + 1)], start = s => [((cx * s) % 1 + 1) % 1, ((cy * s) % 1 + 1) % 1];
    gl.disable(gl.DEPTH_TEST); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    p.use();
    [[f.mask.t, u.u_mask], [f.near[0].t, u.u_near], [f.far[0].t, u.u_far], [this.noise, u.u_noise], [this.coast, u.u_coast]].forEach(([t, at], i) => { gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, t); gl.uniform1i(at, i); });
    gl.uniformMatrix3fv(u.u_ground, false, groundFrom(here));
    gl.uniform4f(u.u_box, this.box[0] - cx, this.box[1] - cy, this.box[2] - cx, this.box[3] - cy);
    gl.uniform4f(u.u_waves, sizes[0], sizes[1], cx % (mpp * 26 * 64), cy % (mpp * 26 * 64));
    gl.uniform2f(u.u_waveA, ...start(sizes[0])); gl.uniform2f(u.u_waveB, ...start(sizes[1])); gl.uniform1f(u.u_wave, size - k);
    gl.uniform1f(u.u_t, world.clock % 3600); gl.uniform1f(u.u_mpp, mpp); gl.uniform1f(u.u_glow, world.glow); gl.uniform1f(u.u_sea, world.sea); gl.uniform1f(u.u_lift, clamp((13.2 - zoom) / 2.2));
    const low = clamp((zoom - 12.4) / 2);                                       // near the ground the air is lighter than from high up
    gl.uniform3f(u.u_haze, ...world.haze.map((v, i) => mix(world.ink[i] * 1.35, v, low))); gl.uniform2f(u.u_view, width, height);
    gl.uniform1f(u.u_night, clamp(1.25 - (zoom - 10) * .16, .35, 1)); gl.uniform1f(u.u_reach, mpp * Math.hypot(width, height) / px * 3.2);
    gl.uniform4f(u.u_focus, world.focus.x - cx, world.focus.y - cy, world.focus.r, world.focus.on * world.spot);
    gl.uniform4f(u.u_sweep, world.sweep.at - (cx * -.158 + cy * .987), mpp * 5, mpp * 190, world.sweep.on);
    const rs = new Float32Array(4 * RIPPLES), r2 = new Float32Array(2 * RIPPLES);
    world.ripples = world.ripples.filter(r => world.clock - r.born < r.life).slice(-RIPPLES);
    world.ripples.forEach((r, i) => { const age = (world.clock - r.born) / r.life; rs.set([r.x - cx, r.y - cy, r.reach * (1 - (1 - age) ** 2), r.power * (1 - age) ** 1.5], 4 * i); r2[2 * i] = r.reach * .06; });
    gl.uniform4fv(u.u_ripple, rs); gl.uniform2fv(u.u_ripple2, r2);
    gl.bindVertexArray(this.empty); gl.drawArrays(gl.TRIANGLES, 0, 3);

    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.states);
    if (world.stars > 0) {
      const s = this.p.star; s.use();
      gl.uniformMatrix4fv(s.at.u_m, false, this.m32); gl.uniform1i(s.at.u_states, 0); gl.uniform1f(s.at.u_mpp, mpp); gl.uniform1f(s.at.u_px, px); gl.uniform1f(s.at.u_on, world.stars); gl.uniform1f(s.at.u_red, world.red); gl.uniform1f(s.at.u_t, world.clock);
      gl.bindVertexArray(this.stars.vao); gl.drawArrays(gl.POINTS, 0, this.stars.count);
    }
    if (world.beams > 0 && this.beams) {
      const b = this.p.beam; b.use();
      gl.uniformMatrix4fv(b.at.u_m, false, this.m32); gl.uniform2f(b.at.u_view, width, height); gl.uniform1f(b.at.u_px, px); gl.uniform1f(b.at.u_on, world.beams); gl.uniform1f(b.at.u_t, world.clock);
      gl.uniform1f(b.at.u_high, mpp * map.getContainer().clientHeight * .42);
      gl.bindVertexArray(this.beams.vao); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, this.beams.n);
    }
    gl.bindVertexArray(null);
  }
}

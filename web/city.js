/* The 3D city. Squares of buildings load as you fly over them, and every building grows out of the ground in the
   year satellites first saw it. Pale clay for the city; red for what stands inside a lake. */
import { world, local, ORIGIN, METRES, SUN, matrixAt, program, mesh, clamp } from './world.js';

const ZOOM = 14, UNITS = 4096, SIDE = METRES / 2 ** ZOOM, UNIT = SIDE / UNITS;
const LOWEST = 13.6, FULL = 14.4;                                              // map zoom: buildings start to show, and are fully up

const GROW = `uniform mat4 u_m; uniform float u_unit, u_year, u_up, u_tall;
float grow(vec4 i) {                                                          // i: year, height in half metres, in a lake, random
  float seed = i.w / 255., k = i.x < 17.5 ? 1. : clamp((u_year - (1999.5 + i.x + .9 * seed)) / .2, 0., 1.);
  float up = clamp(u_up * 1.7 - .7 * seed, 0., 1.);
  return k * k * (3. - 2. * k) * (1. - pow(1. - up, 3.));
}
float tall(vec4 i, float g) { return i.y * .5 * u_tall * g; }`;

const LIGHT = `uniform vec3 u_sun, u_ink, u_haze; uniform vec2 u_at; uniform float u_reach; uniform vec4 u_focus;
out vec3 v_col; out vec3 v_glow;
void light(vec4 i, vec2 p, vec3 n, float up, float g) {
  float seed = i.w / 255., age = u_year - (1999.5 + i.x + .9 * seed), old = step(i.x, 17.5);
  vec3 clay = mix(vec3(.74, .72, .68), vec3(.96, .92, .85), fract(seed * 7.3));
  vec3 red = mix(vec3(1., .20, .07), vec3(.80, .33, .20), old);
  vec3 c = mix(clay, red, i.z);
  float sun = max(dot(n, u_sun), 0.);
  vec3 lit = vec3(.25, .315, .385) * (.72 + .28 * n.z) * mix(.55, 1., up) + vec3(1.10, .84, .56) * sun * .92;
  v_col = c * lit;
  v_glow = i.z * (1. - old) * (vec3(.34, .05, .015) + vec3(.9, .55, .25) * exp(-max(age, 0.) * 7.));
  float far = clamp(length(p - u_at) / u_reach, 0., 1.), out_ = smoothstep(.95, 2.1, length(p - u_focus.xy) / u_focus.z);
  v_col = mix(v_col, u_ink * .6, u_focus.w * .55 * out_ * (1. - i.z * .6));
  v_col = mix(v_col, u_haze, smoothstep(.45, 1., far)); v_glow *= 1. - smoothstep(.45, .95, far);
}`;
const PIECE = `in vec3 v_col; in vec3 v_glow; uniform float u_on; out vec4 o; void main() { o = vec4(v_col + v_glow, 1.) * u_on; }`;

const WALL = `in vec4 a_line; in vec4 a_info;
${GROW} ${LIGHT}
void main() {
  float g = grow(a_info), side = 1. - float(gl_VertexID & 1), up = float(gl_VertexID >> 1);
  vec2 a = a_line.xy * u_unit, b = a_line.zw * u_unit, p = mix(a, b, side), d = b - a, n = vec2(d.y, -d.x) / max(length(d), 1e-3);
  gl_Position = g > 0. ? u_m * vec4(p, up * tall(a_info, g), 1.) : vec4(2., 2., 2., 1.);
  light(a_info, p, vec3(n, 0.), up, g);
}`;
const ROOF = `in vec2 a_at; in vec4 a_info;
${GROW} ${LIGHT}
void main() {
  float g = grow(a_info); vec2 p = a_at * u_unit;
  gl_Position = g > 0. ? u_m * vec4(p, tall(a_info, g), 1.) : vec4(2., 2., 2., 1.);
  light(a_info, p, vec3(0., 0., 1.), 1., g);
}`;

/* Shadows lie on the ground, so they go into the water layer's mask (blue channel), where they are softened. */
const DARK = `uniform float u_on; out vec4 o; void main() { o = vec4(0., 0., u_on, 0.); }`;
const WALL_SHADE = `in vec4 a_line; in vec4 a_info; uniform vec2 u_cast;
${GROW}
void main() {
  float g = grow(a_info); vec2 p = mix(a_line.xy, a_line.zw, float(gl_VertexID & 1)) * u_unit + float(gl_VertexID >> 1) * tall(a_info, g) * u_cast;
  gl_Position = g > 0. ? u_m * vec4(p, 0., 1.) : vec4(2., 2., 2., 1.);
}`;
const ROOF_SHADE = `in vec2 a_at; in vec4 a_info; uniform vec2 u_cast;
${GROW}
void main() { float g = grow(a_info); gl_Position = g > 0. ? u_m * vec4(a_at * u_unit + tall(a_info, g) * u_cast, 0., 1.) : vec4(2., 2., 2., 1.); }`;

export class City {
  id = 'city'; type = 'custom'; renderingMode = '3d';

  /* `names`: the squares that exist ("11842-7591"). `read(name)`: a promise of one square's bytes. */
  constructor({ names, read }) {
    this.read = read; this.ready = new Map(); this.asked = new Set(); this.shown = []; this.tall = 1.5;
    this.all = names.map(name => {
      const [c, r] = name.split('-').map(Number), x = (c / 2 ** ZOOM - ORIGIN[0]) * METRES, y = (r / 2 ** ZOOM - ORIGIN[1]) * METRES;
      return { name, x, y, mx: x + SIDE / 2, my: y + SIDE / 2 };
    });
  }

  onAdd(map, gl) {
    this.map = map; this.gl = gl; this.ready.clear(); this.asked.clear();
    this.p = { wall: program(gl, WALL, PIECE, ['a_line', 'a_info']), roof: program(gl, ROOF, PIECE, ['a_at', 'a_info']),
      wallShade: program(gl, WALL_SHADE, DARK, ['a_line', 'a_info']), roofShade: program(gl, ROOF_SHADE, DARK, ['a_at', 'a_info']) };
    this.worker ??= new Worker(new URL('./builder.js', import.meta.url), { type: 'module' });
    this.worker.onmessage = ({ data }) => { if (data.error) console.warn('square', data.name, data.error); else this.add(data); };
  }

  add({ name, walls, roofs, order, corners }) {
    const gl = this.gl, info = offset => [4, 'UNSIGNED_BYTE', false, offset];
    const wall = mesh(gl, walls, 12, [[4, 'SHORT', false, 0], info(8)]), roof = mesh(gl, roofs, 8, [[2, 'SHORT', false, 0], info(4)], order);
    gl.bindVertexArray(wall.vao);
    gl.vertexAttribDivisor(0, 1); gl.vertexAttribDivisor(1, 1);
    gl.bindVertexArray(null);
    this.ready.set(name, { wall, roof, corners, born: world.clock, used: world.clock });
    this.asked.delete(name);
    this.map.triggerRepaint();
  }

  /* Read one square and have it built, if it exists and is not on its way already. */
  want(name) {
    if (this.ready.has(name) || this.asked.has(name) || !this.all.some(s => s.name === name)) return;
    this.asked.add(name);
    this.read(name).then(buffer => this.worker.postMessage({ name, buffer }, [buffer]), () => setTimeout(() => this.asked.delete(name), 4000));
  }

  /* Which squares are in view, nearest first. */
  look(m, at, reach) {
    const most = world.quality < .8 ? 7 : 16, seen = [];
    for (const s of this.all) {
      const far = Math.hypot(s.mx - at[0], s.my - at[1]);
      if (far > reach + SIDE * .7) continue;
      let out = 15;
      for (const [x, y, z] of [[s.x, s.y, 0], [s.x + SIDE, s.y, 0], [s.x, s.y + SIDE, 0], [s.x + SIDE, s.y + SIDE, 0], [s.mx, s.my, 60]]) {
        const X = m[0] * x + m[4] * y + m[8] * z + m[12], Y = m[1] * x + m[5] * y + m[9] * z + m[13], W = m[3] * x + m[7] * y + m[11] * z + m[15];
        out &= (X < -W ? 1 : 0) | (X > W ? 2 : 0) | (Y < -W ? 4 : 0) | (Y > W ? 8 : 0);
      }
      if (!out) seen.push([far, s]);
    }
    this.shown = seen.sort((a, b) => a[0] - b[0]).slice(0, most).map(e => e[1]);
    for (const s of this.shown) {
      const have = this.ready.get(s.name);
      if (have) have.used = world.clock;
      else if (this.asked.size < 6) this.want(s.name);
    }
    if (this.ready.size > most * 2) {
      const old = [...this.ready].sort((a, b) => a[1].used - b[1].used).slice(0, this.ready.size - most * 2);
      for (const [name, s] of old) { s.wall.free(); s.roof.free(); this.ready.delete(name); }
    }
  }

  /* Waiting for a square that should be on the screen? The story's camera and the tests want to know. */
  get busy() { return this.on > 0 && this.shown.some(s => !this.ready.has(s.name)); }

  prepare(m) {
    const zoom = this.map.getZoom(), c = this.map.getCenter();
    this.on = clamp((zoom - LOWEST) / (FULL - LOWEST)) * world.rise;
    if (this.on <= 0) { this.shown = []; return false; }
    this.at = local(c.lng, c.lat);
    this.reach = METRES / (512 * 2 ** zoom) * Math.hypot(this.map.getContainer().clientWidth, this.map.getContainer().clientHeight) * 3.2;
    this.look(matrixAt(m), this.at, Math.min(this.reach, 9000));
    return true;
  }

  each(gl, m, one) {
    for (const s of this.shown) {
      const have = this.ready.get(s.name);
      if (have) one(have, new Float32Array(matrixAt(m, [s.x, s.y])), s);
    }
  }

  set(gl, u, m, s, have) {
    gl.uniformMatrix4fv(u.u_m, false, m);
    gl.uniform1f(u.u_up, world.calm ? 1 : clamp((world.clock - have.born) / 1.4));
  }

  /* Called by the water layer while it draws its mask. */
  shade(gl, m) {
    if (!this.prepare(m)) return;
    for (const [p, kind] of [[this.p.wallShade, 'wall'], [this.p.roofShade, 'roof']]) {
      p.use();
      gl.uniform1f(p.at.u_unit, UNIT); gl.uniform1f(p.at.u_year, world.year); gl.uniform1f(p.at.u_tall, this.tall * this.on); gl.uniform1f(p.at.u_on, this.on);
      gl.uniform2f(p.at.u_cast, -SUN[0] / SUN[2] * .9, -SUN[1] / SUN[2] * .9);
      this.each(gl, m, (have, matrix, s) => { this.set(gl, p.at, matrix, s, have); this.piece(gl, have, kind); });
    }
    gl.bindVertexArray(null);
  }

  piece(gl, have, kind) {
    gl.bindVertexArray(have[kind].vao);
    if (kind === 'wall') gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, have.corners);
    else gl.drawElements(gl.TRIANGLES, have.roof.count, gl.UNSIGNED_INT, 0);
  }

  render(gl, args) {
    if (!(this.on > 0)) return;
    const m = args.defaultProjectionData.mainMatrix;
    gl.enable(gl.DEPTH_TEST); gl.depthMask(true); gl.depthFunc(gl.LEQUAL);
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    for (const [p, kind] of [[this.p.wall, 'wall'], [this.p.roof, 'roof']]) {
      if (kind === 'wall') { gl.enable(gl.CULL_FACE); gl.cullFace(gl.BACK); gl.frontFace(gl.CCW); } else gl.disable(gl.CULL_FACE);
      const u = p.at;
      p.use();
      gl.uniform1f(u.u_unit, UNIT); gl.uniform1f(u.u_year, world.year); gl.uniform1f(u.u_tall, this.tall * this.on); gl.uniform1f(u.u_on, clamp(this.on * 1.6));
      gl.uniform3f(u.u_sun, ...SUN); gl.uniform3f(u.u_ink, ...world.ink); gl.uniform3f(u.u_haze, ...world.haze); gl.uniform1f(u.u_reach, this.reach);
      this.each(gl, m, (have, matrix, s) => {
        this.set(gl, u, matrix, s, have);
        gl.uniform2f(u.u_at, this.at[0] - s.x, this.at[1] - s.y);
        gl.uniform4f(u.u_focus, world.focus.x - s.x, world.focus.y - s.y, world.focus.r, world.focus.on * world.spot);
        this.piece(gl, have, kind);
      });
    }
    gl.disable(gl.CULL_FACE); gl.bindVertexArray(null);
  }
}

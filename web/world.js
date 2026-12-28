/* What every drawing layer shares: one flat frame around Chennai in metres, the moment in time that is shown,
   and small helpers for WebGL and for motion. */

const RAD = Math.PI / 180;
export const merc = (lon, lat) => [(lon + 180) / 360, (1 - Math.asinh(Math.tan(lat * RAD)) / Math.PI) / 2];
export const ORIGIN = merc(80.18, 13.02);
export const METRES = 40075016.686 * Math.cos(13.02 * RAD);          // metres in one map unit, here
/* Metres east and south of the origin. Small numbers, so 32-bit graphics keep them sharp. */
export const local = (lon, lat) => { const [x, y] = merc(lon, lat); return [(x - ORIGIN[0]) * METRES, (y - ORIGIN[1]) * METRES]; };

/* The map's own matrix takes map units; ours takes metres around `at` (metres in the local frame). */
export function matrixAt(m, at = [0, 0]) {
  const k = 1 / METRES, tx = ORIGIN[0] + at[0] * k, ty = ORIGIN[1] + at[1] * k, out = new Float64Array(16);
  for (let r = 0; r < 4; r++) {
    out[r] = m[r] * k; out[4 + r] = m[4 + r] * k; out[8 + r] = m[8 + r] * k;
    out[12 + r] = m[r] * tx + m[4 + r] * ty + m[12 + r];
  }
  return out;
}

/* From the screen back to the ground: the inverse of the matrix for points at height 0. */
export function groundFrom(m) {
  const a = m[0], b = m[4], c = m[12], d = m[1], e = m[5], f = m[13], g = m[3], h = m[7], i = m[15];
  const A = e * i - f * h, B = f * g - d * i, C = d * h - e * g, det = a * A + b * B + c * C;
  return new Float32Array([A, B, C, c * h - b * i, a * i - c * g, b * g - a * h, b * f - c * e, c * d - a * f, a * e - b * d].map(v => v / det));
}

/* A winter evening's sun over Chennai, low in the south-west: x east, y south, z up. */
export const SUN = [-.640, .545, .542];

/* One moment for the whole page. `year` is the time shown (FIRST to NOW), `clock` is seconds for things that just move.
   `film` is the time of the photo when it differs from `year`: a year, or {a, b, k} for photo a melting into photo b. */
export const FIRST = 2017.12, NOW = 2027.25;                          // a little past the newest season, so all of it is drawn
export const world = {
  year: NOW, film: null, clock: 0, calm: false, rest: false, busy: false, quality: 1, red: 1, heat: 1, spot: 1, ink: [.016, .040, .050], haze: [.115, .125, .135],
  focus: { x: 0, y: 0, r: 1e6, on: 0 }, sweep: { at: -1e6, on: 0 }, glow: 1, sea: 1, beams: 0, stars: 1, rise: 1, lights: 1,
  ripples: [], states: null,
};

/* The area we cover: engine/area.py in degrees, west south east north. */
export const EDGE = [80.0179, 12.7791, 80.3421, 13.261];
export const covers = (lat, lon) => lat > EDGE[1] && lat < EDGE[3] && lon > EDGE[0] && lon < EDGE[2];
export const yearOf = day => { const [y, m = 1, d = 1] = day.split('-'); return +y + (m - 1) / 12 + d / 365; };

/* ---- motion ---- */
export const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
export const mix = (a, b, k) => a + (b - a) * k;
export const ease = {
  out: k => 1 - (1 - k) ** 3, inOut: k => k < .5 ? 4 * k ** 3 : 1 - (2 - 2 * k) ** 3 / 2,
  soft: k => k * k * (3 - 2 * k), back: k => 1 + 2.2 * (k - 1) ** 3 + 1.2 * (k - 1) ** 2,
};

/* Runs `draw(0..1)` over `ms`. Returns a function that stops it. With motion switched off it jumps to the end. */
export function run(ms, draw, done, curve = ease.inOut) {
  if (world.calm || ms <= 0) { draw(1); done && done(); return () => {}; }
  let id, start;
  const step = now => {
    start ??= now;
    const k = clamp((now - start) / ms);
    draw(curve(k));
    if (k < 1) id = requestAnimationFrame(step); else if (done) done();
  };
  id = requestAnimationFrame(step);
  return () => cancelAnimationFrame(id);
}

/* ---- WebGL ---- */
export function program(gl, vertex, fragment, places = []) {
  const p = gl.createProgram();
  for (const [kind, text] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]]) {
    const s = gl.createShader(kind);
    gl.shaderSource(s, `#version 300 es\nprecision highp float;\nprecision highp int;\n${text}`);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) throw Error(gl.getShaderInfoLog(s));
    gl.attachShader(p, s);
  }
  places.forEach((name, i) => gl.bindAttribLocation(p, i, name));
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS) && !gl.isContextLost()) throw Error(gl.getProgramInfoLog(p));
  const at = {};
  for (let i = 0, n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS) || 0; i < n; i++) {
    const name = gl.getActiveUniform(p, i).name.replace('[0]', '');
    at[name] = gl.getUniformLocation(p, name);
  }
  return { use: () => gl.useProgram(p), at };
}

export function texture(gl, { width, height, data = null, format = 'RGBA8', wrap = 'CLAMP_TO_EDGE', filter = 'LINEAR', mip = false }) {
  const [base, type] = { RGBA8: ['RGBA', 'UNSIGNED_BYTE'], R8: ['RED', 'UNSIGNED_BYTE'] }[format], t = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, t);
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
  gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
  if (data && data.close !== undefined || data instanceof HTMLCanvasElement) gl.texImage2D(gl.TEXTURE_2D, 0, gl[format], gl[base], gl[type], data);
  else gl.texImage2D(gl.TEXTURE_2D, 0, gl[format], width, height, 0, gl[base], gl[type], data);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl[wrap]);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl[wrap]);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl[filter]);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mip ? gl.LINEAR_MIPMAP_LINEAR : gl[filter]);
  if (mip) gl.generateMipmap(gl.TEXTURE_2D);
  return t;
}

/* Vertex array from one tightly packed buffer. `parts`: [size, type, normalised, offset], in the order of `places`. */
export function mesh(gl, data, stride, parts, index) {
  const vao = gl.createVertexArray(), buffer = gl.createBuffer(), order = index && gl.createBuffer();
  gl.bindVertexArray(vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
  parts.forEach(([size, type, norm, offset], i) => { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, size, gl[type], norm, stride, offset); });
  if (order) { gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, order); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, index, gl.STATIC_DRAW); }
  gl.bindVertexArray(null);
  return { vao, count: index ? index.length : data.byteLength / stride, free() { gl.deleteVertexArray(vao); gl.deleteBuffer(buffer); if (order) gl.deleteBuffer(order); } };
}

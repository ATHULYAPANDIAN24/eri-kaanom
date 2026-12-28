/* Evening traffic: small warm lights that drift along the main roads. Pure atmosphere, not data.
   Every light runs along its own stretch of road and starts again; the next one is just arriving there,
   so together they look like one endless stream, and nothing has to be sent to the graphics chip again. */
import { world, local, METRES, matrixAt, program, mesh, clamp } from './world.js';

const STRETCH = 880, PARTS = 4;                                                // metres one light runs, in straight pieces
const LIGHT = [`in vec4 a_ab; in vec4 a_cd; in vec4 a_ef;                       // five points on the road, then a random number and the road's rank
uniform mat4 u_m; uniform vec2 u_at; uniform float u_go, u_on, u_px, u_reach, u_near; out float v_on;
void main() {
  float t = fract(u_go + a_ef.z) * ${PARTS}., k = fract(t);
  vec2 p = t < 1. ? mix(a_ab.xy, a_ab.zw, k) : t < 2. ? mix(a_ab.zw, a_cd.xy, k) : t < 3. ? mix(a_cd.xy, a_cd.zw, k) : mix(a_cd.zw, a_ef.xy, k);
  gl_Position = u_m * vec4(p, 0., 1.);
  float far = length(p - u_at) / u_reach;
  gl_PointSize = (a_ef.w < 1.5 ? 4.6 : 3.8) * u_px * mix(1.25, .75, clamp(far * 1.6, 0., 1.)) * u_near;
  v_on = u_on * (1. - smoothstep(.34, .9, far)) * (.35 + .65 * fract(a_ef.z * 97.)) * (a_ef.w < 1.5 ? 1. : .72);
}`, `in float v_on; out vec4 o;
void main() { float d = length(gl_PointCoord - .5) * 2., k = exp(-d * d * 4.5); o = vec4((vec3(1., .74, .40) * k + vec3(.55, .50, .40) * k * k * k) * v_on, 0.); }`];

/* Road lines -> stretches of equal length, every one cut into straight pieces. */
export function stretches(roads) {
  const out = [];
  roads.features.forEach((f, road) => {
    for (const line of f.geometry.type === 'LineString' ? [f.geometry.coordinates] : f.geometry.coordinates) {
      const at = line.map(c => local(...c)), long = [0];
      for (let i = 1; i < at.length; i++) long.push(long[i - 1] + Math.hypot(at[i][0] - at[i - 1][0], at[i][1] - at[i - 1][1]));
      const n = Math.floor(long.at(-1) / STRETCH);
      if (!n) continue;
      let i = 1;
      const spots = Array.from({ length: n * PARTS + 1 }, (_, j) => {
        const want = j / (n * PARTS) * long.at(-1);
        while (i < long.length - 1 && long[i] < want) i++;
        const k = (want - long[i - 1]) / (long[i] - long[i - 1] || 1);
        return [at[i - 1][0] + (at[i][0] - at[i - 1][0]) * k, at[i - 1][1] + (at[i][1] - at[i - 1][1]) * k];
      });
      const start = Math.abs(Math.sin(road * 78.233 + line.length) * 43758.5453) % 1;                  // the same for a whole road: that makes the stream
      for (let s = 0; s < n; s++) out.push(...spots.slice(s * PARTS, (s + 1) * PARTS + 1).flat(), start, f.properties.rank || 3);
    }
  });
  return new Float32Array(out);
}

export class Lights {
  id = 'lights'; type = 'custom'; renderingMode = '2d';
  constructor(roads) { this.data = stretches(roads); this.go = 0; this.last = 0; }

  onAdd(map, gl) {
    this.map = map;
    this.p = program(gl, ...LIGHT, ['a_ab', 'a_cd', 'a_ef']);
    this.cars = mesh(gl, this.data, 48, [[4, 'FLOAT', false, 0], [4, 'FLOAT', false, 16], [4, 'FLOAT', false, 32]]);
  }

  render(gl, args) {
    const zoom = this.map.getZoom(), box = this.map.getContainer(), mpp = METRES / (512 * 2 ** zoom), on = world.lights * clamp((15.2 - zoom) / 1.2);
    this.go = (this.go + clamp(world.clock - this.last, 0, .1) * 9 * mpp / STRETCH) % 1;                // the same speed on the screen at every height
    this.last = world.clock;
    if (on <= .01 || world.quality < .6) return;
    const c = this.map.getCenter(), { use, at } = this.p, px = gl.canvas.width / box.clientWidth;
    use();
    gl.disable(gl.DEPTH_TEST); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.uniformMatrix4fv(at.u_m, false, new Float32Array(matrixAt(args.defaultProjectionData.mainMatrix)));
    gl.uniform2f(at.u_at, ...local(c.lng, c.lat)); gl.uniform1f(at.u_go, this.go); gl.uniform1f(at.u_on, on); gl.uniform1f(at.u_px, px);
    gl.uniform1f(at.u_reach, mpp * Math.hypot(box.clientWidth, box.clientHeight) * 3.2); gl.uniform1f(at.u_near, 1 + clamp((zoom - 12) / 3) * .8);
    gl.bindVertexArray(this.cars.vao); gl.drawArrays(gl.POINTS, 0, this.cars.count); gl.bindVertexArray(null);
  }
}

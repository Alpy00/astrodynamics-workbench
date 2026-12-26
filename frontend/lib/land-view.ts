// Display only: draws the land around a ground station as a solid model, true to scale. Heights and directions come from the API.
type Vec = number[];
export interface Land { half_width_km: number; heights_m: (number | null)[][] }
export interface SkyPath { azimuth_deg: number[]; elevation_deg: number[]; colors: string[] }
export interface LandCamera { eye: Vec; right: Vec; up: Vec; toward: Vec; focal: number; centre: [number, number]; width: number; height: number; ratio: number; haze: boolean }
export interface LandModel { ground: number; low: number; high: number; half: number; sea: boolean; contour: number; vertices: Float32Array<ArrayBuffer>; indices: Uint32Array<ArrayBuffer>; heightAt: (east: number, north: number) => number }

/** Radius of the sky drawn above the land, in half widths of the land. */
export const SKY = 1.02;
/** Place, direction of the surface, then height, sunlight, open sky and kind: 0 land, 1 sea, 2 wall, 3 rod. */
const FLOATS = 10;
const LIGHT = [-0.52, 0.5, 0.69];
/** The colours run over at least this many metres, so low hills do not look like snowy peaks. */
const LEAST_RANGE_M = 1500;

/** East, north and up of a direction in the sky. */
export function skyward(azimuth: number, elevation: number): Vec {
  const [a, e] = [azimuth * Math.PI / 180, elevation * Math.PI / 180];
  return [Math.cos(e) * Math.sin(a), Math.cos(e) * Math.cos(a), Math.sin(e)];
}

/** Turn a square of heights into a surface with walls, shadows and shaded valleys. Null where the map holds only sea. */
export function modelLand(land: Land): LandModel | null {
  const rows = land.heights_m, count = rows.length, half = land.half_width_km, cell = 2 * half / (count - 1), middle = (count - 1) / 2;
  const heights = new Float32Array(count * count), wet = new Uint8Array(count * count);
  let low = Infinity, high = -Infinity, dry = 0;
  rows.forEach((row, y) => row.forEach((value, x) => {
    const at = y * count + x;
    heights[at] = value ?? 0; wet[at] = value === null ? 1 : 0;
    if (value !== null) dry += 1;
    low = Math.min(low, heights[at]); high = Math.max(high, heights[at]);
  }));
  if (dry < 0.01 * count * count) return null;
  const ground = heights[middle * count + middle];
  const z = (x: number, y: number) => (heights[Math.max(0, Math.min(count - 1, y)) * count + Math.max(0, Math.min(count - 1, x))] - ground) / 1000;
  const smooth = (x: number, y: number) => {
    const [i, j] = [Math.floor(x), Math.floor(y)], [u, v] = [x - i, y - j];
    return (z(i, j) * (1 - u) + z(i + 1, j) * u) * (1 - v) + (z(i, j + 1) * (1 - u) + z(i + 1, j + 1) * u) * v;
  };
  const flat = Math.hypot(LIGHT[0], LIGHT[1]), sun = LIGHT[2] / flat, [sx, sy] = [LIGHT[0] / flat, -LIGHT[1] / flat], roof = (high - ground) / 1000;
  const lightAt = (x: number, y: number) => {
    const here = z(x, y);
    let clear = 1, open = 0;
    for (let step = 1; step < 60; step += 1) {
      const height = here + step * cell * sun;
      if (height > roof) break;
      clear = Math.min(clear, 0.5 + (height - smooth(x + sx * step, y + sy * step)) / (step * cell) * 5);
    }
    for (let side = 0; side < 8; side += 1) {
      const [dx, dy] = [Math.cos(side * Math.PI / 4), Math.sin(side * Math.PI / 4)];
      let steepest = 0;
      for (const step of [1, 2, 4, 8, 14]) steepest = Math.max(steepest, (smooth(x + dx * step, y + dy * step) - here) / (step * cell));
      open += 1 - steepest / Math.hypot(1, steepest);
    }
    return [Math.max(0, Math.min(1, clear)), open / 8];
  };
  const wall = 4 * count, vertices = new Float32Array((count * count + 2 * wall) * FLOATS), indices: number[] = [];
  const put = (at: number, x: number, y: number, up: number, normal: Vec, height: number, light: number[], kind: number) =>
    vertices.set([(x - middle) * cell, (middle - y) * cell, up, ...normal, height, ...light, kind], at * FLOATS);
  for (let y = 0; y < count; y += 1) for (let x = 0; x < count; x += 1) {
    const at = y * count + x, [dx, dy] = [(z(x + 1, y) - z(x - 1, y)) / (2 * cell), (z(x, y - 1) - z(x, y + 1)) / (2 * cell)], size = Math.hypot(dx, dy, 1);
    put(at, x, y, z(x, y), [-dx / size, -dy / size, 1 / size], heights[at], lightAt(x, y), wet[at]);
    if (x < count - 1 && y < count - 1) {
      // Split each cell along the diagonal with the smaller step, so ridges stay sharp.
      const [a, b, c, d] = [at, at + 1, at + count, at + count + 1];
      if (Math.abs(heights[a] - heights[d]) < Math.abs(heights[b] - heights[c])) indices.push(a, c, d, a, d, b); else indices.push(a, c, b, b, c, d);
    }
  }
  const floor = (low - ground) / 1000 - half * 0.07, last = count - 1;
  const sides: [(step: number) => [number, number], Vec][] = [[(s) => [s, 0], [0, 1, 0]], [(s) => [last, s], [1, 0, 0]], [(s) => [last - s, last], [0, -1, 0]], [(s) => [0, last - s], [-1, 0, 0]]];
  let next = count * count;
  for (const [edge, normal] of sides) for (let step = 0; step < count; step += 1) {
    const [x, y] = edge(step);
    put(next, x, y, z(x, y), normal, 1, [1, 1], 2);
    put(next + 1, x, y, floor, normal, 0, [1, 1], 2);
    if (step < last) indices.push(next, next + 2, next + 1, next + 1, next + 2, next + 3);
    next += 2;
  }
  const range = high - low;
  return { ground, low, high, half, sea: dry < count * count, contour: [10, 20, 50, 100, 200].find((step) => range / step <= 26) ?? 500, vertices, indices: new Uint32Array(indices),
    heightAt: (east, north) => smooth(middle + east / cell, middle - north / cell) * 1000 + ground };
}

const VERTEX = `#version 300 es
in vec3 place, normal;
in vec4 about;
uniform vec3 eye, right, up, toward;
uniform vec2 lens, shift;
uniform float haze;
out vec3 n, at;
out vec4 facts;
flat out float kind;
void main() {
  vec3 spot = place;
  // At the dish the nearest 500 m stay below the eye, as in the calculation, which leaves them out.
  if (haze > 0. && about.w < 1.5 && length(place.xy) < .55) spot.z = min(place.z, eye.z - .02);
  vec3 p = spot - eye;
  float depth = -dot(p, toward);
  const float near = .03, far = 400.;
  gl_Position = vec4(vec2(dot(p, right), dot(p, up)) * lens + shift * depth, depth * (far + near) / (far - near) - 2. * far * near / (far - near), depth);
  n = normal; at = spot; facts = about; kind = about.w;
}`;
const FRAGMENT = `#version 300 es
precision highp float;
in vec3 n, at;
in vec4 facts;
flat in float kind;
uniform vec3 eye, light;
uniform float low, range, contour, haze;
out vec4 color;
vec3 tint(float t) {
  vec3 c = mix(vec3(.33, .46, .34), vec3(.56, .60, .41), smoothstep(0., .28, t));
  c = mix(c, vec3(.60, .49, .37), smoothstep(.25, .52, t));
  c = mix(c, vec3(.60, .57, .55), smoothstep(.5, .72, t));
  return mix(c, vec3(.93, .95, .98), smoothstep(.7, .92, t));
}
void main() {
  vec3 m = normalize(n), c;
  if (haze > 0. && kind > 1.5 && kind < 2.5) discard;
  if (kind > 2.5) c = n;
  else if (kind > 1.5) c = mix(vec3(.085, .105, .17), vec3(.19, .225, .34), facts.x) * (.78 + .22 * abs(m.x));
  else {
    float open = facts.z, lit = clamp(dot(m, light), 0., 1.) * facts.y;
    c = tint((facts.x - low) / range);
    c = mix(c, vec3(.47, .43, .41), smoothstep(.1, .34, 1. - m.z) * .6);
    c *= .2 + .42 * open * open + .9 * lit + haze * 6.;
    float level = facts.x / contour, wide = fwidth(level), gap = abs(fract(level - .5) - .5) / max(wide, 1e-4);
    bool fifth = abs(fract(level / 5. + .5) - .5) < .12;
    c *= 1. - (1. - smoothstep(.5, 1.3, gap)) * (fifth ? .42 : .2) * (1. - smoothstep(.25, .6, wide)) * step(.001, 1. - m.z);
    c = mix(c, vec3(.10, .23, .39), smoothstep(.45, .55, facts.w));
  }
  if (haze > 0. && kind < 2.5) c = mix(c, vec3(.36, .45, .62), 1. - exp(-distance(eye, at) * haze));
  color = vec4(c, 1.);
}`;

interface Engine { canvas: HTMLCanvasElement; gl: WebGL2RenderingContext; at: (name: string) => WebGLUniformLocation | null; land: Shape; lines: Shape; model: LandModel | null }
interface Shape { array: WebGLVertexArrayObject; points: WebGLBuffer; order: WebGLBuffer; count: number }
let engine: Engine | null | undefined;

function start(): Engine | null {
  const canvas = document.createElement("canvas");
  const gl = canvas.getContext("webgl2", { alpha: true, premultipliedAlpha: true, antialias: true });
  if (!gl) return null;
  const program = gl.createProgram();
  for (const [type, source] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]] as const) {
    const shader = gl.createShader(type);
    if (!shader) return null;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null;
  gl.useProgram(program);
  gl.enable(gl.DEPTH_TEST);
  const shape = (): Shape => {
    const [array, points, order] = [gl.createVertexArray(), gl.createBuffer(), gl.createBuffer()];
    gl.bindVertexArray(array);
    gl.bindBuffer(gl.ARRAY_BUFFER, points);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, order);
    ["place", "normal", "about"].forEach((name, index) => {
      const slot = gl.getAttribLocation(program, name);
      gl.enableVertexAttribArray(slot);
      gl.vertexAttribPointer(slot, index < 2 ? 3 : 4, gl.FLOAT, false, FLOATS * 4, index * 12);
    });
    return { array, points, order, count: 0 };
  };
  canvas.addEventListener("webglcontextlost", () => { engine = undefined; }, { once: true });
  return { canvas, gl, at: (name) => gl.getUniformLocation(program, name), land: shape(), lines: shape(), model: null };
}

function fill(gl: WebGL2RenderingContext, shape: Shape, vertices: Float32Array<ArrayBuffer>, indices: Uint32Array<ArrayBuffer>) {
  gl.bindVertexArray(shape.array);
  gl.bindBuffer(gl.ARRAY_BUFFER, shape.points);
  gl.bufferData(gl.ARRAY_BUFFER, vertices, gl.DYNAMIC_DRAW);
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indices, gl.DYNAMIC_DRAW);
  shape.count = indices.length;
}

export interface Rod { from: Vec; to: Vec; color: string; radius: number }
/** Six-sided rods, so that hills can cover them. */
function rods(items: Rod[]) {
  const vertices: number[] = [], indices: number[] = [];
  for (const { from, to, color, radius } of items) {
    const along = to.map((value, axis) => value - from[axis]), size = Math.hypot(...along) || 1, [x, y, z] = along.map((value) => value / size);
    const level = Math.hypot(x, y) || 1, side = Math.hypot(x, y) > 1e-6 ? [y / level, -x / level, 0] : [1, 0, 0], top = [side[1] * z - side[2] * y, side[2] * x - side[0] * z, side[0] * y - side[1] * x];
    const paint = [1, 3, 5].map((start) => parseInt(color.slice(start, start + 2), 16) / 255), first = vertices.length / FLOATS;
    for (let corner = 0; corner < 6; corner += 1) {
      const [u, v] = [Math.cos(corner * Math.PI / 3) * radius, Math.sin(corner * Math.PI / 3) * radius];
      for (const end of [from, to]) vertices.push(...end.map((value, axis) => value + side[axis] * u + top[axis] * v), ...paint, 0, 0, 0, 3);
      const [a, b] = [first + 2 * corner, first + 2 * ((corner + 1) % 6)];
      indices.push(a, a + 1, b, b, a + 1, b + 1);
    }
  }
  return [new Float32Array(vertices), new Uint32Array(indices)] as const;
}

/** Paint the land and the rods. False without WebGL. */
export function drawLand(ctx: CanvasRenderingContext2D, model: LandModel, camera: LandCamera, items: Rod[]): boolean {
  if (engine === undefined) engine = start();
  if (!engine) return false;
  const { canvas, gl, at } = engine, { width, height, ratio, focal, centre } = camera;
  const [w, h] = [Math.ceil(width * ratio), Math.ceil(height * ratio)];
  if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
  gl.viewport(0, 0, w, h);
  gl.clearColor(0, 0, 0, 0);
  gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
  if (engine.model !== model) { fill(gl, engine.land, model.vertices, model.indices); engine.model = model; }
  fill(gl, engine.lines, ...rods(items));
  for (const name of ["eye", "right", "up", "toward"] as const) gl.uniform3fv(at(name), camera[name]);
  gl.uniform3fv(at("light"), LIGHT);
  gl.uniform2f(at("lens"), 2 * focal / width, 2 * focal / height);
  gl.uniform2f(at("shift"), 2 * centre[0] / width - 1, 1 - 2 * centre[1] / height);
  gl.uniform1f(at("low"), model.low);
  gl.uniform1f(at("range"), Math.max(LEAST_RANGE_M, model.high - model.low));
  gl.uniform1f(at("contour"), model.contour);
  gl.uniform1f(at("haze"), camera.haze ? 0.035 : 0);
  for (const shape of [engine.land, engine.lines]) if (shape.count) { gl.bindVertexArray(shape.array); gl.drawElements(gl.TRIANGLES, shape.count, gl.UNSIGNED_INT, 0); }
  ctx.drawImage(canvas, 0, 0, width, height);
  return true;
}

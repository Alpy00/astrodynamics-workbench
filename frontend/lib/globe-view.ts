// Display only: ray-casts textured globes for the 3D views. Positions and light directions come from the API.
import type { BodyTextureKind } from "@/lib/body-presets";
import { loadSurface, type Texture } from "@/lib/globe";
import { bodyPixels, SPHERE_HEIGHT, SPHERE_WIDTH } from "@/lib/sphere";

type Vec = number[];
export interface GlobePicture {
  kind: BodyTextureKind;
  /** Camera position relative to the globe centre, measured in globe radii, scene axes. */
  eye: Vec;
  right: Vec; up: Vec; toward: Vec;
  /** Focal length and image centre in CSS pixels. */
  focal: number; centre: [number, number];
  width: number; height: number; ratio: number;
  /** Body-fixed to scene rotation, row-major. Identity when absent. */
  rotation?: number[];
  /** Unit vector from the body to its light, scene axes. */
  light: Vec;
  /** 0 keeps the night side black. */
  ambient: number;
}

const VERTEX = `#version 300 es
void main() { vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2); gl_Position = vec4(p * 2. - 1., 0., 1.); }`;
const FRAGMENT = `#version 300 es
precision highp float;
uniform vec3 eye, right, up, toward, light, air;
uniform vec2 centre;
uniform float focal, pixel, ambient, dusty;
uniform sampler2D map;
out vec4 color;
const float PI = 3.14159265358979;
void main() {
  vec2 s = (gl_FragCoord.xy * pixel - centre) / focal;
  vec3 ray = normalize(right * s.x + up * s.y - toward);
  float along = -dot(eye, ray);
  vec3 nearest = eye + along * ray;
  float inside = 1. - dot(nearest, nearest);
  float cover = clamp(inside / max(fwidth(inside), 1e-7) + .5, 0., 1.);
  vec3 n = normalize(nearest - sqrt(max(inside, 0.)) * ray);
  float lon = atan(n.y, n.x) / (2. * PI) + .5;
  float turned = fract(lon + .5) - .5;
  vec2 at = vec2(fwidth(lon) <= fwidth(turned) + 1e-5 ? lon : turned, .5 - asin(clamp(n.z, -1., 1.)) / PI);
  vec3 ground = texture(map, at).rgb;
  // The Blue Marble oceans are almost black on a screen; lift the dark end only.
  if (air.b > .99) ground = pow(ground, vec3(.78)) * 1.04 + vec3(0., .012, .03);
  float sun = dot(n, light), facing = max(dot(n, -ray), 0.);
  float shade;
  if (dusty > .5) shade = min(1.2, sun > 0. ? 1.85 * sun / (sun + max(facing, .05)) : 0.) * (1. - ambient) + ambient;
  else shade = ambient + (1.12 - ambient) * smoothstep(-.06, .12, sun) * (.24 + .84 * max(sun, 0.));
  float day = smoothstep(-.3, .35, sun);
  vec3 lit = ground * shade + air * pow(1. - facing, 3.5) * .55 * (day + ambient * .5);
  float miss = max(sqrt(max(1. - inside, 0.)) - 1., 0.);
  float halo = length(air) > 0. && along > 0. ? exp(-miss * 42.) * .5 * (smoothstep(-.35, .3, dot(normalize(nearest), light)) + ambient * .4) : 0.;
  if (along <= 0.) cover = 0.;
  color = vec4(lit * cover + air * halo * (1. - cover), cover + halo * (1. - cover) * .6);
}`;

const AIR: Partial<Record<BodyTextureKind, Vec>> = { earth: [0.42, 0.68, 1], venus: [0.95, 0.85, 0.6], mars: [0.85, 0.55, 0.4], uranus: [0.6, 0.85, 0.9], neptune: [0.4, 0.55, 0.95] };
const LARGE: Partial<Record<BodyTextureKind, string>> = { moon: "/textures/moon-lroc-4k.jpg", earth: "/textures/earth-blue-marble.jpg" };
/** A sharper map, fetched only when the camera comes close to the ground. */
const FINE: Partial<Record<BodyTextureKind, string>> = { earth: "/textures/earth-blue-marble-5k.jpg" };

interface Engine { canvas: HTMLCanvasElement; gl: WebGL2RenderingContext; at: (name: string) => WebGLUniformLocation | null; maps: Map<string, WebGLTexture> }
let engine: Engine | null | undefined;
const listeners = new Set<() => void>();
/** Runs when a surface map arrives, so a still view can repaint. */
export function onSurfaceReady(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
const announce = () => listeners.forEach((listener) => listener());

function start(): Engine | null {
  const canvas = document.createElement("canvas");
  const gl = canvas.getContext("webgl2", { alpha: true, premultipliedAlpha: true, antialias: false });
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
  gl.bindVertexArray(gl.createVertexArray());
  gl.enable(gl.SCISSOR_TEST);
  canvas.addEventListener("webglcontextlost", () => { engine = undefined; asked.clear(); }, { once: true });
  return { canvas, gl, at: (name) => gl.getUniformLocation(program, name), maps: new Map() };
}

function upload({ gl, maps }: Engine, key: string, source: TexImageSource) {
  const texture = maps.get(key) ?? gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
  gl.generateMipmap(gl.TEXTURE_2D);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  const sharp = gl.getExtension("EXT_texture_filter_anisotropic");
  if (sharp) gl.texParameterf(gl.TEXTURE_2D, sharp.TEXTURE_MAX_ANISOTROPY_EXT, 8);
  maps.set(key, texture);
}

const asked = new Set<string>();
/** The map for a body. A plain stand-in is used until the photograph has loaded. */
function bind(current: Engine, kind: BodyTextureKind, close: boolean) {
  const { gl, maps } = current;
  if (!maps.has(kind)) {
    upload(current, kind, new ImageData(new Uint8ClampedArray(bodyPixels(kind)), SPHERE_WIDTH, SPHERE_HEIGHT));
    const large = LARGE[kind];
    if (large) {
      const image = new Image();
      image.onload = () => { if (engine === current) { upload(current, kind, image); announce(); } };
      image.src = large;
    }
  }
  const fine = close ? FINE[kind] : undefined;
  if (fine && !asked.has(kind)) {
    asked.add(kind);
    const image = new Image();
    image.onload = () => { if (engine === current) { upload(current, `${kind}-fine`, image); announce(); } };
    image.src = fine;
  }
  gl.bindTexture(gl.TEXTURE_2D, (close && maps.get(`${kind}-fine`)) || (maps.get(kind) ?? null));
}

const inner = (a: Vec, b: Vec) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
/** Scene vector to body-fixed axes: the transpose of `rotation`. */
function intoBody(rotation: number[] | undefined, v: Vec): Vec {
  if (!rotation) return v;
  return [0, 1, 2].map((axis) => rotation[axis] * v[0] + rotation[3 + axis] * v[1] + rotation[6 + axis] * v[2]);
}

/** Pixel box that holds the globe and its halo, clipped to the view. Null when it is out of sight. */
function box(picture: GlobePicture): [number, number, number, number] | null {
  const { eye, right, up, toward, focal, centre, width, height } = picture;
  const distance = inner(eye, toward);
  const range = Math.hypot(eye[0], eye[1], eye[2]);
  if (range < 1.6) return [0, 0, width, height];
  if (distance <= 0) return null;
  const x = centre[0] - inner(eye, right) / distance * focal, y = centre[1] + inner(eye, up) / distance * focal;
  const reach = 1.35 * focal * 1.12 / Math.sqrt(Math.max(range * range - 1.25, 0.2)) * Math.max(1, range / distance) + 2;
  const [left, top, end, bottom] = [Math.max(0, x - reach), Math.max(0, y - reach), Math.min(width, x + reach), Math.min(height, y + reach)];
  return end > left && bottom > top ? [left, top, end - left, bottom - top] : null;
}

export function drawGlobe(ctx: CanvasRenderingContext2D, picture: GlobePicture) {
  const area = box(picture);
  if (!area) return;
  if (engine === undefined) engine = start();
  if (engine) drawWithGraphics(ctx, picture, area, engine);
  else drawByHand(ctx, picture, area);
}

function drawWithGraphics(ctx: CanvasRenderingContext2D, picture: GlobePicture, area: number[], current: Engine) {
  const { canvas, gl, at } = current;
  const { ratio, height, width, kind, rotation } = picture;
  const [w, h] = [Math.ceil(width * ratio), Math.ceil(height * ratio)];
  if (canvas.width < w || canvas.height < h) { canvas.width = Math.max(canvas.width, w); canvas.height = Math.max(canvas.height, h); }
  const [left, top, wide, tall] = area.map((value) => value * ratio);
  const [x0, y0] = [Math.floor(left), Math.floor(h - top - tall)];
  const [dx, dy] = [Math.min(w - x0, Math.ceil(wide) + 1), Math.min(h - y0, Math.ceil(tall) + 1)];
  gl.viewport(0, 0, w, h);
  gl.scissor(x0, Math.max(0, y0), dx, dy);
  gl.clearColor(0, 0, 0, 0);
  gl.clear(gl.COLOR_BUFFER_BIT);
  // Pixels per map cell of the normal map, straight below the camera.
  const range = Math.hypot(...picture.eye);
  bind(current, kind, picture.focal / Math.max(range - 1, 1e-4) * ratio > 1100);
  for (const name of ["eye", "right", "up", "toward", "light"] as const) gl.uniform3fv(at(name), intoBody(rotation, picture[name]));
  gl.uniform3fv(at("air"), AIR[kind] ?? [0, 0, 0]);
  gl.uniform2f(at("centre"), picture.centre[0], h / ratio - picture.centre[1]);
  gl.uniform1f(at("focal"), picture.focal);
  gl.uniform1f(at("pixel"), 1 / ratio);
  gl.uniform1f(at("ambient"), picture.ambient);
  gl.uniform1f(at("dusty"), kind === "moon" || kind === "mercury" ? 1 : 0);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
  const source = [x0, canvas.height - Math.max(0, y0) - dy, dx, dy] as const;
  ctx.drawImage(canvas, ...source, x0 / ratio, (h - Math.max(0, y0) - dy) / ratio, dx / ratio, dy / ratio);
}

// ---------------------------------------------------------------- without WebGL
let easel: HTMLCanvasElement | null = null;
const photographs = new Map<BodyTextureKind, Texture>();

function photograph(kind: BodyTextureKind): Texture {
  const known = photographs.get(kind);
  if (known) return known;
  const plain = { width: SPHERE_WIDTH, height: SPHERE_HEIGHT, data: bodyPixels(kind) as Texture["data"] };
  photographs.set(kind, plain);
  if (kind === "earth" || kind === "moon") void loadSurface(kind).then((levels) => { photographs.set(kind, levels[0]); announce(); }, () => undefined);
  return plain;
}

/** The same picture computed on the processor, at a coarser grid. */
function drawByHand(ctx: CanvasRenderingContext2D, picture: GlobePicture, [left, top, wide, tall]: number[]) {
  const step = Math.max(1, Math.sqrt(wide * tall / 130_000));
  const [w, h] = [Math.max(2, Math.round(wide / step)), Math.max(2, Math.round(tall / step))];
  easel ??= document.createElement("canvas");
  easel.width = w;
  easel.height = h;
  const paper = easel.getContext("2d");
  if (!paper) return;
  const image = paper.createImageData(w, h);
  const { data, width, height } = photograph(picture.kind);
  const [eye, right, up, toward, light] = [picture.eye, picture.right, picture.up, picture.toward, picture.light].map((v) => intoBody(picture.rotation, v));
  const dusty = picture.kind === "moon" || picture.kind === "mercury";
  for (let row = 0; row < h; row += 1) for (let column = 0; column < w; column += 1) {
    const sx = (left + (column + 0.5) * wide / w - picture.centre[0]) / picture.focal;
    const sy = (picture.centre[1] - top - (row + 0.5) * tall / h) / picture.focal;
    const size = Math.sqrt(1 + sx * sx + sy * sy);
    const ray = [0, 1, 2].map((axis) => (right[axis] * sx + up[axis] * sy - toward[axis]) / size);
    const along = -inner(eye, ray);
    if (along <= 0) continue;
    const near = [0, 1, 2].map((axis) => eye[axis] + along * ray[axis]);
    const inside = 1 - inner(near, near);
    if (inside <= 0) continue;
    const depth = Math.sqrt(inside);
    const n = near.map((value, axis) => value - depth * ray[axis]);
    const sun = inner(n, light), facing = Math.max(0.05, -inner(n, ray));
    const shade = dusty ? Math.min(1.2, sun > 0 ? 1.85 * sun / (sun + facing) : 0) * (1 - picture.ambient) + picture.ambient
      : picture.ambient + (1.12 - picture.ambient) * Math.max(0, Math.min(1, (sun + 0.06) / 0.18)) * (0.24 + 0.84 * Math.max(sun, 0));
    const tx = Math.min(width - 1, Math.floor((Math.atan2(n[1], n[0]) / (2 * Math.PI) + 0.5) * width));
    const ty = Math.min(height - 1, Math.floor((0.5 - Math.asin(Math.max(-1, Math.min(1, n[2]))) / Math.PI) * height));
    const [from, to] = [4 * (ty * width + tx), 4 * (row * w + column)];
    for (let channel = 0; channel < 3; channel += 1) image.data[to + channel] = data[from + channel] * shade;
    image.data[to + 3] = 255;
  }
  paper.putImageData(image, 0, 0);
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(easel, left, top, wide, tall);
}

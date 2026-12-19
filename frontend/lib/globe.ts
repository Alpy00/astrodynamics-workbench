// Display only: paints textured, sunlit globes and maps from orientations the API supplies.
// No ephemeris or orientation model lives here; matrices arrive ready-made.

export type Vec = number[];
export interface Texture { width: number; height: number; data: Uint8ClampedArray<ArrayBuffer> }
export interface View { right: Vec; up: Vec; toward: Vec }
export type Surface = "earth" | "moon";

const SOURCES: Record<Surface, string> = { earth: "/textures/earth-blue-marble.jpg", moon: "/textures/moon-lroc.jpg" };
const FALLBACK: Record<Surface, number[]> = { earth: [38, 84, 140], moon: [150, 148, 144] };
const requests = new Map<Surface, Promise<Texture[]>>();
const loaded = new Map<Surface, Texture[]>();

export const dot = (a: Vec, b: Vec) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const norm = (a: Vec) => Math.hypot(a[0], a[1], a[2]);
export const unit = (a: Vec) => { const n = norm(a) || 1; return [a[0] / n, a[1] / n, a[2] / n]; };
export const cross = (a: Vec, b: Vec) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

/** Box-filter a texture to half size, so small globes do not shimmer. */
function half(texture: Texture): Texture {
  const width = texture.width >> 1, height = texture.height >> 1;
  const data = new Uint8ClampedArray(width * height * 4);
  const source = texture.data, stride = texture.width * 4;
  for (let row = 0; row < height; row += 1) {
    for (let column = 0; column < width; column += 1) {
      const a = (row * 2) * stride + column * 8, b = a + stride, target = (row * width + column) * 4;
      for (let channel = 0; channel < 3; channel += 1) {
        data[target + channel] = (source[a + channel] + source[a + 4 + channel] + source[b + channel] + source[b + 4 + channel]) / 4;
      }
      data[target + 3] = 255;
    }
  }
  return { width, height, data };
}

/** Load a surface map once; resolves to its mip levels, largest first. */
export function loadSurface(surface: Surface): Promise<Texture[]> {
  let request = requests.get(surface);
  if (!request) {
    request = new Promise<Texture[]>((resolve, reject) => {
      const image = new Image();
      image.decoding = "async";
      image.onload = () => {
        const canvas = document.createElement("canvas");
        canvas.width = image.naturalWidth;
        canvas.height = image.naturalHeight;
        const ctx = canvas.getContext("2d", { willReadFrequently: true });
        if (!ctx) { reject(new Error("Canvas unavailable")); return; }
        ctx.drawImage(image, 0, 0);
        const levels = [{ width: canvas.width, height: canvas.height, data: ctx.getImageData(0, 0, canvas.width, canvas.height).data }];
        while (levels[levels.length - 1].width > 256) levels.push(half(levels[levels.length - 1]));
        loaded.set(surface, levels);
        resolve(levels);
      };
      image.onerror = () => reject(new Error(`Surface map unavailable: ${surface}`));
      image.src = SOURCES[surface];
    });
    requests.set(surface, request);
  }
  return request;
}

function level(surface: Surface, diameter: number): Texture | null {
  const levels = loaded.get(surface);
  if (!levels) return null;
  // About two texels per screen pixel around the equator.
  const wanted = Math.PI * diameter * 2;
  let chosen = levels[0];
  for (const candidate of levels) if (candidate.width >= wanted) chosen = candidate;
  return chosen;
}

interface Scratch { canvas: HTMLCanvasElement; image: ImageData | null }
const scratch = new Map<string, Scratch>();

/**
 * Paint a sunlit globe into a reusable offscreen canvas and return it.
 * `rotation` is the 3×3 body-fixed → scene matrix (row-major); `sun` points from the body to the
 * Sun in scene axes. Earth uses Lambert shading; the Moon uses the Lommel–Seeliger law, which is
 * why a full Moon looks evenly bright out to its edge.
 */
export function paintGlobe(key: string, surface: Surface, diameter: number, view: View, rotation: number[], sun: Vec): HTMLCanvasElement | null {
  const size = Math.max(2, Math.round(diameter));
  let entry = scratch.get(key);
  if (!entry) { entry = { canvas: document.createElement("canvas"), image: null }; scratch.set(key, entry); }
  const { canvas } = entry;
  if (canvas.width !== size) { canvas.width = size; canvas.height = size; entry.image = null; }
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  const image = entry.image ?? ctx.createImageData(size, size);
  entry.image = image;
  const pixels = image.data;
  pixels.fill(0);
  const texture = level(surface, size);
  const fallback = FALLBACK[surface];
  const { right, up, toward } = view;
  const r = rotation;
  // Body-frame components of the screen axes, so the inner loop needs no matrix product.
  const bodyAxis = (axis: Vec) => [0, 1, 2].map((i) => r[i] * axis[0] + r[3 + i] * axis[1] + r[6 + i] * axis[2]);
  const [bx, by, bz] = [bodyAxis(right), bodyAxis(up), bodyAxis(toward)];
  const [sx, sy, sz] = [dot(right, sun), dot(up, sun), dot(toward, sun)];
  const moon = surface === "moon";
  const half = size / 2, radius = half - 0.5;
  const width = texture?.width ?? 1, height = texture?.height ?? 1, data = texture?.data;
  for (let row = 0; row < size; row += 1) {
    const v = (half - row - 0.5) / radius;
    for (let column = 0; column < size; column += 1) {
      const u = (column + 0.5 - half) / radius;
      const inside = 1 - u * u - v * v;
      if (inside <= -0.03) continue;
      const w = Math.sqrt(Math.max(0, inside));
      const x = u * bx[0] + v * by[0] + w * bz[0];
      const y = u * bx[1] + v * by[1] + w * bz[1];
      const z = u * bx[2] + v * by[2] + w * bz[2];
      const incidence = u * sx + v * sy + w * sz;
      let red = fallback[0], green = fallback[1], blue = fallback[2];
      if (data) {
        const tx = Math.min(width - 1, Math.max(0, Math.floor((Math.atan2(y, x) / (2 * Math.PI) + 0.5) * width)));
        const ty = Math.min(height - 1, Math.max(0, Math.floor((0.5 - Math.asin(Math.max(-1, Math.min(1, z))) / Math.PI) * height)));
        const source = 4 * (ty * width + tx);
        red = data[source]; green = data[source + 1]; blue = data[source + 2];
      }
      let light: number;
      if (moon) {
        const mu0 = Math.max(0, incidence);
        light = mu0 > 0 ? 1.9 * mu0 / (mu0 + Math.max(w, 0.05)) : 0;
        // Earthshine keeps the night side of the Moon faintly visible.
        light = Math.min(1.25, light) + 0.06;
      } else {
        // A soft terminator stands in for twilight scattering in the atmosphere.
        const day = Math.max(0, Math.min(1, (incidence + 0.06) / 0.16));
        light = 0.035 + day * (0.22 + 0.95 * Math.max(0, incidence));
      }
      const target = 4 * (row * size + column);
      let rim = 0;
      if (!moon) rim = (1 - w) ** 4 * 120 * Math.max(0, Math.min(1, incidence * 1.5 + 0.35));
      pixels[target] = red * light + rim * 0.45;
      pixels[target + 1] = green * light + rim * 0.7;
      pixels[target + 2] = blue * light + rim * 1.15;
      pixels[target + 3] = inside < 0.03 ? 255 * Math.max(0, (inside + 0.03) / 0.06) : 255;
    }
  }
  ctx.putImageData(image, 0, 0);
  return canvas;
}

/**
 * Night shading for an equirectangular map. `sunBody` is the Sun direction in body-fixed axes.
 * Returns a small canvas to stretch over the map; the twilight band fades over about 6°.
 */
export function nightMask(key: string, sunBody: Vec, width = 360, height = 180): HTMLCanvasElement | null {
  let entry = scratch.get(key);
  if (!entry) { entry = { canvas: document.createElement("canvas"), image: null }; scratch.set(key, entry); }
  const { canvas } = entry;
  if (canvas.width !== width) { canvas.width = width; canvas.height = height; entry.image = null; }
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  const image = entry.image ?? ctx.createImageData(width, height);
  entry.image = image;
  const s = unit(sunBody);
  for (let row = 0; row < height; row += 1) {
    const latitude = Math.PI / 2 - Math.PI * (row + 0.5) / height;
    const [c, z] = [Math.cos(latitude), Math.sin(latitude)];
    for (let column = 0; column < width; column += 1) {
      const longitude = 2 * Math.PI * (column + 0.5) / width - Math.PI;
      const height_ = c * Math.cos(longitude) * s[0] + c * Math.sin(longitude) * s[1] + z * s[2];
      const dark = Math.max(0, Math.min(1, (0.05 - height_) / 0.11));
      const target = 4 * (row * width + column);
      image.data[target] = 4; image.data[target + 1] = 9; image.data[target + 2] = 22;
      image.data[target + 3] = 205 * dark;
    }
  }
  ctx.putImageData(image, 0, 0);
  return canvas;
}

/** An image canvas of a loaded surface map for flat maps. */
const mapCanvases = new Map<Surface, HTMLCanvasElement>();
export function mapImage(surface: Surface): HTMLCanvasElement | null {
  const existing = mapCanvases.get(surface);
  if (existing) return existing;
  const levels = loaded.get(surface);
  if (!levels) return null;
  const texture = levels[Math.min(1, levels.length - 1)];
  const canvas = document.createElement("canvas");
  canvas.width = texture.width; canvas.height = texture.height;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  ctx.putImageData(new ImageData(new Uint8ClampedArray(texture.data), texture.width, texture.height), 0, 0);
  mapCanvases.set(surface, canvas);
  return canvas;
}

import type { BodyTextureKind } from "@/lib/body-presets";
import { getRepresentativeTexture } from "@/lib/planet-textures";

// Display only: paints a shaded globe. No orbital quantity is calculated here.
const WIDTH = 720;
const HEIGHT = 360;
type Pixels = Uint8ClampedArray;
const cache = new Map<BodyTextureKind, Pixels>();
let landRequest: Promise<void> | null = null;

function rgb(hex: string): number[] {
  return [1, 3, 5].map((start) => parseInt(hex.slice(start, start + 2), 16));
}

function representative(kind: BodyTextureKind): Pixels {
  const { colorscale, valueAt } = getRepresentativeTexture(kind);
  const stops = colorscale.map(([at, color]) => [at, ...rgb(color)]);
  const data = new Uint8ClampedArray(WIDTH * HEIGHT * 4);
  for (let row = 0; row < HEIGHT; row += 1) {
    const latitude = Math.PI / 2 - Math.PI * (row + 0.5) / HEIGHT;
    for (let column = 0; column < WIDTH; column += 1) {
      const value = valueAt(latitude, 2 * Math.PI * (column + 0.5) / WIDTH - Math.PI);
      let upper = stops.findIndex(([at]) => at >= value);
      if (upper < 1) upper = upper === 0 ? 1 : stops.length - 1;
      const [a, b] = [stops[upper - 1], stops[upper]];
      const mix = Math.max(0, Math.min(1, (value - a[0]) / (b[0] - a[0] || 1)));
      const offset = 4 * (row * WIDTH + column);
      for (let channel = 0; channel < 3; channel += 1) data[offset + channel] = a[channel + 1] + mix * (b[channel + 1] - a[channel + 1]);
      data[offset + 3] = 255;
    }
  }
  return data;
}

function earthFromLand(rings: number[][][]): Pixels | null {
  const canvas = document.createElement("canvas");
  canvas.width = WIDTH;
  canvas.height = HEIGHT;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return null;
  const ocean = ctx.createLinearGradient(0, 0, 0, HEIGHT);
  ocean.addColorStop(0, "#2d5f86");
  ocean.addColorStop(0.5, "#1d5d94");
  ocean.addColorStop(1, "#2b587d");
  ctx.fillStyle = ocean;
  ctx.fillRect(0, 0, WIDTH, HEIGHT);
  const land = ctx.createLinearGradient(0, 0, 0, HEIGHT);
  for (const [at, color] of [[0, "#eef3f2"], [0.11, "#dfe8e4"], [0.17, "#7d9278"], [0.3, "#64905a"], [0.39, "#b39d68"], [0.48, "#4f8a4b"], [0.56, "#4c8748"], [0.66, "#a0905f"], [0.78, "#6d8f62"], [0.84, "#e9efee"], [1, "#f5f8f8"]] as const) land.addColorStop(at, color);
  ctx.fillStyle = land;
  ctx.strokeStyle = "#8fc0c966";
  ctx.beginPath();
  for (const ring of rings) {
    ring.forEach(([longitude, latitude], index) => {
      const x = (longitude + 180) / 360 * WIDTH;
      const y = (90 - latitude) / 180 * HEIGHT;
      if (index) ctx.lineTo(x, y);
      else ctx.moveTo(x, y);
    });
    ctx.closePath();
  }
  ctx.fill();
  ctx.stroke();
  return ctx.getImageData(0, 0, WIDTH, HEIGHT).data;
}

export function loadLand(): Promise<number[][][]> {
  return fetch("/data/land.json").then((response) => {
    if (!response.ok) throw new Error("Coastline unavailable");
    return response.json() as Promise<{ rings: number[][][] }>;
  }).then((value) => value.rings);
}

/** Resolves when the Earth map is ready; the representative texture is used until then. */
export function prepareEarth(): Promise<void> {
  landRequest ??= loadLand().then((rings) => {
    const pixels = earthFromLand(rings);
    if (pixels) cache.set("earth", pixels);
  }).catch(() => undefined);
  return landRequest;
}

function pixelsFor(kind: BodyTextureKind): Pixels {
  let pixels = cache.get(kind);
  if (!pixels) {
    pixels = representative(kind);
    cache.set(kind, pixels);
  }
  return pixels;
}

export interface Camera { right: number[]; up: number[]; toward: number[] }

/** Draw an orthographic globe. `light` points from the body to the light in scene axes. */
export function paintSphere(canvas: HTMLCanvasElement, kind: BodyTextureKind, camera: Camera, light: number[], size: number) {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  canvas.width = size;
  canvas.height = size;
  const image = ctx.createImageData(size, size);
  const texture = pixelsFor(kind);
  const { right, up, toward } = camera;
  const half = size / 2;
  const lit = [right, up, toward].map((axis) => axis[0] * light[0] + axis[1] * light[1] + axis[2] * light[2]);
  for (let row = 0; row < size; row += 1) {
    const v = (half - row - 0.5) / (half - 1);
    for (let column = 0; column < size; column += 1) {
      const u = (column + 0.5 - half) / (half - 1);
      const inside = 1 - u * u - v * v;
      if (inside <= -0.02) continue;
      const w = Math.sqrt(Math.max(0, inside));
      const x = u * right[0] + v * up[0] + w * toward[0];
      const y = u * right[1] + v * up[1] + w * toward[1];
      const z = u * right[2] + v * up[2] + w * toward[2];
      const tx = Math.min(WIDTH - 1, Math.floor((Math.atan2(y, x) / (2 * Math.PI) + 0.5) * WIDTH));
      const ty = Math.min(HEIGHT - 1, Math.floor((0.5 - Math.asin(Math.max(-1, Math.min(1, z))) / Math.PI) * HEIGHT));
      const source = 4 * (ty * WIDTH + tx);
      const target = 4 * (row * size + column);
      const day = u * lit[0] + v * lit[1] + w * lit[2];
      // A soft terminator and faint night side keep the globe readable.
      const shade = 0.2 + 0.95 * Math.max(0, Math.min(1, day * 1.25 + 0.12));
      const rim = (1 - w) ** 3 * 46 * Math.max(0, day + 0.35);
      image.data[target] = texture[source] * shade + rim * 0.7;
      image.data[target + 1] = texture[source + 1] * shade + rim;
      image.data[target + 2] = texture[source + 2] * shade + rim * 1.3;
      image.data[target + 3] = inside < 0.02 ? 255 * Math.max(0, (inside + 0.02) / 0.04) : 255;
    }
  }
  ctx.putImageData(image, 0, 0);
}

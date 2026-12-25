import type { BodyTextureKind } from "@/lib/body-presets";
import { getRepresentativeTexture } from "@/lib/planet-textures";

// Display only: stand-in surface maps. No orbital quantity is calculated here.
export const SPHERE_WIDTH = 720;
export const SPHERE_HEIGHT = 360;
const [WIDTH, HEIGHT] = [SPHERE_WIDTH, SPHERE_HEIGHT];
type Pixels = Uint8ClampedArray;
const cache = new Map<BodyTextureKind, Pixels>();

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

/** Representative map for a body without a bundled photograph. */
export function bodyPixels(kind: BodyTextureKind): Pixels {
  let pixels = cache.get(kind);
  if (!pixels) {
    pixels = representative(kind);
    cache.set(kind, pixels);
  }
  return pixels;
}

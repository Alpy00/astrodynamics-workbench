import type { BodyTextureKind } from "@/lib/body-presets";

type ColorStop = [number, string];

export interface RepresentativeTexture {
  colorscale: ColorStop[];
  valueAt: (latitude: number, longitude: number) => number;
}

function clamp(value: number): number {
  return Math.max(0, Math.min(1, value));
}

function rockyNoise(latitude: number, longitude: number): number {
  return clamp(
    0.5
      + 0.18 * Math.sin(11 * longitude + 2 * Math.sin(latitude)) * Math.cos(17 * latitude)
      + 0.13 * Math.sin(23 * longitude - 7 * latitude)
      + 0.08 * Math.cos(37 * longitude + 19 * latitude),
  );
}

function crater(latitude: number, longitude: number, centerLat: number, centerLon: number): number {
  const angularDistance = Math.acos(
    Math.max(
      -1,
      Math.min(
        1,
        Math.sin(latitude) * Math.sin(centerLat)
          + Math.cos(latitude) * Math.cos(centerLat) * Math.cos(longitude - centerLon),
      ),
    ),
  );
  return Math.exp(-((angularDistance / 0.12) ** 2));
}

export function getRepresentativeTexture(kind: BodyTextureKind): RepresentativeTexture {
  switch (kind) {
    case "sun":
      return {
        colorscale: [[0, "#9c3108"], [0.35, "#e36914"], [0.68, "#ffac32"], [1, "#ffe09a"]],
        valueAt: (lat, lon) => clamp(0.58 + 0.2 * Math.sin(18 * lon + 5 * Math.sin(lat)) * Math.cos(13 * lat) + 0.12 * Math.sin(31 * lon - 17 * lat)),
      };
    case "mercury":
      return {
        colorscale: [[0, "#3c3a38"], [0.35, "#706b65"], [0.7, "#a9a199"], [1, "#d0c7bd"]],
        valueAt: (lat, lon) => clamp(rockyNoise(lat, lon) - 0.28 * crater(lat, lon, 0.3, 1.2) - 0.2 * crater(lat, lon, -0.5, -1.8)),
      };
    case "venus":
      return {
        colorscale: [[0, "#8b4f1f"], [0.3, "#c68332"], [0.65, "#e7bd68"], [1, "#fff0b0"]],
        valueAt: (lat, lon) => clamp(0.55 + 0.22 * Math.sin(6 * lon + 4 * Math.sin(2 * lat)) + 0.12 * Math.sin(15 * lon - 5 * lat)),
      };
    case "earth":
      return {
        colorscale: [[0, "#08264a"], [0.28, "#17649b"], [0.42, "#2d8ab3"], [0.5, "#2d7549"], [0.67, "#78934d"], [0.82, "#b4a271"], [1, "#f4f7f5"]],
        valueAt: (lat, lon) => {
          if (Math.abs(lat) > 1.35) return 0.98;
          const continents = Math.sin(1.7 * lon + 0.8 * Math.sin(3 * lat)) + 0.55 * Math.sin(4.3 * lon - 2.1 * lat) + 0.3 * Math.cos(7 * lon + lat);
          if (continents > 0.35) return clamp(0.58 + 0.12 * Math.sin(5 * lat + lon));
          const cloud = Math.sin(8 * lon - 3 * lat) > 0.84 ? 0.88 : 0;
          return cloud || clamp(0.2 + 0.08 * Math.cos(2 * lat));
        },
      };
    case "moon":
      return {
        colorscale: [[0, "#343536"], [0.3, "#666768"], [0.65, "#999a98"], [1, "#d1d0ca"]],
        valueAt: (lat, lon) => clamp(rockyNoise(lat, lon) - 0.34 * crater(lat, lon, 0.2, 0.5) - 0.28 * crater(lat, lon, -0.45, 2.0) - 0.2 * crater(lat, lon, 0.65, -1.4)),
      };
    case "mars":
      return {
        colorscale: [[0, "#542113"], [0.25, "#84351f"], [0.58, "#bd5e36"], [0.82, "#dc8b5b"], [1, "#f0ded0"]],
        valueAt: (lat, lon) => Math.abs(lat) > 1.38 ? 0.98 : clamp(0.48 + 0.27 * (rockyNoise(lat, lon) - 0.5) + 0.1 * Math.sin(3 * lon - lat)),
      };
    case "jupiter":
      return {
        colorscale: [[0, "#6e3927"], [0.25, "#b56d49"], [0.48, "#e3b785"], [0.7, "#f3dfbd"], [0.86, "#c27b55"], [1, "#9b3829"]],
        valueAt: (lat, lon) => {
          const bands = 0.52 + 0.25 * Math.sin(16 * lat) + 0.08 * Math.sin(41 * lat + 2 * lon);
          const redSpot = Math.exp(-(((lat + 0.38) / 0.12) ** 2 + ((lon - 0.9) / 0.28) ** 2));
          return clamp(bands + 0.38 * redSpot);
        },
      };
    case "saturn":
      return {
        colorscale: [[0, "#7d613c"], [0.3, "#c2a367"], [0.6, "#e2cb91"], [0.82, "#f2e4b5"], [1, "#a98954"]],
        valueAt: (lat, lon) => clamp(0.55 + 0.19 * Math.sin(19 * lat) + 0.05 * Math.sin(47 * lat + lon)),
      };
    case "uranus":
      return {
        colorscale: [[0, "#397f8c"], [0.4, "#66b5bf"], [0.72, "#94d6d8"], [1, "#c6eff0"]],
        valueAt: (lat, lon) => clamp(0.58 + 0.08 * Math.sin(12 * lat) + 0.03 * Math.sin(5 * lon + 3 * lat)),
      };
    case "neptune":
      return {
        colorscale: [[0, "#102a70"], [0.35, "#174ca8"], [0.68, "#397bd2"], [1, "#8bbcf1"]],
        valueAt: (lat, lon) => {
          const bands = 0.57 + 0.12 * Math.sin(13 * lat + 0.8 * Math.sin(lon));
          const darkSpot = Math.exp(-(((lat - 0.25) / 0.16) ** 2 + ((lon + 0.8) / 0.3) ** 2));
          return clamp(bands - 0.35 * darkSpot);
        },
      };
    default:
      return {
        colorscale: [[0, "#264a5a"], [0.5, "#4f8498"], [1, "#a1d1de"]],
        valueAt: (lat, lon) => clamp(0.55 + 0.12 * Math.sin(7 * lon) * Math.cos(5 * lat)),
      };
  }
}

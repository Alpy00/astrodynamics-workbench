export type BodyTextureKind =
  | "sun"
  | "mercury"
  | "venus"
  | "earth"
  | "moon"
  | "mars"
  | "jupiter"
  | "saturn"
  | "uranus"
  | "neptune"
  | "custom";

export interface BodyPreset {
  name: string;
  gravitationalParameterKm3S2: number;
  meanRadiusKm: number;
  texture: BodyTextureKind;
  hasRings?: boolean;
}

// GM values follow JPL planetary/satellite parameters. Radii are volumetric
// means from JPL physical-parameter tables. The Sun uses the DE440 solar GM.
export const BODY_PRESETS: readonly BodyPreset[] = [
  { name: "Sun", gravitationalParameterKm3S2: 132712440041.2794, meanRadiusKm: 695700, texture: "sun" },
  { name: "Mercury", gravitationalParameterKm3S2: 22031.868551, meanRadiusKm: 2439.4, texture: "mercury" },
  { name: "Venus", gravitationalParameterKm3S2: 324858.592, meanRadiusKm: 6051.8, texture: "venus" },
  { name: "Earth", gravitationalParameterKm3S2: 398600.436, meanRadiusKm: 6371.0084, texture: "earth" },
  { name: "Moon", gravitationalParameterKm3S2: 4902.800118, meanRadiusKm: 1737.4, texture: "moon" },
  { name: "Mars", gravitationalParameterKm3S2: 42828.37362, meanRadiusKm: 3389.5, texture: "mars" },
  { name: "Jupiter", gravitationalParameterKm3S2: 126686531.9, meanRadiusKm: 69911, texture: "jupiter" },
  { name: "Saturn", gravitationalParameterKm3S2: 37931206.23, meanRadiusKm: 58232, texture: "saturn", hasRings: true },
  { name: "Uranus", gravitationalParameterKm3S2: 5793951.3, meanRadiusKm: 25362, texture: "uranus" },
  { name: "Neptune", gravitationalParameterKm3S2: 6835099.97, meanRadiusKm: 24622, texture: "neptune" },
];

export function getBodyPreset(name: string): BodyPreset | undefined {
  return BODY_PRESETS.find((body) => body.name === name);
}


/**
 * Simple solid models for the 3D views, in metres. x points forward, y left and z up (away
 * from the body below). They show the size and layout of a class of spacecraft, not a CAD copy.
 */
export interface Face { points: number[][]; color: string }
export interface CraftModel { faces: Face[]; size: number }

type Vec = number[];
const HULL = "#dfe3ea", GOLD = "#d9a441", SOLAR = "#2f4f9e", DARK = "#5a6377", ENGINE = "#8a8f9c";

/** A box from its centre and full sizes. */
function box([x, y, z]: Vec, [a, b, c]: Vec, color: string): Face[] {
  const at = (i: number, j: number, k: number) => [x + i * a / 2, y + j * b / 2, z + k * c / 2];
  return [
    [at(1, -1, -1), at(1, 1, -1), at(1, 1, 1), at(1, -1, 1)], [at(-1, 1, -1), at(-1, -1, -1), at(-1, -1, 1), at(-1, 1, 1)],
    [at(-1, 1, -1), at(-1, 1, 1), at(1, 1, 1), at(1, 1, -1)], [at(-1, -1, -1), at(1, -1, -1), at(1, -1, 1), at(-1, -1, 1)],
    [at(-1, -1, 1), at(1, -1, 1), at(1, 1, 1), at(-1, 1, 1)], [at(-1, -1, -1), at(-1, 1, -1), at(1, 1, -1), at(1, -1, -1)],
  ].map((points) => ({ points, color }));
}

/** A tube, cone or nozzle along x, y or z. Each ring is [position along the axis, radius]. */
function tube(axis: 0 | 1 | 2, centre: Vec, rings: [number, number][], color: string | string[], sides = 12): Face[] {
  const [u, v] = [(axis + 1) % 3, (axis + 2) % 3];
  const at = ([along, radius]: [number, number], step: number) => {
    const point = [...centre];
    point[axis] += along;
    point[u] += radius * Math.cos(step * 2 * Math.PI / sides);
    point[v] += radius * Math.sin(step * 2 * Math.PI / sides);
    return point;
  };
  const faces: Face[] = [];
  const paint = (index: number) => typeof color === "string" ? color : color[Math.min(index, color.length - 1)];
  for (let index = 1; index < rings.length; index += 1)
    for (let step = 0; step < sides; step += 1)
      faces.push({ points: [at(rings[index - 1], step), at(rings[index - 1], step + 1), at(rings[index], step + 1), at(rings[index], step)], color: paint(index - 1) });
  for (const [ring, order] of [[rings[0], -1], [rings[rings.length - 1], 1]] as const)
    if (ring[1] > 0.01) faces.push({ points: Array.from({ length: sides }, (_, step) => at(ring, order * step)), color: paint(order < 0 ? 0 : rings.length - 2) });
  return faces;
}

/** A flat solar wing with cell lines, spanned by two directions from one corner. */
function wing(corner: Vec, along: Vec, across: Vec, cells: number): Face[] {
  const at = (s: number, t: number) => corner.map((value, axis) => value + along[axis] * s + across[axis] * t);
  return Array.from({ length: cells }, (_, index) => {
    const [a, b] = [(index + 0.04) / cells, (index + 0.96) / cells];
    return { points: [at(a, 0), at(b, 0), at(b, 1), at(a, 1)], color: SOLAR };
  });
}

const model = (faces: Face[]): CraftModel => ({ faces, size: Math.max(...faces.flatMap((face) => face.points.map((point) => Math.hypot(...point)))) });

/**
 * A large station with the proportions of the International Space Station (109 m across).
 * The docking port in use sits at the origin: at the back, or underneath.
 */
function stationModel(port: "behind" | "below"): CraftModel {
  const faces = [
    ...tube(0, [0, 0, 0], [[0, 0.9], [0.6, 1.1], [1.4, 2.1], [51, 2.1], [52, 1.2]], [DARK, HULL, HULL, HULL], 14),
    ...tube(1, [40, 0, 0], [[-14, 2.2], [14, 2.2]], HULL),
    ...tube(2, [31, 0, 0], [[-9, 2.1], [6, 2.1]], HULL),
    ...tube(2, [14, 0, 0], [[-10, 1.6], [7, 1.6]], "#c9ced8"),
    ...box([33, 0, 7], [4, 96, 4], DARK),
    ...wing([10, 1.6, 3], [0, 12, 0], [6, 0, 0], 3), ...wing([10, -13.6, 3], [0, 12, 0], [6, 0, 0], 3),
    ...[-1, 1].flatMap((side) => [
      ...box([23, side * 9, 8], [18, 6, 0.3], "#eef1f6"),
      ...[34, 46].flatMap((y) => [
        ...wing([36, side * y - 5.5, 7], [35, 0, 9], [0, 11, 0], 7), ...wing([30, side * y - 5.5, 7], [-35, 0, 9], [0, 11, 0], 7),
      ]),
    ]),
  ];
  if (port === "behind") return model(faces);
  // Turn to the port underneath: it is the lower end of the vertical module at x = 31 m.
  return model(faces.map((face) => ({ ...face, points: face.points.map(([x, y, z]) => [x - 31, y, z + 9]) })));
}

/**
 * China's station: a 16.6 m core with two 17.9 m laboratories across its front end. Each laboratory
 * carries wings 55 m from tip to tip. The port in use sits at the origin.
 */
function tiangongModel(port: "behind" | "below"): CraftModel {
  const faces = [
    ...tube(0, [0, 0, 0], [[0, 0.9], [0.6, 1.1], [1.2, 1.4], [8, 1.4], [9, 2.1], [14.5, 2.1], [15.6, 1.4], [16.6, 1.4]], [DARK, HULL, HULL, HULL, HULL, HULL, HULL], 14),
    ...tube(2, [18, 0, 0], [[-2, 0.8], [-1.5, 1.5], [1.5, 1.5], [2, 0.8]], [DARK, HULL, HULL], 12),
    ...wing([8.6, 2, 0.9], [0, 10.5, 0], [3, 0, 0], 4), ...wing([8.6, -12.5, 0.9], [0, 10.5, 0], [3, 0, 0], 4),
    ...[-1, 1].flatMap((side) => [
      ...tube(1, [18, side * 10.5, 0], [[-8.95, 1.4], [-5, 2.1], [5, 2.1], [8.95, 1.2]], HULL, 14),
      ...box([18, side * 20, 0], [0.8, 1.6, 0.8], DARK),
      ...[-1, 1].flatMap((up) => wing([15.9, side * 20, up * 1.5], [0, 0, up * 26], [4.2, 0, 0], 7)),
    ]),
  ];
  if (port === "behind") return model(faces);
  return model(faces.map((face) => ({ ...face, points: face.points.map(([x, y, z]) => [x - 18, y, z + 2]) })));
}

/** The Hubble telescope: 13.2 m long, 4.2 m wide, two wings of 7.1 by 2.6 m. The docking ring is at its closed end. */
function hubbleModel(port: "behind" | "below"): CraftModel {
  const faces = [
    ...tube(0, [0, 0, 0], [[0, 0.8], [0.3, 0.9], [0.31, 2.1], [4, 2.1], [4.01, 1.55], [13.2, 1.55]], [DARK, HULL, HULL, HULL, "#c9ced8"], 16),
    ...[-1, 1].flatMap((side) => [
      ...tube(1, [6, side * 2.4, 0], [[-0.9, 0.12], [0.9, 0.12]], DARK, 6),
      ...wing([2.45, side * 3.2, 0], [7.1, 0, 0], [0, side * 2.6, 0], 5),
      ...tube(2, [8, 0, side * 2.6], [[-0.1, 0.65], [0.1, 0.65]], GOLD, 12),
    ]),
  ];
  if (port === "behind") return model(faces);
  return model(faces.map((face) => ({ ...face, points: face.points.map(([x, y, z]) => [-z, y, x]) })));
}

/** What the ship flies to, with the port in use at the origin. */
export function targetModel(target: "iss" | "tiangong" | "hubble", port: "behind" | "below"): CraftModel {
  return target === "hubble" ? hubbleModel(port) : target === "tiangong" ? tiangongModel(port) : stationModel(port);
}

/** A crew ship about 8 m long; its nose, with the docking ring, is at the origin and points along +x. */
export const SHIP: CraftModel = model([
  ...tube(0, [0, 0, 0], [[-8, 1.8], [-4.6, 1.9], [-4.2, 2], [-1, 1], [0, 0.75]], [DARK, HULL, HULL, HULL], 14),
  ...tube(0, [0, 0, 0], [[-8.9, 1], [-8, 0.5]], ENGINE, 10),
  ...wing([-7.6, 1.9, 0], [0, 6.5, 0], [2.4, 0, 0], 4), ...wing([-7.6, -8.4, 0], [0, 6.5, 0], [2.4, 0, 0], 4),
]);

/** A small working satellite: a box, two wings and a dish that looks down. */
export const SATELLITE: CraftModel = model([
  ...box([0, 0, 0], [2, 1.7, 2], GOLD),
  ...box([0, 0, 1.05], [1.7, 1.4, 0.1], HULL),
  ...tube(2, [0, 0, 0], [[-1.7, 0.85], [-1.1, 0.25], [-1, 0.2]], HULL, 14),
  ...wing([-0.8, 1.4, 0], [0, 5, 0], [1.6, 0, 0], 5), ...wing([-0.8, -6.4, 0], [0, 5, 0], [1.6, 0, 0], 5),
  ...box([0, 1.1, 0], [0.12, 0.6, 0.12], DARK), ...box([0, -1.1, 0], [0.12, 0.6, 0.12], DARK),
]);

/** The upper part of a crewed Moon lander: a cabin, tanks and one engine below. */
export const ASCENT_STAGE: CraftModel = model([
  ...tube(0, [0, 0, 1.6], [[-1.1, 1.15], [1.2, 1.15], [1.7, 0.7]], [HULL, "#b9c0cd"], 10),
  ...tube(1, [-0.1, 0, 1.1], [[-2, 0.5], [-1.6, 0.8], [1.6, 0.8], [2, 0.5]], GOLD, 10),
  ...box([-1.4, 0, 1.5], [0.8, 1.8, 1.6], DARK),
  ...tube(2, [0, 0, 0], [[-0.4, 0.75], [0.4, 0.3], [0.7, 0.3]], ENGINE, 12),
  ...tube(2, [0, 0, 2.7], [[0, 0.5], [0.35, 0.42]], DARK, 10),
]);

/** A crew capsule about 3.9 m wide. The blunt heat shield points along +x, into the air. */
export const CAPSULE: CraftModel = model([
  ...tube(0, [0, 0, 0], [[-2.4, 0.45], [-2.1, 0.75], [0.6, 1.9], [0.85, 1.95], [1.1, 1.75], [1.35, 1.1], [1.45, 0.05]], [DARK, HULL, HULL, "#8a5a3c", "#7a4c31", "#6b412a"], 16),
]);

/** A two-stage rocket, 70 m long and slightly thicker than life so that it can be seen. Nose along +x. */
export const ROCKET: CraftModel = model([
  ...tube(0, [0, 0, 0], [[-36.5, 2.4], [-34, 1.6]], ENGINE, 12),
  ...tube(0, [0, 0, 0], [[-34, 3], [8, 3]], HULL, 12), ...tube(0, [0, 0, 0], [[8, 3], [12, 3]], DARK, 12),
  ...tube(0, [0, 0, 0], [[12, 3], [22, 3], [23.5, 4], [31, 4], [34, 2.6], [36.5, 0.2]], HULL, 12),
  ...[0, 1, 2, 3].map((k) => k * Math.PI / 2 + Math.PI / 4).flatMap((a) => box([-31, 3.4 * Math.cos(a), 3.4 * Math.sin(a)], [6, 0.9, 0.9], DARK)),
]);

/** Its upper stage alone, with one engine and the nose cone still on. */
export const UPPER_STAGE: CraftModel = model([
  ...tube(0, [0, 0, 0], [[-15.5, 2.4], [-12, 0.7]], ENGINE, 12),
  ...tube(0, [0, 0, 0], [[-12, 3], [0, 3], [1.5, 4], [9, 4], [12, 2.6], [14.5, 0.2]], [HULL, HULL, HULL, HULL, HULL], 12),
]);

/** A lumpy rock without any real counterpart, about 100 m long. */
export const ROCK: CraftModel = model((() => {
  const [rows, columns] = [9, 14];
  const at = (row: number, column: number) => {
    const [theta, phi] = [Math.PI * row / rows, 2 * Math.PI * (column % columns) / columns];
    const lump = 1 + 0.13 * Math.sin(3 * phi + 2 * theta) * Math.sin(theta) + 0.1 * Math.cos(2 * phi - 3 * theta) * Math.sin(theta) + 0.07 * Math.sin(5 * theta);
    return [52 * lump * Math.sin(theta) * Math.cos(phi), 38 * lump * Math.sin(theta) * Math.sin(phi), 34 * lump * Math.cos(theta)];
  };
  const faces: Face[] = [];
  for (let row = 0; row < rows; row += 1) for (let column = 0; column < columns; column += 1)
    faces.push({ points: [at(row, column), at(row + 1, column), at(row + 1, column + 1), at(row, column + 1)], color: ["#8d8375", "#7c7266", "#978c7d"][(row * 5 + column * 3) % 3] });
  return faces;
})());

/**
 * A satellite drawn from its computed sizes (m): a box, two wings, a camera and a dish that look
 * down. `plain` paints it in one colour, for a design from before.
 */
export function designedSatellite({ width, height, span, mirror, antenna }: { width: number; height: number; span: number; mirror: number; antenna: number }, plain?: string): CraftModel {
  const wingspan = Math.max(0, (span - width) / 2), cells = Math.max(1, Math.round(wingspan / width * 3)), arm = Math.min(0.12, width * 0.12);
  const lens = mirror / 2 * 1.12, dish = Math.max(0.03, antenna / 2), low = -height / 2;
  const faces = [
    ...box([0, 0, 0], [width, width, height], GOLD), ...box([0, 0, height / 2 + 0.01], [width * 0.86, width * 0.86, 0.02], HULL),
    ...tube(2, [width * 0.5 - lens * 1.05, 0, low], [[-Math.max(0.08, mirror * 0.55), lens], [0, lens]], ["#3b4257", "#3b4257"], 18),
    ...tube(2, [-width * 0.5 + Math.min(dish, width * 0.24), 0, low], [[-0.05 - dish * 0.5, dish], [-0.03, dish * 0.25], [0, dish * 0.2]], HULL, 16),
    ...[-1, 1].flatMap((side) => [
      ...box([0, side * (width / 2 + arm / 2), 0], [0.05, arm, 0.05], DARK),
      ...(wingspan > 0.02 ? wing([-width / 2, side * (width / 2 + arm), 0], [0, side * wingspan, 0], [width, 0, 0], cells) : []),
    ]),
  ];
  return model(plain ? faces.map((face) => ({ ...face, color: plain })) : faces);
}

/** A person of 1.75 m, to compare sizes. The origin is halfway up. */
export const PERSON: CraftModel = model([
  ...[-0.1, 0.1].flatMap((y) => tube(2, [0, y, 0], [[-0.875, 0.06], [-0.05, 0.085]], "#4a5a86", 8)),
  ...tube(2, [0, 0, 0], [[-0.07, 0.17], [0.3, 0.19], [0.52, 0.2], [0.58, 0.07]], "#cf6f4e", 10),
  ...[-0.25, 0.25].flatMap((y) => tube(2, [0, y, 0], [[-0.1, 0.045], [0.5, 0.055]], "#cf6f4e", 8)),
  ...tube(2, [0, 0, 0], [[0.58, 0.05], [0.63, 0.09], [0.74, 0.11], [0.84, 0.08], [0.875, 0.02]], "#e8c3a4", 10),
]);

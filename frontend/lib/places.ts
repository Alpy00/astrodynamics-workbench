// Reads coordinates as people copy them from map apps. No service is asked.

export interface Spot { latitude: number; longitude: number }

/** North, south, east and west, also with the first letters that Turkish maps use. */
const LETTERS: Record<string, ["latitude" | "longitude", number]> = {
  N: ["latitude", 1], S: ["latitude", -1], E: ["longitude", 1], W: ["longitude", -1],
  K: ["latitude", 1], G: ["latitude", -1], D: ["longitude", 1], B: ["longitude", -1],
};
const round = (value: number) => Number(value.toFixed(4));

/**
 * "41.0082, 28.9784", "41,0082 28,9784", "41.01° N, 28.98° E" and "41°00'29.5\"N 28°58'42.2\"E" all work.
 * Returns the place, or a sentence that says what is wrong.
 */
export function readPlace(input: string): Spot | string {
  let text = input.trim().toUpperCase();
  if (!text) return "Type a latitude and a longitude.";
  // A comma between digits is a decimal comma if something else divides the two numbers.
  if (!text.includes(".") && /\d,\d.*[\s;].*\d/.test(text)) text = text.replace(/(\d),(\d)/g, "$1.$2");
  const numbers = text.match(/[+\-−]?\d+(?:\.\d+)?/g)?.map((item) => Number(item.replace("−", "-"))) ?? [];
  const letters = text.match(/[A-ZÀ-Žİ]/g) ?? [];
  const rest = text.replace(/[+\-−]?\d+(?:\.\d+)?/g, "").replace(/[NSEWKGDB°º'′’"″”,;:()\s]/g, "");
  const parts = numbers.length / 2;
  if (rest || ![1, 2, 3].includes(parts) || ![0, 2].includes(letters.length)) return "Write it like 41.0082, 28.9784.";
  const [first, second] = [numbers.slice(0, parts), numbers.slice(parts)].map(([whole, minutes = 0, seconds = 0]) => (Math.abs(whole) + minutes / 60 + seconds / 3600) * (whole < 0 || Object.is(whole, -0) ? -1 : 1));
  if ([numbers[1], numbers[2], numbers[parts + 1], numbers[parts + 2]].some((value, index) => parts > 1 + index % 2 && (value < 0 || value >= 60))) return "Minutes and seconds go from 0 to 59.";
  let [latitude, longitude] = [first, second];
  if (letters.length) {
    // "-33.87 S" means the south once, not twice.
    const signed = (value: number, sign: number) => value < 0 ? value : value * sign;
    const [a, b] = letters.map((letter) => LETTERS[letter]);
    if (a[0] === b[0]) return "One number must be north or south, the other east or west.";
    [latitude, longitude] = a[0] === "latitude" ? [signed(first, a[1]), signed(second, b[1])] : [signed(second, b[1]), signed(first, a[1])];
  }
  if (Math.abs(latitude) > 90) return Math.abs(longitude) <= 90 ? "Latitude comes first. It goes from −90 to 90." : "Latitude goes from −90 to 90.";
  if (Math.abs(longitude) > 180) return "Longitude goes from −180 to 180.";
  return { latitude: round(latitude), longitude: round(longitude) };
}

/** An own place travels as "latitude,longitude" or "latitude,longitude,name". */
export const writePlace = ({ latitude, longitude }: Spot, name = "") => {
  const plain = name.replace(/[,|]/g, " ").replace(/\s+/g, " ").trim().slice(0, 30);
  return `${latitude},${longitude}${plain ? `,${plain}` : ""}`;
};
export function parsePlace(entry: string): (Spot & { name: string }) | null {
  const [latitude, longitude, name = ""] = entry.split(",");
  return entry.includes(",") && Number.isFinite(Number(latitude)) && Number.isFinite(Number(longitude)) ? { latitude: Number(latitude), longitude: Number(longitude), name } : null;
}

import type { LabGroup, LabValues } from "@/components/lab";

// The words and the starting numbers of the two missions that carry requirements.
// The numbers behind them come from backend/src/astrodynamics/mission_design.py.

export type Kind = "watch" | "contact";
export type State = "met" | "broken" | "unknown";
export type Goals = Record<string, number | null>;

export interface Requirement {
  key: string; label: string; goal: number; result: number | null; margin: number | null; unit: string; at_least: boolean;
  state: State; never: boolean; open: boolean; why: string;
}
export interface ChainLink { key: string; label: string; value: number | null; unit: string; feeds: string[] }

export interface GoalField { key: string; label: string; unit: string; atLeast?: boolean; min: number; max: number }
export interface Experiment { name: string; change: (design: LabValues) => LabValues }

export interface MissionKind {
  title: string; short: string; name: string;
  /** What the mission does, for the report. */
  task: (place: string) => string;
  placeTitle: string; place: LabValues;
  goals: GoalField[]; start: Goals; design: LabValues; groups: LabGroup[]; experiments: Experiment[];
  modules: [string, string][];
  /** How the search counts and what wins. */
  best: { range: string; winner: string; x: string; y: string };
}

const half = (value: number | string | boolean) => Number((Number(value) / 2).toPrecision(3));
const withStation = (name: string) => (design: LabValues): LabValues => {
  const stations = String(design.stations).split("|").filter(Boolean);
  return stations.includes(name) || stations.length > 5 ? {} : { stations: [...stations, name].join("|") };
};

export const KINDS: Record<Kind, MissionKind> = {
  watch: {
    title: "Watch a city", short: "A satellite photographs Istanbul", name: "Watch Istanbul",
    task: (place) => `A satellite photographs ${place} in daylight and sends every picture to the ground.`,
    placeTitle: "Place to watch", place: { place: "Istanbul" },
    goals: [
      { key: "longest_wait_days", label: "Longest wait for a new picture", unit: "days", min: 0.05, max: 30 },
      { key: "detail_m", label: "Smallest detail in every picture", unit: "m", min: 0.05, max: 1000 },
      { key: "arrival_hours", label: "Slowest picture to reach the ground", unit: "h", min: 0.05, max: 720 },
      { key: "mass_kg", label: "Mass at launch", unit: "kg", min: 1, max: 100000 },
    ],
    start: { longest_wait_days: 6, detail_m: 1.5, arrival_hours: 3, mass_kg: 200 },
    design: { altitude_km: 510, crossing_hour: 10.5, max_look_deg: 30, mirror_m: 0.35, other_minutes: 1.5, antenna_m: 0.2, transmitter_w: 0.5, memory_gbit: 1000, years: 5, stations: "Svalbard, Norway" },
    groups: [
      { title: "Orbit", fields: [
        { key: "altitude_km", label: "Height", unit: "km", min: 300, max: 1000 }, { key: "max_look_deg", label: "Side look", unit: "°", min: 1, max: 45 },
        { key: "crossing_hour", label: "Crossing time", unit: "h", min: 0, max: 24 }, { key: "years", label: "Time in orbit", unit: "years", min: 0, max: 15 },
      ] },
      { title: "Camera", fields: [
        { key: "mirror_m", label: "Mirror width", unit: "m", min: 0.05, max: 1.5 }, { key: "other_minutes", label: "Other pictures per lap", unit: "min", min: 0, max: 20 },
      ] },
      { title: "Radio", fields: [
        { key: "antenna_m", label: "Antenna", unit: "m", min: 0.05, max: 3 }, { key: "transmitter_w", label: "Transmitter", unit: "W", min: 0.01, max: 500 },
        { key: "memory_gbit", label: "Memory", unit: "Gbit", min: 1, max: 100000, wide: true },
      ] },
    ],
    experiments: [
      { name: "Half the antenna", change: (design) => ({ antenna_m: half(design.antenna_m) }) },
      { name: "A sharper camera", change: (design) => ({ mirror_m: Number(Math.min(1.5, Number(design.mirror_m) * 1.5).toPrecision(3)) }) },
      { name: "Add a station in Istanbul", change: withStation("Istanbul") },
      { name: "Fly 50 km higher", change: (design) => ({ altitude_km: Math.min(1000, Number(design.altitude_km) + 50) }) },
    ],
    modules: [["Earth observation", "/tools/earth-observation"], ["Link budget", "/tools/link-budget"], ["Spacecraft budget", "/tools/spacecraft-budget"]],
    best: { range: "Heights from 450 to 700 km, mirrors from 0.2 to 0.6 m and antennas from 0.1 to 0.5 m. Everything else stays as in your design.", winner: "Among the designs that do everything, the lightest wins.", x: "Mirror in m", y: "Antenna in m" },
  },
  contact: {
    title: "Talk to the Moon", short: "A team at the lunar south pole", name: "Contact with the south pole",
    task: (place) => `A team on the Moon at ${place} talks to the Earth through relay satellites.`,
    placeTitle: "Place of the team", place: { latitude: -89.5, longitude: -137 },
    goals: [
      { key: "contact_percent", label: "Time in contact", unit: "%", atLeast: true, min: 0.1, max: 100 },
      { key: "longest_silence_h", label: "Longest silence", unit: "h", min: 0.05, max: 672 },
      { key: "broken_silence_h", label: "Longest silence with one relay broken", unit: "h", min: 0.05, max: 672 },
      { key: "data_gbit_day", label: "Data sent home per day", unit: "Gbit", atLeast: true, min: 0.001, max: 100000 },
      { key: "relays", label: "Relays to build and launch", unit: "", min: 1, max: 6 },
    ],
    start: { contact_percent: 90, longest_silence_h: 5, broken_silence_h: 8, data_gbit_day: 20, relays: 3 },
    design: { relays: 3, inclination_deg: 56.2, perilune_altitude_km: 879.2, apolune_altitude_km: 8728.8, antenna_m: 0.3, transmitter_w: 10, speed_kbit_s: 300, stations: "Istanbul|Los Angeles|Sydney" },
    groups: [
      { title: "Relays", fields: [
        { key: "relays", label: "Relays", kind: "select", options: [1, 2, 3, 4, 5, 6].map((count) => [count, String(count)]) }, { key: "inclination_deg", label: "Tilt of the orbit", unit: "°", min: 0, max: 180 },
        { key: "perilune_altitude_km", label: "Lowest point", unit: "km", min: 50, max: 20000 }, { key: "apolune_altitude_km", label: "Highest point", unit: "km", min: 50, max: 20000 },
      ] },
      { title: "Radio of the team", fields: [
        { key: "antenna_m", label: "Antenna", unit: "m", min: 0.05, max: 5 }, { key: "transmitter_w", label: "Transmitter", unit: "W", min: 0.01, max: 1000 },
        { key: "speed_kbit_s", label: "Speed", unit: "kbit/s", min: 0.01, max: 1000000, wide: true },
      ] },
    ],
    experiments: [
      { name: "A smaller antenna", change: (design) => ({ antenna_m: Number((Number(design.antenna_m) * 2 / 3).toPrecision(2)) }) },
      { name: "One relay less", change: (design) => ({ relays: Math.max(1, Number(design.relays) - 1) }) },
      { name: "Send twice as fast", change: (design) => ({ speed_kbit_s: Number(design.speed_kbit_s) * 2 }) },
      { name: "Only the station in Istanbul", change: () => ({ stations: "Istanbul" }) },
    ],
    modules: [["Lunar relay", "/tools/lunar-relay"], ["Ground stations", "/tools/ground-stations"], ["Link budget", "/tools/link-budget"]],
    best: { range: "One to four relays, antennas from 0.1 to 0.5 m and speeds from 100 to 1,000 kbit/s, all on the orbit of your design.", winner: "Among the designs that do everything, the one with the fewest relays wins, then the smallest antenna.", x: "Antenna in m", y: "Speed in kbit/s" },
  },
};

import { locate, split } from "@/components/stations";
import type { LabValues } from "@/components/lab";
import { KINDS, type Goals, type Kind, type Requirement } from "@/lib/mission-kinds";
import { writePlace } from "@/lib/places";

// A mission as a file on the reader's computer. The program itself keeps nothing.

const FORMAT = "trajectarium-mission", VERSION = 1;
export const MOST_DESIGNS = 4;

export interface Draft { id: number; name: string; /** The design this one was copied from. */ from: number | null; values: LabValues }
export interface Mission { kind: Kind; name: string; goals: Goals; place: LabValues; drafts: Draft[] }
interface Station { name: string; latitude_deg: number; longitude_deg: number }

const stationOf = (entry: string): Station => { const { name, latitude, longitude } = locate(entry); return { name, latitude_deg: latitude, longitude_deg: longitude }; };
const entryOf = ({ name, latitude_deg: latitude, longitude_deg: longitude }: Station) => {
  const known = locate(name);
  return known.latitude === latitude && known.longitude === longitude ? name : writePlace({ latitude, longitude }, name);
};

/** The place of the mission as the API and the file write it. */
export function placeOf({ kind, place }: Pick<Mission, "kind" | "place">): Station {
  return kind === "watch" ? stationOf(String(place.place)) : { name: "Team on the Moon", latitude_deg: Number(place.latitude), longitude_deg: Number(place.longitude) };
}

/** What the API needs for one design. The same text means the same numbers. */
export function requestOf(mission: Mission, draft: Draft) {
  const { stations, ...design } = draft.values;
  return { goals: mission.goals, design, place: placeOf(mission), stations: split(stations).map(stationOf) };
}

/** Inputs that a file cannot hold: empty numbers in any design, and a place outside the map. */
export function gapsOf({ kind, place, drafts }: Mission): string[] {
  const outside = (key: string, most: number) => !(Math.abs(Number(place[key])) <= most);
  return [
    ...(kind === "contact" ? ([["latitude", "Latitude", 90], ["longitude", "Longitude", 180]] as const).filter(([key, , most]) => outside(key, most)).map(([, label]) => `“${label}” of the team`) : []),
    ...drafts.flatMap(({ name, values }) => KINDS[kind].groups.flatMap((group) => group.fields).filter(({ key }) => !Number.isFinite(values[key])).map(({ label }) => `“${label}” in ${name}`)),
  ];
}

/** Call it only without `gapsOf`. JSON has no word for an empty number, and the file could not be opened again. */
export function writeMission(mission: Mission, results: (Requirement[] | null)[], saved = new Date()): string {
  const index = (id: number | null) => { const at = mission.drafts.findIndex((item) => item.id === id); return at < 0 ? null : at; };
  return `${JSON.stringify({
    format: FORMAT, version: VERSION, mission: mission.kind, name: mission.name, saved: saved.toISOString().slice(0, 10), goals: mission.goals, place: placeOf(mission),
    designs: mission.drafts.map((draft, at) => {
      const { stations, ...inputs } = draft.values;
      return { name: draft.name, copied_from: index(draft.from), inputs, stations: split(stations).map(stationOf), results: results[at]?.map(({ key, result, state }) => ({ key, result, state })) ?? null };
    }),
  }, null, 2)}\n`;
}

export interface SavedResult { key: string; result: number | null; state: string }
export interface OpenedMission { mission: Mission; results: (SavedResult[] | null)[]; saved: string }

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const isNumber = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);

/** Reads a mission file. Throws an error with a sentence for the reader if anything in it is not as expected. */
export function readMission(text: string): OpenedMission {
  const wrong = (what: string): never => { throw new Error(`This mission file cannot be opened: ${what}.`); };
  let data: unknown;
  try { data = JSON.parse(text); } catch { return wrong("it is not a Trajectarium mission"); }
  if (!isObject(data) || data.format !== FORMAT) return wrong("it is not a Trajectarium mission");
  if (!isNumber(data.version) || data.version > VERSION) return wrong("a newer version of Trajectarium wrote it");
  const kind = data.mission as Kind;
  if (kind !== "watch" && kind !== "contact") return wrong("its kind of mission is unknown");
  const spec = KINDS[kind];

  const words = (value: unknown, what: string) => typeof value === "string" && value.trim() ? value.trim().slice(0, 60) : wrong(`${what} has no name`);
  const place = (value: unknown, what: string): Station => {
    if (!isObject(value) || !isNumber(value.latitude_deg) || !isNumber(value.longitude_deg)) return wrong(`${what} has no coordinates`);
    if (Math.abs(value.latitude_deg) > 90 || Math.abs(value.longitude_deg) > 180) return wrong(`${what} lies outside the map`);
    return { name: words(value.name, what), latitude_deg: value.latitude_deg, longitude_deg: value.longitude_deg };
  };
  const { goals: givenGoals, designs } = data;
  if (!isObject(givenGoals)) return wrong("the requirements are missing");
  const goals = Object.fromEntries(spec.goals.map(({ key, label }) => {
    const value = givenGoals[key] ?? null;
    return [key, value === null || isNumber(value) ? value : wrong(`the requirement “${label}” is not a number`)];
  }));
  if (!Array.isArray(designs) || !designs.length || designs.length > MOST_DESIGNS) return wrong(`it needs one to ${MOST_DESIGNS} designs`);
  const keys = Object.keys(spec.design).filter((key) => key !== "stations");
  const drafts = designs.map((item: unknown, at): Draft => {
    if (!isObject(item) || !isObject(item.inputs) || !Array.isArray(item.stations) || item.stations.length > 6) return wrong(`design ${at + 1} is incomplete`);
    const { inputs, copied_from: from } = item, name = words(item.name, `design ${at + 1}`);
    const values: LabValues = Object.fromEntries(keys.map((key) => { const value = inputs[key]; return [key, isNumber(value) ? value : wrong(`“${key}” is missing in ${name}`)]; }));
    values.stations = item.stations.map((station) => entryOf(place(station, `a station of ${name}`))).join("|");
    return { id: at + 1, name, from: isNumber(from) && from >= 0 && from < designs.length && from !== at ? from + 1 : null, values };
  });
  const where = place(data.place, "the place");
  return {
    mission: { kind, name: words(data.name, "the mission"), goals, drafts, place: kind === "watch" ? { place: entryOf(where) } : { latitude: where.latitude_deg, longitude: where.longitude_deg } },
    results: designs.map((item) => Array.isArray(item.results) ? item.results.filter((line: unknown): line is SavedResult => isObject(line) && typeof line.key === "string" && (line.result === null || isNumber(line.result))) : null),
    saved: typeof data.saved === "string" ? data.saved.slice(0, 10) : "",
  };
}

/** Hands a text to the browser as a file. */
export function download(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: "application/json" })), link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}
export const fileName = (name: string) => `${name.toLowerCase().normalize("NFKD").replace(/ı/g, "i").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "mission"}.json`;

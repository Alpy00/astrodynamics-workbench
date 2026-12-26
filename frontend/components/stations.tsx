"use client";

import { Plus, X } from "lucide-react";
import type { PointerEvent } from "react";

import { plain, type LabValues } from "@/components/lab";
import { CITIES, REMOTE_PLACES } from "@/lib/cities";

// Shared by the modules that work with ground stations: choosing them, naming them and drawing their contact times.

export const MOST = 6;
export const PLACES = [...CITIES, ...REMOTE_PLACES];
const degrees = (value: number, [plus, minus]: [string, string]) => `${plain(Math.abs(value), 1)}° ${value >= 0 ? plus : minus}`;
export const spot = (latitude: number, longitude: number) => `${degrees(latitude, ["N", "S"])}, ${degrees(longitude, ["E", "W"])}`;

/** The chosen stations travel as one text value: city names or "latitude,longitude", divided by "|". */
export const split = (value: LabValues[string]) => String(value).split("|").filter(Boolean);
export function locate(entry: string) {
  const known = PLACES.find((item) => item.name === entry);
  if (known) return known;
  const [latitude, longitude] = entry.split(",").map(Number);
  return { name: spot(latitude, longitude), latitude, longitude };
}
export const span = (seconds: number) => {
  const [value, unit] = seconds < 5400 ? [plain(seconds / 60), "minute"] : [plain(seconds / 3600, 1), "hour"];
  return `${value} ${unit}${value === "1" ? "" : "s"}`;
};
export const clock = (seconds: number) => {
  const minutes = Math.floor(seconds / 60);
  return `Day ${Math.floor(minutes / 1440) + 1}, ${String(Math.floor(minutes / 60) % 24).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
};
export const list = (names: string[]) => names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
export const short = (name: string) => name.split(",")[0].includes("°") ? name : name.split(",")[0];

export function StationPicker({ values, change }: { values: LabValues; change: (next: LabValues) => void }) {
  const entries = split(values.stations);
  const save = (next: string[]) => change({ stations: next.join("|") });
  const spare = ["Los Angeles", "Sydney", "Santiago", "Tokyo", "Honolulu", "Cape Town", "Istanbul"].find((name) => !entries.includes(name)) ?? "London";
  return <div className="station-picker">
    {entries.map((entry, index) => {
      const custom = entry.includes(",") && !PLACES.some((item) => item.name === entry);
      const [latitude, longitude] = custom ? entry.split(",") : [];
      const set = (next: string) => save(entries.map((item, at) => at === index ? next : item));
      return <div key={index} className="station-row">
        <select aria-label={`Station ${index + 1}`} value={custom ? "custom" : entry} onChange={(event) => { const now = locate(entry); set(event.target.value === "custom" ? `${now.latitude},${now.longitude}` : event.target.value); }}>
          <optgroup label="Cities">{CITIES.map((item) => <option key={item.name}>{item.name}</option>)}</optgroup>
          <optgroup label="Near the poles">{REMOTE_PLACES.map((item) => <option key={item.name}>{item.name}</option>)}</optgroup>
          <option value="custom">Another place…</option>
        </select>
        <button type="button" onClick={() => save(entries.filter((_, at) => at !== index))} disabled={entries.length === 1} aria-label={`Remove station ${index + 1}`} title="Remove"><X size={16} /></button>
        {custom ? <div className="station-place">
          <label>Latitude, ° north<input type="number" required step="any" min={-90} max={90} value={latitude} onChange={(event) => set(`${event.target.value},${longitude}`)} /></label>
          <label>Longitude, ° east<input type="number" required step="any" min={-180} max={180} value={longitude} onChange={(event) => set(`${latitude},${event.target.value}`)} /></label>
        </div> : null}
      </div>;
    })}
    {entries.length < MOST ? <button type="button" className="station-add" onClick={() => save([...entries, spare])}><Plus size={16} />Add a station</button> : null}
  </div>;
}

/** Inputs of the orbit and the stations, as the API expects them. */
export const orbitOf = (v: LabValues) => ({ perigee_altitude_km: Math.min(Number(v.low), Number(v.high)), apogee_altitude_km: Math.max(Number(v.low), Number(v.high)), inclination_deg: v.inclination_deg, raan_deg: v.raan_deg, argument_of_periapsis_deg: v.argument_deg, duration_hours: Number(v.days) * 24, epoch_utc: `${String(v.epoch).slice(0, 16)}:00Z` });
export const stationsOf = (v: LabValues) => split(v.stations).map(locate).map((item) => ({ name: item.name, latitude_deg: item.latitude, longitude_deg: item.longitude, minimum_elevation_deg: v.lowest }));

export type Span = [number, number];

/** One coloured strip of time. A click hands over the moment. `under` lies below `windows`, `quiet` marks a gap. */
export function Strip({ total, windows, under = [], quiet, label, time, seek }: { total: number; windows: Span[]; under?: Span[]; quiet?: { start_s: number; end_s: number } | null; label: string; time: number; seek: (seconds: number) => void }) {
  const jump = (event: PointerEvent<SVGSVGElement>) => { const box = event.currentTarget.getBoundingClientRect(); seek(Math.max(0, Math.min(1, (event.clientX - box.left) / box.width)) * total); };
  return <div className="strip">
    <svg viewBox={`0 0 ${total} 1`} preserveAspectRatio="none" role="img" aria-label={label} onPointerDown={jump}>
      {Array.from({ length: Math.ceil(total / 86400) - 1 }, (_, day) => <path key={day} d={`M${(day + 1) * 86400} 0V1`} className="strip-day" />)}
      {quiet ? <rect x={quiet.start_s} width={quiet.end_s - quiet.start_s} height={1} className="strip-gap" /> : null}
      {under.map(([start, end]) => <rect key={start} x={start} width={end - start} height={1} className="strip-weak" />)}
      {windows.map(([start, end]) => <rect key={start} x={start} width={end - start} height={1} className="strip-contact" />)}
    </svg>
    <i style={{ left: `${time / total * 100}%` }} />
  </div>;
}

/** Day names above the strips. */
export function StripDays({ total }: { total: number }) {
  return <div className="strip-row strip-scale" aria-hidden="true"><span /><div>{Array.from({ length: Math.ceil(total / 86400) }, (_, day) => <span key={day} style={{ left: `${day * 86400 / total * 100}%` }}>Day {day + 1}</span>)}</div><span /></div>;
}

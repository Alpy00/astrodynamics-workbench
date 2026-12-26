"use client";

import { MapPin, Pencil, Plus, X } from "lucide-react";
import { useState, type PointerEvent, type ReactNode } from "react";

import { plain, type LabValues } from "@/components/lab";
import { PlaceDialog } from "@/components/place-dialog";
import { CITIES, MOUNTAIN_PLACES, REMOTE_PLACES } from "@/lib/cities";
import { parsePlace, writePlace, type Spot } from "@/lib/places";

// Shared by the modules that work with ground stations: choosing them, naming them and drawing their contact times.

export const MOST = 6;
/** Places that Ground stations compares for one more station. */
export const PLACES = [...CITIES, ...REMOTE_PLACES];
/** All places in the list of the picker. */
const LISTED = [...PLACES, ...MOUNTAIN_PLACES];
/** Towns whose surroundings come with the program. */
export const isListed = (latitude: number, longitude: number) => LISTED.some((item) => item.latitude === latitude && item.longitude === longitude);
const degrees = (value: number, [plus, minus]: [string, string]) => `${plain(Math.abs(value), 1)}° ${value >= 0 ? plus : minus}`;
export const spot = (latitude: number, longitude: number) => `${degrees(latitude, ["N", "S"])}, ${degrees(longitude, ["E", "W"])}`;

/** The chosen stations travel as one text value: city names or "latitude,longitude,name", divided by "|". */
export const split = (value: LabValues[string]) => String(value).split("|").filter(Boolean);
export function locate(entry: string) {
  const known = LISTED.find((item) => item.name === entry);
  if (known) return known;
  const { latitude, longitude, name } = parsePlace(entry) ?? { latitude: 0, longitude: 0, name: "" };
  return { name: name || spot(latitude, longitude), latitude, longitude };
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

/** Ready towns from a list, and own places from the globe or from coordinates. */
export function StationPicker({ values, change, most = MOST, field = "stations" }: { values: LabValues; change: (next: LabValues) => void; most?: number; field?: string }) {
  const entries = split(values[field]);
  const save = (next: string[]) => change({ [field]: next.join("|") });
  const spare = ["Los Angeles", "Sydney", "Santiago", "Tokyo", "Honolulu", "Cape Town", "Istanbul"].find((name) => !entries.includes(name)) ?? "London";
  /** The row that the dialog changes. The row after the last one adds a station. */
  const [open, setOpen] = useState<number | null>(null);
  const known = (entry: string) => LISTED.some((item) => item.name === entry);
  const edited = open === null ? undefined : entries[open], from = locate(edited ?? entries[entries.length - 1]);
  const keep = (place: Spot, name: string) => { const next = [...entries]; next[open ?? entries.length] = writePlace(place, name); save(next); setOpen(null); };
  return <div className="station-picker">
    {entries.map((entry, index) => {
      const own = known(entry) ? null : parsePlace(entry);
      return <div key={index} className="station-row" data-single={most === 1 || undefined}>
        {own ? <button type="button" className="station-own" onClick={() => setOpen(index)} title="Change this place">
          <MapPin size={16} aria-hidden="true" /><span>{own.name || "My own place"}<small>{own.latitude}, {own.longitude}</small></span><Pencil size={14} aria-hidden="true" />
        </button> : <select aria-label={most === 1 ? "Place" : `Station ${index + 1}`} value={entry} onChange={(event) => { if (event.target.value === "own") setOpen(index); else save(entries.map((item, at) => at === index ? event.target.value : item)); }}>
          <option value="own">My own place…</option>
          <optgroup label="Cities">{CITIES.map((item) => <option key={item.name}>{item.name}</option>)}</optgroup>
          <optgroup label="Between mountains">{MOUNTAIN_PLACES.map((item) => <option key={item.name}>{item.name}</option>)}</optgroup>
          <optgroup label="Near the poles">{REMOTE_PLACES.map((item) => <option key={item.name}>{item.name}</option>)}</optgroup>
        </select>}
        {most === 1 ? null : <button type="button" className="station-remove" onClick={() => save(entries.filter((_, at) => at !== index))} disabled={entries.length === 1 && field === "stations"} aria-label={`Remove station ${index + 1}`} title="Remove"><X size={16} /></button>}
      </div>;
    })}
    {entries.length < most ? <div className="station-add">
      <button type="button" onClick={() => save([...entries, spare])}><Plus size={16} />Add a city</button>
      <button type="button" onClick={() => setOpen(entries.length)}><MapPin size={15} />Add my own place</button>
    </div> : null}
    {open !== null ? <PlaceDialog start={from} fresh={!edited || known(edited)} name={edited && !known(edited) ? parsePlace(edited)?.name ?? "" : ""} save={keep} close={() => setOpen(null)} /> : null}
  </div>;
}

/** Inputs of the orbit and the stations, as the API expects them. */
export const orbitOf = (v: LabValues) => ({ perigee_altitude_km: Math.min(Number(v.low), Number(v.high)), apogee_altitude_km: Math.max(Number(v.low), Number(v.high)), inclination_deg: v.inclination_deg, raan_deg: v.raan_deg, argument_of_periapsis_deg: v.argument_deg, duration_hours: Number(v.days) * 24, epoch_utc: `${String(v.epoch).slice(0, 16)}:00Z` });
export const stationsOf = (v: LabValues) => split(v.stations).map(locate).map((item) => ({ name: item.name, latitude_deg: item.latitude, longitude_deg: item.longitude, minimum_elevation_deg: v.lowest }));

export type Span = [number, number];

/**
 * One coloured strip of time, `total` seconds long and starting at `from`. A click hands over the moment.
 * `under` lies below `windows` and `hidden` below both, `quiet` marks a gap. `children` are drawn first, in seconds and a height of 1.
 */
export function Strip({ total, from = 0, windows, under = [], hidden = [], quiet, label, time, seek, children }: { total: number; from?: number; children?: ReactNode; windows: Span[]; under?: Span[]; hidden?: Span[]; quiet?: { start_s: number; end_s: number } | null; label: string; time: number; seek: (seconds: number) => void }) {
  const jump = (event: PointerEvent<SVGSVGElement>) => { const box = event.currentTarget.getBoundingClientRect(); seek(from + Math.max(0, Math.min(1, (event.clientX - box.left) / box.width)) * total); };
  return <div className="strip">
    <svg viewBox={`${from} 0 ${total} 1`} preserveAspectRatio="none" role="img" aria-label={label} onPointerDown={jump}>
      {Array.from({ length: Math.ceil(total / 86400) - 1 }, (_, day) => <path key={day} d={`M${from + (day + 1) * 86400} 0V1`} className="strip-day" />)}
      {children}
      {quiet ? <rect x={quiet.start_s} width={quiet.end_s - quiet.start_s} height={1} className="strip-gap" /> : null}
      {hidden.map(([start, end]) => <rect key={start} x={start} width={end - start} height={1} className="strip-hidden" />)}
      {under.map(([start, end]) => <rect key={start} x={start} width={end - start} height={1} className="strip-weak" />)}
      {windows.map(([start, end]) => <rect key={start} x={start} width={end - start} height={1} className="strip-contact" />)}
    </svg>
    {time >= from && time <= from + total ? <i style={{ left: `${(time - from) / total * 100}%` }} /> : null}
  </div>;
}

/** Day names above the strips. Long studies name one day a week. */
export function StripDays({ total, from = 0 }: { total: number; from?: number }) {
  const step = total > 9 * 86400 ? 7 : 1;
  return <div className="strip-row strip-scale" aria-hidden="true"><span /><div>{Array.from({ length: Math.ceil(total / 86400 / step) }, (_, index) => <span key={index} style={{ left: `${index * step * 86400 / total * 100}%` }}>Day {Math.round(from / 86400) + index * step + 1}</span>)}</div><span /></div>;
}

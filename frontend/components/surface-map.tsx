"use client";

import type { ReactNode } from "react";

import { useWidth } from "@/components/line-chart";

export interface MapTools { x: (longitude: number) => number; y: (latitude: number) => number; width: number; line: (longitude: number[], latitude: number[]) => string }

const PHOTO = { earth: "/textures/earth-blue-marble.jpg", moon: "/textures/moon-lroc.jpg" };
/** Rounded feature centres from the IAU Gazetteer of Planetary Nomenclature. */
const PLACES: [string, number, number][] = [
  ["Sea of Tranquility", 30.8, 8.4], ["Sea of Showers", -14.9, 34.7], ["Ocean of Storms", -56.7, 20.7], ["Tycho", -11.2, -43.3], ["Copernicus", -20.1, 9.6],
  ["Sea of Crises", 59.1, 16.2], ["Eastern Sea", -94.7, -19.9], ["Sea of Moscow", 148.1, 27.3], ["Tsiolkovskiy", 129, -20.4], ["Apollo", -151.5, -35.7],
];

/**
 * A photographic map, 180° W to 180° E, with an optional ground track. Every longitude and
 * latitude comes from the API; this only places it on the picture.
 */
export function SurfaceMap({ body = "earth", label, longitude = [], latitude = [], frame = 0, ship = true, children }: {
  body?: "earth" | "moon"; label: string; longitude?: number[]; latitude?: number[]; frame?: number; ship?: boolean; children?: (tools: MapTools) => ReactNode;
}) {
  const [box, width] = useWidth<HTMLDivElement>();
  const scale = width / 360;
  const x = (value: number) => (value + 180) * scale;
  const y = (value: number) => (90 - value) * scale;
  const line = (lon: number[], lat: number[]) => {
    let path = "";
    for (let index = 0; index < lon.length; index += 1) {
      // Break the line at the map's edges and where a path crosses a pole.
      const jump = index === 0 || Math.abs(lon[index] - lon[index - 1]) > 90;
      path += `${jump ? "M" : "L"}${x(lon[index]).toFixed(1)},${y(lat[index]).toFixed(1)}`;
    }
    return path;
  };
  const index = Math.min(longitude.length - 1, Math.floor(frame));
  const now = longitude.length ? [x(longitude[index]), y(latitude[index])] : null;
  return (
    <div className="ground-map" ref={box}>{width ? <svg width={width} height={width / 2} role="img" aria-label={label}>
      <image href={PHOTO[body]} width={width} height={width / 2} preserveAspectRatio="none" className={`map-photo ${body}`} />
      {[-60, -30, 0, 30, 60].map((value) => <g key={value}><line x1={0} x2={width} y1={y(value)} y2={y(value)} className="map-grid" /><text x={8} y={y(value) - 4} className="map-tick">{value ? `${Math.abs(value)}° ${value > 0 ? "N" : "S"}` : "Equator"}</text></g>)}
      {[-120, -60, 0, 60, 120].map((value) => <line key={value} x1={x(value)} x2={x(value)} y1={0} y2={width / 2} className="map-grid" />)}
      {body === "moon" && width > 620 ? PLACES.map(([name, lon, lat]) => <text key={name} x={x(lon)} y={y(lat)} textAnchor="middle" className="map-place">{name}</text>) : null}
      {longitude.length ? <><path d={line(longitude, latitude)} className="map-track" /><path d={line(longitude.slice(0, index + 1), latitude.slice(0, index + 1))} className="map-flown" /></> : null}
      {children?.({ x, y, width, line })}
      {now && ship ? <><circle cx={now[0]} cy={now[1]} r={14} className="map-halo" /><circle cx={now[0]} cy={now[1]} r={6} className="map-ship" /></> : null}
    </svg> : null}</div>
  );
}

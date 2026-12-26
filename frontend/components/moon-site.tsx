"use client";

import type { KeyboardEvent, MouseEvent } from "react";

import type { LabValues } from "@/components/lab";

// Shared by the modules that start from a place on the Moon.

/** Landing sites as published by the LROC team and the agencies. Latitude, longitude. */
const SITES: [string, number, number][] = [
  ["Apollo 11, Sea of Tranquility", 0.674, 23.473], ["Apollo 12, Ocean of Storms", -3.013, -23.422], ["Apollo 14, Fra Mauro", -3.646, -17.472], ["Apollo 15, Hadley Rille", 26.132, 3.633],
  ["Apollo 16, Descartes", -8.973, 15.501], ["Apollo 17, Taurus-Littrow", 20.191, 30.772], ["Chang’e 4, far side", -45.445, 177.599], ["Chang’e 5, Mons Rümker", 43.06, -51.92], ["Chang’e 6, far side", -41.64, -153.99],
  ["Chandrayaan-3, near the south pole", -69.373, 32.319], ["South pole ridge", -89.5, -137],
];
export const placeName = (latitude: number, longitude: number) => SITES.find((site) => Math.abs(site[1] - latitude) < 0.05 && Math.abs(site[2] - longitude) < 0.05)?.[0];

/** A small Moon map. A click chooses the place, and so do the arrow keys. `what` names it for screen readers. */
export function SitePicker({ values, change, what }: { values: LabValues; change: (next: LabValues) => void; what: string }) {
  const latitude = Number(values.latitude), longitude = Number(values.longitude);
  const set = (lat: number, lon: number) => change({ latitude: Number(Math.max(-90, Math.min(90, lat)).toFixed(3)), longitude: Number((((lon + 540) % 360) - 180).toFixed(3)) });
  function click(event: MouseEvent<HTMLDivElement>) {
    const box = event.currentTarget.getBoundingClientRect();
    const [x, y] = [(event.clientX - box.left) / box.width, (event.clientY - box.top) / box.height];
    const [lat, lon] = [90 - 180 * y, 360 * x - 180];
    const near = SITES.find((site) => Math.hypot((site[2] - lon) / 360 * box.width, (site[1] - lat) / 180 * box.height) < 8);
    if (near) set(near[1], near[2]); else set(Math.round(lat), Math.round(lon));
  }
  function key(event: KeyboardEvent<HTMLDivElement>) {
    const step = { ArrowUp: [2, 0], ArrowDown: [-2, 0], ArrowLeft: [0, -2], ArrowRight: [0, 2] }[event.key];
    if (step) { event.preventDefault(); set(latitude + step[0], longitude + step[1]); }
  }
  const at = (lat: number, lon: number) => ({ left: `${(lon + 180) / 3.6}%`, top: `${(90 - lat) / 1.8}%` });
  return <div className="site-picker">
    <div className="site-map" role="application" tabIndex={0} aria-label={`Map of the Moon. Click to choose the ${what}, or use the arrow keys.`} onClick={click} onKeyDown={key}>
      {SITES.map(([name, lat, lon]) => <i key={name} title={name} style={at(lat, lon)} />)}
      {Number.isFinite(latitude + longitude) ? <b style={at(latitude, longitude)} /> : null}
    </div>
    <p>{placeName(latitude, longitude) ?? "Click anywhere on the Moon. Dots are real landing sites."}</p>
  </div>;
}

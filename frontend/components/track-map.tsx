"use client";

import { useEffect, useMemo, useState } from "react";

import { useWidth } from "@/components/line-chart";
import { loadLand } from "@/lib/sphere";

/** World map with one ground track. Longitudes and latitudes come from the API. */
export function TrackMap({ longitude, latitude, frame, label }: { longitude: number[]; latitude: number[]; frame: number; label: string }) {
  const [box, width] = useWidth<HTMLDivElement>();
  const [land, setLand] = useState<number[][][]>([]);
  useEffect(() => {
    let active = true;
    loadLand().then((rings) => { if (active) setLand(rings); }).catch(() => undefined);
    return () => { active = false; };
  }, []);
  const scale = width / 360;
  const coast = useMemo(() => land.map((ring) => `M${ring.map(([lon, lat]) => `${((lon + 180) * scale).toFixed(1)},${((90 - lat) * scale).toFixed(1)}`).join("L")}Z`).join(""), [land, scale]);
  const draw = (last: number) => {
    let path = "";
    for (let index = 0; index <= last; index += 1) {
      const jump = index === 0 || Math.abs(longitude[index] - longitude[index - 1]) > 180;
      path += `${jump ? "M" : "L"}${((longitude[index] + 180) * scale).toFixed(1)},${((90 - latitude[index]) * scale).toFixed(1)}`;
    }
    return path;
  };
  const index = Math.min(longitude.length - 1, Math.floor(frame));
  const [x, y] = [(longitude[index] + 180) * scale, (90 - latitude[index]) * scale];
  return (
    <div className="ground-map" ref={box} style={{ aspectRatio: "2" }}>{width ? <svg width={width} height={width / 2} role="img" aria-label={label}>
      <path d={coast} className="map-land" />
      {[-60, -30, 0, 30, 60].map((value) => <line key={value} x1={0} x2={width} y1={(90 - value) * scale} y2={(90 - value) * scale} className="map-grid" />)}
      <path d={draw(longitude.length - 1)} className="map-track" /><path d={draw(index)} className="map-flown" />
      <circle cx={x} cy={y} r={14} className="map-halo" /><circle cx={x} cy={y} r={6} className="map-ship" />
    </svg> : null}</div>
  );
}

"use client";

import { useMemo } from "react";

import { day, Readout } from "@/components/lab";
import { format } from "@/components/line-chart";
import { PlaybackBar, usePlayback } from "@/components/playback";
import { SpaceScene } from "@/components/space-scene";
import type { TrajectoryData } from "@/lib/api";

export function TrajectoryView({ data }: { data: TrajectoryData }) {
  const play = usePlayback(data.elapsed_days.length, { seconds: 13 });
  const tracks = useMemo(() => [
    { name: "Earth", points: data.earth.positions_km, color: "#6db7ee", width: 1.6 },
    { name: "Mars", points: data.mars.positions_km, color: "#f0805a", width: 1.6 },
    { name: "Transfer", points: data.spacecraft.positions_km, color: "#cfec92", width: 2.8, trail: true },
  ], [data]);
  const elapsed = data.elapsed_days[play.index];
  const date = new Date(Date.parse(`${data.departure_date}T00:00:00Z`) + elapsed * 86400000).toISOString();
  return (
    <div className="stage">
      <SpaceScene label="Heliocentric Earth to Mars transfer" frame={play.frame} tall top tracks={tracks}
        body={{ name: "Sun", radius: 695700, minimum: 13, texture: "sun", glow: "#ffcc66" }}
        movers={[{ name: "Earth", points: data.earth.positions_km, color: "#6db7ee" }, { name: "Mars", points: data.mars.positions_km, color: "#f0805a", size: 7 }, { name: "Spacecraft", points: data.spacecraft.positions_km, color: "#cfec92", ship: true }]}
        overlay={<Readout items={[["Date", day(date)], ["Launch C₃", `${format(data.c3_km2_s2, 2)} km²/s²`], ["Arrival v∞", `${format(data.arrival_v_inf_km_s, 2)} km/s`]]} />}
        note={`${data.frame}. Planets follow the ephemeris and the spacecraft follows solar two-body motion. Sun and planets are enlarged.`} />
      <PlaybackBar play={play} name="trajectory animation" label={`Day ${format(elapsed, 0)} of ${data.tof_days}`} />
    </div>
  );
}

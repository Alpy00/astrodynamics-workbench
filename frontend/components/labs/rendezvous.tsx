"use client";

import { useMemo, useState } from "react";

import { ChartPanel, Choice, Lab, Readout, Stats, Takeaway, type LabResultBase, type LabValues } from "@/components/lab";
import { format, LineChart } from "@/components/line-chart";
import { PlaybackBar, usePlayback } from "@/components/playback";
import { SpaceScene } from "@/components/space-scene";

interface Result extends LabResultBase {
  elapsed_s: number[]; path_km: number[][]; relative_speed_m_s: number[]; range_km: number[]; linear_miss_m: number; burn_correction_m_s: number; no_burn_path_km: number[][]; missed_second_burn_path_km: number[][];
  burn_1_m_s: number[]; burn_2_m_s: number[]; burn_1_size_m_s: number; burn_2_size_m_s: number; total_delta_v_m_s: number; orbital_period_min: number; minimum_range_km: number; missed_burn_minimum_range_km: number; keep_out_km: number;
  transfer_is_clear: boolean; missed_burn_is_clear: boolean; scan: { minutes: number[]; total_delta_v_m_s: (number | null)[] }; cheapest_scan: { minutes: number; total_delta_v_m_s: number };
}
// Display order puts the direction of flight on X, altitude on Z and cross-track on Y.
const show = ([radial, along, cross]: number[]) => [along, cross, radial];
const circle = (radius: number) => Array.from({ length: 73 }, (_, index) => [radius * Math.cos(index * Math.PI / 36), 0, radius * Math.sin(index * Math.PI / 36)]);

function Results({ data, minutes }: { data: Result; minutes: number }) {
  const play = usePlayback(data.path_km.length, { seconds: 11 });
  const [view, setView] = useState<"all" | "near">("all");
  const scene = useMemo(() => ({ path: data.path_km.map(show), missed: data.missed_second_burn_path_km.map(show), coast: data.no_burn_path_km.map(show) }), [data]);
  const charts = useMemo(() => ({ range: [{ name: "Distance", values: data.range_km }], scan: [{ name: "Total Δv", values: data.scan.total_delta_v_m_s, slot: 2 as const }], limit: [{ value: data.keep_out_km, label: "Keep-out radius" }], time: data.elapsed_s.map((value) => value / 60) }), [data]);
  const length = Math.max(...data.path_km.map((point) => Math.hypot(...point)));
  const arrow = (at: number[], burn: number[]) => { const size = Math.hypot(...burn); return show(burn).map((value, axis) => at[axis] + value / size * length * 0.16); };
  const safe = data.transfer_is_clear && data.missed_burn_is_clear;
  const now = play.index;
  const close = useMemo(() => circle(Math.max(data.keep_out_km, Math.hypot(...data.path_km[data.path_km.length - 1])) * 1.5), [data]);
  const whole = useMemo(() => [...scene.path, [0, 0, 0]], [scene]);
  const start = scene.path[0];
  const end = scene.path[scene.path.length - 1];
  return <>
    <Takeaway tone={safe ? "good" : "warn"} title={safe ? `Two burns, ${format(data.total_delta_v_m_s, 2)} m/s, and a safe approach` : "This approach enters the keep-out zone"}>
      {safe ? <>The spacecraft stays at least {format(data.minimum_range_km * 1000, 0)} m away until it stops. If the second burn fails, it still stays {format(data.missed_burn_minimum_range_km * 1000, 0)} m clear for one orbit.</>
        : <>{data.transfer_is_clear ? "The planned path is clear, but a missed second burn" : "The planned path"} comes within {format((data.transfer_is_clear ? data.missed_burn_minimum_range_km : data.minimum_range_km) * 1000, 0)} m. The limit is {format(data.keep_out_km * 1000, 0)} m. Try another transfer time or stop farther away.</>}
    </Takeaway>
    <section className="stage">
      <header><h2>Approach seen from the target</h2><Choice label="Scene" value={view} onChange={setView} options={[["all", "Whole path"], ["near", "Near the target"]]} /></header>
      <SpaceScene label="Relative approach path" frame={play.frame} tall azimuth={-90} elevation={10} unit="m" fit={view === "all" ? whole : close}
        tracks={[{ name: "Planned approach", points: scene.path, color: "#cfec92", width: 3, trail: true }, { name: "If burn 2 fails", points: scene.missed, color: "#f0805a", width: 2, dash: [6, 5] }, { name: "If burn 1 fails", points: scene.coast, color: "#8fa0a8", width: 1.6, dash: [3, 5] }, { name: "Keep-out zone", points: circle(data.keep_out_km), color: "#e8c27a", width: 1.5 }]}
        markers={[{ name: "Target", at: [0, 0, 0], color: "#ffffff", shape: "diamond" }, { name: "Burn 1", at: start, color: "#ffb35c", shape: "ring" }, { name: "Burn 2", at: end, color: "#ffb35c", shape: "ring" }, ...(play.frame < 4 ? [{ name: "", at: start, color: "#ffb35c", shape: "flash" as const, label: false }] : play.frame > play.last - 4 ? [{ name: "", at: end, color: "#ffb35c", shape: "flash" as const, label: false }] : [])]}
        arrows={play.frame < 24 ? [{ from: start, to: arrow(start, data.burn_1_m_s), color: "#ffd9a6" }] : []}
        movers={[{ name: "Chaser", points: scene.path, color: "#cfec92", ship: true }]}
        overlay={<Readout items={[["Time", `${format(data.elapsed_s[now] / 60, 1)} min`], ["Distance", data.range_km[now] < 1 ? `${format(data.range_km[now] * 1000, 0)} m` : `${format(data.range_km[now], 2)} km`], ["Relative speed", `${format(data.relative_speed_m_s[now], 2)} m/s`]]} />}
        note="Right is the direction of flight and up is away from Earth." />
      <PlaybackBar play={play} name="approach" label={`${format(data.elapsed_s[now] / 60, 1)} of ${format(minutes, 0)} min`} />
    </section>
    <Stats items={[
      { label: "Total Δv", value: format(data.total_delta_v_m_s, 2), unit: "m/s" },
      { label: "First burn", value: format(data.burn_1_size_m_s, 2), unit: "m/s" },
      { label: "Second burn", value: format(data.burn_2_size_m_s, 2), unit: "m/s", note: "Stops at the hold point" },
      { label: "Transfer", value: format(minutes, 0), unit: "min", note: `${format(minutes / data.orbital_period_min, 2)} orbits` },
    ]} />
    <div className="chart-pair">
      <ChartPanel title="Distance to the target"><LineChart title="Distance to the target" x={charts.time} series={charts.range} xLabel="Time, minutes" unit="km" zero cursor={charts.time[now]} limits={charts.limit} /></ChartPanel>
      <ChartPanel title="Δv for other transfer times" note={`The line marks your choice. The cheapest sampled time up to two orbits is ${format(data.cheapest_scan.minutes, 0)} min at ${format(data.cheapest_scan.total_delta_v_m_s, 2)} m/s. It uses the linear estimate, so run it to check the exact cost and clearance.`}><LineChart title="Total delta-v by transfer time" x={data.scan.minutes} series={charts.scan} xLabel="Transfer time, minutes" unit="m/s" zero yMax={Math.max(20, data.total_delta_v_m_s * 2.5)} cursor={minutes} digits={2} /></ChartPanel>
    </div>
    <p className="chart-note">The simple linear solution would miss the hold point by {format(data.linear_miss_m, 0)} m. The burn shown is corrected by {format(data.burn_correction_m_s, 3)} m/s, so the exact two-body path arrives where it should.</p>
  </>;
}

const payload = (v: LabValues) => ({ target_altitude_km: v.altitude, position_km: [v.x, v.y, v.z], velocity_m_s: [v.vx, v.vy, v.vz], hold_position_km: [v.hx, v.hy, v.hz], transfer_minutes: v.minutes, keep_out_km: v.keep });

export function RendezvousLab() {
  return <Lab<Result> path="rendezvous/plan" action="Plan the approach" waiting="Solving burns…" payload={payload}
    defaults={{ altitude: 420, x: -2, y: -15, z: 0.5, vx: 0, vy: 3.4, vz: 0, hx: 0, hy: -0.25, hz: 0, minutes: 60, keep: 0.2 }}
    presets={[{ name: "From behind", values: {} }, { name: "From ahead", values: { x: 1.5, y: 12, vy: -2.55, hy: 0.25, minutes: 55 } }, { name: "Too close", values: { minutes: 75 } }]}
    groups={[
      { title: "Approach", fields: [{ key: "altitude", label: "Target altitude", unit: "km", min: 150, max: 36000 }, { key: "minutes", label: "Transfer time", unit: "min", min: 1, max: 3000 }, { key: "keep", label: "Keep-out radius", unit: "km", min: 0, max: 20, wide: true }] },
      { title: "Starting position", fields: [{ key: "x", label: "Above target", unit: "km", min: -200, max: 200, hint: "Negative is below" }, { key: "y", label: "Ahead of target", unit: "km", min: -200, max: 200, hint: "Negative is behind" }, { key: "z", label: "To the side", unit: "km", min: -200, max: 200, wide: true }] },
      { title: "Starting speed", advanced: true, fields: [{ key: "vx", label: "Upward", unit: "m/s", min: -200, max: 200 }, { key: "vy", label: "Forward", unit: "m/s", min: -200, max: 200 }, { key: "vz", label: "Sideways", unit: "m/s", min: -200, max: 200, wide: true }] },
      { title: "Hold point", advanced: true, fields: [{ key: "hx", label: "Above target", unit: "km", min: -50, max: 50 }, { key: "hy", label: "Ahead of target", unit: "km", min: -50, max: 50 }, { key: "hz", label: "To the side", unit: "km", min: -50, max: 50, wide: true }] },
    ]}>{(data, values) => <Results data={data} minutes={Number(values.minutes)} />}</Lab>;
}

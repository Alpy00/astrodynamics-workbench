"use client";

import { useMemo } from "react";

import { ChartPanel, day, Lab, Readout, Stats, Takeaway, type LabResultBase } from "@/components/lab";
import { format, LineChart, steady } from "@/components/line-chart";
import { PlaybackBar, usePlayback } from "@/components/playback";
import { sampleAt, SpaceScene } from "@/components/space-scene";

interface Result extends LabResultBase {
  departure_date: string; arrival_date: string; elapsed_days: number[]; epochs_utc: string[]; spacecraft_km: number[][]; speed_km_s: number[];
  planets_km: Record<"earth" | "mars", number[][]>; throttle: number[]; mass_kg: number[]; thrust_direction: (number[] | null)[]; segment_index: number[];
  final_mass_kg: number; propellant_kg: number; thrust_delta_v_km_s: number; departure_v_inf_km_s: number; thrusting_days: number; position_defect_km: number; velocity_defect_m_s: number; optimizer_converged: boolean;
}

function Results({ data, initial }: { data: Result; initial: number }) {
  const play = usePlayback(data.elapsed_days.length, { seconds: 16 });
  const total = data.elapsed_days[data.elapsed_days.length - 1];
  const tracks = useMemo(() => [
    { name: "Earth", points: data.planets_km.earth, color: "#6db7ee", width: 1.5 },
    { name: "Mars", points: data.planets_km.mars, color: "#f0805a", width: 1.5 },
    { name: "Coasting", points: data.spacecraft_km, color: "#8fa0a8", width: 2.6, trail: true, colors: data.throttle.map((level) => level > 0.05 ? "#ffb35c" : "#8fa0a8") },
    { name: "Engine on", points: data.spacecraft_km.slice(0, 1), color: "#ffb35c" },
  ], [data]);
  const series = useMemo(() => ({ throttle: [{ name: "Throttle", values: data.throttle.map((level) => level * 100), area: true, slot: 3 as const }], mass: [{ name: "Spacecraft mass", values: data.mass_kg, slot: 2 as const }] }), [data]);
  const limit = useMemo(() => [{ value: 100, label: "Full thrust" }], []);
  const now = play.index;
  const at = sampleAt(data.spacecraft_km, play.frame);
  const direction = data.thrust_direction[data.segment_index[now]];
  const level = data.throttle[now];
  return <>
    <Takeaway tone="good" title={`${format(data.propellant_kg, 0)} kg of propellant delivers ${format(data.final_mass_kg, 0)} kg to Mars`}>
      The engine runs for the equivalent of {format(data.thrusting_days, 0)} days at full power. For part of the way it only coasts. It arrives on {day(data.arrival_date)} moving with Mars, so no separate braking burn is needed to match its orbit around the Sun.
    </Takeaway>
    <section className="stage">
      <header><h2>Thrust and coast arcs</h2></header>
      <SpaceScene label="Low-thrust transfer from Earth to Mars" frame={play.frame} tall top tracks={tracks}
        body={{ name: "Sun", radius: 695700, minimum: 13, texture: "sun", glow: "#ffcc66" }}
        movers={[{ name: "Earth", points: data.planets_km.earth, color: "#6db7ee" }, { name: "Mars", points: data.planets_km.mars, color: "#f0805a", size: 7 }, { name: "Spacecraft", points: data.spacecraft_km, color: level > 0.05 ? "#ffb35c" : "#cfec92", ship: true }]}
        arrows={direction && level > 0.05 ? [{ from: at, to: at.map((value, axis) => value + direction[axis] * 5.2e7 * Math.max(0.35, level)), color: "#ffd9a6", label: "Thrust" }] : []}
        overlay={<Readout items={[["Date", day(data.epochs_utc[now])], ["Engine", level > 0.05 ? `${steady(level * 100, 0)}% thrust` : "Coasting"], ["Mass", `${steady(data.mass_kg[now], 0)} kg`], ["Speed", `${steady(data.speed_km_s[now], 2)} km/s`]]} />}
        note="The arrow shows thrust direction. Sun and planets are enlarged." />
      <PlaybackBar play={play} name="transfer" label={`Day ${steady(data.elapsed_days[now], 0)} of ${steady(total, 0)}`} />
    </section>
    <Stats items={[
      { label: "Propellant", value: format(data.propellant_kg, 1), unit: "kg", note: `${format(data.propellant_kg / initial * 100, 1)}% of launch mass` },
      { label: "Engine Δv", value: format(data.thrust_delta_v_km_s, 2), unit: "km/s" },
      { label: "Engine time at full power", value: format(data.thrusting_days, 0), unit: "days", note: `${format(data.thrusting_days / total * 100, 0)}% of the flight. At part power it runs longer.` },
      { label: "Launch speed used", value: format(data.departure_v_inf_km_s, 2), unit: "km/s", note: "Relative to Earth, after escape" },
    ]} />
    <div className="chart-pair">
      <ChartPanel title="Engine throttle"><LineChart title="Engine throttle" x={data.elapsed_days} series={series.throttle} xLabel="Flight day" unit="%" zero step cursor={data.elapsed_days[now]} limits={limit} digits={1} /></ChartPanel>
      <ChartPanel title="Spacecraft mass"><LineChart title="Spacecraft mass" x={data.elapsed_days} series={series.mass} xLabel="Flight day" unit="kg" cursor={data.elapsed_days[now]} digits={1} /></ChartPanel>
    </div>
    <p className="chart-note">The forward and backward halves meet within {format(data.position_defect_km, 2)} km and {format(data.velocity_defect_m_s, 4)} m/s. {data.optimizer_converged ? "The optimizer converged." : "The path closes, but the optimizer stopped early, so less propellant may be possible."}</p>
  </>;
}

export function LowThrustLab() {
  return <Lab<Result> path="missions/earth-mars/low-thrust" action="Optimize the flight" waiting="Optimizing, up to 20 seconds…"
    defaults={{ departure_date: "2033-04-01", tof_days: 400, initial_mass_kg: 1200, maximum_thrust_n: 0.3, specific_impulse_s: 3000, departure_v_inf_limit_km_s: 2, segments: 24 }}
    presets={[{ name: "Balanced", values: {} }, { name: "Weaker engine", values: { maximum_thrust_n: 0.2, tof_days: 450 } }, { name: "Higher efficiency", values: { specific_impulse_s: 4200 } }]}
    groups={[
      { title: "Flight", fields: [{ key: "departure_date", label: "Departure", kind: "date" }, { key: "tof_days", label: "Flight time", unit: "days", min: 100, max: 1200 }, { key: "departure_v_inf_limit_km_s", label: "Launch speed limit", unit: "km/s", min: 0, max: 8 }] },
      { title: "Spacecraft", fields: [{ key: "initial_mass_kg", label: "Launch mass", unit: "kg", min: 10, max: 100000 }, { key: "maximum_thrust_n", label: "Maximum thrust", unit: "N", min: 0.001, max: 100 }, { key: "specific_impulse_s", label: "Specific impulse", unit: "s", min: 500, max: 10000, wide: true, hint: "Higher values use less propellant." }] },
      { title: "Solver", advanced: true, fields: [{ key: "segments", label: "Thrust segments", kind: "select", wide: true, options: [[10, "10, quick"], [16, "16"], [24, "24"], [32, "32, detailed"]] }] },
    ]}>{(data, values) => <Results data={data} initial={Number(values.initial_mass_kg)} />}</Lab>;
}

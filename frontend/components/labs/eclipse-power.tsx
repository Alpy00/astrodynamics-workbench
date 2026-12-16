"use client";

import { useMemo } from "react";

import { ChartPanel, Lab, Readout, Stats, Takeaway, type LabResultBase, type LabValues } from "@/components/lab";
import { DataTable, format, LineChart } from "@/components/line-chart";
import { PlaybackBar, usePlayback } from "@/components/playback";
import { SpaceScene } from "@/components/space-scene";

interface Result extends LabResultBase {
  elapsed_s: number[]; positions_km: number[][]; sun_direction: number[][]; illumination: number[]; generated_w: number[]; battery_percent: number[]; load_w: number;
  eclipses: { start_s: number; end_s: number; duration_min: number }[]; longest_eclipse_min: number; sunlit_fraction: number; beta_deg: number; average_generation_w: number; minimum_battery_percent: number; final_battery_percent: number; battery_change_wh: number; unmet_energy_wh: number; period_s: number;
  year: { day: number[]; beta_deg: number[]; eclipse_minutes_per_orbit: number[]; node_rate_deg_day: number }; epoch_utc: string;
}
const EARTH = 6378.137;
const shade = (light: number) => light > 0.99 ? "#ffd36b" : light < 0.01 ? "#5f7fb8" : "#b98d6b";

function Results({ data }: { data: Result }) {
  // The scene replays the first three revolutions; the charts cover the whole study.
  const count = Math.max(2, Math.min(data.elapsed_s.length, data.elapsed_s.findIndex((value) => value > 3 * data.period_s) + 1 || data.elapsed_s.length));
  const play = usePlayback(count, { seconds: 18 });
  const points = useMemo(() => data.positions_km.slice(0, count), [data, count]);
  const colors = useMemo(() => data.illumination.slice(0, count).map(shade), [data, count]);
  const hours = useMemo(() => data.elapsed_s.map((value) => value / 3600), [data]);
  const series = useMemo(() => ({ battery: [{ name: "Battery charge", values: data.battery_percent, area: true }], power: [{ name: "Solar power", values: data.generated_w, slot: 3 as const, area: true }], year: [{ name: "Time in shadow", values: data.year.eclipse_minutes_per_orbit, slot: 2 as const, area: true }], load: [{ value: data.load_w, label: `Load ${format(data.load_w, 0)} W` }] }), [data]);
  const now = play.index;
  const sun = data.sun_direction[now];
  const reach = Math.max(...points.map((point) => Math.hypot(...point)));
  const shadow = [-1, 1].map((side) => {
    // Edges of the simple cylindrical shadow, for orientation only.
    const flat = Math.hypot(sun[0], sun[1]) || 1;
    const edge = [-sun[1] / flat * EARTH * side, sun[0] / flat * EARTH * side, 0];
    return [edge, edge.map((value, axis) => value - sun[axis] * reach * 1.25)];
  });
  const powered = data.unmet_energy_wh <= 0;
  const holding = data.battery_change_wh >= -1 || data.final_battery_percent >= 99.9;
  const dark = data.year.eclipse_minutes_per_orbit;
  const clear = dark.filter((value) => value === 0).length;
  const date = (value: number) => new Date(Date.parse(data.epoch_utc) + value * 86400000).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
  return <>
    <Takeaway tone={powered && holding ? "good" : "warn"} title={!powered ? `The battery runs out: ${format(data.unmet_energy_wh, 0)} Wh short` : holding ? `The battery never drops below ${format(data.minimum_battery_percent, 0)}%` : "The battery is slowly draining"}>
      The satellite spends {format((1 - data.sunlit_fraction) * 100, 0)}% of this study in shadow, with eclipses up to {format(data.longest_eclipse_min, 1)} minutes long. {!powered ? "Add array area or battery capacity, or reduce the load." : holding ? "The array recharges it in sunlight." : "It ends with less charge than it started with, so a longer study would run it down."}
    </Takeaway>
    <section className="stage">
      <header><h2>Sunlight and shadow</h2></header>
      <SpaceScene label="Orbit coloured by sunlight and shadow" frame={play.frame} tall elevation={28}
        tracks={[{ name: "In sunlight", points, color: "#ffd36b", colors, width: 3, trail: true }, { name: "In shadow", points: points.slice(0, 1), color: "#5f7fb8" }, ...shadow.map((edge) => ({ name: "Earth's shadow", points: edge, color: "#48608c", width: 1.4, dash: [4, 5] }))]}
        fit={points} body={{ name: "Earth", radius: EARTH, texture: "earth", light: sun }}
        arrows={[{ from: sun.map((value) => value * EARTH * 1.12), to: sun.map((value) => value * Math.max(reach, EARTH * 1.5) * 1.02), color: "#ffd36b", label: "To the Sun" }]}
        movers={[{ name: data.illumination[now] > 0.5 ? "In sunlight" : "In shadow", points, color: shade(data.illumination[now]), ship: true }]}
        overlay={<Readout items={[["Time", `${format(data.elapsed_s[now] / 60, 0)} min`], ["Solar power", `${format(data.generated_w[now], 0)} W`], ["Battery", `${format(data.battery_percent[now], 1)}%`]]} />}
        note="Earth is to scale and lit from the calculated Sun direction. Its map is not turned to the actual time of day." />
      <PlaybackBar play={play} name="orbit" label={`Orbit ${format(data.elapsed_s[now] / data.period_s, 2)}`} />
    </section>
    <Stats items={[
      { label: "Lowest charge", value: format(data.minimum_battery_percent, 1), unit: "%", note: `${format(100 - data.minimum_battery_percent, 1)}% depth of discharge` },
      { label: "Longest eclipse", value: format(data.longest_eclipse_min, 1), unit: "min", note: `${data.eclipses.length} in this study` },
      { label: "Average power", value: format(data.average_generation_w, 0), unit: "W", note: `The load needs ${format(data.load_w, 0)} W` },
      { label: "Sun angle (β)", value: format(data.beta_deg, 1), unit: "°", note: "Sun above the orbit plane" },
    ]} />
    <div className="chart-pair">
      <ChartPanel title="Battery charge"><LineChart title="Battery charge" x={hours} series={series.battery} xLabel="Time, hours" unit="%" zero digits={1} cursor={hours[now]} /></ChartPanel>
      <ChartPanel title="Solar power against the load"><LineChart title="Solar power" x={hours} series={series.power} xLabel="Time, hours" unit="W" zero digits={0} limits={series.load} cursor={hours[now]} /></ChartPanel>
    </div>
    <ChartPanel title="Shadow time through the year" note={`${clear ? `${clear} of ${dark.length} days have no eclipse. ` : "Every day has eclipses. "}The worst day has ${format(Math.max(...dark), 1)} minutes of shadow per orbit. This survey uses a circular orbit at the mean altitude, drifting ${format(data.year.node_rate_deg_day, 2)}° per day.`}>
      <LineChart title="Shadow minutes per orbit over a year" x={data.year.day} series={series.year} xLabel="Date" unit="min per orbit" zero digits={1} formatX={date} />
    </ChartPanel>
    {data.eclipses.length ? <ChartPanel title="Eclipse list"><DataTable head={["Starts, min", "Ends, min", "Lasts, min"]} rows={data.eclipses.map((item) => [format(item.start_s / 60, 2), format(item.end_s / 60, 2), format(item.duration_min, 2)])} /></ChartPanel> : null}
  </>;
}

const payload = (v: LabValues) => ({ ...v, epoch_utc: `${String(v.epoch_utc).slice(0, 16)}:00Z`, array_efficiency: Number(v.array_efficiency) / 100, charge_efficiency: Number(v.charge_efficiency) / 100, sun_tracking: v.sun_tracking });

export function EclipsePowerLab() {
  return <Lab<Result> path="eclipse-power/analyze" action="Check the power" waiting="Finding eclipses…" payload={payload}
    defaults={{ perigee_altitude_km: 500, apogee_altitude_km: 500, inclination_deg: 51.6, raan_deg: 40, argument_of_periapsis_deg: 0, true_anomaly_deg: 0, epoch_utc: "2026-12-16T00:00", duration_hours: 12, samples: 1441, array_area_m2: 2, array_efficiency: 28, sun_tracking: true, load_w: 250, battery_wh: 300, charge_efficiency: 90, initial_charge_percent: 100 }}
    presets={[{ name: "Low Earth orbit", values: {} }, { name: "Fixed panels", values: { sun_tracking: false } }, { name: "Geostationary, equinox", values: { perigee_altitude_km: 35786, apogee_altitude_km: 35786, inclination_deg: 0, epoch_utc: "2027-03-20T00:00", duration_hours: 48 } }]}
    groups={[
      { title: "Orbit", fields: [{ key: "perigee_altitude_km", label: "Lowest altitude", unit: "km", min: 150, max: 100000 }, { key: "apogee_altitude_km", label: "Highest altitude", unit: "km", min: 150, max: 100000 }, { key: "inclination_deg", label: "Inclination", unit: "deg", min: 0, max: 180 }, { key: "raan_deg", label: "RAAN", unit: "deg", min: -360, max: 360 }, { key: "epoch_utc", label: "Start", unit: "UTC", kind: "datetime" }, { key: "duration_hours", label: "Duration", unit: "hours", min: 0.1, max: 168, wide: true }] },
      { title: "Power system", fields: [{ key: "array_area_m2", label: "Array area", unit: "m²", min: 0.001, max: 1000 }, { key: "load_w", label: "Load", unit: "W", min: 0, max: 1000000 }, { key: "battery_wh", label: "Battery", unit: "Wh", min: 1, max: 10000000, wide: true }, { key: "sun_tracking", label: "Panels follow the Sun", hint: "Off: panels face away from Earth", kind: "check" }] },
      { title: "More settings", advanced: true, fields: [{ key: "array_efficiency", label: "Array efficiency", unit: "%", min: 1, max: 50 }, { key: "charge_efficiency", label: "Charge efficiency", unit: "%", min: 10, max: 100 }, { key: "initial_charge_percent", label: "Initial charge", unit: "%", min: 0, max: 100 }, { key: "argument_of_periapsis_deg", label: "Periapsis argument", unit: "deg", min: -360, max: 360 }, { key: "true_anomaly_deg", label: "True anomaly", unit: "deg", min: -360, max: 360, wide: true }] },
    ]}>{(data) => <Results data={data} />}</Lab>;
}

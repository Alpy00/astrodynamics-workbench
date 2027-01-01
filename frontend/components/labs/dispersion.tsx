"use client";

import { useMemo, useState } from "react";

import { ChartPanel, Choice, Lab, Stats, Takeaway, type LabResultBase } from "@/components/lab";
import { BPlane } from "@/components/labs/b-plane";
import { format, Histogram, LineChart } from "@/components/line-chart";

interface Stage { points_km: number[][]; ellipse_95_km: number[][]; semi_axes_95_km: number[]; median_altitude_km: number; altitude_p05_km: number; altitude_p95_km: number; corridor_fraction: number; impact_fraction: number }
interface Result extends LabResultBase {
  aim_km: number[]; impact_b_km: number; corridor_b_km: number[]; target_altitude_km: number; corridor_km: number; sample_count: number; stages: Record<"uncorrected" | "one_correction" | "two_corrections", Stage>;
  corrections_m_s: { day: number; median: number; p95: number; p99: number }[]; total_correction_p50_m_s: number; total_correction_p99_m_s: number;
  correction_histogram_m_s: { count: number[]; edges: number[] }; altitude_histogram_km: { count: number[]; edges: number[] }; funnel: { day: number[]; p50_km: number[]; p95_km: number[] };
}
const percent = (value: number) => value > 0 && value < 0.0005 ? "under 0.1%" : `${format(value * 100, 1)}%`;

function Results({ data }: { data: Result }) {
  const [stage, setStage] = useState<keyof Result["stages"]>("two_corrections");
  const picked = data.stages[stage];
  const final = data.stages.two_corrections;
  const frame = useMemo(() => {
    const spread = (center: number[]) => Math.max(...data.stages[stage].ellipse_95_km.map(([t, r]) => Math.max(Math.abs(t - center[0]), Math.abs(r - center[1]))));
    if (stage === "two_corrections") return { center: data.aim_km, extent: Math.max(spread(data.aim_km) * 1.35, (data.corridor_b_km[1] - data.corridor_b_km[0]) * 1.1) };
    return { center: [0, 0], extent: Math.max(spread([0, 0]) * 1.15, data.impact_b_km * 1.5) };
  }, [data, stage]);
  const funnel = useMemo(() => [{ name: "Typical (median)", values: data.funnel.p50_km }, { name: "95% stay below", values: data.funnel.p95_km, slot: 3 as const }], [data]);
  const corridor = useMemo(() => [{ value: data.target_altitude_km - data.corridor_km, label: "Too low" }, { value: data.target_altitude_km + data.corridor_km, label: "Too high" }], [data]);
  const ninety = useMemo(() => [{ value: data.total_correction_p99_m_s, label: "99%" }], [data]);
  const good = final.corridor_fraction >= 0.95;
  return <>
    <Takeaway tone={good ? "good" : "warn"} title={`${percent(final.corridor_fraction)} of spacecraft arrive inside the corridor`}>
      After both corrections, {data.sample_count.toLocaleString("en-US")} simulated spacecraft reach Mars between {format(final.altitude_p05_km, 0)} and {format(final.altitude_p95_km, 0)} km altitude (5th to 95th percentile). {final.impact_fraction > 0 ? `${percent(final.impact_fraction)} hit the planet. ` : "None hit the planet. "}Carry {format(data.total_correction_p99_m_s, 0)} m/s of fuel to cover 99% of them.
    </Takeaway>
    <ChartPanel title="Where they arrive at Mars" action={<Choice label="Delivery stage" value={stage} onChange={setStage} options={[["uncorrected", "No correction"], ["one_correction", "After first"], ["two_corrections", "After both"]]} />}
      note={<>Each dot is one spacecraft. The outline holds about 95% of them if the spread is Gaussian. {stage === "two_corrections" ? "The green band is the altitude corridor." : "This view is zoomed out to fit the spread."} Here {percent(picked.corridor_fraction)} are in the corridor and {percent(picked.impact_fraction)} hit Mars.</>}>
      <BPlane label={`Delivery on the Mars B-plane: ${stage.replaceAll("_", " ")}`} impact={data.impact_b_km} aim={data.aim_km} points={picked.points_km} ellipse={picked.ellipse_95_km} corridor={data.corridor_b_km} extent={frame.extent} center={frame.center} />
    </ChartPanel>
    <Stats items={[
      { label: "In the corridor", value: percent(final.corridor_fraction), note: `${format(data.target_altitude_km, 0)} ± ${format(data.corridor_km, 0)} km altitude` },
      { label: "First correction", value: format(data.corrections_m_s[0].median, 1), unit: "m/s", note: `Day ${format(data.corrections_m_s[0].day, 0)}, median` },
      { label: "Second correction", value: format(data.corrections_m_s[1].median, 2), unit: "m/s", note: `Day ${format(data.corrections_m_s[1].day, 0)}, median` },
      { label: "Fuel for 99%", value: format(data.total_correction_p99_m_s, 1), unit: "m/s", note: "Both corrections together" },
    ]} />
    <ChartPanel title="How far they drift from the planned path" note="Logarithmic scale: each line up is ten times farther. The error shrinks after each correction because the spacecraft is steered back toward the same arrival point.">
      <LineChart title="Distance from the planned path" x={data.funnel.day} series={funnel} xLabel="Flight day" unit="km" log digits={1} />
    </ChartPanel>
    <div className="chart-pair">
      <ChartPanel title="Arrival altitude"><Histogram title="Distribution of arrival altitude" {...data.altitude_histogram_km} unit="Altitude, km" limits={corridor} /></ChartPanel>
      <ChartPanel title="Correction fuel needed"><Histogram title="Distribution of total correction" {...data.correction_histogram_m_s} unit="Total Δv, m/s" limits={ninety} /></ChartPanel>
    </div>
  </>;
}

export function DispersionLab() {
  return <Lab<Result> path="missions/mars-arrival/dispersion" action="Run the simulation" waiting="Flying the samples…"
    defaults={{ departure_date: "2033-05-06", tof_days: 271, injection_sigma_m_s: 5, first_correction_day: 15, second_correction_days_before: 20, execution_sigma_percent: 1, execution_floor_mm_s: 2, navigation_position_sigma_km: 5, navigation_velocity_sigma_mm_s: 5, target_altitude_km: 400, inclination_deg: 93, corridor_km: 50, samples: 1000, seed: 2033 }}
    presets={[{ name: "Baseline", values: {} }, { name: "Precise burns", values: { execution_sigma_percent: 0.2 } }, { name: "Rough launch", values: { injection_sigma_m_s: 15 } }]}
    groups={[
      { title: "Launch", fields: [{ key: "departure_date", label: "Departure", kind: "date" }, { key: "tof_days", label: "Flight time", unit: "days", min: 60, max: 1500 }, { key: "injection_sigma_m_s", label: "Launch error", unit: "m/s", min: 0, max: 200 }] },
      { title: "Corrections", fields: [{ key: "first_correction_day", label: "First, after launch", unit: "days", min: 1 }, { key: "second_correction_days_before", label: "Second, before Mars", unit: "days", min: 1 }, { key: "execution_sigma_percent", label: "Burn error", unit: "%", min: 0, max: 20 }, { key: "execution_floor_mm_s", label: "Smallest error", unit: "mm/s", min: 0, max: 1000 }] },
      { title: "Tracking", fields: [{ key: "navigation_position_sigma_km", label: "Position error", unit: "km", min: 0, max: 10000 }, { key: "navigation_velocity_sigma_mm_s", label: "Velocity error", unit: "mm/s", min: 0, max: 10000 }] },
      { title: "Target and samples", advanced: true, fields: [{ key: "target_altitude_km", label: "Altitude", unit: "km", min: 100, max: 50000 }, { key: "corridor_km", label: "Corridor ±", unit: "km", min: 0.1, max: 10000 }, { key: "inclination_deg", label: "Inclination", unit: "deg", min: 0, max: 180 }, { key: "samples", label: "Spacecraft", kind: "select", options: [[300, "300"], [1000, "1,000"], [3000, "3,000"]] }, { key: "seed", label: "Random seed", min: 0, max: 2147483647, wide: true, hint: "The same seed repeats the same run." }] },
    ]}>{(data) => <Results data={data} />}</Lab>;
}

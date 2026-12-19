"use client";

import { useMemo } from "react";

import { ChartPanel, Lab, Stats, Takeaway, type LabResultBase, type LabValues } from "@/components/lab";
import { format, LineChart } from "@/components/line-chart";

interface History { years: number[]; perigee_km: number[]; apogee_km: number[] }
interface Result extends LabResultBase {
  lifetime_years: number | null; reentry_utc: string | null; max_years: number; ballistic_coefficient_kg_m2: number;
  history: History;
  rule: { name: string; years: number; compliant: boolean };
  rules: { name: string; years: number; compliant: boolean }[];
  disposal: null | { target_perigee_km: number; delta_v_m_s: number; propellant_kg: number; lifetime_years: number | null; history: History; direct_deorbit_delta_v_m_s: number; direct_deorbit_propellant_kg: number };
  curve: { altitude_km: number[]; factors: Record<"low" | "mean" | "high", number>; lifetime_years: Record<"low" | "mean" | "high", (number | null)[]> };
  density_profile: { altitude_km: number[]; density_kg_m3: number[] };
}

/** Durations from hours to centuries in the unit a reader expects. */
export function duration(years: number | null, cap = 200): string {
  if (years == null) return `over ${cap} years`;
  if (years < 1 / 365.25) return `${format(years * 8766, 2)} hours`;
  if (years < 0.25) return `${format(years * 365.25, 2)} days`;
  if (years < 2) return `${format(years * 12, 2)} months`;
  return `${format(years, 3)} years`;
}

function Results({ data, values }: { data: Result; values: LabValues }) {
  const decay = useMemo(() => {
    const plan = data.disposal;
    if (!plan) return { x: data.history.years, series: [
      { name: "Apogee", values: data.history.apogee_km, slot: 2 as const },
      { name: "Perigee", values: data.history.perigee_km, slot: 1 as const },
    ] };
    // Merge both histories on one time axis; each series is null where it has ended.
    const x = [...new Set([...data.history.years, ...plan.history.years])].sort((a, b) => a - b);
    const at = (h: History, key: "perigee_km" | "apogee_km") => x.map((year) => {
      const last = h.years[h.years.length - 1];
      if (year > last + 1e-9) return null;
      const i = h.years.findIndex((t) => t >= year);
      if (i <= 0) return h[key][Math.max(i, 0)];
      const f = (year - h.years[i - 1]) / (h.years[i] - h.years[i - 1]);
      return h[key][i - 1] + f * (h[key][i] - h[key][i - 1]);
    });
    return { x, series: [
      { name: "Perigee, no disposal", values: at(data.history, "perigee_km"), slot: 3 as const, dashed: true },
      { name: "Perigee after the burn", values: at(plan.history, "perigee_km"), slot: 1 as const },
      { name: "Apogee after the burn", values: at(plan.history, "apogee_km"), slot: 2 as const },
    ] };
  }, [data]);
  const curve = useMemo(() => [
    { name: `Solar maximum (×${format(data.curve.factors.high, 2)})`, values: data.curve.lifetime_years.high, slot: 3 as const },
    { name: `Mean (×${format(data.curve.factors.mean, 2)})`, values: data.curve.lifetime_years.mean, slot: 1 as const },
    { name: `Solar minimum (×${format(data.curve.factors.low, 2)})`, values: data.curve.lifetime_years.low, slot: 2 as const },
  ], [data]);
  const density = useMemo(() => [{ name: "Density", values: data.density_profile.density_kg_m3, slot: 4 as const, area: true }], [data]);
  const plan = data.disposal;
  const limits = useMemo(() => data.rules.map((rule) => ({ value: rule.years, label: rule.name })), [data]);
  const mean = (Number(values.perigee) + Number(values.apogee)) / 2;
  return <>
    <Takeaway tone={data.rule.compliant ? "good" : "warn"} title={data.rule.compliant ? `Re-enters in ${duration(data.lifetime_years)}: meets the ${data.rule.name}` : `Stays up ${duration(data.lifetime_years)}: breaks the ${data.rule.name}`}>
      {plan
        ? <>Lowering the perigee to {format(plan.target_perigee_km, 1)} km with a {format(plan.delta_v_m_s, 2)} m/s burn at apogee brings re-entry inside {data.rule.years} years and costs {format(plan.propellant_kg, 3)} kg of propellant. A direct re-entry would need {format(plan.direct_deorbit_delta_v_m_s, 0)} m/s.</>
        : <>No disposal burn is needed. Atmospheric drag alone brings the satellite down{data.reentry_utc ? <> around {new Date(data.reentry_utc).toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" })}</> : null}.</>}
    </Takeaway>
    <Stats items={[
      { label: "Natural lifetime", value: duration(data.lifetime_years), note: data.reentry_utc ? `Re-entry ${new Date(data.reentry_utc).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" })}` : "Beyond the horizon" },
      { label: "Ballistic coefficient", value: format(data.ballistic_coefficient_kg_m2, 1), unit: "kg/m²", note: "Mass over drag coefficient × area" },
      ...data.rules.map((rule) => ({ label: rule.name, value: rule.compliant ? "Meets" : "Fails", note: `${rule.years} years after end of mission` })),
    ]} />
    <ChartPanel title={plan ? "Decay with and without the disposal burn" : "Decay of the orbit"} note="Drag is strongest at perigee, so it first lowers the apogee and circularizes the orbit. Once circular, decay speeds up quickly towards the end.">
      <LineChart title="Perigee and apogee altitude" x={decay.x} series={decay.series} xLabel="Years after the start" unit="km" digits={4} formatX={(v) => format(v, v < 2 ? 2 : 1)} />
    </ChartPanel>
    <div className="chart-pair">
      <ChartPanel title="Lifetime against circular altitude" note={`Same spacecraft in circular orbits. The solar cycle alone moves the answer by a factor of several. Your orbit has a mean altitude of ${format(mean, 0)} km.`}>
        <LineChart title="Lifetime of a circular orbit" x={data.curve.altitude_km} series={curve} xLabel="Altitude (km)" unit="years" log limits={limits} cursor={mean} digits={3} formatX={(v) => format(v, 0)} />
      </ChartPanel>
      <ChartPanel title="Atmospheric density" note="Vallado’s exponential table times your solar-activity factor. Every 100 km higher, density falls by roughly a factor of five to ten.">
        <LineChart title="Density against altitude" x={data.density_profile.altitude_km} series={density} xLabel="Altitude (km)" unit="kg/m³" log cursor={Number(values.perigee)} digits={3} formatX={(v) => format(v, 0)} />
      </ChartPanel>
    </div>
  </>;
}

const payload = (v: LabValues) => ({
  perigee_altitude_km: v.perigee, apogee_altitude_km: v.apogee, mass_kg: v.mass, drag_area_m2: v.area,
  drag_coefficient: v.cd, density_factor: v.factor, start_utc: `${v.start}T00:00:00Z`, rule: v.rule, isp_s: v.isp,
});

export function OrbitLifetimeLab() {
  return <Lab<Result> path="orbit-lifetime/plan" action="Predict the lifetime" waiting="Integrating the decay…" payload={payload}
    defaults={{ perigee: 550, apogee: 550, mass: 150, area: 1, cd: 2.2, factor: 1, start: "2027-01-01", rule: "fcc-5", isp: 220 }}
    presets={[
      { name: "Small satellite at 550 km", values: {} },
      { name: "CubeSat at 450 km", values: { perigee: 450, apogee: 450, mass: 4, area: 0.03 } },
      { name: "Elliptical transfer stage", values: { perigee: 250, apogee: 1500, mass: 1500, area: 8 } },
      { name: "Solar maximum", values: { factor: 3 } },
      { name: "IADC 25 years from 700 km", values: { perigee: 700, apogee: 700, rule: "iadc-25" } },
    ]}
    groups={[
      { title: "Orbit", fields: [{ key: "perigee", label: "Perigee altitude", unit: "km", min: 150, max: 5000 }, { key: "apogee", label: "Apogee altitude", unit: "km", min: 150, max: 5000 }, { key: "start", label: "End of mission", kind: "date" }] },
      { title: "Spacecraft", fields: [{ key: "mass", label: "Mass", unit: "kg", min: 0.1, max: 50000 }, { key: "area", label: "Mean drag area", unit: "m²", min: 0.001, max: 1000 }, { key: "cd", label: "Drag coefficient", min: 1, max: 4 }, { key: "isp", label: "Thruster Isp", unit: "s", min: 100, max: 500 }] },
      { title: "Environment and rule", fields: [{ key: "factor", label: "Solar activity factor", min: 0.1, max: 10, hint: "1 = table; about 0.3 at minimum, 3 at maximum" }, { key: "rule", label: "Disposal rule", kind: "select", options: [["fcc-5", "FCC: 5 years"], ["iadc-25", "IADC: 25 years"]] }] },
    ]}>{(data, values) => <Results data={data} values={values} />}</Lab>;
}

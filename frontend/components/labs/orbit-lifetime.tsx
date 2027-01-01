"use client";

import { useMemo, useState } from "react";

import { ChartPanel, Choice, Lab, plain, Readout, Stats, Takeaway, type LabResultBase, type LabValues } from "@/components/lab";
import { format, LineChart } from "@/components/line-chart";
import { PlaybackBar, usePlayback } from "@/components/playback";
import { SpaceScene } from "@/components/space-scene";
import { SATELLITE } from "@/lib/craft-models";

interface History { years: number[]; perigee_km: number[]; apogee_km: number[] }
interface Result extends LabResultBase {
  lifetime_years: number | null; reentry_utc: string | null; max_years: number; ballistic_coefficient_kg_m2: number;
  history: History;
  rule: { name: string; years: number; compliant: boolean };
  rules: { name: string; years: number; compliant: boolean }[];
  disposal: null | { target_perigee_km: number; delta_v_m_s: number; propellant_kg: number; lifetime_years: number | null; history: History };
  direct_deorbit: null | { delta_v_m_s: number; propellant_kg: number };
  curve: { altitude_km: number[]; factors: Record<"low" | "mean" | "high", number>; lifetime_years: Record<"low" | "mean" | "high", (number | null)[]> };
  density_profile: { altitude_km: number[]; density_kg_m3: number[] };
}
const EARTH = 6378.137, SCALE = 6, FRAMES = 420;

/** Durations from hours to centuries in the unit a reader expects. */
export function duration(years: number | null, cap = 200): string {
  if (years == null) return `more than ${cap} years`;
  if (years < 2 / 365.25) return `${plain(years * 8766)} hours`;
  if (years < 0.25) return `${plain(years * 365.25)} days`;
  if (years < 2) return `${plain(years * 12, years < 0.5 ? 1 : 0)} months`;
  return `${plain(years, years < 20 ? 1 : 0)} years`;
}

/** Heights at one moment of the calculated history. */
function heights(history: History, year: number) {
  const last = history.years.length - 1;
  const found = history.years.findIndex((value) => value >= year);
  const next = found < 0 ? last : Math.max(1, found);
  const share = Math.min(1, Math.max(0, (year - history.years[next - 1]) / (history.years[next] - history.years[next - 1] || 1)));
  const mix = (values: number[]) => values[next - 1] + share * (values[next] - values[next - 1]);
  return { low: mix(history.perigee_km), high: mix(history.apogee_km) };
}
/** One lap as a closed curve, with the height above the ground drawn larger. */
function lap(low: number, high: number, samples = 121) {
  return Array.from({ length: samples }, (_, index) => {
    const angle = index * 2 * Math.PI / (samples - 1);
    const [near, far] = [EARTH + low, EARTH + high], e = (far - near) / (far + near);
    const height = near * (1 + e) / (1 + e * Math.cos(angle)) - EARTH, r = EARTH + height * SCALE;
    return [r * Math.cos(angle), r * Math.sin(angle), 0];
  });
}
const heat = (low: number) => low > 450 ? "#8fd0ff" : low > 300 ? "#ffd36b" : "#ff8a5c";

function Fall({ data, start }: { data: Result; start: string }) {
  const [plan, setPlan] = useState<"natural" | "burn">("natural");
  const { disposal } = data;
  const history = plan === "burn" && disposal ? disposal.history : data.history;
  const play = usePlayback(FRAMES, { seconds: 20 });
  // Height is lost ever faster, so the clock slows down toward the end: equal steps of height, not of time.
  const scene = useMemo(() => {
    const total = history.years[history.years.length - 1];
    const drop = history.perigee_km[0] + history.apogee_km[0] - history.perigee_km[history.years.length - 1] - history.apogee_km[history.years.length - 1];
    const at = (year: number) => { const now = heights(history, year); return now.low + now.high; };
    const years = Array.from({ length: FRAMES }, (_, index) => {
      const share = index / (FRAMES - 1);
      if (drop < 5) return share * total;
      const goal = at(0) - drop * (0.25 * share + 0.75 * share ** 1.5);
      let [a, b] = [0, total];
      for (let step = 0; step < 24; step += 1) { const middle = (a + b) / 2; if (at(middle) > goal) a = middle; else b = middle; }
      return 0.35 * share * total + 0.65 * b;
    });
    const path = years.map((year, index) => { const { low, high } = heights(history, year); return lap(low, high, 41)[Math.round(index * 1.6) % 40]; });
    return { years, path };
  }, [history]);
  const year = scene.years[play.index];
  const now = heights(history, year);
  const left = history.years[history.years.length - 1] - year;
  const ring = useMemo(() => lap(now.low, now.high), [now.low, now.high]);
  const first = useMemo(() => lap(history.perigee_km[0], history.apogee_km[0]), [history]);
  const air = useMemo(() => lap(120, 120), []);
  const fallen = play.frame >= play.last - 1 && (plan === "burn" || data.lifetime_years !== null);
  // The craft circles once every few seconds of the clip. Real laps take about 90 minutes.
  const spot = ring[Math.round(play.frame * 1.7) % 120];
  const date = new Date(Date.parse(start) + year * 365.25 * 86400000).toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });
  return <section className="stage">
    <header><h2>Falling back to the Earth</h2>{disposal ? <Choice label="Plan" value={plan} onChange={(next) => { setPlan(next); play.seek(0); }} options={[["natural", "Do nothing"], ["burn", "With a final burn"]]} /> : null}</header>
    <SpaceScene label="The orbit shrinking year by year" frame={0} tall azimuth={-70} elevation={48} fit={first} centerOnBody
      body={{ name: "Earth", radius: EARTH, texture: "earth" }}
      tracks={[{ name: "Orbit at the start", points: first, color: "#7f8cb0", width: 1.4, dash: [4, 6] }, { name: "Orbit now", points: ring, color: heat(now.low), width: 3 }, { name: "Edge of the dense air, 120 km", points: air, color: "#ff8a5c", width: 1.2, dash: [2, 5] }]}
      movers={[{ name: "Satellite", points: [spot], color: heat(now.low), model: SATELLITE, pixels: 80 }]}
      markers={fallen ? [{ name: "Burns up", at: spot, color: "#ff8a5c", shape: "flash" }] : []}
      overlay={<><div className="step-text"><strong>{fallen ? "Re-entry" : date}</strong><p>{fallen ? "Below about 120 km the air is dense enough to pull it down within hours." : left < 0.12 && (plan === "burn" || data.lifetime_years !== null) ? "The fall speeds up. The end is weeks or days away." : now.low > 450 ? "Almost no air. The orbit shrinks very slowly." : now.high - now.low > 150 ? "It meets thicker air only at its lowest point. Each time, the highest point comes down a little." : "Thicker air. Every lap brakes it a little more."}</p></div>
        <Readout items={[["Time since the start", duration(year)], [now.high - now.low > 15 ? "Lowest and highest point" : "Height", now.high - now.low > 15 ? `${plain(now.low)} and ${plain(now.high)} km` : `${plain(now.low)} km`]]} /></>}
      note={`Heights are drawn ${SCALE} times larger. The satellite circles about 15 times a day, far too often to show every lap.`} />
    <PlaybackBar play={play} name="fall" label={duration(year)} />
  </section>;
}

function Results({ data, values }: { data: Result; values: LabValues }) {
  const plan = data.disposal, direct = data.direct_deorbit;
  const charts = useMemo(() => {
    const at = (history: History, x: number[]) => x.map((year) => year > history.years[history.years.length - 1] + 1e-9 ? null : heights(history, year).low);
    const x = plan ? [...new Set([...data.history.years, ...plan.history.years])].sort((a, b) => a - b) : data.history.years;
    return {
      x, fall: [{ name: "Do nothing", values: at(data.history, x), slot: 3 as const, dashed: Boolean(plan) }, ...(plan ? [{ name: "With a final burn", values: at(plan.history, x), slot: 1 as const }] : [])],
      curve: [{ name: "Quiet Sun", values: data.curve.lifetime_years.low, slot: 2 as const }, { name: "Average", values: data.curve.lifetime_years.mean, slot: 1 as const }, { name: "Active Sun", values: data.curve.lifetime_years.high, slot: 3 as const }],
    };
  }, [data, plan]);
  const limits = useMemo(() => data.rules.map((rule) => ({ value: rule.years, label: `${rule.years} years` })), [data]);
  const low = Number(values.perigee), high = Number(values.apogee);
  const sun = { "0.3": "a quiet Sun", "1": "average solar activity", "3": "an active Sun" }[String(Number(values.factor))] ?? "this solar activity";
  const when = data.reentry_utc ? new Date(data.reentry_utc).toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" }) : null;
  return <>
    <Takeaway tone={data.rule.compliant ? "good" : "warn"} title={data.lifetime_years === null ? `It stays up for ${duration(null)}` : `It falls back after about ${duration(data.lifetime_years)}`}>
      {when ? <>That is around {when} with {sun}. </> : null}
      {data.rule.compliant ? <>It is gone within the {data.rule.years} years that the {data.rule.name.replace(/ (five|25)-year.*/, "")} rule allows, without any help.</> : plan ? <>The {data.rule.name} allows {data.rule.years} years. One last burn of {plain(plan.delta_v_m_s)} m/s, with {plain(plan.propellant_kg, plan.propellant_kg < 10 ? 1 : 0)} kg of propellant, lowers one side of the orbit to {plain(plan.target_perigee_km)} km and brings it down in time.</> : direct ? <>The {data.rule.name} allows {data.rule.years} years. This object is so heavy for its size that the air cannot bring it down in time, however low one side of the orbit is. Only a burn that drops it straight into the air works: {plain(direct.delta_v_m_s)} m/s, with {plain(direct.propellant_kg, direct.propellant_kg < 10 ? 1 : 0)} kg of propellant.</> : null}
    </Takeaway>
    <Fall key={data.lifetime_years} data={data} start={`${values.start}T00:00:00Z`} />
    <Stats items={[
      { label: "Without a burn", value: duration(data.lifetime_years), note: when ? `Down around ${when}` : "Longer than this calculation runs" },
      ...data.rules.map((rule) => ({ label: rule.years === 5 ? "US rule: 5 years" : "World guideline: 25 years", value: rule.compliant ? "Met" : "Missed", note: rule.years === 5 ? "FCC, for satellites that serve the US" : "IADC, voluntary" })),
      direct ? { label: "Bring it down at once", value: plain(direct.delta_v_m_s), unit: "m/s", note: `${plain(direct.propellant_kg, 1)} kg of propellant` } : { label: "Ballistic coefficient", value: format(data.ballistic_coefficient_kg_m2, 1), unit: "kg/m²", note: "Heavy and compact falls later" },
    ]} />
    <div className="chart-pair">
      <ChartPanel title="Height over the years" note="It sinks slowly at first and then faster and faster, because the air gets thicker on the way down.">
        <LineChart title="Lowest height over time" x={charts.x} series={charts.fall} xLabel="Years after the start" unit="km" digits={0} formatX={(v) => format(v, v < 2 ? 2 : 1)} />
      </ChartPanel>
      <ChartPanel title="Every extra 100 km counts" note={`How long this satellite would last on round orbits at other heights. ${high - low > 15 ? `Yours is not round: it starts between ${plain(low)} and ${plain(high)} km.` : `Yours starts at ${plain((low + high) / 2)} km.`} An active Sun heats and swells the upper air, so the same satellite falls several times sooner.`}>
        <LineChart title="Lifetime by starting height" x={data.curve.altitude_km} series={charts.curve} xLabel="Starting height, km" unit="years" log limits={limits} cursor={high - low > 15 ? undefined : (low + high) / 2} digits={2} formatX={(v) => format(v, 0)} />
      </ChartPanel>
    </div>
  </>;
}

const payload = (v: LabValues) => ({
  perigee_altitude_km: v.perigee, apogee_altitude_km: v.apogee, mass_kg: v.mass, drag_area_m2: v.area,
  drag_coefficient: v.cd, density_factor: v.factor, start_utc: `${v.start}T00:00:00Z`, rule: v.rule, isp_s: v.isp,
});

export function OrbitLifetimeLab() {
  return <Lab<Result> path="orbit-lifetime/plan" action="Predict the fall" waiting="Following the orbit down…" payload={payload}
    defaults={{ perigee: 550, apogee: 550, mass: 150, area: 1, cd: 2.2, factor: 1, start: "2027-01-01", rule: "fcc-5", isp: 220 }}
    presets={[
      { name: "Small satellite", values: {} },
      { name: "CubeSat at 450 km", values: { perigee: 450, apogee: 450, mass: 4, area: 0.03 } },
      { name: "Space Station without boosts", values: { perigee: 420, apogee: 420, mass: 420000, area: 1500, rule: "iadc-25" } },
      { name: "Dead satellite at 800 km", values: { perigee: 800, apogee: 800, mass: 900, area: 6, rule: "iadc-25" } },
      { name: "Rocket stage, long orbit", values: { perigee: 250, apogee: 1500, mass: 1500, area: 8 } },
    ]}
    groups={[
      { title: "Orbit", fields: [{ key: "perigee", label: "Lowest point", unit: "km", min: 150, max: 5000 }, { key: "apogee", label: "Highest point", unit: "km", min: 150, max: 5000 }, { key: "start", label: "Mission ends", kind: "date" }] },
      { title: "Satellite", fields: [{ key: "mass", label: "Mass", unit: "kg", min: 0.1, max: 500000 }, { key: "area", label: "Area facing the air", unit: "m²", min: 0.001, max: 2000 }] },
      { title: "Sun and rule", fields: [{ key: "factor", label: "Solar activity", kind: "select", wide: true, options: [[0.3, "Quiet Sun: thin upper air"], [1, "Average"], [3, "Active Sun: swollen upper air"]] }, { key: "rule", label: "Rule to meet", kind: "select", wide: true, options: [["fcc-5", "US rule: gone within 5 years"], ["iadc-25", "World guideline: 25 years"]] }] },
      { title: "More settings", advanced: true, fields: [{ key: "cd", label: "Drag coefficient", min: 1, max: 4 }, { key: "isp", label: "Specific impulse", unit: "s", min: 100, max: 500 }] },
    ]}>{(data, values) => <Results data={data} values={values} />}</Lab>;
}

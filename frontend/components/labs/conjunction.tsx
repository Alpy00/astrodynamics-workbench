"use client";

import { memo, useMemo, useState } from "react";

import { ChartPanel, Choice, Lab, plain, Readout, Stats, Takeaway, type LabResultBase, type LabValues } from "@/components/lab";
import { format, LineChart, niceTicks, useWidth, steady } from "@/components/line-chart";
import { PlaybackBar, usePlayback } from "@/components/playback";
import { sampleAt, SpaceScene } from "@/components/space-scene";
import { SATELLITE } from "@/lib/craft-models";

interface Plan { delta_v_m_s: number; direction: "along-track" | "radial"; burn_utc: string; exact_miss_distance_m: number; exact_tca_shift_s: number; pc_after: number; linear_miss_m: number[]; exact_miss_m: number[] }
interface Result extends LabResultBase {
  tca_utc: string; hours_to_tca: number; miss_distance_m: number; relative_speed_km_s: number; crossing_angle_deg: number;
  miss_in_frame_m: number[]; combined_sigma_m: number[]; covariance_ellipses_m: number[][][]; hard_body_radius_m: number;
  pc: number; pc_chan: number; pc_threshold: number; action_needed: boolean;
  dilution: { scale: number[]; pc: number[]; max_pc: number; scale_at_max: number };
  maneuver: { lead_hours: number[]; along_track_m_s: (number | null)[]; radial_m_s: (number | null)[]; chosen: Plan | null };
  approaches: { hours: number; distance_km: number }[];
  approach: { seconds: number[]; distance_km: number[] };
  close_up: { seconds: number[]; other_km: number[][]; other_after_burn_km: number[][] | null; own_cloud_km: number[][][]; other_cloud_km: number[][][] };
  scene: { minutes: number[]; primary_km: number[][]; secondary_km: number[][]; primary_orbit_km: number[][]; secondary_orbit_km: number[][] };
}

const PRIMARY = "#cfec92";
const SECONDARY = "#f0805a";
const EARTH_RADIUS_KM = 6378.137;
const SUPERSCRIPT: Record<string, string> = { "-": "⁻", "0": "⁰", "1": "¹", "2": "²", "3": "³", "4": "⁴", "5": "⁵", "6": "⁶", "7": "⁷", "8": "⁸", "9": "⁹" };
/** Probability as "2.6 × 10⁻³" (or a plain number when it is not small). */
export function probability(value: number): string {
  if (!Number.isFinite(value)) return "—";
  if (value === 0) return "0";
  if (value >= 0.01) return format(value, 3);
  const exponent = Math.floor(Math.log10(value));
  const mantissa = value / 10 ** exponent;
  return `${format(mantissa, 1)} × 10${String(exponent).split("").map((c) => SUPERSCRIPT[c]).join("")}`;
}
/** A probability the way people say it: "1 in 380". */
export function odds(value: number): string {
  if (!Number.isFinite(value)) return "—";
  if (value <= 1e-9) return "less than 1 in a billion";
  if (value >= 0.2) return `${plain(value * 100)}%`;
  const one = Number((1 / value).toPrecision(2));
  return `1 in ${one >= 2e6 ? `${plain(one / 1e6)} million` : plain(one, one < 10 ? 1 : 0)}`;
}
const push = (m_s: number) => m_s < 0.001 ? `${format(m_s * 1000, 1)} mm/s` : m_s < 1 ? `${plain(m_s * 100, 1)} cm/s` : `${format(m_s, 1)} m/s`;
const gap = (km: number) => km >= 10 ? `${plain(km)} km` : km >= 1 ? `${plain(km, 1)} km` : `${plain(km * 1000)} m`;
const when = (iso: string) => `${new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "UTC" })} UTC`;

/** Encounter plane: x along the miss vector, y completing the plane. Equal scales on both axes. */
const EncounterPlane = memo(function EncounterPlane({ data }: { data: Result }) {
  const [box, width] = useWidth<HTMLDivElement>();
  const height = Math.min(Math.max(width * 0.62, 300), 440);
  const after = data.action_needed ? data.maneuver.chosen?.exact_miss_m : undefined;
  const points = [...data.covariance_ellipses_m[2], [0, 0], ...(after ? [after] : [])];
  const xs = points.map((p) => p[0]);
  const ys = points.map((p) => p[1]);
  const [cx, cy] = [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2];
  const span = Math.max(Math.max(...xs) - Math.min(...xs), (Math.max(...ys) - Math.min(...ys)) * width / height, 1) * 1.15;
  const scale = (width - 20) / span;
  const sx = (x: number) => width / 2 + (x - cx) * scale;
  const sy = (y: number) => height / 2 - (y - cy) * scale;
  // Keep tick labels clear of the edges so none is cut off.
  const gridX = niceTicks(cx - width / 2 / scale, cx + width / 2 / scale, 5).filter((tick) => sx(tick) > 40 && sx(tick) < width - 40);
  const gridY = niceTicks(cy - height / 2 / scale, cy + height / 2 / scale, 4).filter((tick) => sy(tick) > 24 && sy(tick) < height - 30);
  const ring = Math.max(data.hard_body_radius_m * scale, 3);
  const miss = data.miss_in_frame_m;
  return <div ref={box} className="encounter-plane" style={{ height }}>
    {width > 0 ? <svg width={width} height={height} role="img" aria-label={`Encounter plane: miss ${format(data.miss_distance_m, 0)} m, covariance ellipses and hard-body circle`}>
      {gridX.map((tick) => <g key={`x${tick}`}><line className="chart-grid" x1={sx(tick)} x2={sx(tick)} y1={0} y2={height} /><text className="chart-tick" x={sx(tick)} y={height - 8} textAnchor="middle">{format(tick, 0)}</text></g>)}
      {gridY.map((tick) => <g key={`y${tick}`}><line className="chart-grid" x1={0} x2={width} y1={sy(tick)} y2={sy(tick)} /><text className="chart-tick" x={6} y={sy(tick) - 4}>{format(tick, 0)}</text></g>)}
      {data.covariance_ellipses_m.map((ellipse, index) => <polygon key={index} className={`ep-ellipse sigma-${index + 1}`} points={ellipse.map(([x, y]) => `${sx(x)},${sy(y)}`).join(" ")} />)}
      <circle className="ep-body" cx={sx(0)} cy={sy(0)} r={ring} />
      <text className="ep-label" x={sx(0) + ring + 6} y={sy(0) - ring - 4}>A hit, if it crosses here</text>
      <circle className="ep-miss" cx={sx(miss[0])} cy={sy(miss[1])} r={5} />
      <text className="ep-label" x={sx(miss[0]) + 9} y={sy(miss[1]) + 16}>Best guess</text>
      {after ? <><line className="ep-shift" x1={sx(miss[0])} y1={sy(miss[1])} x2={sx(after[0])} y2={sy(after[1])} /><circle className="ep-after" cx={sx(after[0])} cy={sy(after[1])} r={5} /><text className="ep-label" x={sx(after[0]) + 9} y={sy(after[1]) + 4}>After the push</text></> : null}
      <text className="chart-axis" x={width - 8} y={height - 26} textAnchor="end">along the miss, m →</text>
      <text className="chart-axis" x={8} y={16}>m</text>
    </svg> : null}
  </div>;
});

function Pass({ data }: { data: Result }) {
  const [view, setView] = useState<"close" | "earth">("close");
  const [plan, setPlan] = useState<"stay" | "push">("stay");
  const near = view === "close", close = data.close_up;
  const pushed = plan === "push" && close.other_after_burn_km !== null;
  const path = pushed ? close.other_after_burn_km! : close.other_km;
  const play = usePlayback(near ? close.seconds.length : data.scene.minutes.length, { seconds: near ? 9 : 14, holds: near ? [80] : undefined });
  const now = play.index, at = sampleAt(path, Math.min(play.frame, path.length - 1));
  const least = pushed ? data.maneuver.chosen!.exact_miss_distance_m : data.miss_distance_m;
  const reach = useMemo(() => {
    const size = Math.max(...[...close.own_cloud_km, ...close.other_cloud_km].flat().map((point) => Math.hypot(...point)), least / 1000);
    return [[size, 0, 0], [-size, 0, 0], [0, 0, size * 0.75], [0, 0, -size * 0.75]].map((point) => point.map((value) => value * 1.05));
  }, [close, least]);
  const passed = play.frame > 80;
  const minutes = data.scene.minutes, apart = near ? Math.hypot(...at) : Math.hypot(...data.scene.primary_km[now].map((value, axis) => value - data.scene.secondary_km[now][axis]));
  const change = (next: "close" | "earth") => { setView(next); play.seek(0); };
  return <section className="stage">
    <header><h2>{near ? "The moment they pass" : "The last lap before they pass"}</h2>
      {near && close.other_after_burn_km ? <Choice label="Plan" value={plan} onChange={setPlan} options={[["stay", "Do nothing"], ["push", "With the push"]]} /> : null}
      <Choice label="View" value={view} onChange={change} options={[["close", "Close up"], ["earth", "Around the Earth"]]} /></header>
    {near ? <SpaceScene key="close" label="Both satellites and the clouds of places where they may be" frame={play.frame} tall azimuth={-62} elevation={24} fit={reach}
      tracks={[
        { name: "Where yours may be", points: close.own_cloud_km[2], color: PRIMARY, width: 1.3 }, ...close.own_cloud_km.filter((_, index) => index !== 2).map((ring) => ({ name: "Where yours may be", points: ring, color: PRIMARY, width: 0.8, legend: false })),
        ...close.other_cloud_km.map((ring, index) => ({ name: "Where the other may be", points: ring.map((point) => point.map((value, axis) => value + at[axis])), color: SECONDARY, width: index === 2 ? 1.3 : 0.8, legend: index === 2 })),
        { name: "Path of the other object", points: path, color: SECONDARY, width: 1.6, dash: [5, 6] },
        ...(pushed ? [{ name: "Path without the push", points: close.other_km, color: "#8f98b3", width: 1.2, dash: [2, 6] }] : []),
      ]}
      movers={[{ name: "Your satellite", points: [[0, 0, 0]], color: PRIMARY, model: SATELLITE, pixels: 78, pose: [[1, 0, 0], [0, 1, 0], [0, 0, 1]] }, { name: "Other object", points: path, color: SECONDARY, size: 5 }]}
      overlay={<><div className="step-text"><strong>{passed ? "Passed" : pushed ? "The clouds stay apart" : data.action_needed ? "The clouds overlap" : "A safe distance"}</strong><p>Each satellite is somewhere inside its cloud. The risk is how often two random places, one from each cloud, are the same place.</p></div><Readout items={[["Distance", gap(apart)], ["Closest", gap(least / 1000)]]} /></>}
      note={`True distances, seen from your satellite; the satellite itself is drawn far larger than life. Each cloud holds 97% of the possible places. In reality this scene lasts ${format(close.seconds[close.seconds.length - 1] * 2, 2)} seconds.`} />
    : <SpaceScene key="earth" label="Both orbits around the Earth" frame={play.frame} tall elevation={25} azimuth={-60}
      body={{ name: "Earth", radius: EARTH_RADIUS_KM, texture: "earth" }}
      tracks={[{ name: "Your satellite", points: data.scene.primary_orbit_km, color: PRIMARY, width: 2 }, { name: "Other object", points: data.scene.secondary_orbit_km, color: SECONDARY, width: 2, dash: [6, 5] }]}
      movers={[{ name: "Your satellite", points: data.scene.primary_km, color: PRIMARY, model: SATELLITE, pixels: 72, chase: true }, { name: "Other object", points: data.scene.secondary_km, color: SECONDARY }]}
      markers={[{ name: "Where they pass", at: data.scene.primary_km[Math.max(0, minutes.findIndex((m) => m >= 0))], color: "#ffffff", shape: "ring" }]}
      fit={data.scene.primary_orbit_km}
      overlay={<Readout items={[["Until they pass", `${plain(-minutes[now])} min`], ["Distance", gap(apart)]]} />}
      note={`Orbits are to scale. They meet at an angle of ${plain(data.crossing_angle_deg)}° and close in at ${format(data.relative_speed_km_s, 1)} km every second. Both are equally high in this example, so they also pass each other half a lap earlier. That pass is not judged here.`} />}
    <PlaybackBar play={play} name="pass" label={near ? `${steady(close.seconds[Math.min(now, close.seconds.length - 1)] * 1000, 0)} ms` : `${plain(minutes[Math.min(now, minutes.length - 1)])} min`} />
  </section>;
}

function Results({ data, values }: { data: Result; values: LabValues }) {
  const plan = data.action_needed ? data.maneuver.chosen : null, lead = Number(values.lead);
  const real = String(values.epoch).startsWith("2009-02-09") && Number(values.altitude) === 789;
  const charts = useMemo(() => ({
    burns: [
      { name: "Push along the path", values: data.maneuver.along_track_m_s.map((v) => v == null ? null : Math.max(v * 1000, 1e-3)), slot: 1 as const },
      { name: "Push up or down", values: data.maneuver.radial_m_s.map((v) => v == null ? null : Math.max(v * 1000, 1e-3)), slot: 2 as const },
    ],
    dilution: { x: data.dilution.scale.map(Math.log10), series: [{ name: "Chance of a hit", values: data.dilution.pc.map((v) => v >= 1e-10 ? v : null), slot: 3 as const }], limits: [{ value: data.pc_threshold, label: "Your limit" }] },
  }), [data]);
  const fixed = plan && plan.pc_after <= data.pc_threshold * 1.0001;
  return <>
    <Takeaway tone={data.action_needed ? "warn" : "good"} title={data.action_needed ? `Move out of the way: the chance of a hit is ${odds(data.pc)}` : `Stay where you are: the chance of a hit is ${odds(data.pc)}`}>
      {data.action_needed && plan ? <>Your limit is {odds(data.pc_threshold)}. A push of only {push(Math.abs(plan.delta_v_m_s))}, {plain(lead, 1)} hours before they pass, moves the best guess from {plain(data.miss_distance_m)} m to {gap(plan.exact_miss_distance_m / 1000)} apart{fixed ? " and brings the risk down to that limit" : ", which still leaves " + odds(plan.pc_after)}.</> : data.action_needed ? <>No push below 2 m/s at this moment is enough. Try moving earlier.</> : <>That is below your limit of {odds(data.pc_threshold)}. The best guess is that they pass {plain(data.miss_distance_m)} m apart on {when(data.tca_utc)}.</>}
    </Takeaway>
    {real ? <div className="panel real-case"><h2>This one really happened</h2><p>On 10 February 2009 the satellites Iridium 33 and Cosmos 2251 hit each other 789 km above Siberia. The public forecast that afternoon said they would miss by 584 m. That number looked safe, but it was only the middle of a large cloud.</p><p className="chart-note">Height, tilts and the 584 m are from the sources below. The size of the clouds, the split of the 584 m into up and sideways, and the crossing angle are our assumptions; the crossing angle was chosen to match the reported 11.7 km/s.</p></div> : null}
    <Pass data={data} />
    <Stats items={[
      { label: "Chance of a hit", value: odds(data.pc), note: `Your limit: ${odds(data.pc_threshold)}` },
      { label: "Best guess", value: plain(data.miss_distance_m), unit: "m apart", note: when(data.tca_utc) },
      { label: "Speed toward each other", value: format(data.relative_speed_km_s, 1), unit: "km/s", note: `Crossing at ${plain(data.crossing_angle_deg)}°` },
      { label: "Smallest push that helps", value: plan ? push(Math.abs(plan.delta_v_m_s)) : "None", note: plan ? `${plan.direction === "radial" ? "Up or down" : "Along the path"}, ${plain(lead, 1)} h before` : data.action_needed ? "Not possible under 2 m/s" : "No need to move" },
    ]} />
    <ChartPanel title="Where the other object may cross" note={<>Looking along its flight, with a hit in the middle. It crosses somewhere in the blue cloud: 39% of cases fall in the inner ring, 86% in the second and 99% in the outer one. The orange circle is where the two bodies would touch, {plain(data.hard_body_radius_m)} m wide on each side.</>}>
      <EncounterPlane data={data} />
    </ChartPanel>
    <div className="chart-pair">
      <ChartPanel title="Move early, push less" note="A push along the path changes how long a lap takes, so the gap grows with every lap. Pushing up or down only shifts the orbit back and forth.">
        <LineChart title="Smallest push that is enough" x={data.maneuver.lead_hours} series={charts.burns} xLabel="Hours before they pass" unit="mm/s" log cursor={lead} digits={2} formatX={(v) => format(v, 0)} />
      </ChartPanel>
      <ChartPanel title="A low number can also mean poor data" note={<>If the clouds were larger, the risk would first rise and then fall again, because the possible places spread out. The worst case for this pass is {odds(data.dilution.max_pc)}. Better tracking, not a bigger cloud, makes a pass safe.</>}>
        <LineChart title="Chance of a hit for larger and smaller clouds" x={charts.dilution.x} series={charts.dilution.series} xLabel="Size of the clouds (1 = yours)" unit="chance" log limits={charts.dilution.limits} cursor={0} formatX={(v) => format(10 ** v, v < 0 ? 2 : 0)} />
      </ChartPanel>
    </div>
  </>;
}

/** Typical 1σ position errors in metres: up, along the path, sideways. */
const TRACKING: Record<string, number[]> = { sharp: [10, 80, 8], usual: [40, 400, 30], poor: [300, 4000, 250] };
const sigma = (v: LabValues, who: "1" | "2") => TRACKING[String(v[`known${who}`])] ?? [v[`r${who}`], v[`t${who}`], v[`n${who}`]];
const LEVELS: [string, string][] = [["sharp", "Very well: it reports its own position"], ["usual", "Well: tracked by radar"], ["poor", "Poorly: small debris"], ["own", "My own numbers"]];

const payload = (v: LabValues) => ({
  epoch_utc: `${v.epoch}:00Z`, hours_to_tca: v.hours, altitude_km: v.altitude,
  primary_inclination_deg: v.i1, primary_raan_deg: v.raan1, secondary_inclination_deg: v.i2, secondary_raan_deg: v.raan2,
  miss_radial_m: v.radial, miss_cross_m: v.cross, primary_sigma_m: sigma(v, "1"), secondary_sigma_m: sigma(v, "2"),
  hard_body_radius_m: v.hbr, pc_threshold: Number(v.threshold), lead_hours: v.lead, burn_direction: v.direction,
});

export function ConjunctionLab() {
  return <Lab<Result> path="conjunction/assess" action="Check the risk" waiting="Comparing the two clouds…" payload={payload}
    defaults={{ epoch: "2027-03-01T00:00", hours: 30, altitude: 550, i1: 53, raan1: 0, i2: 97.6, raan2: 40, radial: 60, cross: 120, known1: "sharp", known2: "usual", r1: 10, t1: 80, n1: 8, r2: 40, t2: 400, n2: 30, hbr: 15, threshold: "0.0001", lead: 12, direction: "along-track" }}
    presets={[
      { name: "A close pass", values: {} },
      { name: "Comfortably far", values: { radial: 900, cross: 1500 } },
      { name: "Small debris, poorly known", values: { known2: "poor", radial: 300, cross: 500 } },
      { name: "Only 2 hours’ warning", values: { lead: 2 } },
      { name: "Real case: Iridium and Cosmos, 2009", values: { epoch: "2009-02-09T16:56", hours: 24, altitude: 789, i1: 86, raan1: 106, i2: 74, raan2: 0, radial: 100, cross: 575.4, known1: "own", known2: "own", r1: 100, t1: 1000, n1: 100, r2: 100, t2: 1000, n2: 100, hbr: 10 } },
    ]}
    groups={[
      { title: "The forecast", fields: [{ key: "radial", label: "Gap, up or down", unit: "m", min: -5000, max: 5000 }, { key: "cross", label: "Gap, sideways", unit: "m", min: -5000, max: 5000 }, { key: "altitude", label: "Height", unit: "km", min: 200, max: 2000 }, { key: "hours", label: "Time left", unit: "h", min: 2, max: 72 }] },
      { title: "How well do you know the positions?", fields: [{ key: "known1", label: "Your satellite", kind: "select", wide: true, options: LEVELS }, { key: "known2", label: "The other object", kind: "select", wide: true, options: LEVELS }] },
      { title: "Your 1σ error", fields: [{ key: "r1", label: "Up", unit: "m", min: 0.1, max: 20000, when: (v) => v.known1 === "own" }, { key: "t1", label: "Along the path", unit: "m", min: 0.1, max: 20000, when: (v) => v.known1 === "own" }, { key: "n1", label: "Sideways", unit: "m", min: 0.1, max: 20000, wide: true, when: (v) => v.known1 === "own" }] },
      { title: "Other object’s 1σ error", fields: [{ key: "r2", label: "Up", unit: "m", min: 0.1, max: 20000, when: (v) => v.known2 === "own" }, { key: "t2", label: "Along the path", unit: "m", min: 0.1, max: 20000, when: (v) => v.known2 === "own" }, { key: "n2", label: "Sideways", unit: "m", min: 0.1, max: 20000, wide: true, when: (v) => v.known2 === "own" }] },
      { title: "Your move", fields: [{ key: "lead", label: "Push this long before", unit: "h", min: 0.1, max: 71, wide: true }, { key: "threshold", label: "Risk you accept", kind: "select", options: [["0.001", "1 in 1,000"], ["0.0001", "1 in 10,000 (usual)"], ["0.00001", "1 in 100,000"]], wide: true }] },
      { title: "More settings", advanced: true, fields: [{ key: "epoch", label: "Forecast made", unit: "UTC", kind: "datetime" }, { key: "direction", label: "Push direction", kind: "select", wide: true, options: [["along-track", "Along the path"], ["radial", "Up or down"]] }, { key: "hbr", label: "Combined object radius", unit: "m", min: 0.1, max: 100, wide: true }, { key: "i1", label: "Your orbit tilt", unit: "deg", min: 0, max: 180 }, { key: "raan1", label: "Your node", unit: "deg", min: -360, max: 360 }, { key: "i2", label: "Other orbit tilt", unit: "deg", min: 0, max: 180 }, { key: "raan2", label: "Other node", unit: "deg", min: -360, max: 360 }] },
    ]}>{(data, values) => <Results data={data} values={values} />}</Lab>;
}

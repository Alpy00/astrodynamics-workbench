"use client";

import { memo, useMemo } from "react";

import { ChartPanel, Lab, Readout, Stats, Takeaway, type LabResultBase, type LabValues } from "@/components/lab";
import { format, LineChart, niceTicks, useWidth } from "@/components/line-chart";
import { PlaybackBar, usePlayback } from "@/components/playback";
import { SpaceScene } from "@/components/space-scene";

interface Plan { delta_v_m_s: number; direction: "along-track" | "radial"; burn_utc: string; exact_miss_distance_m: number; exact_tca_shift_s: number; pc_after: number; linear_miss_m: number[]; exact_miss_m: number[] }
interface Result extends LabResultBase {
  tca_utc: string; hours_to_tca: number; miss_distance_m: number; relative_speed_km_s: number; crossing_angle_deg: number;
  miss_in_frame_m: number[]; combined_sigma_m: number[]; covariance_ellipses_m: number[][][]; hard_body_radius_m: number;
  pc: number; pc_chan: number; pc_threshold: number; action_needed: boolean;
  dilution: { scale: number[]; pc: number[]; max_pc: number; scale_at_max: number };
  maneuver: { lead_hours: number[]; along_track_m_s: (number | null)[]; radial_m_s: (number | null)[]; chosen: Plan | null };
  approaches: { hours: number; distance_km: number }[];
  approach: { seconds: number[]; distance_km: number[] };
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
const speed = (m_s: number) => Math.abs(m_s) < 0.1 ? `${format(m_s * 1000, 1)} mm/s` : `${format(m_s * 100, 1)} cm/s`;
const when = (iso: string) => `${new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", second: "2-digit", timeZone: "UTC" })} UTC`;

/** Encounter plane: x along the miss vector, y completing the plane. Equal scales on both axes. */
const EncounterPlane = memo(function EncounterPlane({ data }: { data: Result }) {
  const [box, width] = useWidth<HTMLDivElement>();
  const height = Math.min(Math.max(width * 0.62, 300), 440);
  const after = data.maneuver.chosen?.exact_miss_m;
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
      <text className="ep-label" x={sx(0) + ring + 6} y={sy(0) - ring - 4}>Collision if the miss falls here</text>
      <circle className="ep-miss" cx={sx(miss[0])} cy={sy(miss[1])} r={5} />
      <text className="ep-label" x={sx(miss[0]) + 9} y={sy(miss[1]) + 16}>Predicted miss</text>
      {after ? <><line className="ep-shift" x1={sx(miss[0])} y1={sy(miss[1])} x2={sx(after[0])} y2={sy(after[1])} /><circle className="ep-after" cx={sx(after[0])} cy={sy(after[1])} r={5} /><text className="ep-label" x={sx(after[0]) + 9} y={sy(after[1]) + 4}>After the burn</text></> : null}
      <text className="chart-axis" x={width - 8} y={height - 26} textAnchor="end">along the miss, m →</text>
      <text className="chart-axis" x={8} y={16}>↑ across, m</text>
    </svg> : null}
  </div>;
});

function Results({ data, values }: { data: Result; values: LabValues }) {
  const play = usePlayback(data.scene.minutes.length, { seconds: 10 });
  const now = play.index;
  const plan = data.maneuver.chosen;
  const lead = Number(values.lead);
  const charts = useMemo(() => ({
    burns: [
      { name: "Along-track burn", values: data.maneuver.along_track_m_s.map((v) => v == null ? null : Math.max(v * 1000, 1e-3)), slot: 1 as const },
      { name: "Radial burn", values: data.maneuver.radial_m_s.map((v) => v == null ? null : Math.max(v * 1000, 1e-3)), slot: 2 as const },
    ],
    dilution: { x: data.dilution.scale.map(Math.log10), series: [{ name: "Pc", values: data.dilution.pc.map((v) => v >= 1e-10 ? v : null), slot: 3 as const }], limits: [{ value: data.pc_threshold, label: "Threshold" }] },
    approach: { x: data.approach.seconds, series: [{ name: "Distance", values: data.approach.distance_km, slot: 1 as const }] },
  }), [data]);
  const ratio = data.pc / data.pc_threshold;
  const fixed = plan && plan.pc_after <= data.pc_threshold;
  return <>
    <Takeaway tone={data.action_needed ? "warn" : "good"} title={data.action_needed ? `Collision probability ${probability(data.pc)}: ${format(ratio, ratio < 10 ? 1 : 0)} times the threshold` : `Collision probability ${probability(data.pc)}: below the threshold, no manoeuvre needed`}>
      The objects pass {format(data.miss_distance_m, 0)} m apart at {format(data.relative_speed_km_s, 2)} km/s on {when(data.tca_utc)}. {data.action_needed && plan ? <>{fixed ? "An" : "Even an"} {plan.direction} burn of {speed(Math.abs(plan.delta_v_m_s))} {format(lead, 1)} hours earlier moves the miss to {format(plan.exact_miss_distance_m, 0)} m and lowers the probability to {probability(plan.pc_after)}.</> : data.action_needed ? <>No {values.direction} burn under 2 m/s at this lead time is enough; try burning earlier.</> : null}
    </Takeaway>
    <section className="stage">
      <header><h2>The last orbit before closest approach</h2></header>
      <SpaceScene label="Orbits of both objects around Earth before the closest approach" frame={play.frame} tall elevation={25} azimuth={-60}
        body={{ name: "Earth", radius: EARTH_RADIUS_KM, texture: "earth" }}
        tracks={[{ name: "Your satellite", points: data.scene.primary_orbit_km, color: PRIMARY, width: 1.6 }, { name: "Other object", points: data.scene.secondary_orbit_km, color: SECONDARY, width: 1.6, dash: [6, 5] }]}
        movers={[{ name: "Your satellite", points: data.scene.primary_km, color: PRIMARY, ship: true }, { name: "Other object", points: data.scene.secondary_km, color: SECONDARY }]}
        markers={[{ name: "Closest approach", at: data.scene.primary_km[Math.max(0, data.scene.minutes.findIndex((m) => m >= 0))], color: "#ffffff", shape: "ring" }]}
        fit={data.scene.primary_orbit_km}
        overlay={<Readout items={[["Time to closest approach", `${format(-data.scene.minutes[now], 1)} min`], ["Separation", `${format(Math.hypot(...data.scene.primary_km[now].map((v, i) => v - data.scene.secondary_km[now][i])), 0)} km`]]} />}
        note="Positions to scale. Near the closest approach the two objects close at several kilometres per second." />
      <PlaybackBar play={play} name="approach" label={`${format(data.scene.minutes[now], 1)} min from closest approach`} />
    </section>
    <Stats items={[
      { label: "Miss distance", value: format(data.miss_distance_m, 0), unit: "m", note: `Crossing at ${format(data.crossing_angle_deg, 0)}°` },
      { label: "Probability of collision", value: probability(data.pc), note: `Chan’s series: ${probability(data.pc_chan)}` },
      { label: "Combined uncertainty", value: `${format(data.combined_sigma_m[0], 0)} × ${format(data.combined_sigma_m[1], 0)}`, unit: "m", note: "1σ in the encounter plane" },
      { label: "Avoidance burn", value: plan ? speed(Math.abs(plan.delta_v_m_s)) : "—", note: plan ? `${plan.direction}, ${format(lead, 1)} h before` : "Not needed" },
    ]} />
    <ChartPanel title="Encounter plane" note={<>Seen along the relative velocity. The ellipses hold the combined position uncertainty at 1, 2 and 3σ around the predicted miss. The probability is the share of that cloud that falls inside the small {format(data.hard_body_radius_m, 0)} m circle around the other object.</>}>
      <EncounterPlane data={data} />
    </ChartPanel>
    <div className="chart-pair">
      <ChartPanel title="Burn needed against warning time" note="Along-track burns grow the miss every orbit, so earlier burns are much cheaper. A radial burn only shifts the orbit and its effect comes and goes with each revolution.">
        <LineChart title="Smallest burn that meets the threshold" x={data.maneuver.lead_hours} series={charts.burns} xLabel="Hours before closest approach" unit="mm/s" log cursor={lead} digits={2} formatX={(v) => format(v, 0)} />
      </ChartPanel>
      <ChartPanel title="What if the uncertainty were different?" note={<>Scaling every error by the same factor first <em>raises</em> the probability as the cloud reaches the object, then lowers it as the cloud spreads thin. Highest possible: {probability(data.dilution.max_pc)} at {format(data.dilution.scale_at_max, 2)}× the given uncertainty. Low probabilities from very uncertain data can therefore be misleading.</>}>
        <LineChart title="Collision probability for scaled covariance" x={charts.dilution.x} series={charts.dilution.series} xLabel="Uncertainty scale factor (1 = as given)" unit="Pc" log limits={charts.dilution.limits} cursor={0} formatX={(v) => format(10 ** v, v < 0 ? 2 : 0)} />
      </ChartPanel>
    </div>
    <ChartPanel title="Distance around closest approach" note={plan ? `After the burn, closest approach moves by ${format(plan.exact_tca_shift_s, 3)} s.` : undefined}>
      <LineChart title="Distance between the objects" x={charts.approach.x} series={charts.approach.series} xLabel="Seconds from closest approach" unit="km" zero digits={3} formatX={(v) => format(v, 0)} />
    </ChartPanel>
  </>;
}

const payload = (v: LabValues) => ({
  epoch_utc: `${v.epoch}:00Z`, hours_to_tca: v.hours, altitude_km: v.altitude,
  primary_inclination_deg: v.i1, primary_raan_deg: v.raan1, secondary_inclination_deg: v.i2, secondary_raan_deg: v.raan2,
  miss_radial_m: v.radial, miss_cross_m: v.cross,
  primary_sigma_m: [v.r1, v.t1, v.n1], secondary_sigma_m: [v.r2, v.t2, v.n2],
  hard_body_radius_m: v.hbr, pc_threshold: Number(v.threshold), lead_hours: v.lead, burn_direction: v.direction,
});

export function ConjunctionLab() {
  return <Lab<Result> path="conjunction/assess" action="Assess the conjunction" waiting="Screening and computing Pc…" payload={payload}
    defaults={{ epoch: "2027-03-01T00:00", hours: 30, altitude: 550, i1: 53, raan1: 0, i2: 97.6, raan2: 40, radial: 60, cross: 120, r1: 10, t1: 80, n1: 8, r2: 40, t2: 400, n2: 30, hbr: 15, threshold: "0.0001", lead: 12, direction: "along-track" }}
    presets={[
      { name: "Close pass", values: {} },
      { name: "Poorly tracked debris", values: { r2: 300, t2: 4000, n2: 250, radial: 300, cross: 500 } },
      { name: "Head-on, little warning", values: { i2: 127, raan2: 180, lead: 2 } },
      { name: "Radial burn", values: { direction: "radial", lead: 6 } },
    ]}
    groups={[
      { title: "Encounter", fields: [{ key: "epoch", label: "Screening epoch", unit: "UTC", kind: "datetime" }, { key: "hours", label: "Time to closest approach", unit: "h", min: 2, max: 72 }, { key: "altitude", label: "Altitude", unit: "km", min: 200, max: 2000 }, { key: "radial", label: "Miss, radial", unit: "m", min: -5000, max: 5000 }, { key: "cross", label: "Miss, across", unit: "m", min: -5000, max: 5000 }, { key: "hbr", label: "Combined object radius", unit: "m", min: 0.1, max: 100 }] },
      { title: "Orbits", fields: [{ key: "i1", label: "Your inclination", unit: "deg", min: 0, max: 180 }, { key: "raan1", label: "Your node", unit: "deg", min: -360, max: 360 }, { key: "i2", label: "Other inclination", unit: "deg", min: 0, max: 180 }, { key: "raan2", label: "Other node", unit: "deg", min: -360, max: 360 }] },
      { title: "Avoidance", fields: [{ key: "lead", label: "Burn before closest approach", unit: "h", min: 0.1, max: 71 }, { key: "direction", label: "Burn direction", kind: "select", options: [["along-track", "Along-track"], ["radial", "Radial"]] }, { key: "threshold", label: "Manoeuvre threshold", kind: "select", options: [["0.001", "1 in 1,000"], ["0.0001", "1 in 10,000"], ["0.00001", "1 in 100,000"]], wide: true }] },
      { title: "Position uncertainty, 1σ", advanced: true, fields: [{ key: "r1", label: "Yours, radial", unit: "m", min: 0.1, max: 20000 }, { key: "t1", label: "Yours, along-track", unit: "m", min: 0.1, max: 20000 }, { key: "n1", label: "Yours, cross-track", unit: "m", min: 0.1, max: 20000, wide: true }, { key: "r2", label: "Other, radial", unit: "m", min: 0.1, max: 20000 }, { key: "t2", label: "Other, along-track", unit: "m", min: 0.1, max: 20000 }, { key: "n2", label: "Other, cross-track", unit: "m", min: 0.1, max: 20000, wide: true }] },
    ]}>{(data, values) => <Results data={data} values={values} />}</Lab>;
}

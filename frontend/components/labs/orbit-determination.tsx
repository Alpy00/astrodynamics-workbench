"use client";

import { memo, useMemo, useState } from "react";

import { ChartPanel, Choice, Lab, plain, Readout, Stats, Takeaway, type LabResultBase, type LabValues } from "@/components/lab";
import { format, LineChart, niceTicks, useWidth } from "@/components/line-chart";
import { PlaybackBar, usePlayback } from "@/components/playback";
import { sampleAt, SpaceScene } from "@/components/space-scene";
import { SATELLITE } from "@/lib/craft-models";

interface Pass { station: string; start_h: number; end_h: number; max_elevation_deg: number; count: number }
interface Result extends LabResultBase {
  measurements: number; passes: Pass[]; iterations: number; rms_history: number[]; final_rms: number;
  estimate_error: { position_rtn_m: number[]; velocity_rtn_mm_s: number[]; position_m: number; velocity_mm_s: number; initial_position_m: number; initial_velocity_mm_s: number };
  sigma_epoch: { position_rtn_m: number[]; velocity_rtn_mm_s: number[] };
  residuals: { hours: number[]; station: string[]; kind: ("range" | "range-rate")[]; value: number[]; normalized: number[] };
  prediction: { hours: number[]; sigma_rtn_m: number[][]; error_rtn_m: number[][]; tracking_end_h: number };
  orbit_period_min: number; stations: string[];
  scene: { hours: number[]; known_to_m: number[]; position_km: number[][]; stations: { name: string; position_km: number[]; tracking: boolean[] }[] };
}

export const STATION_OPTIONS = [
  ["kiruna", "Kiruna, Sweden"], ["svalbard", "Svalbard, Norway"], ["usuda", "Usuda, Japan"], ["canberra", "Canberra, Australia"],
  ["madrid", "Madrid, Spain"], ["goldstone", "Goldstone, USA"], ["hartebeesthoek", "Hartebeesthoek, South Africa"], ["santiago", "Santiago, Chile"],
] as const;
const AXES = [["1", "Along-track"], ["0", "Radial"], ["2", "Cross-track"]] as const;
const EARTH = 6378.137;
const metres = (value: number) => { const size = Math.abs(value); return size >= 1000 ? `${plain(value / 1000, size < 10000 ? 1 : 0)} km` : size >= 1 ? `${plain(value, size < 10 ? 1 : 0)} m` : size >= 0.01 || size === 0 ? `${plain(value * 100)} cm` : `${plain(value * 1000, size < 0.001 ? 2 : 1)} mm`; };
const clock = (hours: number) => `${Math.floor(hours)} h ${String(Math.floor(hours % 1 * 60)).padStart(2, "0")} min`;
/** The bubble shows size on a logarithmic scale: one step for every factor of ten. */
const bubble = (known: number) => 140 + 230 * Math.max(0, Math.log10(Math.max(known, 0.1)) + 1);
const trust = (known: number) => known < 30 ? "#9fe08a" : known < 1000 ? "#ffd36b" : "#ff8a5c";

/** The satellite, the stations that see it and the bubble of places where it may be. */
function Tracking({ data }: { data: Result }) {
  const { scene } = data;
  const play = usePlayback(scene.hours.length, { seconds: Math.min(80, scene.hours.length / 18) });
  const now = play.index, at = sampleAt(scene.position_km, play.frame), known = scene.known_to_m[now], hour = scene.hours[now];
  const lap = Math.ceil(data.orbit_period_min / 60 / (scene.hours[1] - scene.hours[0]));
  const seeing = scene.stations.filter((station) => station.tracking[now]);
  const over = hour > data.prediction.tracking_end_h, first = scene.stations.every((station) => !station.tracking.slice(0, now + 1).some(Boolean));
  const color = trust(known), size = bubble(known);
  const rings = useMemo(() => [[0, 1], [1, 2], [0, 2]].map(([a, b]) => Array.from({ length: 49 }, (_, index) => { const angle = index * Math.PI / 24, point = [0, 0, 0]; point[a] = Math.cos(angle); point[b] = Math.sin(angle); return point; })), []);
  // Open with the stations in view.
  const facing = useMemo(() => {
    const [x, y, z] = scene.stations.reduce<number[]>((sum, station) => sum.map((value, axis) => value + station.position_km[axis]), [0, 0, 0]);
    return [Math.atan2(y, x) * 180 / Math.PI - 35, Math.max(12, Math.min(38, Math.atan2(z, Math.hypot(x, y)) * 180 / Math.PI * 0.6))];
  }, [scene]);
  const [title, text] = over ? ["Nobody measures any more", "The orbit is only predicted now. A small error in speed adds up on every lap."]
    : seeing.length ? [`${seeing.map((station) => station.name).join(" and ")} ${seeing.length > 1 ? "see" : "sees"} it`, "The distance and its rate of change are measured. The bubble shrinks."]
    : first ? ["Only a first guess", "Nobody has measured anything yet. The satellite may be anywhere in this bubble."]
    : ["Out of sight", "It is on the other side of the Earth or too low. The bubble slowly grows again."];
  const events = data.passes.slice().sort((a, b) => a.start_h - b.start_h).filter((_, index) => index === 0).map((pass) => ({ frame: scene.hours.findIndex((value) => value >= pass.start_h), label: "first contact" }));
  return <section className="stage">
    <header><h2>Finding the satellite</h2></header>
    <SpaceScene label="The satellite, the ground stations and the uncertainty of its position" frame={play.frame} tall azimuth={facing[0]} elevation={facing[1]} centerOnBody
      body={{ name: "Earth", radius: EARTH, texture: "earth", rotation: [1, 0, 0, 0, 1, 0, 0, 0, 1] }} fit={scene.position_km}
      tracks={[
        { name: "The last lap", points: [...scene.position_km.slice(Math.max(0, now - lap), now + 1), at], color: "#8fd0ff", width: 1.8 },
        ...seeing.map((station, index) => ({ name: "Measurement", points: [station.position_km, at], color: "#ffffff", width: 2, legend: index === 0 })),
        ...rings.map((ring, index) => ({ name: "Where it may be", points: ring.map((point) => point.map((value, axis) => at[axis] + value * size)), color, width: 1.5, legend: index === 0 })),
      ]}
      movers={[{ name: "Satellite", points: scene.position_km, color: "#8fd0ff", model: SATELLITE, pixels: 64, chase: true }]}
      markers={scene.stations.map((station) => ({ name: station.name, at: station.position_km, color: station.tracking[now] ? "#ffffff" : "#ffb35c", shape: station.tracking[now] ? "ring" as const : "dot" as const }))}
      overlay={<><div className="step-text"><strong>{title}</strong><p>{text}</p></div><Readout items={[["Position known to", metres(known)], ["Time", clock(hour)]]} /></>}
      note="The view turns with the Earth, so the stations stand still. The bubble is a symbol: it gets one step smaller each time the position is known ten times better. Its true size would be invisible." />
    <PlaybackBar play={play} name="tracking" label={clock(hour)} events={[...events, ...(data.prediction.hours[data.prediction.hours.length - 1] > data.prediction.tracking_end_h ? [{ frame: scene.hours.findIndex((value) => value >= data.prediction.tracking_end_h), label: "last contact" }] : [])]} />
  </section>;
}

/** One row per station; a bar for each pass, shaded by its highest elevation. */
const PassTimeline = memo(function PassTimeline({ data }: { data: Result }) {
  const [box, width] = useWidth<HTMLDivElement>();
  const label = 168;
  const row = 30;
  const height = data.stations.length * row + 40;
  const span = data.prediction.tracking_end_h;
  const sx = (h: number) => label + h / span * Math.max(10, width - label - 16);
  return <div ref={box} className="pass-timeline" style={{ height }}>
    {width > 0 ? <svg width={width} height={height} role="img" aria-label={`Tracking passes: ${data.passes.length} passes over ${format(span, 0)} hours`}>
      {niceTicks(0, span, Math.max(2, Math.floor((width - label) / 90))).map((tick) => <g key={tick}><line className="chart-grid" x1={sx(tick)} x2={sx(tick)} y1={4} y2={height - 26} /><text className="chart-tick" x={sx(tick)} y={height - 8} textAnchor="middle">{format(tick, 0)} h</text></g>)}
      {data.stations.map((name, index) => {
        const passes = data.passes.filter((pass) => pass.station === name);
        const y = 8 + index * row;
        return <g key={name}>
          <text className="pt-name" x={0} y={y + 15}>{name}</text>
          <line className="pt-rail" x1={sx(0)} x2={sx(span)} y1={y + 11} y2={y + 11} />
          {passes.length === 0 ? <text className="chart-tick" x={sx(0) + 8} y={y + 15}>No pass above the mask</text> : null}
          {passes.map((pass) => <rect key={pass.start_h} className="pt-pass" x={sx(pass.start_h)} y={y + 2} width={Math.max(3, sx(pass.end_h) - sx(pass.start_h))} height={18} rx={3} style={{ opacity: 0.45 + 0.55 * Math.min(1, pass.max_elevation_deg / 70) }}>
            <title>{`${name}: ${format(pass.start_h, 2)}–${format(pass.end_h, 2)} h, highest ${format(pass.max_elevation_deg, 0)}°, ${pass.count} samples`}</title>
          </rect>)}
        </g>;
      })}
    </svg> : null}
  </div>;
});

/** Normalized residual of every measurement against time, with the ±3σ band. */
const ResidualPlot = memo(function ResidualPlot({ data }: { data: Result }) {
  const [box, width] = useWidth<HTMLDivElement>();
  const height = 260;
  const margin = { left: 44, right: 14, top: 14, bottom: 36 };
  const r = data.residuals;
  const limit = Math.max(4, ...r.normalized.map(Math.abs));
  const clipped = Math.min(limit, 12);
  const span = data.prediction.tracking_end_h;
  const sx = (h: number) => margin.left + h / span * (width - margin.left - margin.right);
  const sy = (v: number) => margin.top + (1 - (Math.max(-clipped, Math.min(clipped, v)) + clipped) / (2 * clipped)) * (height - margin.top - margin.bottom);
  const kinds = [...new Set(r.kind)];
  return <div className="line-chart">
    {kinds.length > 1 ? <div className="chart-legend">{kinds.map((kind) => <span key={kind}><i className={`series-${kind === "range" ? 1 : 2}`} />{kind === "range" ? "Range" : "Range rate"}</span>)}</div> : null}
    <div ref={box} className="chart-box" style={{ height }}>
      {width > 0 ? <svg width={width} height={height} role="img" aria-label={`Normalized residuals of ${data.measurements} measurements`}>
        <rect className="rp-band" x={margin.left} width={width - margin.left - margin.right} y={sy(3)} height={sy(-3) - sy(3)} />
        {niceTicks(-clipped, clipped, 4).map((tick) => <g key={tick}><line className="chart-grid" x1={margin.left} x2={width - margin.right} y1={sy(tick)} y2={sy(tick)} /><text className="chart-tick" x={margin.left - 8} y={sy(tick) + 4} textAnchor="end">{format(tick, 0)}</text></g>)}
        {niceTicks(0, span, Math.max(2, Math.floor(width / 110))).map((tick) => <text key={tick} className="chart-tick" x={sx(tick)} y={height - margin.bottom + 18} textAnchor="middle">{format(tick, 0)}</text>)}
        <text className="chart-axis" x={(width + margin.left) / 2} y={height - 4} textAnchor="middle">Hours after epoch</text>
        <text className="chart-limit-label" x={width - margin.right - 4} y={sy(3) - 5} textAnchor="end">±3σ</text>
        {r.hours.map((hour, index) => <circle key={index} className={`rp-dot series-dot series-${r.kind[index] === "range" ? 1 : 2}`} cx={sx(hour)} cy={sy(r.normalized[index])} r={2.2} />)}
      </svg> : null}
    </div>
  </div>;
});

function Results({ data }: { data: Result }) {
  const [axis, setAxis] = useState<(typeof AXES)[number][0]>("1");
  const k = Number(axis);
  const prediction = useMemo(() => [
    { name: "3σ uncertainty", values: data.prediction.sigma_rtn_m.map((row) => 3 * row[k]), slot: 3 as const, area: true },
    { name: "Actual error (size)", values: data.prediction.error_rtn_m.map((row) => Math.abs(row[k])), slot: 1 as const },
  ], [data, k]);
  const convergence = useMemo(() => [{ name: "Weighted RMS", values: data.rms_history.map((v) => Math.max(v, 1e-3)), slot: 2 as const }], [data]);
  const known = useMemo(() => [{ name: "Position known to", values: data.scene.known_to_m, slot: 1 as const, area: true }], [data]);
  const end = data.prediction.hours.length - 1, size = (row: number[]) => Math.hypot(...row);
  // Hours arrive rounded to four decimals.
  const found = data.prediction.hours.findIndex((hour) => hour >= data.prediction.tracking_end_h - 1e-4), lastIn = found < 0 ? end : found;
  const errors = data.prediction.error_rtn_m.map(size), atEnd = size(data.prediction.sigma_rtn_m[lastIn]);
  const consistent = data.final_rms < 1.5;
  const predicting = data.prediction.hours[end] > data.prediction.tracking_end_h + 1e-3;
  const quiet = plain(data.prediction.hours[end] - data.prediction.tracking_end_h);
  return <>
    <Takeaway tone={consistent ? "good" : "warn"} title={consistent ? `Found: its position is known to about ${metres(atEnd)}` : `Something is missing: the best orbit is still ${metres(Math.max(...errors.slice(0, lastIn + 1)))} off`}>
      {consistent
        ? <>We started {metres(data.estimate_error.initial_position_m)} off. {data.measurements} measurements in {data.passes.length} passes were enough to find the one orbit that fits them all.{predicting ? <> After {quiet} more hours without contact, the uncertainty has grown to {metres(size(data.prediction.sigma_rtn_m[end]))}.</> : null}</>
        : <>The real satellite feels the Earth’s bulge, but the calculation does not know about it. The measurements miss the best orbit by {plain(data.final_rms)} times their normal error. That is how engineers notice a missing force.</>}
    </Takeaway>
    <Tracking data={data} />
    <Stats items={[
      { label: "Known at the last contact", value: metres(atEnd), note: consistent ? `True error then: ${metres(errors[lastIn])}` : `But the true error is ${metres(errors[lastIn])}` },
      { label: predicting ? `${quiet} hours later` : "At the end", value: metres(size(data.prediction.sigma_rtn_m[end])), note: `True error then: ${metres(errors[end])}` },
      { label: "Measurements", value: plain(data.measurements), note: `${data.passes.length} passes, ${data.stations.length} station${data.stations.length > 1 ? "s" : ""}` },
      { label: "Do they fit?", value: consistent ? "Yes" : "No", note: `Misfit ${format(data.final_rms, 2)} times the expected error` },
    ]} />
    <ChartPanel title="How well we know the position" note="Every pass over a station makes the line drop. Between passes it creeps up again. One step on this scale is a factor of ten.">
      <LineChart title="Uncertainty of the position over time" x={data.scene.hours} series={known} xLabel="Hours after the start" unit="m" log digits={2} formatX={(v) => format(v, 0)} />
    </ChartPanel>
    <ChartPanel title="When each station sees the satellite" note={`One lap takes ${plain(data.orbit_period_min)} minutes, but the Earth turns below, so each station gets its passes in groups.`}>
      <PassTimeline data={data} />
    </ChartPanel>
    <details className="panel expert"><summary>Details for specialists: residuals, convergence and error envelope</summary>
      <h3>Residuals after the fit</h3><ResidualPlot data={data} /><p className="chart-note">Measured minus computed, divided by the noise. A good fit leaves a band without structure inside ±3. Arcs mean that the model is missing something.</p>
      <h3>Convergence</h3><LineChart title="Weighted residual RMS per iteration" x={data.rms_history.map((_, i) => i)} series={convergence} xLabel="Iteration" unit="× noise" log digits={3} step formatX={(v) => format(v, 0)} /><p className="chart-note">The fit starts on a short arc and adds passes. Every jump marks new passes that join the fit.</p>
      <h3>Error against its 3σ envelope</h3><Choice label="Direction" value={axis} onChange={setAxis} options={AXES} />
      <LineChart title="Position error and its 3σ envelope" x={data.prediction.hours} series={prediction} xLabel="Hours after the start" unit="m" zero cursor={data.prediction.tracking_end_h} digits={3} formatX={(v) => format(v, 0)} /><p className="chart-note">Covariance of the full fit, carried forward with the transition matrix. 1σ at the start: {data.sigma_epoch.position_rtn_m.map((v) => format(v, 2)).join(" / ")} m radial, along-track and cross-track.</p>
    </details>
  </>;
}

const payload = (v: LabValues) => ({
  perigee_altitude_km: v.perigee, apogee_altitude_km: v.apogee, inclination_deg: v.inclination, raan_deg: v.raan,
  argument_of_periapsis_deg: v.argp, true_anomaly_deg: v.anomaly, epoch_utc: `${v.epoch}:00Z`,
  tracking_hours: v.tracking, prediction_hours: v.prediction,
  stations: STATION_OPTIONS.map(([key]) => key).filter((key) => v[key]),
  measurements: v.measurements, range_sigma_m: v.range_sigma, range_rate_sigma_mm_s: v.rate_sigma, interval_s: v.interval,
  min_elevation_deg: v.mask, initial_error_km: v.error_km, initial_error_m_s: v.error_m_s, truth_j2: v.j2, seed: v.seed,
});

const NO_STATIONS = Object.fromEntries(STATION_OPTIONS.map(([key]) => [key, false]));

export function OrbitDeterminationLab() {
  return <Lab<Result> path="orbit-determination/fit" action="Track the satellite" waiting="Measuring and fitting…" payload={payload}
    defaults={{ perigee: 500, apogee: 520, inclination: 97.4, raan: 30, argp: 0, anomaly: 0, epoch: "2027-03-01T00:00", tracking: 24, prediction: 24, ...NO_STATIONS, kiruna: true, svalbard: true, measurements: "range-and-rate", range_sigma: 5, rate_sigma: 1, interval: 30, mask: 10, error_km: 5, error_m_s: 5, j2: false, seed: 1 }}
    presets={[
      { name: "Two stations in the north", values: {} },
      { name: "Only one station", values: { ...NO_STATIONS, usuda: true, inclination: 51.6, raan: 120 } },
      { name: "Only distance measured", values: { measurements: "range" } },
      { name: "A force we forgot", values: { j2: true } },
      { name: "High orbit, three big dishes", values: { ...NO_STATIONS, canberra: true, madrid: true, goldstone: true, perigee: 20000, apogee: 20200, inclination: 55, interval: 120 } },
    ]}
    groups={[
      { title: "Stations on the ground", fields: STATION_OPTIONS.map(([key, label]) => ({ key, label, kind: "check" as const })) },
      { title: "Time", fields: [{ key: "tracking", label: "Track it for", unit: "h", min: 1, max: 72 }, { key: "prediction", label: "Then only predict", unit: "h", min: 0, max: 96 }] },
      { title: "Measuring", fields: [{ key: "measurements", label: "What is measured", kind: "select", options: [["range-and-rate", "Distance and its change"], ["range", "Only the distance"], ["range-rate", "Only the change of distance"]], wide: true }, { key: "range_sigma", label: "Distance error", unit: "m", min: 0.01, max: 1000 }, { key: "rate_sigma", label: "Speed error", unit: "mm/s", min: 0.001, max: 1000 }, { key: "j2", label: "Forget the Earth’s bulge", kind: "check", hint: "The real orbit feels it, the calculation does not" }] },
      { title: "Orbit", advanced: true, fields: [{ key: "perigee", label: "Perigee altitude", unit: "km", min: 150, max: 40000 }, { key: "apogee", label: "Apogee altitude", unit: "km", min: 150, max: 40000 }, { key: "inclination", label: "Inclination", unit: "deg", min: 0, max: 180 }, { key: "raan", label: "Ascending node", unit: "deg", min: -360, max: 360 }, { key: "argp", label: "Argument of perigee", unit: "deg", min: -360, max: 360 }, { key: "anomaly", label: "True anomaly", unit: "deg", min: -360, max: 360 }, { key: "epoch", label: "Epoch", unit: "UTC", kind: "datetime" }] },
      { title: "More settings", advanced: true, fields: [{ key: "interval", label: "Sample interval", unit: "s", min: 5, max: 600 }, { key: "mask", label: "Elevation mask", unit: "deg", min: 0, max: 45 }, { key: "error_km", label: "First-guess error", unit: "km", min: 0, max: 100 }, { key: "error_m_s", label: "First-guess error", unit: "m/s", min: 0, max: 100 }, { key: "seed", label: "Noise seed", min: 0, max: 1000000 }] },
    ]}>{(data) => <Results data={data} />}</Lab>;
}

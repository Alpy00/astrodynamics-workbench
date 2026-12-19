"use client";

import { memo, useMemo, useState } from "react";

import { ChartPanel, Choice, Lab, Stats, Takeaway, type LabResultBase, type LabValues } from "@/components/lab";
import { format, LineChart, niceTicks, useWidth } from "@/components/line-chart";

interface Pass { station: string; start_h: number; end_h: number; max_elevation_deg: number; count: number }
interface Result extends LabResultBase {
  measurements: number; passes: Pass[]; iterations: number; rms_history: number[]; final_rms: number;
  estimate_error: { position_rtn_m: number[]; velocity_rtn_mm_s: number[]; position_m: number; velocity_mm_s: number; initial_position_m: number; initial_velocity_mm_s: number };
  sigma_epoch: { position_rtn_m: number[]; velocity_rtn_mm_s: number[] };
  residuals: { hours: number[]; station: string[]; kind: ("range" | "range-rate")[]; value: number[]; normalized: number[] };
  prediction: { hours: number[]; sigma_rtn_m: number[][]; error_rtn_m: number[][]; tracking_end_h: number };
  orbit_period_min: number; stations: string[];
}

export const STATION_OPTIONS = [
  ["kiruna", "Kiruna, Sweden"], ["svalbard", "Svalbard, Norway"], ["usuda", "Usuda, Japan"], ["canberra", "Canberra, Australia"],
  ["madrid", "Madrid, Spain"], ["goldstone", "Goldstone, USA"], ["hartebeesthoek", "Hartebeesthoek, South Africa"], ["santiago", "Santiago, Chile"],
] as const;
const AXES = [["1", "Along-track"], ["0", "Radial"], ["2", "Cross-track"]] as const;
const metres = (value: number) => Math.abs(value) >= 1000 ? `${format(value / 1000, 3)} km` : Math.abs(value) >= 1 ? `${format(value, 3)} m` : `${format(value * 100, 2)} cm`;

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
  const end = data.prediction.hours.length - 1;
  const endSigma = Math.hypot(...data.prediction.sigma_rtn_m[end]);
  const endError = Math.hypot(...data.prediction.error_rtn_m[end]);
  const consistent = data.final_rms < 1.5;
  const predicting = data.prediction.hours[end] > data.prediction.tracking_end_h + 1e-6;
  return <>
    <Takeaway tone={consistent ? "good" : "warn"} title={consistent ? `Orbit fixed to ${metres(data.estimate_error.position_m)} from ${data.measurements} measurements` : `The fit does not match the data: residuals are ${format(data.final_rms, 0)} times the noise`}>
      {consistent
        ? <>Starting {format(data.estimate_error.initial_position_m / 1000, 1)} km off, the least-squares fit converged in {data.iterations} iterations. The residuals look like the simulated noise, so the covariance can be trusted.</>
        : <>The estimator assumes two-body motion while the truth contains a force it does not know. It still finds the best two-body orbit, but the residuals show a pattern and the real error ({metres(data.estimate_error.position_m)}) is far larger than its own uncertainty claims.</>}
      {predicting ? <> After {format(data.prediction.hours[end] - data.prediction.tracking_end_h, 0)} h without tracking the predicted 1σ uncertainty is {metres(endSigma)}; the actual error is {metres(endError)}.</> : null}
    </Takeaway>
    <Stats items={[
      { label: "Measurements", value: format(data.measurements, 0), note: `${data.passes.length} passes over ${data.stations.length} station${data.stations.length > 1 ? "s" : ""}` },
      { label: "Position error at epoch", value: metres(data.estimate_error.position_m), note: `1σ: ${data.sigma_epoch.position_rtn_m.map((v) => format(v, 2)).join(" / ")} m (R/T/N)` },
      { label: "Velocity error at epoch", value: format(data.estimate_error.velocity_mm_s, 2), unit: "mm/s", note: `Started at ${format(data.estimate_error.initial_velocity_mm_s / 1000, 1)} m/s` },
      { label: "Weighted residual RMS", value: format(data.final_rms, 2), note: consistent ? "Near 1: matches the noise" : "Far above 1: model error" },
    ]} />
    <ChartPanel title="When the stations see the satellite" note={`Each bar is one pass above the elevation mask, darker when it rises higher. The orbit takes ${format(data.orbit_period_min, 1)} minutes; Earth turns underneath, so passes come in groups.`}>
      <PassTimeline data={data} />
    </ChartPanel>
    <div className="chart-pair">
      <ChartPanel title="Residuals after the fit" note="Measured minus computed, divided by the noise level. A good fit leaves a structureless band within ±3. Trends or arcs mean the model is missing something.">
        <ResidualPlot data={data} />
      </ChartPanel>
      <ChartPanel title="Convergence" note="Each step solves the linearized problem. The fit starts on a short arc and adds passes; every jump marks new passes joining the fit, which keeps the first steps close to linear.">
        <LineChart title="Weighted residual RMS per iteration" x={data.rms_history.map((_, i) => i)} series={convergence} xLabel="Iteration" unit="× noise" log digits={3} step formatX={(v) => format(v, 0)} />
      </ChartPanel>
    </div>
    <ChartPanel title="How the knowledge decays" action={<Choice label="Direction" value={axis} onChange={setAxis} options={AXES} />} note="The covariance from the fit, carried forward with the transition matrix, against the estimated orbit’s true error. A consistent fit keeps the green line inside the shaded 3σ band. The band breathes once per orbit; along-track usually grows fastest, because a small error in the orbital period accumulates every revolution. Try the unmodelled J2 preset to see the error leave its envelope.">
      <LineChart title="Position error and its 3σ envelope" x={data.prediction.hours} series={prediction} xLabel="Hours after epoch" unit="m" zero cursor={data.prediction.tracking_end_h} digits={3} formatX={(v) => format(v, 0)} />
    </ChartPanel>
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
  return <Lab<Result> path="orbit-determination/fit" action="Simulate tracking and fit the orbit" waiting="Tracking and iterating…" payload={payload}
    defaults={{ perigee: 500, apogee: 520, inclination: 97.4, raan: 30, argp: 0, anomaly: 0, epoch: "2027-03-01T00:00", tracking: 24, prediction: 24, ...NO_STATIONS, kiruna: true, svalbard: true, measurements: "range-and-rate", range_sigma: 5, rate_sigma: 1, interval: 30, mask: 10, error_km: 5, error_m_s: 5, j2: false, seed: 1 }}
    presets={[
      { name: "Polar orbit, northern stations", values: {} },
      { name: "One station in Japan", values: { ...NO_STATIONS, usuda: true, inclination: 51.6, raan: 120 } },
      { name: "Range only", values: { measurements: "range" } },
      { name: "Unmodelled J2", values: { j2: true } },
      { name: "Deep-space network", values: { ...NO_STATIONS, canberra: true, madrid: true, goldstone: true, perigee: 20000, apogee: 20200, inclination: 55, interval: 120 } },
    ]}
    groups={[
      { title: "Orbit", fields: [{ key: "perigee", label: "Perigee altitude", unit: "km", min: 150, max: 40000 }, { key: "apogee", label: "Apogee altitude", unit: "km", min: 150, max: 40000 }, { key: "inclination", label: "Inclination", unit: "deg", min: 0, max: 180 }, { key: "raan", label: "Ascending node", unit: "deg", min: -360, max: 360 }, { key: "argp", label: "Argument of perigee", unit: "deg", min: -360, max: 360 }, { key: "anomaly", label: "True anomaly", unit: "deg", min: -360, max: 360 }, { key: "epoch", label: "Epoch", unit: "UTC", kind: "datetime" }] },
      { title: "Stations", fields: STATION_OPTIONS.map(([key, label]) => ({ key, label, kind: "check" as const })) },
      { title: "Tracking", fields: [{ key: "tracking", label: "Tracking span", unit: "h", min: 1, max: 72 }, { key: "prediction", label: "Prediction after", unit: "h", min: 0, max: 96 }, { key: "measurements", label: "Measurements", kind: "select", options: [["range-and-rate", "Range and range rate"], ["range", "Range only"], ["range-rate", "Range rate only"]], wide: true }, { key: "j2", label: "Truth includes J2", kind: "check", hint: "The estimator does not" }] },
      { title: "Noise and first guess", advanced: true, fields: [{ key: "range_sigma", label: "Range noise, 1σ", unit: "m", min: 0.01, max: 1000 }, { key: "rate_sigma", label: "Range-rate noise, 1σ", unit: "mm/s", min: 0.001, max: 1000 }, { key: "interval", label: "Sample interval", unit: "s", min: 5, max: 600 }, { key: "mask", label: "Elevation mask", unit: "deg", min: 0, max: 45 }, { key: "error_km", label: "First-guess error", unit: "km", min: 0, max: 100 }, { key: "error_m_s", label: "First-guess error", unit: "m/s", min: 0, max: 100 }, { key: "seed", label: "Noise seed", min: 0, max: 1000000 }] },
    ]}>{(data) => <Results data={data} />}</Lab>;
}

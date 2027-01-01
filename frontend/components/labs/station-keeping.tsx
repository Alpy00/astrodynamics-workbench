"use client";

import { LoaderCircle } from "lucide-react";
import { type FormEvent, useMemo, useState } from "react";

import { ChartPanel, Stats, Takeaway } from "@/components/lab";
import { format, Histogram, LineChart } from "@/components/line-chart";
import { EARTH_AT_MINUS_X, SpaceScene } from "@/components/space-scene";
import { calculate } from "@/lib/api";

interface Result {
  orbit: { period_days: number; perilune_km: number; apolune_km: number; stability_index: number; largest_multiplier: number };
  revolutions: number; trials: number; failed_trials: number;
  per_revolution: { revolution: number[]; mean_cm_s: (number | null)[]; p95_cm_s: (number | null)[] };
  deviation: { revolution: number[]; mean_km: (number | null)[]; p95_km: (number | null)[] };
  total: { mean_cm_s: number | null; p95_cm_s: number | null; per_year_m_s: number | null; span_days: number };
  histogram: { counts: number[]; edges_cm_s: number[] };
  uncontrolled: { days: number[]; deviation_km: number[] };
  sample: { path_km: number[][]; burns_km: number[][] };
  reference_km: number[][];
  notices: string[];
}
type Values = { nav_position_km: number; nav_velocity_cm_s: number; execution_percent: number; pointing_deg: number; trials: number; revolutions: number };
const FIELDS: [keyof Values, string, string, number, number][] = [
  ["nav_position_km", "Position knowledge, 1σ", "km", 0, 50],
  ["nav_velocity_cm_s", "Velocity knowledge, 1σ", "cm/s", 0, 50],
  ["execution_percent", "Burn size error, 1σ", "%", 0, 20],
  ["pointing_deg", "Burn pointing error, 1σ", "deg", 0, 10],
  ["trials", "Monte Carlo trials", "", 10, 100],
  ["revolutions", "Revolutions", "", 2, 20],
];
const DEFAULTS: Values = { nav_position_km: 1, nav_velocity_cm_s: 1, execution_percent: 2, pointing_deg: 1, trials: 40, revolutions: 10 };
const ORBIT = "#cfec92";
const BURN = "#f0805a";

function Outcome({ data }: { data: Result }) {
  const deviation = useMemo(() => {
    const free = data.deviation.revolution.map((rev) => data.uncontrolled.deviation_km[rev] ?? null);
    return [
      { name: "No corrections (one trial)", values: free, slot: 3 as const, dashed: true },
      { name: "Corrected, mean", values: data.deviation.mean_km, slot: 1 as const },
      { name: "Corrected, 95 %", values: data.deviation.p95_km, slot: 2 as const },
    ];
  }, [data]);
  const burns = useMemo(() => [
    { name: "Mean", values: data.per_revolution.mean_cm_s, slot: 1 as const },
    { name: "95th percentile", values: data.per_revolution.p95_cm_s, slot: 2 as const },
  ], [data]);
  const held = data.failed_trials === 0;
  const markers = data.sample.burns_km.map((at, index) => ({ name: `Burn ${index + 1}`, at, color: BURN, shape: "diamond" as const, label: false }));
  return <>
    <Takeaway tone={held ? "good" : "warn"} title={held
      ? `Holding the orbit costs about ${format(data.total.per_year_m_s ?? 0, 2)} m/s per year`
      : `${data.failed_trials} of ${data.trials} trials lost the orbit`}>
      {held
        ? <>One small burn per revolution at apolune removes the growing part of the error. Over {format(data.total.span_days, 0)} days the burns add up to {format(data.total.mean_cm_s ?? 0, 1)} cm/s on average and {format(data.total.p95_cm_s ?? 0, 1)} cm/s in the worst 5 % of trials. Without them the error grows {format(data.orbit.largest_multiplier, 1)} times per revolution.</>
        : <>This orbit grows its error {format(data.orbit.largest_multiplier, 0)} times per revolution. A single correction per revolution cannot keep up; more frequent burns or better navigation are needed.</>}
    </Takeaway>
    <section className="stage">
      <header><h2>One trial, seen from the Moon</h2></header>
      <SpaceScene label="Station-keeping trial around the Moon in the rotating frame" frame={0} tall azimuth={-30} elevation={18} centerOnBody={false} fit={data.reference_km}
        body={{ name: "Moon", radius: 1737.4, texture: "moon", minimum: 4, rotation: EARTH_AT_MINUS_X }}
        tracks={[{ name: "Reference orbit", points: data.reference_km, color: "#8f9a8c", width: 1, dash: [4, 4] }, { name: "Flown path", points: data.sample.path_km, color: ORBIT, width: 1.4 }]}
        markers={markers} note="Each orange diamond is a correction burn. The flown path stays on the reference orbit within a few kilometres." />
    </section>
    <div className="chart-pair">
      <ChartPanel title="Distance from the reference orbit" note="Measured each time the spacecraft passes apolune. The corrected error stays small; the uncorrected one grows geometrically.">
        <LineChart title="Deviation at apolune" x={data.deviation.revolution} series={deviation} xLabel="Revolution" unit="km" log digits={3} formatX={(v) => format(v, 0)} />
      </ChartPanel>
      <ChartPanel title="Correction per revolution" note="Burns stay small because each removes only the part of the error that would grow.">
        <LineChart title="Burn size per revolution" x={data.per_revolution.revolution} series={burns} xLabel="Revolution" unit="cm/s" zero digits={3} formatX={(v) => format(v, 0)} />
      </ChartPanel>
    </div>
    <ChartPanel title="All correction burns">
      <Histogram title="Distribution of burn size" count={data.histogram.counts} edges={data.histogram.edges_cm_s} unit="Burn, cm/s" />
    </ChartPanel>
  </>;
}

/** Station-keeping Monte Carlo for the orbit chosen in the cislunar lab (halo families only). */
export function StationKeeping({ point, family, periodDays }: { point: number; family: string; periodDays: number }) {
  const [values, setValues] = useState<Values>(DEFAULTS);
  const [state, setState] = useState<{ loading: boolean; result: Result | null; error: string | null }>({ loading: false, result: null, error: null });
  if (family === "lyapunov") return <section className="panel study"><h2>Station keeping</h2><p className="study-lead">Station keeping is modelled for halo orbits and NRHOs. Choose a halo family to run it.</p></section>;
  async function run(event: FormEvent) {
    event.preventDefault();
    setState({ loading: true, result: state.result, error: null });
    try {
      const result = await calculate<Result>("cislunar/station-keeping", { point, family, period_days: periodDays, ...values });
      setState({ loading: false, result, error: null });
    } catch (reason) {
      setState({ loading: false, result: null, error: reason instanceof Error ? reason.message : "Calculation failed." });
    }
  }
  return <section className="panel study">
    <h2>Station keeping</h2>
    <p className="study-lead">How much propellant keeps this {format(periodDays, 2)}-day orbit in place when navigation and burns are imperfect? Each trial flies {values.revolutions} revolutions with one correction per revolution.</p>
    <form className="study-form" onSubmit={run}>
      {FIELDS.map(([key, label, unit, min, max]) => <label key={key}><span>{label}{unit ? <small> {unit}</small> : null}</span>
        <input type="number" step="any" required min={min} max={max} value={values[key]} onChange={(e) => setValues({ ...values, [key]: e.target.valueAsNumber })} /></label>)}
      <button className="button run-button" type="submit" disabled={state.loading}>{state.loading ? <><LoaderCircle className="spin" size={16} />Running trials…</> : "Run the Monte Carlo"}</button>
    </form>
    {state.error ? <div className="error-banner lab-error" role="alert"><span>{state.error}</span></div> : null}
    {state.result ? <div className="study-result"><Stats items={[
      { label: "Per year", value: state.result.total.per_year_m_s == null ? "—" : format(state.result.total.per_year_m_s, 2), unit: "m/s", note: "Mean over trials" },
      { label: `Total, ${state.result.revolutions} revolutions`, value: state.result.total.mean_cm_s == null ? "—" : format(state.result.total.mean_cm_s, 1), unit: "cm/s", note: state.result.total.p95_cm_s == null ? "" : `95 %: ${format(state.result.total.p95_cm_s, 1)} cm/s` },
      { label: "Error growth", value: `×${format(state.result.orbit.largest_multiplier, 2)}`, note: "Per revolution, uncorrected" },
      { label: "Lost trials", value: `${state.result.failed_trials} / ${state.result.trials}`, note: "Over 5000 km off" },
    ]} /><Outcome data={state.result} />
      <ul className="study-notices">{state.result.notices.map((notice) => <li key={notice}>{notice}</li>)}</ul></div> : null}
  </section>;
}

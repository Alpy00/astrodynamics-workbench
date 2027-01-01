"use client";

import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { AlertCircle, ArrowRight, LoaderCircle, Orbit } from "lucide-react";
import { Readout } from "@/components/lab";
import { LineChart } from "@/components/line-chart";
import { NumberInput } from "@/components/number-input";
import { PlaybackBar, usePlayback } from "@/components/playback";
import { SpaceScene } from "@/components/space-scene";
import { Explained } from "@/components/term";
import { requestEarthLab } from "@/lib/api";
import { defaultEarthInputs, earthPayload, type EarthLabInputs, type EarthLabKind, type EarthOrbitResult } from "@/lib/earth-labs";

function fmt(value: number | null | undefined, digits = 3) {
  if (value == null) return "—";
  if (value !== 0 && (Math.abs(value) < 10 ** -digits || Math.abs(value) > 1e7)) return value.toExponential(2);
  return value.toLocaleString("en-US", { maximumFractionDigits: digits });
}
function elapsed(seconds: number) { return `${fmt(seconds / 3600, 2)} h`; }
const EARTH = { name: "Earth", radius: 6378.137, texture: "earth" as const };
const histories = {
  raan_deg: ["Node direction (RAAN)", "deg"], semi_major_axis_km: ["Semi-major axis", "km"],
  inclination_deg: ["Inclination", "deg"], altitude_km: ["Altitude", "km"],
} as const;

function OrbitResults({ data, kind }: { data: EarthOrbitResult; kind: EarthLabKind }) {
  const pert = kind === "perturbations";
  const play = usePlayback(data.elapsed_s.length, { seconds: 22 });
  const [history, setHistory] = useState<keyof typeof histories>("raan_deg");
  const now = play.index;
  const hours = useMemo(() => data.elapsed_s.map((value) => value / 3600), [data]);
  const tracks = useMemo(() => [
    { name: "Kepler reference", points: data.reference_positions_km, color: "#6db7ee", width: 1.8, dash: [5, 5] },
    { name: pert ? "With selected forces" : "Numerical integration", points: data.positions_km, color: "#cfec92", width: 2.4, trail: true },
  ], [data, pert]);
  const charts = useMemo(() => ({
    difference: [{ name: pert ? "Separation" : "Position error", values: data.position_difference_km.map((value) => pert ? value : value * 1000) }],
    history: [{ name: histories[history][0], values: data.history[history], slot: 2 as const }],
    invariants: [{ name: "Energy", values: data.relative_energy_change }, { name: "Angular momentum", values: data.relative_angular_momentum_change }],
  }), [data, history, pert]);
  return <>
    <div className="earth-stats">
      <div><span>Orbit period</span><strong>{fmt(data.period_s / 60, 2)} <small>min</small></strong></div>
      <div><span>{pert ? "Largest separation from Kepler" : "Largest numerical error"}</span><strong>{fmt(data.max_position_difference_km * (pert ? 1 : 1000))} <small>{pert ? "km" : "m"}</small></strong></div>
      <div><span>{pert ? "Final altitude" : "Largest relative energy error"}</span><strong>{fmt(pert ? data.history.altitude_km.at(-1) : data.max_relative_energy_change)}{pert ? <small> km</small> : null}</strong></div>
    </div>
    <section className="stage"><header><h2>Orbit around Earth</h2></header>
      <SpaceScene label="Earth-centred orbit" frame={play.frame} tall tracks={tracks} body={EARTH}
        movers={[{ name: "Kepler", points: data.reference_positions_km, color: "#6db7ee", size: 4 }, { name: "Spacecraft", points: data.positions_km, color: "#cfec92", ship: true }]}
        overlay={<Readout items={[["Altitude", `${fmt(data.history.altitude_km[now], 1)} km`], ["Speed", `${fmt(data.history.speed_km_s[now])} km/s`], [pert ? "Separation" : "Error", pert ? `${fmt(data.position_difference_km[now], 2)} km` : `${fmt(data.position_difference_km[now] * 1000)} m`]]}/>}
        note="Earth and the orbit share one scale. Earth’s map is not turned to the actual time of day."/>
      <PlaybackBar play={play} name="time playback" label={`${elapsed(data.elapsed_s[now])} of ${elapsed(data.elapsed_s.at(-1) ?? 0)}`}/>
    </section>
    <section className="panel chart-panel"><header><h2>{pert ? "Distance from the Kepler orbit" : "Numerical error"}</h2></header><LineChart title="Position difference" x={hours} series={charts.difference} xLabel="Time, hours" unit={pert ? "km" : "m"} cursor={hours[now]} zero/><p className="chart-note">{pert ? "This is the physical effect of the selected forces, not an integration error." : "Distance between the integrated position and an independent Kepler solution."}</p></section>
    <section className="panel chart-panel"><header><h2>{pert ? "How the orbit changes" : "Quantities that should stay constant"}</h2>{pert ? <label className="earth-history-choice">Show<select value={history} onChange={(event) => setHistory(event.target.value as typeof history)}>{Object.entries(histories).map(([key, [label]]) => <option key={key} value={key}>{label}</option>)}</select></label> : null}</header>
      {pert ? <><LineChart title={histories[history][0]} x={hours} series={charts.history} xLabel="Time, hours" unit={histories[history][1]} cursor={hours[now]} digits={5}/>{history === "raan_deg" ? <p className="chart-note">The J₂ formula predicts {fmt(data.predicted_j2_node_rate_deg_day)}° per day. The fitted trend is {fmt(data.measured_node_rate_deg_day)}° per day. A fit needs at least two orbits, and the node is undefined for an equatorial orbit.</p> : null}</>
        : <><LineChart title="Relative change of conserved quantities" x={hours} series={charts.invariants} xLabel="Time, hours" unit="relative change" cursor={hours[now]}/><p className="chart-note">Energy and angular momentum never change in two-body motion, so any change is numerical. Largest relative angular-momentum error: {fmt(data.max_relative_angular_momentum_change)}.</p></>}
    </section>
  </>;
}

/** Equirectangular map; a new path segment starts wherever the track crosses the date line. */
export function EarthLab({ kind }: { kind: EarthLabKind }) {
  const [input, setInput] = useState(() => defaultEarthInputs(kind));
  const [submitted, setSubmitted] = useState<EarthLabInputs | null>(null);
  const [result, setResult] = useState<EarthOrbitResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [run, setRun] = useState(0);
  const revision = useRef(0);
  useEffect(() => {
    const id = ++revision.current, defaults = defaultEarthInputs(kind);
    requestEarthLab<EarthOrbitResult>(kind, earthPayload(kind, defaults)).then((data) => {
      if (revision.current === id) { setResult(data); setSubmitted(defaults); }
    }).catch((reason) => { if (revision.current === id) setError(reason instanceof Error ? reason.message : "Calculation failed."); })
      .finally(() => { if (revision.current === id) setLoading(false); });
    return () => { revision.current += 1; };
  }, [kind]);
  async function submit(event: FormEvent) {
    event.preventDefault(); revision.current += 1; setLoading(true); setError(null); setResult(null);
    try { const data = await requestEarthLab<EarthOrbitResult>(kind, earthPayload(kind, input)); setResult(data); setSubmitted({ ...input }); setRun((r) => r + 1); }
    catch (reason) { setError(reason instanceof Error ? reason.message : "Calculation failed."); }
    finally { setLoading(false); }
  }
  const dirty = !!submitted && JSON.stringify(earthPayload(kind, input)) !== JSON.stringify(earthPayload(kind, submitted));
  function field(key: keyof EarthLabInputs, label: string, unit: string, min: number, max: number, step: string | number = "any") {
    return <label key={key}><Explained>{label}</Explained><span>{unit}</span><NumberInput min={min} max={max} step={step} value={input[key] as number} set={(next) => setInput({ ...input, [key]: next })} /></label>;
  }
  function preset(name: string) {
    const defaults = defaultEarthInputs(kind);
    const values = name === "sun-sync" ? { perigee_altitude_km: 700, apogee_altitude_km: 700, inclination_deg: 98.2 }
      : name === "geo" ? { perigee_altitude_km: 35786, apogee_altitude_km: 35786, inclination_deg: 0, duration_hours: 24 }
      : name === "eccentric" ? { perigee_altitude_km: 400, apogee_altitude_km: 20000, inclination_deg: 63.4 }
      : { perigee_altitude_km: defaults.perigee_altitude_km, apogee_altitude_km: defaults.apogee_altitude_km, inclination_deg: defaults.inclination_deg };
    setInput({ ...input, ...values });
  }
  return <>
    {dirty && result ? <p className="stale-notice" role="status">Inputs changed. Displayed results belong to the previous run; calculate again to update them.</p> : null}
    <div className="earth-lab-workspace">
      <form className="panel earth-lab-form" onSubmit={submit}><fieldset className="tool-fieldset" disabled={loading}>
        <div className="control-heading"><span>Starting orbit</span><span>Earth</span></div>
        <label className="earth-preset">Load an example<select defaultValue="" onChange={(e) => { preset(e.target.value); e.target.value = ""; }}><option value="" disabled>Choose an orbit…</option><option value="leo">Inclined LEO</option><option value="sun-sync">Retrograde 700 km</option><option value="geo">Near-geostationary</option><option value="eccentric">Highly elliptical</option></select></label>
        <div className="earth-fields">{field("perigee_altitude_km", "Perigee altitude", "km · radial", 150, 100000)}{field("apogee_altitude_km", "Apogee altitude", "km · radial", 150, 100000)}{field("inclination_deg", "Inclination · i", "deg", 0, 180)}{field("raan_deg", "RAAN · Ω", "deg", -360, 360)}{field("argument_of_periapsis_deg", "Periapsis argument · ω", "deg", -360, 360)}{field("true_anomaly_deg", "True anomaly · ν", "deg", -360, 360)}
          <label className="wide">Initial epoch<span>UTC</span><input type="datetime-local" min="1972-01-01T00:00" max="2099-12-30T23:59" value={input.epoch_utc.slice(0, 16)} required onChange={(e) => setInput({ ...input, epoch_utc: `${e.target.value}:00Z` })}/></label>
          {field("duration_hours", "Duration", "h", 0.1, 168)}
          <label>Plot samples<span>Display resolution</span><select value={input.samples} onChange={(e) => setInput({ ...input, samples: Number(e.target.value) })}>{[181, 361, 721, 1441].map((n) => <option key={n}>{n}</option>)}</select></label>
        </div>
        {kind === "propagation" ? <div className="earth-control-section"><label>Integration relative tolerance<select value={input.relative_tolerance} onChange={(e) => setInput({ ...input, relative_tolerance: Number(e.target.value) })}>{[1e-6, 1e-8, 1e-10, 1e-12].map((n) => <option key={n} value={n}>{n.toExponential(0)}</option>)}</select></label><p className="form-note">Compare DOP853 time stepping with an independent elliptic Kepler solution.</p></div> : null}
        {kind === "perturbations" ? <div className="earth-control-section"><div className="control-heading"><span>Forces</span></div>{([ ["j2", "Earth oblateness · J₂"], ["drag", "Atmospheric drag"], ["moon", "Lunar third-body gravity"], ["sun", "Solar third-body gravity"]] as const).map(([key, label]) => <label className="earth-force-toggle" key={key}><input type="checkbox" checked={input[key]} onChange={(e) => setInput({ ...input, [key]: e.target.checked })}/><span>{label}</span></label>)}{input.drag ? <div className="earth-fields earth-drag-fields">{field("cd_area_mass_m2_kg", "Cd × area / mass", "m²/kg", 1e-6, 10)}{field("scale_height_km", "Scale height · H", "km", 10, 200)}<div className="wide">{field("density_at_400_kg_m3", "Density at 400 km", "kg/m³ · illustrative", 1e-16, 1e-9)}</div><p className="form-note wide">ρ(h) = ρ₄₀₀ exp[−(h−400)/H]. An illustrative atmosphere, not a forecast.</p></div> : null}</div> : null}
        <button className="button run-button" type="submit" disabled={loading}>{loading ? <><LoaderCircle className="spin" size={16}/> Calculating…</> : <>Run propagation<ArrowRight size={16}/></>}</button>
        <p className="form-note">Bound Earth orbits · Integration stops at 120 km</p>
      </fieldset></form>
      <div className="earth-lab-results" aria-busy={loading}>
        {loading ? <div className="panel earth-loading" role="status"><Orbit size={34}/><h2>Propagating the orbit…</h2><p>Applying the selected model and preparing diagnostics.</p><LoaderCircle className="spin" size={22}/></div> : null}
        {error ? <div className="error-banner" role="alert"><AlertCircle size={18}/><span>{error}</span></div> : null}
        {result && submitted ? <><OrbitResults key={run} data={result} kind={kind}/><details className="panel lab-model"><summary>Model limits and reference frame</summary><p>{result.frame}. Epoch: {result.epoch_utc}</p><ul>{result.notices.map((notice) => <li key={notice}>{notice}</li>)}</ul></details></> : null}
      </div>
    </div>
  </>;
}

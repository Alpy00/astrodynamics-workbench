"use client";

import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { AlertCircle, ArrowRight, LoaderCircle, Pause, Play, RotateCcw, Orbit } from "lucide-react";
import Plot from "@/components/plot";
import { requestEarthLab } from "@/lib/api";
import { defaultEarthInputs, earthPayload, type EarthLabInputs, type EarthLabKind, type EarthOrbitResult, type GroundTrackResult } from "@/lib/earth-labs";

type Result = EarthOrbitResult | GroundTrackResult;
function fmt(value: number | null | undefined, digits = 3) {
  if (value == null) return "—";
  if (value !== 0 && (Math.abs(value) < 10 ** -digits || Math.abs(value) > 1e7)) return value.toExponential(2);
  return value.toLocaleString("en-US", { maximumFractionDigits: digits });
}
function elapsed(seconds: number) { return `${fmt(seconds / 3600, 2)} h`; }
const plotBase: Partial<Plotly.Layout> = {
  paper_bgcolor: "transparent", plot_bgcolor: "transparent",
  font: { family: "Arial, sans-serif", color: "#aab7a6", size: 13 },
  margin: { l: 68, r: 26, t: 30, b: 58 }, autosize: true,
  legend: { orientation: "h", y: 1.15 },
};
function LineChart({ times, series, unit, markers = [] }: {
  times: number[]; series: { name: string; values: (number | null)[]; color: string }[];
  unit: string; markers?: Partial<Plotly.Shape>[];
}) {
  return <Plot data={series.map((s) => ({ type: "scatter", mode: "lines", name: s.name,
    x: times.map((t) => t / 3600), y: s.values, line: { color: s.color, width: 2 },
    hovertemplate: `%{x:.3f} h<br>%{y:.6g} ${unit}<extra>${s.name}</extra>` }))}
    layout={{ ...plotBase, height: 300, xaxis: { title: { text: "Elapsed time · h" }, gridcolor: "#263129", zerolinecolor: "#344238" },
      yaxis: { title: { text: unit }, gridcolor: "#263129", zerolinecolor: "#344238" }, shapes: markers }}
    config={{ responsive: true, displaylogo: false }} useResizeHandler style={{ width: "100%" }}/>;
}
function Playback({ frame, setFrame, count, times }: { frame: number; setFrame: (n: number) => void; count: number; times: number[] }) {
  const [playing, setPlaying] = useState(false);
  useEffect(() => {
    if (!playing) return;
    const timer = window.setInterval(() => {
      if (frame >= count - 1) { setPlaying(false); return; }
      setFrame(frame + 1);
    }, 70);
    return () => window.clearInterval(timer);
  }, [playing, frame, count, setFrame]);
  return <div className="earth-playback">
    <button type="button" className="icon-button" aria-label={playing ? "Pause time playback" : "Play time playback"} onClick={() => { if (frame >= count - 1) setFrame(0); setPlaying(!playing); }}>{playing ? <Pause size={16}/> : <Play size={16}/>}</button>
    <button type="button" className="icon-button" aria-label="Reset time playback" onClick={() => { setPlaying(false); setFrame(0); }}><RotateCcw size={15}/></button>
    <input type="range" aria-label="Elapsed simulation time" min={0} max={count - 1} value={frame} onChange={(e) => { setPlaying(false); setFrame(Number(e.target.value)); }}/>
    <span>{elapsed(times[frame])} / {elapsed(times.at(-1) ?? 0)}</span>
  </div>;
}
function OrbitScene({ data, frame, perturbed }: { data: EarthOrbitResult; frame: number; perturbed: boolean }) {
  const traces = useMemo(() => {
    const path = (positions: number[][], name: string, color: string, dash: "solid" | "dot"): Plotly.Data => ({
      type: "scatter3d", mode: "lines", name, x: positions.map((p) => p[0]), y: positions.map((p) => p[1]), z: positions.map((p) => p[2]),
      line: { color, width: 4, dash }, hovertemplate: `${name}<extra></extra>`,
    });
    const lat = Array.from({ length: 21 }, (_, i) => -Math.PI / 2 + i * Math.PI / 20);
    const lon = Array.from({ length: 41 }, (_, i) => i * 2 * Math.PI / 40);
    const sphere: Plotly.Data = { type: "surface", name: "Earth reference sphere", showscale: false, opacity: 0.9,
      x: lat.map((a) => lon.map((b) => 6378.137 * Math.cos(a) * Math.cos(b))),
      y: lat.map((a) => lon.map((b) => 6378.137 * Math.cos(a) * Math.sin(b))),
      z: lat.map((a) => lon.map(() => 6378.137 * Math.sin(a))),
      colorscale: [[0, "#203c41"], [1, "#4a7380"]], hoverinfo: "skip" };
    return [sphere, path(data.reference_positions_km, "Kepler reference", "#77b7cc", "dot"),
      path(data.positions_km, perturbed ? "Selected forces" : "Numerical integration", "#cfec92", "solid")];
  }, [data, perturbed]);
  const p = data.positions_km[frame];
  return <Plot data={[...traces, { type: "scatter3d", mode: "markers", name: "Spacecraft", x: [p[0]], y: [p[1]], z: [p[2]], marker: { size: 5, color: "#faf4d6" }, hovertemplate: "Spacecraft<extra></extra>" }]}
    layout={{ ...plotBase, height: 490, margin: { l: 0, r: 0, t: 15, b: 0 }, uirevision: "earth-camera", legend: { orientation: "h", x: 0, y: 1 },
      scene: { aspectmode: "data", xaxis: { title: { text: "X · km" }, gridcolor: "#263129", showbackground: false }, yaxis: { title: { text: "Y · km" }, gridcolor: "#263129", showbackground: false }, zaxis: { title: { text: "Z · km" }, gridcolor: "#263129", showbackground: false }, camera: { eye: { x: 1.4, y: 1.4, z: 0.9 } } } }}
    config={{ responsive: true, displaylogo: false }} useResizeHandler style={{ width: "100%" }}/>;
}
function OrbitResults({ data, kind }: { data: EarthOrbitResult; kind: EarthLabKind }) {
  const [frame, setFrame] = useState(0);
  const [history, setHistory] = useState<"altitude_km" | "semi_major_axis_km" | "inclination_deg" | "raan_deg">("raan_deg");
  const pert = kind === "perturbations";
  const metadata = { altitude_km: ["Radial altitude", "km"], semi_major_axis_km: ["Semi-major axis", "km"], inclination_deg: ["Inclination", "deg"], raan_deg: ["Unwrapped RAAN", "deg"] };
  return <>
    <div className="earth-stats">
      <div><span>Reference period</span><strong>{fmt(data.period_s / 60, 2)} <small>min</small></strong></div>
      <div><span>{pert ? "Max separation" : "Max numerical error"}</span><strong>{fmt(data.max_position_difference_km * (pert ? 1 : 1000))} <small>{pert ? "km" : "m"}</small></strong></div>
      <div><span>{pert ? "Final altitude" : "Max relative energy error"}</span><strong>{fmt(pert ? data.history.altitude_km.at(-1) : data.max_relative_energy_change)}{pert ? <small> km</small> : null}</strong></div>
    </div>
    <div className="earth-dark-stage"><div className="live-orbit-heading"><h2>Earth-centered trajectory</h2><span>Same scale · SI time</span></div><OrbitScene data={data} frame={frame} perturbed={pert}/><Playback frame={frame} setFrame={setFrame} count={data.elapsed_s.length} times={data.elapsed_s}/><div className="earth-telemetry"><span>t <strong>{elapsed(data.elapsed_s[frame])}</strong></span><span>Altitude <strong>{fmt(data.history.altitude_km[frame], 1)} km</strong></span><span>Speed <strong>{fmt(data.history.speed_km_s[frame])} km/s</strong></span></div></div>
    <section className="panel earth-chart-panel"><div className="panel-heading"><h2>{pert ? "Departure from the Kepler model" : "Numerical agreement"}</h2></div><LineChart times={data.elapsed_s} series={[{ name: pert ? "Position separation" : "Position error", values: data.position_difference_km.map((v) => pert ? v : v * 1000), color: "#cfec92" }]} unit={pert ? "km" : "m"}/><p className="chart-note">{pert ? "Includes physical differences caused by the selected force model. This is not an integration-error estimate." : "Euclidean position difference against the independently evaluated elliptic Kepler solution."}</p></section>
    <section className="panel earth-chart-panel"><div className="panel-heading"><h2>{pert ? "Osculating elements" : "Conservation diagnostics"}</h2>{pert ? <label className="earth-history-choice">Quantity<select value={history} onChange={(e) => setHistory(e.target.value as typeof history)}>{Object.entries(metadata).map(([key, [label]]) => <option key={key} value={key}>{label}</option>)}</select></label> : null}</div>
      {pert ? <><LineChart times={data.elapsed_s} series={[{ name: metadata[history][0], values: data.history[history], color: "#77b7cc" }]} unit={metadata[history][1]}/>{history === "raan_deg" ? <p className="chart-note">Mean J₂ estimate: {fmt(data.predicted_j2_node_rate_deg_day)} °/day · fitted osculating trend: {fmt(data.measured_node_rate_deg_day)} °/day. A fit requires at least two orbits. RAAN is undefined for an equatorial orbit.</p> : null}</> : <><LineChart times={data.elapsed_s} series={[{ name: "Δε / |ε₀|", values: data.relative_energy_change, color: "#cfec92" }, { name: "Δ|h| / |h₀|", values: data.relative_angular_momentum_change, color: "#77b7cc" }]} unit="relative change"/><p className="chart-note">Specific energy and angular momentum should remain constant for a two-body force model. Maximum relative |h| error: {fmt(data.max_relative_angular_momentum_change)}.</p></>}
    </section>
  </>;
}
function splitTrack(lons: number[], lats: number[], visibility?: boolean[]) {
  const x: (number | null)[] = [], y: (number | null)[] = [];
  lons.forEach((lon, i) => {
    if (i && Math.abs(lon - lons[i - 1]) > 180) { x.push(null); y.push(null); }
    x.push(visibility && !visibility[i] ? null : lon); y.push(visibility && !visibility[i] ? null : lats[i]);
  });
  return { x, y };
}
function GroundResults({ data, input }: { data: GroundTrackResult; input: EarthLabInputs }) {
  const [frame, setFrame] = useState(0);
  const [land, setLand] = useState<number[][][]>([]);
  const [landError, setLandError] = useState(false);
  useEffect(() => {
    let active = true;
    fetch("/data/land.json").then((r) => { if (!r.ok) throw new Error(); return r.json(); })
      .then((value) => { if (active) setLand(value.rings); }).catch(() => { if (active) setLandError(true); });
    return () => { active = false; };
  }, []);
  const coastline = useMemo(() => {
    const x: (number | null)[] = [], y: (number | null)[] = [];
    land.forEach((ring) => { const line = splitTrack(ring.map((p) => p[0]), ring.map((p) => p[1])); x.push(...line.x, null); y.push(...line.y, null); });
    return { x, y };
  }, [land]);
  const path = splitTrack(data.longitude_deg, data.latitude_deg);
  const access = splitTrack(data.longitude_deg, data.latitude_deg, data.visible);
  return <>
    <div className="earth-stats"><div><span>Access windows</span><strong>{data.passes.length}</strong></div><div><span>Total visible time</span><strong>{fmt(data.total_access_s / 60, 1)} <small>min</small></strong></div><div><span>Elevation mask</span><strong>{input.minimum_elevation_deg}<small>°</small></strong></div></div>
    <div className="earth-dark-stage"><div className="live-orbit-heading"><h2>Ground track</h2><span>{data.visible[frame] ? "In station view" : "Outside station view"}</span></div>
      <Plot data={[
        { type: "scatter", mode: "lines", ...coastline, line: { color: "#496354", width: 1 }, showlegend: false, hoverinfo: "skip" },
        { type: "scatter", mode: "lines", ...path, name: "Ground track", line: { color: "#77b7cc", width: 1.5 }, hoverinfo: "skip" },
        { type: "scatter", mode: "lines", ...access, name: "Station visibility", line: { color: "#cfec92", width: 3 }, hoverinfo: "skip" },
        { type: "scatter", mode: "markers", x: [input.station_longitude_deg], y: [input.station_latitude_deg], name: "Ground station", marker: { color: "#efa77f", symbol: "diamond", size: 10 }, hovertemplate: "Station<br>Latitude %{y:.2f}°<br>Longitude %{x:.2f}°<extra></extra>" },
        { type: "scatter", mode: "markers", x: [data.longitude_deg[frame]], y: [data.latitude_deg[frame]], name: "Spacecraft subpoint", marker: { color: "#f2f5dc", size: 9 }, hovertemplate: "Latitude %{y:.2f}°<br>Longitude %{x:.2f}°<extra></extra>" },
      ]} layout={{ ...plotBase, height: 440, margin: { l: 50, r: 20, t: 35, b: 50 }, xaxis: { range: [-180, 180], title: { text: "Longitude · degrees east" }, dtick: 60, gridcolor: "#24362a", zerolinecolor: "#415545", constrain: "domain" }, yaxis: { range: [-90, 90], title: { text: "Latitude" }, dtick: 30, gridcolor: "#24362a", zerolinecolor: "#415545", scaleanchor: "x", scaleratio: 1 }, legend: { orientation: "h", y: 1.14 }, uirevision: "world-map" }}
        config={{ responsive: true, displaylogo: false }} useResizeHandler style={{ width: "100%" }}/>
      <Playback frame={frame} setFrame={setFrame} count={data.elapsed_s.length} times={data.elapsed_s}/>
      <div className="earth-telemetry"><span>Elevation <strong>{fmt(data.elevation_deg[frame], 1)}°</strong></span><span>Azimuth <strong>{fmt(data.azimuth_deg[frame], 1)}°</strong></span><span>Slant range <strong>{fmt(data.range_km[frame], 1)} km</strong></span></div>
      <p className="chart-note earth-map-credit">{landError ? "Coastline unavailable; coordinate grid and orbital track remain usable. " : ""}<a href="https://www.naturalearthdata.com/about/terms-of-use/" target="_blank" rel="noreferrer">Natural Earth</a> · WGS84 geodetic coordinates · Equirectangular projection</p>
    </div>
    <section className="panel earth-chart-panel"><div className="panel-heading"><h2>Station elevation over time</h2></div><LineChart times={data.elapsed_s} series={[{ name: "Elevation", values: data.elevation_deg, color: "#cfec92" }]} unit="deg" markers={[{ type: "line", xref: "paper", x0: 0, x1: 1, y0: input.minimum_elevation_deg, y1: input.minimum_elevation_deg, line: { color: "#efa77f", dash: "dash", width: 1 } }, { type: "line", x0: data.elapsed_s[frame] / 3600, x1: data.elapsed_s[frame] / 3600, yref: "paper", y0: 0, y1: 1, line: { color: "#77b7cc", width: 1 } }]}/><p className="chart-note">The dashed line is the station elevation mask. Visibility is geometric; a positive elevation does not guarantee a radio link.</p></section>
    <section className="panel earth-chart-panel"><div className="panel-heading"><h2>Access windows <span className="earth-count">{data.passes.length}</span></h2><p>All dates and times are UTC.</p></div>
      {data.passes.length ? <div className="table-scroll earth-pass-table"><table className="candidate-table"><thead><tr><th>Window start · UTC</th><th>Window end · UTC</th><th>Duration</th><th>Peak elevation</th><th>Range at peak</th></tr></thead><tbody>{data.passes.map((pass) => <tr key={pass.start_utc}><td>{pass.start_utc.replace("T", " ").replace("Z", "").slice(0, 19)}{pass.clipped_start ? " *" : ""}</td><td>{pass.end_utc.replace("T", " ").replace("Z", "").slice(0, 19)}{pass.clipped_end ? " *" : ""}</td><td>{fmt(pass.duration_s / 60, 2)} min</td><td>{fmt(pass.peak_elevation_deg, 2)}°</td><td>{fmt(pass.peak_range_km, 1)} km</td></tr>)}</tbody></table></div> : <p className="notice">No passes above this elevation mask in the selected interval. Try a longer duration, another station, or a lower mask.</p>}
      <p className="chart-note">* Visibility already active at the study boundary. Start/end values are clipped, not full rise/set events. Access times are refined independently of plot samples.</p>
    </section>
  </>;
}
export function EarthLab({ kind }: { kind: EarthLabKind }) {
  const [input, setInput] = useState(() => defaultEarthInputs(kind));
  const [submitted, setSubmitted] = useState<EarthLabInputs | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [run, setRun] = useState(0);
  const revision = useRef(0);
  useEffect(() => {
    const id = ++revision.current, defaults = defaultEarthInputs(kind);
    requestEarthLab<Result>(kind, earthPayload(kind, defaults)).then((data) => {
      if (revision.current === id) { setResult(data); setSubmitted(defaults); }
    }).catch((reason) => { if (revision.current === id) setError(reason instanceof Error ? reason.message : "Calculation failed."); })
      .finally(() => { if (revision.current === id) setLoading(false); });
    return () => { revision.current += 1; };
  }, [kind]);
  async function submit(event: FormEvent) {
    event.preventDefault(); revision.current += 1; setLoading(true); setError(null); setResult(null);
    try { const data = await requestEarthLab<Result>(kind, earthPayload(kind, input)); setResult(data); setSubmitted({ ...input }); setRun((r) => r + 1); }
    catch (reason) { setError(reason instanceof Error ? reason.message : "Calculation failed."); }
    finally { setLoading(false); }
  }
  const dirty = !!submitted && JSON.stringify(earthPayload(kind, input)) !== JSON.stringify(earthPayload(kind, submitted));
  function field(key: keyof EarthLabInputs, label: string, unit: string, min: number, max: number, step: string | number = "any") {
    return <label key={key}>{label}<span>{unit}</span><input type="number" min={min} max={max} step={step} value={input[key] as number} required onChange={(e) => setInput({ ...input, [key]: Number(e.target.value) })}/></label>;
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
        <div className="control-heading"><span>INITIAL ORBIT</span><span>EARTH</span></div>
        <label className="earth-preset">Load an example<select defaultValue="" onChange={(e) => { preset(e.target.value); e.target.value = ""; }}><option value="" disabled>Choose an orbit…</option><option value="leo">Inclined LEO</option><option value="sun-sync">Retrograde 700 km</option><option value="geo">Near-geostationary</option><option value="eccentric">Highly elliptical</option></select></label>
        <div className="earth-fields">{field("perigee_altitude_km", "Perigee altitude", "km · radial", 150, 100000)}{field("apogee_altitude_km", "Apogee altitude", "km · radial", 150, 100000)}{field("inclination_deg", "Inclination · i", "deg", 0, 180)}{field("raan_deg", "RAAN · Ω", "deg", -360, 360)}{field("argument_of_periapsis_deg", "Periapsis argument · ω", "deg", -360, 360)}{field("true_anomaly_deg", "True anomaly · ν", "deg", -360, 360)}
          <label className="wide">Initial epoch<span>UTC</span><input type="datetime-local" min="1972-01-01T00:00" max="2099-12-30T23:59" value={input.epoch_utc.slice(0, 16)} required onChange={(e) => setInput({ ...input, epoch_utc: `${e.target.value}:00Z` })}/></label>
          {field("duration_hours", "Duration", "h", 0.1, kind === "ground-tracks" ? 72 : 168)}
          <label>Plot samples<span>Display resolution</span><select value={input.samples} onChange={(e) => setInput({ ...input, samples: Number(e.target.value) })}>{[181, 361, 721, 1441].map((n) => <option key={n}>{n}</option>)}</select></label>
        </div>
        {kind === "propagation" ? <div className="earth-control-section"><label>Integration relative tolerance<select value={input.relative_tolerance} onChange={(e) => setInput({ ...input, relative_tolerance: Number(e.target.value) })}>{[1e-6, 1e-8, 1e-10, 1e-12].map((n) => <option key={n} value={n}>{n.toExponential(0)}</option>)}</select></label><p className="form-note">Compare DOP853 time stepping with an independent elliptic Kepler solution.</p></div> : null}
        {kind === "perturbations" ? <div className="earth-control-section"><div className="control-heading"><span>FORCE MODEL</span><span>SELECT EFFECTS</span></div>{([ ["j2", "Earth oblateness · J₂"], ["drag", "Atmospheric drag"], ["moon", "Lunar third-body gravity"], ["sun", "Solar third-body gravity"]] as const).map(([key, label]) => <label className="earth-force-toggle" key={key}><input type="checkbox" checked={input[key]} onChange={(e) => setInput({ ...input, [key]: e.target.checked })}/><span>{label}</span></label>)}{input.drag ? <div className="earth-fields earth-drag-fields">{field("cd_area_mass_m2_kg", "Cd × area / mass", "m²/kg", 1e-6, 10)}{field("scale_height_km", "Scale height · H", "km", 10, 200)}<div className="wide">{field("density_at_400_kg_m3", "Density at 400 km", "kg/m³ · illustrative", 1e-16, 1e-9)}</div><p className="form-note wide">ρ(h) = ρ₄₀₀ exp[−(h−400)/H]. An illustrative atmosphere, not a forecast.</p></div> : null}</div> : null}
        {kind === "ground-tracks" ? <div className="earth-control-section"><div className="control-heading"><span>GROUND STATION</span><span>WGS84</span></div><div className="earth-fields">{field("station_latitude_deg", "Latitude", "deg · north positive", -90, 90)}{field("station_longitude_deg", "Longitude", "deg · east positive", -180, 180)}{field("station_altitude_km", "Ellipsoid height", "km", -0.5, 10)}{field("minimum_elevation_deg", "Elevation mask", "deg", 0, 89)}</div></div> : null}
        <button className="button run-button" type="submit" disabled={loading}>{loading ? <><LoaderCircle className="spin" size={16}/> Calculating…</> : <>{kind === "ground-tracks" ? "Calculate track & passes" : "Run propagation"}<ArrowRight size={16}/></>}</button>
        <p className="form-note">{kind === "ground-tracks" ? "Geometric visibility · No terrain or refraction" : "Bound Earth orbits · Integration stops at 120 km"}</p>
      </fieldset></form>
      <div className="earth-lab-results" aria-busy={loading}>
        {loading ? <div className="panel earth-loading" role="status"><Orbit size={34}/><h2>{kind === "ground-tracks" ? "Computing ground track and access…" : "Propagating the orbit…"}</h2><p>Applying the selected model and preparing diagnostics.</p><LoaderCircle className="spin" size={22}/></div> : null}
        {error ? <div className="error-banner" role="alert"><AlertCircle size={18}/><span>{error}</span></div> : null}
        {result && submitted ? <>{kind === "ground-tracks" ? <GroundResults key={run} data={result as GroundTrackResult} input={submitted}/> : <OrbitResults key={run} data={result as EarthOrbitResult} kind={kind}/>}<section className="panel earth-chart-panel"><p className="eyebrow">Model & reference frame</p><h3>{result.frame}</h3><p className="chart-note">Epoch: {result.epoch_utc}</p><ul className="earth-notices">{result.notices.map((notice) => <li key={notice}>{notice}</li>)}</ul></section></> : null}
      </div>
    </div>
  </>;
}

"use client";

import {
  AlertCircle,
  CheckCircle2,
  Flame,
  Gauge,
  LoaderCircle,
  Orbit,
  Pause,
  Play,
  RotateCcw,
  Rocket,
} from "lucide-react";
import { FormEvent, useEffect, useMemo, useRef, useState } from "react";

import Plot from "@/components/plot";
import { analyzeManeuvers, BurnEvent, ManeuverAnalysis } from "@/lib/api";
import { BODY_PRESETS, getBodyPreset } from "@/lib/body-presets";
import { getRepresentativeTexture } from "@/lib/planet-textures";

type GeometryView = "hohmann" | "bielliptic" | "plane-change" | "combined";

interface TimelineBurn extends BurnEvent {
  frame: number;
  number: number;
}

interface AnimationTimeline {
  path: number[][];
  burns: TimelineBurn[];
}

const earth = getBodyPreset("Earth")!;

function number(value: number, digits = 4): string {
  if (value !== 0 && Math.abs(value) < 10 ** -digits) return value.toExponential(3);
  return value.toLocaleString(undefined, { maximumFractionDigits: digits });
}

function duration(seconds: number): string {
  if (seconds >= 86400) return `${number(seconds / 86400, 2)} days`;
  if (seconds >= 3600) return `${number(seconds / 3600, 2)} h`;
  return `${number(seconds / 60, 2)} min`;
}

function ManeuverGeometry({
  result,
  bodyName,
  view,
}: {
  result: ManeuverAnalysis;
  bodyName: string;
  view: GeometryView;
}) {
  const timeline = useMemo<AnimationTimeline>(() => {
    const geometry = result.geometry;
    if (view === "bielliptic") {
      const first = geometry.bielliptic_first_positions_km;
      const path = [...first, ...geometry.bielliptic_second_positions_km.slice(1)];
      return {
        path,
        burns: result.bielliptic.burn_events.map((burn, index) => ({
          ...burn,
          number: index + 1,
          frame: index === 0 ? 0 : index === 1 ? first.length - 1 : path.length - 1,
        })),
      };
    }
    if (view === "plane-change") {
      const initial = geometry.plane_change_initial_positions_km;
      const path = [...initial, ...geometry.plane_change_final_positions_km.slice(1)];
      return {
        path,
        burns: [{ ...result.plane_change.animation_burn_event, number: 1, frame: initial.length - 1 }],
      };
    }
    if (view === "combined") {
      const path = geometry.combined_transfer_positions_km;
      return {
        path,
        burns: result.combined.burn_events.map((burn, index) => ({
          ...burn,
          number: index + 1,
          frame: index === 0 ? 0 : path.length - 1,
        })),
      };
    }
    const path = geometry.hohmann_positions_km;
    return {
      path,
      burns: result.hohmann.burn_events.map((burn, index) => ({
        ...burn,
        number: index + 1,
        frame: index === 0 ? 0 : path.length - 1,
      })),
    };
  }, [result, view]);
  const [frame, setFrame] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [activeBurn, setActiveBurn] = useState<TimelineBurn | null>(() => timeline.burns.find((burn) => burn.frame === 0) ?? null);
  const holdTicks = useRef(0);
  const lastFrame = timeline.path.length - 1;

  useEffect(() => {
    if (!playing) return undefined;
    const timer = window.setInterval(() => {
      if (holdTicks.current > 0) {
        holdTicks.current -= 1;
        return;
      }
      setFrame((current) => {
        if (current >= lastFrame) {
          setPlaying(false);
          return lastFrame;
        }
        const next = current + 1;
        const burn = timeline.burns.find((event) => event.frame === next) ?? null;
        setActiveBurn(burn);
        if (burn) holdTicks.current = 18;
        return next;
      });
    }, 70);
    return () => window.clearInterval(timer);
  }, [lastFrame, playing, timeline.burns]);

  const cumulativeDeltaV = timeline.burns
    .filter((burn) => burn.frame <= frame)
    .reduce((sum, burn) => sum + burn.delta_v_km_s, 0);
  const currentPosition = timeline.path[frame];

  const traces = useMemo(() => {
    const geometry = result.geometry;
    const xyz = (points: number[][], axis: number) => points.map((point) => point[axis]);
    const makeLine = (
      points: number[][],
      name: string,
      color: string,
      width: number,
      dash?: Plotly.Dash,
    ): Plotly.Data => ({
      type: "scatter3d",
      mode: "lines",
      name,
      x: xyz(points, 0),
      y: xyz(points, 1),
      z: xyz(points, 2),
      line: { color, width, dash },
      hovertemplate: `${name}<extra></extra>`,
    });
    const allPositions = view === "bielliptic"
      ? [...geometry.initial_orbit_positions_km, ...geometry.final_orbit_positions_km, ...geometry.bielliptic_first_positions_km, ...geometry.bielliptic_second_positions_km]
      : view === "plane-change" ? [...geometry.plane_change_initial_positions_km, ...geometry.plane_change_final_positions_km]
      : view === "combined" ? [...geometry.initial_orbit_positions_km, ...geometry.combined_transfer_positions_km, ...geometry.combined_final_orbit_positions_km]
      : [...geometry.initial_orbit_positions_km, ...geometry.final_orbit_positions_km, ...geometry.hohmann_positions_km];
    const span = Math.max(
      ...allPositions.flatMap((point) => point.map(Math.abs)),
      result.central_body_radius_km ?? 0,
    );
    const data: Plotly.Data[] = [];
    const starX: number[] = [];
    const starY: number[] = [];
    const starZ: number[] = [];
    for (let index = 0; index < 150; index += 1) {
      const z = 1 - 2 * (index + 0.5) / 150;
      const longitude = index * Math.PI * (3 - Math.sqrt(5));
      const radial = Math.sqrt(1 - z * z);
      starX.push(span * 1.08 * radial * Math.cos(longitude));
      starY.push(span * 1.08 * radial * Math.sin(longitude));
      starZ.push(span * 1.08 * z);
    }
    data.push({
      type: "scatter3d",
      mode: "markers",
      name: "Stars",
      x: starX,
      y: starY,
      z: starZ,
      marker: { size: 1.4, color: "#dcecf4", opacity: 0.55 },
      hoverinfo: "skip",
      showlegend: false,
    });

    if (view === "hohmann") {
      data.push(
        makeLine(geometry.initial_orbit_positions_km, "Initial circular orbit", "#7394a5", 3, "dot"),
        makeLine(geometry.final_orbit_positions_km, "Final circular orbit", "#71b6dd", 3, "dot"),
        makeLine(geometry.hohmann_positions_km, "Hohmann transfer", "#e6b65c", 7),
      );
    } else if (view === "bielliptic") {
      data.push(
        makeLine(geometry.initial_orbit_positions_km, "Initial circular orbit", "#7394a5", 3, "dot"),
        makeLine(geometry.final_orbit_positions_km, "Final circular orbit", "#71b6dd", 3, "dot"),
        makeLine(geometry.bielliptic_first_positions_km, "Bi-elliptic coast 1", "#e6b65c", 6),
        makeLine(geometry.bielliptic_second_positions_km, "Bi-elliptic coast 2", "#ee8e62", 6),
      );
    } else if (view === "plane-change") {
      data.push(
        makeLine(geometry.plane_change_initial_positions_km, "Initial plane", "#7394a5", 5),
        makeLine(geometry.plane_change_final_positions_km, "Final plane", "#e6b65c", 5),
      );
    } else {
      data.push(
        makeLine(geometry.initial_orbit_positions_km, "Initial circular orbit", "#7394a5", 3, "dot"),
        makeLine(geometry.combined_transfer_positions_km, "Combined transfer", "#e6b65c", 7),
        makeLine(geometry.combined_final_orbit_positions_km, "Final inclined orbit", "#71b6dd", 3, "dot"),
      );
    }

    data.push({
      type: "scatter3d",
      mode: "markers",
      name: "Spacecraft",
      x: [currentPosition[0]],
      y: [currentPosition[1]],
      z: [currentPosition[2]],
      marker: {
        size: activeBurn ? 10 : 6,
        color: activeBurn ? "#ff8a3d" : "#f5d998",
        line: { color: activeBurn ? "#fff0c4" : "#2c3940", width: 2 },
      },
      hovertemplate: activeBurn
        ? `${activeBurn.label}<br>Δv ${number(activeBurn.delta_v_km_s, 6)} km/s<br>${activeBurn.direction}<extra></extra>`
        : "Spacecraft · coasting<extra></extra>",
    });
    if (activeBurn) {
      data.push({
        type: "scatter3d",
        mode: "text+markers",
        name: "Ignition",
        x: [currentPosition[0]],
        y: [currentPosition[1]],
        z: [currentPosition[2]],
        marker: { size: 22, color: "#ff7138", opacity: 0.25 },
        text: [`IGNITION ${activeBurn.number} · Δv ${number(activeBurn.delta_v_km_s, 4)} km/s`],
        textposition: "top center",
        textfont: { color: "#ffd49d", size: 12 },
        hoverinfo: "skip",
        showlegend: false,
      });
    }

    const bodyRadius = result.central_body_radius_km;
    if (bodyRadius !== null) {
      const texture = getRepresentativeTexture(getBodyPreset(bodyName)?.texture ?? "custom");
      const x: number[][] = [];
      const y: number[][] = [];
      const z: number[][] = [];
      const surfacecolor: number[][] = [];
      for (let latIndex = 0; latIndex < 15; latIndex += 1) {
        const polar = Math.PI * latIndex / 14;
        const xRow: number[] = [];
        const yRow: number[] = [];
        const zRow: number[] = [];
        const colorRow: number[] = [];
        for (let lonIndex = 0; lonIndex < 29; lonIndex += 1) {
          const longitude = 2 * Math.PI * lonIndex / 28;
          xRow.push(bodyRadius * Math.sin(polar) * Math.cos(longitude));
          yRow.push(bodyRadius * Math.sin(polar) * Math.sin(longitude));
          zRow.push(bodyRadius * Math.cos(polar));
          colorRow.push(texture.valueAt(Math.PI / 2 - polar, longitude - Math.PI));
        }
        x.push(xRow); y.push(yRow); z.push(zRow); surfacecolor.push(colorRow);
      }
      data.splice(1, 0, {
        type: "surface",
        name: bodyName,
        x, y, z, surfacecolor,
        colorscale: texture.colorscale,
        cmin: 0, cmax: 1,
        showscale: false,
        lighting: { ambient: 0.55, diffuse: 0.88, specular: 0.15 },
        hovertemplate: `${bodyName}<br>Mean radius ${number(bodyRadius, 1)} km<extra></extra>`,
      } as unknown as Plotly.Data);
    }
    return data;
  }, [activeBurn, bodyName, currentPosition, result, view]);

  function setTimelineFrame(next: number) {
    setPlaying(false);
    setFrame(next);
    setActiveBurn(timeline.burns.find((burn) => burn.frame === next) ?? null);
    holdTicks.current = 0;
  }

  function togglePlayback() {
    if (playing) {
      setPlaying(false);
      return;
    }
    if (frame >= lastFrame) setTimelineFrame(0);
    const startFrame = frame >= lastFrame ? 0 : frame;
    const burn = timeline.burns.find((event) => event.frame === startFrame) ?? null;
    setActiveBurn(burn);
    if (burn) holdTicks.current = 18;
    setPlaying(true);
  }

  const directionDescription = activeBurn
    ? `${activeBurn.direction} · pre-burn velocity / +h frame`
    : "Ballistic coast · no thrust";

  return (
    <div className="maneuver-plot-shell">
      <div className="maneuver-animation-bar">
        <button type="button" className="icon-button" onClick={togglePlayback} aria-label={playing ? "Pause maneuver animation" : "Play maneuver animation"}>{playing ? <Pause size={15} /> : <Play size={15} />}</button>
        <button type="button" className="icon-button" onClick={() => setTimelineFrame(0)} aria-label="Reset maneuver animation"><RotateCcw size={15} /></button>
        <input type="range" min={0} max={lastFrame} value={frame} onChange={(event) => setTimelineFrame(Number(event.target.value))} aria-label="Maneuver animation timeline" />
        <span>{Math.round(frame / Math.max(1, lastFrame) * 100)}%</span>
      </div>
      <div className={`burn-hud ${activeBurn ? "firing" : ""}`} aria-live="polite">
        <div className="burn-state"><Flame size={18} /><span>{activeBurn ? `IGNITION ${activeBurn.number}` : "COAST"}</span><strong>{activeBurn?.label ?? "Ballistic coast"}</strong></div>
        <div><span>Current impulse</span><strong>{activeBurn ? `${number(activeBurn.delta_v_km_s, 6)} km/s` : "0 km/s"}</strong></div>
        <div><span>Direction</span><strong>{directionDescription}</strong></div>
        <div><span>Cumulative Δv</span><strong>{number(cumulativeDeltaV, 6)} km/s</strong></div>
      </div>
      <Plot
        data={traces}
        layout={{
          autosize: true,
          height: 420,
          uirevision: `maneuver-camera-${view}`,
          margin: { l: 0, r: 0, b: 0, t: 12 },
          paper_bgcolor: "#02070d",
          font: { color: "#a4b0a3", family: "Arial, sans-serif", size: 13 },
          legend: { orientation: "h", x: 0, y: 1, bgcolor: "rgba(3,10,17,.55)" },
          scene: {
            uirevision: `maneuver-camera-${view}`,
            aspectmode: "data",
            bgcolor: "#02070d",
            camera: view === "plane-change" || view === "combined" ? { eye: { x: 1.45, y: 1.45, z: 1.1 } } : { eye: { x: 0.2, y: 0.2, z: 1.8 } },
            xaxis: { title: { text: "X · km" }, gridcolor: "rgba(120,160,180,.13)", showbackground: false },
            yaxis: { title: { text: "Y · km" }, gridcolor: "rgba(120,160,180,.13)", showbackground: false },
            zaxis: { title: { text: "Z · km" }, gridcolor: "rgba(120,160,180,.13)", showbackground: false },
          },
        }}
        config={{ responsive: true, displaylogo: false, scrollZoom: true }}
        style={{ width: "100%" }}
        useResizeHandler
      />
      <p className="chart-note">The animation pauses briefly at each instantaneous burn and reports its Δv and direction. Motion is sampled uniformly along the representative geometry—not in physical time.</p>
    </div>
  );
}

export function ManeuverAnalysisTool() {
  const [bodyName, setBodyName] = useState("Earth");
  const [mu, setMu] = useState(earth.gravitationalParameterKm3S2);
  const [bodyRadius, setBodyRadius] = useState(earth.meanRadiusKm);
  const [initialRadius, setInitialRadius] = useState(7000);
  const [finalRadius, setFinalRadius] = useState(42164);
  const [intermediateRadius, setIntermediateRadius] = useState(100000);
  const [inclinationChange, setInclinationChange] = useState(28.5);
  const [view, setView] = useState<GeometryView>("hohmann");
  const [result, setResult] = useState<ManeuverAnalysis | null>(null);
  const requestRevision = useRef(0);
  const [dirty, setDirty] = useState(false);
  const [resultBody, setResultBody] = useState("Earth");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const revision = ++requestRevision.current;
    analyzeManeuvers({ initial_orbit_radius_km: 7000, final_orbit_radius_km: 42164, intermediate_apoapsis_km: 100000, inclination_change_deg: 28.5, gravitational_parameter_km3_s2: earth.gravitationalParameterKm3S2, central_body_radius_km: earth.meanRadiusKm, samples: 181 })
      .then((data) => { if (revision === requestRevision.current) setResult(data); })
      .catch(() => { /* Editable controls remain available without the initial example. */ });
    return () => { requestRevision.current += 1; };
  }, []);

  function chooseBody(name: string) {
    setBodyName(name);
    const preset = getBodyPreset(name);
    if (!preset) return;
    setMu(preset.gravitationalParameterKm3S2);
    setBodyRadius(preset.meanRadiusKm);
    setInitialRadius(Math.round(preset.meanRadiusKm + Math.max(200, preset.meanRadiusKm * 0.1)));
    setFinalRadius(Math.round(preset.meanRadiusKm * 4));
    setIntermediateRadius(Math.round(preset.meanRadiusKm * 10));
    setResult(null);
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    requestRevision.current += 1;
    setDirty(false);
    setResult(null);
    setLoading(true);
    setError(null);
    try {
      const analysis = await analyzeManeuvers({
        initial_orbit_radius_km: initialRadius,
        final_orbit_radius_km: finalRadius,
        intermediate_apoapsis_km: intermediateRadius,
        inclination_change_deg: inclinationChange,
        gravitational_parameter_km3_s2: mu,
        central_body_radius_km: bodyRadius,
        samples: 181,
      });
      setResult(analysis);
      setResultBody(bodyName);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Maneuver analysis failed.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <>
      {dirty && result ? <p className="stale-notice" role="status">Inputs changed. These results belong to the previous study; run again to update them.</p> : null}
      <section className="maneuver-workspace">
        <form className="panel maneuver-form" onSubmit={submit} onChange={() => setDirty(true)}>
          <fieldset className="tool-fieldset" disabled={loading}>
          <div className="panel-title"><Rocket size={18} /><div><h2>Study definition</h2><p>Circular orbit radii are measured from the body center.</p></div></div>
          <div className="maneuver-input-grid">
            <label className="wide">Central body
              <select value={bodyName} onChange={(event) => chooseBody(event.target.value)}>
                {BODY_PRESETS.map((body) => <option key={body.name}>{body.name}</option>)}
                <option>Custom</option>
              </select>
            </label>
            <label>Initial orbit radius <span>km · altitude {number(initialRadius - bodyRadius, 1)} km</span><input type="number" min={bodyRadius} step="any" value={initialRadius} onChange={(event) => setInitialRadius(Number(event.target.value))} required /></label>
            <label>Final orbit radius <span>km · altitude {number(finalRadius - bodyRadius, 1)} km</span><input type="number" min={bodyRadius} step="any" value={finalRadius} onChange={(event) => setFinalRadius(Number(event.target.value))} required /></label>
            <label className="wide">Bi-elliptic intermediate radius <span>km · must exceed both circular radii</span><input type="number" min={Math.max(initialRadius, finalRadius)} step="any" value={intermediateRadius} onChange={(event) => setIntermediateRadius(Number(event.target.value))} required /></label>
            <label>Inclination change <span>degrees</span><input type="number" min="0" max="180" step="any" value={inclinationChange} onChange={(event) => setInclinationChange(Number(event.target.value))} required /></label>
            <label>Mean body radius <span>km</span><input type="number" min="0" step="any" value={bodyRadius} onChange={(event) => { setBodyName("Custom"); setBodyRadius(Number(event.target.value)); }} required /></label>
            <label className="wide">Gravitational parameter, μ <span>km³/s²</span><input type="number" min="0" step="any" value={mu} onChange={(event) => { setBodyName("Custom"); setMu(Number(event.target.value)); }} required /></label>
          </div>
          <button className="button maneuver-submit" type="submit" disabled={loading}>{loading ? <><LoaderCircle className="spin" size={16} /> Analyzing…</> : <><Gauge size={16} /> Run maneuver study</>}</button>
          <p className="form-note">All burns are instantaneous; all coast arcs use point-mass two-body motion.</p>
          </fieldset>
        </form>

        <div className="panel maneuver-intro-panel">
          {!result && !error ? <div className="empty-analysis"><Orbit size={31} /><h3>Compare cost, time, and geometry</h3><p>Run the study to identify the lower-Δv transfer, inspect plane-change placement, and optimize a combined maneuver.</p></div> : null}
          {error ? <div className="error-banner" role="alert"><AlertCircle size={17} /><span>{error}</span></div> : null}
          {result ? <>
        <section className="maneuver-live-plot">
          <div className="panel-heading"><div><p className="eyebrow">Representative geometry</p><h2>Transfer and plane study</h2></div><p>{result.frame}. Central sphere uses the selected body&apos;s real mean radius at the same scale.</p></div>
          <div className="geometry-view-buttons">
            {(["hohmann", "bielliptic", "plane-change", "combined"] as const).map((option) => <button key={option} type="button" className={view === option ? "active" : ""} onClick={() => setView(option)}>{option === "plane-change" ? "Plane change" : option === "bielliptic" ? "Bi-elliptic" : option === "combined" ? "Combined" : "Hohmann"}</button>)}
          </div>
          <ManeuverGeometry key={`${view}-${JSON.stringify(result.bielliptic)}-${resultBody}-${result.combined.total_delta_v_km_s}`} result={result} bodyName={resultBody} view={view} />
        </section>

</> : null}
        </div>
      </section>

      {result ? <>
        <section className="maneuver-summary">
          <div className="summary-best"><span>Lower-Δv transfer</span><strong>{result.comparison.lower_delta_v_transfer === "hohmann" ? "Hohmann" : "Bi-elliptic"}</strong></div>
          <div><span>Hohmann Δv</span><strong>{number(result.hohmann.total_delta_v_km_s)} km/s</strong></div>
          <div><span>Bi-elliptic Δv</span><strong>{number(result.bielliptic.total_delta_v_km_s)} km/s</strong></div>
          <div><span>Combined Δv</span><strong>{number(result.combined.total_delta_v_km_s)} km/s</strong></div>
          <div><span>Combined savings</span><strong>{number(result.combined.savings_km_s)} km/s</strong></div>
        </section>

        <section className="maneuver-results-grid">
          <article className="panel maneuver-result-card"><p className="eyebrow">Two-burn transfer</p><h2>Hohmann</h2><dl>{result.hohmann.burn_events.map((burn, index) => <div key={burn.label}><dt>Burn {index + 1}<small>{burn.direction}</small></dt><dd>{number(burn.delta_v_km_s, 6)} km/s</dd></div>)}<div><dt>Total Δv</dt><dd>{number(result.hohmann.total_delta_v_km_s, 6)} km/s</dd></div><div><dt>Transfer time</dt><dd>{duration(result.hohmann.transfer_time_s)}</dd></div></dl></article>
          <article className="panel maneuver-result-card"><p className="eyebrow">Three-burn transfer</p><h2>Bi-elliptic</h2><dl>{result.bielliptic.burn_events.map((burn, index) => <div key={burn.label}><dt>Burn {index + 1}<small>{burn.direction}</small></dt><dd>{number(burn.delta_v_km_s, 6)} km/s</dd></div>)}<div><dt>Total Δv</dt><dd>{number(result.bielliptic.total_delta_v_km_s, 6)} km/s</dd></div><div><dt>Transfer time</dt><dd>{duration(result.bielliptic.transfer_time_s)}</dd></div></dl></article>
          <article className="panel maneuver-result-card"><p className="eyebrow">Pure impulsive rotation</p><h2>Plane change</h2><dl><div><dt>At initial circular orbit</dt><dd>{number(result.plane_change.at_initial_orbit_km_s, 6)} km/s</dd></div><div><dt>At final circular orbit</dt><dd>{number(result.plane_change.at_final_orbit_km_s, 6)} km/s</dd></div><div><dt>At slow Hohmann apsis</dt><dd>{number(result.plane_change.at_hohmann_slowest_apsis_km_s, 6)} km/s</dd></div></dl><p className="result-note">A pure plane change is cheapest where orbital speed is lowest.</p></article>
          <article className="panel maneuver-result-card highlight-card"><p className="eyebrow">Numerically optimized split</p><h2>Combined Hohmann + plane change</h2><dl>{result.combined.burn_events.map((burn, index) => <div key={burn.label}><dt>Combined burn {index + 1}<small>{burn.direction}</small></dt><dd>{number(burn.delta_v_km_s, 6)} km/s</dd></div>)}<div><dt>Plane change split</dt><dd>{number(result.combined.first_burn_plane_change_deg, 3)}° + {number(result.combined.second_burn_plane_change_deg, 3)}°</dd></div><div><dt>Total Δv</dt><dd>{number(result.combined.total_delta_v_km_s, 6)} km/s</dd></div><div><dt>Separate-maneuver baseline</dt><dd>{number(result.combined.separate_maneuvers_delta_v_km_s, 6)} km/s</dd></div></dl></article>
        </section>


        <section className="diagnostics-grid maneuver-diagnostics"><div className="panel"><h3>Assumptions</h3>{result.assumptions.map((assumption) => <p className="notice" key={assumption}><CheckCircle2 size={14} />{assumption}</p>)}</div><div className="panel"><h3>Comparison notes</h3><p>Bi-elliptic coast time is {number(result.comparison.bielliptic_time_ratio, 2)}× the Hohmann time for this intermediate radius.</p><p>Transfer Δv difference: {number(result.comparison.delta_v_difference_km_s, 6)} km/s.</p><p>Body appearance is representative; dimensions use the supplied mean radius.</p></div></section>
      </> : null}
    </>
  );
}

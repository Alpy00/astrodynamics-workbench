"use client";

import {
  AlertCircle,
  CheckCircle2,
  Flame,
  Gauge,
  LoaderCircle,
  Orbit,
  Rocket,
} from "lucide-react";
import { FormEvent, useEffect, useMemo, useRef, useState } from "react";

import { PlaybackBar, usePlayback } from "@/components/playback";
import { SpaceScene, type SceneTrack } from "@/components/space-scene";
import { analyzeManeuvers, BurnEvent, ManeuverAnalysis } from "@/lib/api";
import { BODY_PRESETS, getBodyPreset } from "@/lib/body-presets";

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
  const holds = useMemo(() => timeline.burns.map((burn) => burn.frame), [timeline]);
  const play = usePlayback(timeline.path.length, { seconds: 10, holds });
  const { frame } = play;
  const activeBurn = timeline.burns.find((burn) => Math.abs(burn.frame - frame) < 0.5) ?? null;
  const cumulativeDeltaV = timeline.burns
    .filter((burn) => burn.frame <= frame + 0.5)
    .reduce((sum, burn) => sum + burn.delta_v_km_s, 0);
  const inclined = view === "plane-change" || view === "combined";

  const tracks = useMemo<SceneTrack[]>(() => {
    const geometry = result.geometry;
    const initial = { name: "Starting orbit", points: geometry.initial_orbit_positions_km, color: "#9fb0b8", width: 1.7, dash: [5, 5] };
    const final = { name: "Final orbit", points: geometry.final_orbit_positions_km, color: "#6db7ee", width: 1.9, dash: [5, 5] };
    const flown = { name: "Transfer", points: timeline.path, color: "#cfec92", width: 2.8, trail: true };
    if (view === "plane-change") return [
      { ...initial, points: geometry.plane_change_initial_positions_km },
      { ...final, points: geometry.plane_change_final_positions_km },
      { ...flown, name: "Flown path" },
    ];
    if (view === "combined") return [initial, { ...final, points: geometry.combined_final_orbit_positions_km }, flown];
    return [initial, final, flown];
  }, [result, timeline, view]);
  const texture = getBodyPreset(bodyName)?.texture ?? "custom";

  return (
    <div className="stage">
      <div className={`burn-hud ${activeBurn ? "firing" : ""}`}>
        <div className="burn-state"><Flame size={18} /><span>{activeBurn ? `Burn ${activeBurn.number} of ${timeline.burns.length}` : "Coasting"}</span><strong>{activeBurn?.label ?? "Engine off"}</strong></div>
        <div><span>This burn</span><strong>{activeBurn ? `${number(activeBurn.delta_v_km_s)} km/s` : "—"}</strong></div>
        <div><span>Direction</span><strong>{activeBurn?.direction ?? "—"}</strong></div>
        <div><span>Δv used so far</span><strong>{number(cumulativeDeltaV)} km/s</strong></div>
      </div>
      <SpaceScene label={`${view} maneuver geometry`} frame={frame} top={!inclined} elevation={24} tracks={tracks}
        body={result.central_body_radius_km === null ? undefined : { name: bodyName, radius: result.central_body_radius_km, texture, ...(texture === "sun" ? { glow: "#ffcc66" } : {}) }}
        movers={[{ name: "Spacecraft", points: timeline.path, color: activeBurn ? "#ffb35c" : "#cfec92", ship: true, label: !activeBurn }]}
        markers={[
          ...(activeBurn ? [{ name: "", at: timeline.path[activeBurn.frame], color: "#ffb35c", shape: "flash" as const, label: false }] : []),
          ...timeline.burns.map((burn) => ({ name: `Burn ${burn.number}: ${number(burn.delta_v_km_s, 3)} km/s`, at: timeline.path[burn.frame], color: "#ffb35c", shape: "ring" as const })),
        ]}
        note="Orbits and the central body share one scale. Playback pauses at each burn and is not in real time." />
      <PlaybackBar play={play} name="maneuver animation" label={`${Math.round(frame / Math.max(1, play.last) * 100)}%`} events={timeline.burns.map((burn) => ({ frame: burn.frame, label: `Burn ${burn.number}` }))} />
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
          <div className="panel-heading"><h2>Transfer and plane study</h2></div>
          <div className="geometry-view-buttons">
            {(["hohmann", "bielliptic", "plane-change", "combined"] as const).map((option) => <button key={option} type="button" aria-pressed={view === option} className={view === option ? "active" : ""} onClick={() => setView(option)}>{option === "plane-change" ? "Plane change" : option === "bielliptic" ? "Bi-elliptic" : option === "combined" ? "Combined" : "Hohmann"}</button>)}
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
          <article className="panel maneuver-result-card"><h2>Hohmann</h2><dl>{result.hohmann.burn_events.map((burn, index) => <div key={burn.label}><dt>Burn {index + 1}<small>{burn.direction}</small></dt><dd>{number(burn.delta_v_km_s, 6)} km/s</dd></div>)}<div><dt>Total Δv</dt><dd>{number(result.hohmann.total_delta_v_km_s, 6)} km/s</dd></div><div><dt>Transfer time</dt><dd>{duration(result.hohmann.transfer_time_s)}</dd></div></dl></article>
          <article className="panel maneuver-result-card"><h2>Bi-elliptic</h2><dl>{result.bielliptic.burn_events.map((burn, index) => <div key={burn.label}><dt>Burn {index + 1}<small>{burn.direction}</small></dt><dd>{number(burn.delta_v_km_s, 6)} km/s</dd></div>)}<div><dt>Total Δv</dt><dd>{number(result.bielliptic.total_delta_v_km_s, 6)} km/s</dd></div><div><dt>Transfer time</dt><dd>{duration(result.bielliptic.transfer_time_s)}</dd></div></dl></article>
          <article className="panel maneuver-result-card"><h2>Plane change</h2><dl><div><dt>At initial circular orbit</dt><dd>{number(result.plane_change.at_initial_orbit_km_s, 6)} km/s</dd></div><div><dt>At final circular orbit</dt><dd>{number(result.plane_change.at_final_orbit_km_s, 6)} km/s</dd></div><div><dt>At slow Hohmann apsis</dt><dd>{number(result.plane_change.at_hohmann_slowest_apsis_km_s, 6)} km/s</dd></div></dl><p className="result-note">A pure plane change is cheapest where orbital speed is lowest.</p></article>
          <article className="panel maneuver-result-card highlight-card"><h2>Combined Hohmann + plane change</h2><dl>{result.combined.burn_events.map((burn, index) => <div key={burn.label}><dt>Combined burn {index + 1}<small>{burn.direction}</small></dt><dd>{number(burn.delta_v_km_s, 6)} km/s</dd></div>)}<div><dt>Plane change split</dt><dd>{number(result.combined.first_burn_plane_change_deg, 3)}° + {number(result.combined.second_burn_plane_change_deg, 3)}°</dd></div><div><dt>Total Δv</dt><dd>{number(result.combined.total_delta_v_km_s, 6)} km/s</dd></div><div><dt>Separate-maneuver baseline</dt><dd>{number(result.combined.separate_maneuvers_delta_v_km_s, 6)} km/s</dd></div></dl></article>
        </section>


        <section className="diagnostics-grid maneuver-diagnostics"><div className="panel"><h3>Assumptions</h3>{result.assumptions.map((assumption) => <p className="notice" key={assumption}><CheckCircle2 size={14} />{assumption}</p>)}</div><div className="panel"><h3>Comparison notes</h3><p>Bi-elliptic coast time is {number(result.comparison.bielliptic_time_ratio, 2)}× the Hohmann time for this intermediate radius.</p><p>Transfer Δv difference: {number(result.comparison.delta_v_difference_km_s, 6)} km/s.</p><p>Body appearance is representative; dimensions use the supplied mean radius.</p></div></section>
      </> : null}
    </>
  );
}

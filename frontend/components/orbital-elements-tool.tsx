"use client";

import {
  AlertCircle,
  ArrowRightLeft,
  CheckCircle2,
  LoaderCircle,
  Rotate3d,
} from "lucide-react";
import { FormEvent, useEffect, useMemo, useRef, useState } from "react";

import { PlaybackBar, usePlayback } from "@/components/playback";
import { Explained } from "@/components/term";
import { SpaceScene } from "@/components/space-scene";
import { BODY_PRESETS, getBodyPreset } from "@/lib/body-presets";
import {
  convertElementsToState,
  convertStateToElements,
  ElementsToStateRequest,
  OrbitalElementsAnalysis,
} from "@/lib/api";

type ConversionMode = "state-to-elements" | "elements-to-state";

const defaultBody = getBodyPreset("Earth")!;

const defaultState = {
  position_km: [7000, 0, 1000],
  velocity_km_s: [-1, 7.3, 1.2],
};

const defaultElements: ElementsToStateRequest = {
  semi_major_axis_km: 10000,
  eccentricity: 0.25,
  inclination_deg: 35,
  raan_deg: 40,
  argument_of_periapsis_deg: 60,
  true_anomaly_deg: 25,
  gravitational_parameter_km3_s2: defaultBody.gravitationalParameterKm3S2,
  central_body_radius_km: defaultBody.meanRadiusKm,
  samples: 241,
};

function formatNumber(value: number | null, digits = 4): string {
  if (value === null) return "Not finite";
  if (Math.abs(value) >= 1e7 || (Math.abs(value) > 0 && Math.abs(value) < 1e-3)) {
    return value.toExponential(4);
  }
  return value.toLocaleString(undefined, { maximumFractionDigits: digits });
}

function formatPeriod(seconds: number | null): string {
  if (seconds === null) return "Open conic";
  if (seconds >= 86400) return `${(seconds / 86400).toFixed(2)} days`;
  if (seconds >= 3600) return `${(seconds / 3600).toFixed(2)} h`;
  return `${(seconds / 60).toFixed(2)} min`;
}

function VectorFields({
  label,
  unit,
  values,
  onChange,
}: {
  label: string;
  unit: string;
  values: number[];
  onChange: (next: number[]) => void;
}) {
  const axes = ["x", "y", "z"];
  return (
    <fieldset className="vector-fieldset">
      <legend>{label} <span>{unit}</span></legend>
      <div>
        {values.map((value, index) => (
          <label key={axes[index]}>{axes[index]}
            <input
              type="number"
              step="any"
              value={value}
              onChange={(event) => {
                const next = [...values];
                next[index] = Number(event.target.value);
                onChange(next);
              }}
              required
            />
          </label>
        ))}
      </div>
    </fieldset>
  );
}

function OrbitAnimation({ data, bodyName }: { data: OrbitalElementsAnalysis; bodyName: string }) {
  const initialFrame = useMemo(() => {
    let nearestIndex = 0;
    let nearestDistance = Number.POSITIVE_INFINITY;
    data.orbit.true_anomaly_deg.forEach((anomaly, index) => {
      const wrappedDistance = Math.abs(
        ((anomaly - data.elements.true_anomaly_deg + 540) % 360) - 180,
      );
      if (wrappedDistance < nearestDistance) {
        nearestDistance = wrappedDistance;
        nearestIndex = index;
      }
    });
    return nearestIndex;
  }, [data]);
  const play = usePlayback(data.orbit.positions_km.length, { seconds: 11, loop: data.orbit.closed, start: initialFrame });
  const scene = useMemo(() => {
    const positions = data.orbit.positions_km;
    const nearest = (target: number) => positions[data.orbit.true_anomaly_deg.reduce((best, anomaly, index) =>
      Math.abs(anomaly - target) < Math.abs(data.orbit.true_anomaly_deg[best] - target) ? index : best, 0)];
    const reach = Math.max(...positions.map((point) => Math.hypot(...point)));
    const speed = Math.hypot(...data.state.velocity_km_s) || 1;
    return {
      tracks: [
        { name: data.orbit.closed ? "Orbit" : "Open trajectory", points: positions, color: "#cfec92", width: 2.8, trail: true },
        { name: "Reference plane (XY)", points: Array.from({ length: 97 }, (_, index) => [reach * Math.cos(index * Math.PI / 48), reach * Math.sin(index * Math.PI / 48), 0]), color: "#6f8894", width: 1.2, dash: [3, 6] },
      ],
      markers: [
        { name: "Periapsis", at: nearest(0), color: "#ff9d6e", shape: "diamond" as const },
        ...(data.elements.apoapsis_radius_km === null ? [] : [{ name: "Apoapsis", at: nearest(180), color: "#6db7ee", shape: "diamond" as const }]),
        { name: "Your state", at: data.state.position_km, color: "#ffffff", shape: "ring" as const },
      ],
      // Display length only. The direction is the API velocity vector.
      velocity: data.state.position_km.map((value, axis) => value + data.state.velocity_km_s[axis] / speed * reach * 0.32),
    };
  }, [data]);
  const preset = getBodyPreset(bodyName);
  const radius = data.central_body_radius_km;
  const anomaly = data.orbit.true_anomaly_deg[play.index];
  return (
    <div className="coe-orbit-view">
      <SpaceScene label={`Orbit around ${bodyName}`} frame={play.frame} tall tracks={scene.tracks} markers={scene.markers}
        arrows={[{ from: data.state.position_km, to: scene.velocity, color: "#ffd9a6", label: "Velocity" }]}
        movers={[{ name: "Spacecraft", points: data.orbit.positions_km, color: "#cfec92", ship: true, label: false }]}
        body={radius === null ? undefined : { name: bodyName, radius, texture: preset?.texture ?? "custom", rings: preset?.hasRings, ...(preset?.texture === "sun" ? { glow: "#ffcc66" } : {}) }}
        note="The body and orbit share one scale. The animation steps evenly in true anomaly, not in time, and the surface map is illustrative." />
      <PlaybackBar play={play} name="orbit" label={`ν = ${anomaly.toFixed(1)}°`} />
    </div>
  );
}

export function OrbitalElementsTool() {
  const [mode, setMode] = useState<ConversionMode>("state-to-elements");
  const [bodyName, setBodyName] = useState("Earth");
  const [mu, setMu] = useState<number>(defaultBody.gravitationalParameterKm3S2);
  const [bodyRadius, setBodyRadius] = useState<number>(defaultBody.meanRadiusKm);
  const [position, setPosition] = useState(defaultState.position_km);
  const [velocity, setVelocity] = useState(defaultState.velocity_km_s);
  const [elementInput, setElementInput] = useState(defaultElements);
  const [result, setResult] = useState<OrbitalElementsAnalysis | null>(null);
  const requestRevision = useRef(0);
  const [dirty, setDirty] = useState(false);
  const [resultBody, setResultBody] = useState("Earth");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    const revision = ++requestRevision.current;
    convertStateToElements({ ...defaultState, gravitational_parameter_km3_s2: defaultBody.gravitationalParameterKm3S2, central_body_radius_km: defaultBody.meanRadiusKm, samples: 241 })
      .then((analysis) => { if (active && revision === requestRevision.current) setResult(analysis); })
      .catch(() => { /* The input form remains usable if the initial example is unavailable. */ });
    return () => { active = false; };
  }, []);

  function chooseBody(nextName: string) {
    setBodyName(nextName);
    const preset = getBodyPreset(nextName);
    if (preset) {
      setMu(preset.gravitationalParameterKm3S2);
      setBodyRadius(preset.meanRadiusKm);
      setElementInput((current) => ({
        ...current,
        gravitational_parameter_km3_s2: preset.gravitationalParameterKm3S2,
        central_body_radius_km: preset.meanRadiusKm,
      }));
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    requestRevision.current += 1;
    setDirty(false);
    setResult(null);
    setLoading(true);
    setError(null);
    try {
      const analysis = mode === "state-to-elements"
        ? await convertStateToElements({
            position_km: position,
            velocity_km_s: velocity,
            gravitational_parameter_km3_s2: mu,
            central_body_radius_km: bodyRadius,
            samples: 241,
          })
        : await convertElementsToState({
            ...elementInput,
            gravitational_parameter_km3_s2: mu,
            central_body_radius_km: bodyRadius,
            samples: 241,
          });
      setResult(analysis);
      setResultBody(bodyName);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Conversion failed.");
    } finally {
      setLoading(false);
    }
  }

  const elements = result?.elements;

  return (
    <>
      {dirty && result ? <p className="stale-notice" role="status">Inputs changed. The orbit and results below show the previous calculation; convert again to update them.</p> : null}
      <section className="coe-workspace">
        <form className="panel coe-form" onSubmit={submit} onChange={() => setDirty(true)}>
          <fieldset className="tool-fieldset" disabled={loading}>
          <div className="control-heading"><span>Inputs</span><span>km, km/s</span></div>
          <div className="conversion-tabs" role="group" aria-label="Conversion direction">
            <button type="button" aria-pressed={mode === "state-to-elements"} className={mode === "state-to-elements" ? "active" : ""} onClick={() => { setMode("state-to-elements"); setDirty(true); }}>From position and speed</button>
            <button type="button" aria-pressed={mode === "elements-to-state"} className={mode === "elements-to-state" ? "active" : ""} onClick={() => { setMode("elements-to-state"); setDirty(true); }}>From the six elements</button>
          </div>

          <div className="body-controls">
            <label>Central body
              <select value={bodyName} onChange={(event) => chooseBody(event.target.value)}>
                {BODY_PRESETS.map((body) => <option key={body.name}>{body.name}</option>)}
                <option>Custom</option>
              </select>
            </label>
            <label>Gravitational parameter <span>km³/s²</span>
              <input
                type="number"
                min="0"
                step="any"
                value={mu}
                onChange={(event) => {
                  setBodyName("Custom");
                  setMu(Number(event.target.value));
                }}
                required
              />
            </label>
            <label>Mean body radius <span>km</span>
              <input
                type="number"
                min="0"
                step="any"
                value={bodyRadius}
                onChange={(event) => {
                  setBodyName("Custom");
                  setBodyRadius(Number(event.target.value));
                }}
                required
              />
            </label>
          </div>

          {mode === "state-to-elements" ? (
            <div className="state-inputs">
              <VectorFields label="Position vector r" unit="km" values={position} onChange={setPosition} />
              <VectorFields label="Velocity vector v" unit="km/s" values={velocity} onChange={setVelocity} />
            </div>
          ) : (
            <div className="elements-input-grid">
              <label><Explained>Semi-major axis</Explained><span>km</span><input type="number" step="any" value={elementInput.semi_major_axis_km} onChange={(event) => setElementInput({ ...elementInput, semi_major_axis_km: Number(event.target.value) })} required /></label>
              <label><Explained>Eccentricity</Explained><span>—</span><input type="number" min="0" step="any" value={elementInput.eccentricity} onChange={(event) => setElementInput({ ...elementInput, eccentricity: Number(event.target.value) })} required /></label>
              <label><Explained>Inclination, i</Explained><span>deg</span><input type="number" min="0" max="180" step="any" value={elementInput.inclination_deg} onChange={(event) => setElementInput({ ...elementInput, inclination_deg: Number(event.target.value) })} required /></label>
              <label><Explained>RAAN, Ω</Explained><span>deg</span><input type="number" min="-360" max="360" step="any" value={elementInput.raan_deg} onChange={(event) => setElementInput({ ...elementInput, raan_deg: Number(event.target.value) })} required /></label>
              <label><Explained>Argument of periapsis, ω</Explained><span>deg</span><input type="number" min="-360" max="360" step="any" value={elementInput.argument_of_periapsis_deg} onChange={(event) => setElementInput({ ...elementInput, argument_of_periapsis_deg: Number(event.target.value) })} required /></label>
              <label><Explained>True anomaly, ν</Explained><span>deg</span><input type="number" min="-360" max="360" step="any" value={elementInput.true_anomaly_deg} onChange={(event) => setElementInput({ ...elementInput, true_anomaly_deg: Number(event.target.value) })} required /></label>
            </div>
          )}

          <button className="button coe-submit" type="submit" disabled={loading}>
            {loading ? <><LoaderCircle className="spin" size={16} /> Converting…</> : <><ArrowRightLeft size={16} /> Convert and sketch orbit</>}
          </button>
          <p className="form-note">Angles are entered in degrees and computed in radians internally.</p>
          </fieldset>
        </form>

        <div className="panel coe-intro-panel">
          {!result && !error ? <div className="empty-analysis"><Rotate3d size={28} /><h3>One state, one osculating conic</h3><p>Enter vectors or classical elements. The core will return both representations, invariants, geometry, and plot-ready orbit samples.</p></div> : null}
          {error ? <div className="error-banner" role="alert"><AlertCircle size={17} /><span>{error}</span></div> : null}
          {result ? <><div className="live-orbit-heading"><h2>{result.elements.orbit_type.charAt(0).toUpperCase() + result.elements.orbit_type.slice(1)} orbit around {resultBody}</h2></div><OrbitAnimation key={JSON.stringify(result.state)} data={result} bodyName={resultBody} /></> : null}
        </div>
      </section>

      {result && elements ? <>
        <section className="coe-summary">
          <div><span>Conic</span><strong>{elements.orbit_type}</strong></div>
          <div><span>Semi-major axis</span><strong>{elements.semi_major_axis_km === null ? "Not finite" : `${formatNumber(elements.semi_major_axis_km, 2)} km`}</strong></div>
          <div><span>Eccentricity</span><strong>{formatNumber(elements.eccentricity, 6)}</strong></div>
          <div><span>Inclination</span><strong>{formatNumber(elements.inclination_deg, 3)}°</strong></div>
          <div><span>Period</span><strong>{formatPeriod(elements.orbital_period_s)}</strong></div>
        </section>

        <section className="coe-results-grid">
          <div className="panel coe-result-card">
            <h2>The six orbital elements</h2>
            <dl>
              <div><dt><Explained>Semi-major axis, a</Explained></dt><dd>{elements.semi_major_axis_km === null ? "Not finite" : `${formatNumber(elements.semi_major_axis_km, 5)} km`}</dd></div>
              <div><dt><Explained>Semi-latus rectum, p</Explained></dt><dd>{formatNumber(elements.semi_latus_rectum_km, 5)} km</dd></div>
              <div><dt><Explained>Eccentricity, e</Explained></dt><dd>{formatNumber(elements.eccentricity, 8)}</dd></div>
              <div><dt><Explained>Inclination, i</Explained></dt><dd>{formatNumber(elements.inclination_deg, 6)}°</dd></div>
              <div><dt><Explained>RAAN, Ω</Explained></dt><dd>{formatNumber(elements.raan_deg, 6)}°</dd></div>
              <div><dt><Explained>Argument of periapsis, ω</Explained></dt><dd>{formatNumber(elements.argument_of_periapsis_deg, 6)}°</dd></div>
              <div><dt><Explained>True anomaly, ν</Explained></dt><dd>{formatNumber(elements.true_anomaly_deg, 6)}°</dd></div>
            </dl>
          </div>
          <div className="panel coe-result-card">
            <h2>State diagnostics</h2>
            <dl>
              <div><dt>Position r</dt><dd>[{result.state.position_km.map((value) => formatNumber(value, 5)).join(", ")}] km</dd></div>
              <div><dt>Velocity v</dt><dd>[{result.state.velocity_km_s.map((value) => formatNumber(value, 7)).join(", ")}] km/s</dd></div>
              <div><dt>Specific energy</dt><dd>{formatNumber(elements.specific_orbital_energy_km2_s2, 7)} km²/s²</dd></div>
              <div><dt>|h|</dt><dd>{formatNumber(elements.specific_angular_momentum_magnitude_km2_s, 5)} km²/s</dd></div>
              <div><dt>Periapsis radius</dt><dd>{formatNumber(elements.periapsis_radius_km, 5)} km</dd></div>
              <div><dt>Apoapsis radius</dt><dd>{elements.apoapsis_radius_km === null ? "Open conic" : `${formatNumber(elements.apoapsis_radius_km, 5)} km`}</dd></div>
              <div><dt>Eccentricity vector</dt><dd>[{elements.eccentricity_vector.map((value) => formatNumber(value, 7)).join(", ")}]</dd></div>
            </dl>
          </div>
        </section>

        <div className="singularity-note"><strong>Angle convention</strong><span>{elements.singularity_convention}</span></div>

        {result.surface_intersection ? <div className="surface-warning"><AlertCircle size={17} /><div><strong>Conic intersects the mean-radius sphere</strong><span>Periapsis radius is below the supplied central-body radius. This osculating trajectory is not physically clear of the surface.</span></div></div> : null}


        <section className="diagnostics-grid coe-diagnostics">
          <div className="panel"><h3>Assumptions</h3>{result.assumptions.map((assumption) => <p className="notice" key={assumption}><CheckCircle2 size={14} />{assumption}</p>)}</div>
          <div className="panel"><h3>Reference frame</h3><p>{result.frame}</p><p>μ = {formatNumber(result.gravitational_parameter_km3_s2, 6)} km³/s²</p><p>Mean radius = {formatNumber(result.central_body_radius_km, 3)} km</p><p>Surface appearance is representative—not a cartographic or scientific texture map.</p></div>
        </section>
      </> : null}
    </>
  );
}

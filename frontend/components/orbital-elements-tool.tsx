"use client";

import {
  AlertCircle,
  ArrowRightLeft,
  CheckCircle2,
  LoaderCircle,
  Pause,
  Play,
  Rotate3d,
} from "lucide-react";
import { FormEvent, useEffect, useMemo, useRef, useState } from "react";

import Plot from "@/components/plot";
import { BODY_PRESETS, getBodyPreset } from "@/lib/body-presets";
import {
  convertElementsToState,
  convertStateToElements,
  ElementsToStateRequest,
  OrbitalElementsAnalysis,
} from "@/lib/api";
import { getRepresentativeTexture } from "@/lib/planet-textures";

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
  const [frame, setFrame] = useState(initialFrame);
  const [playing, setPlaying] = useState(false);
  const lastFrame = data.orbit.positions_km.length - 1;

  useEffect(() => {
    if (!playing) return undefined;
    const timer = window.setInterval(() => {
      setFrame((current) => {
        if (current >= lastFrame) {
          if (data.orbit.closed) return 0;
          setPlaying(false);
          return lastFrame;
        }
        return current + 1;
      });
    }, 55);
    return () => window.clearInterval(timer);
  }, [data.orbit.closed, lastFrame, playing]);

  const traces = useMemo(() => {
    const positions = data.orbit.positions_km;
    const axis = (axisIndex: number) => positions.map((point) => point[axisIndex]);
    const animatedPosition = positions[frame];
    const periapsisIndex = data.orbit.true_anomaly_deg.reduce(
      (best, anomaly, index) =>
        Math.abs(anomaly) < Math.abs(data.orbit.true_anomaly_deg[best]) ? index : best,
      0,
    );
    const periapsis = positions[periapsisIndex];
    const apoapsisIndex = data.orbit.true_anomaly_deg.reduce(
      (best, anomaly, index) =>
        Math.abs(anomaly - 180) < Math.abs(data.orbit.true_anomaly_deg[best] - 180)
          ? index
          : best,
      0,
    );
    const apoapsis = positions[apoapsisIndex];
    const bodyRadius = data.central_body_radius_km;
    const bodyPreset = getBodyPreset(bodyName);
    const span = Math.max(
      ...positions.flatMap((position) => position.map((coordinate) => Math.abs(coordinate))),
      bodyRadius === null ? 0 : bodyRadius * (bodyPreset?.hasRings ? 2.45 : 1.2),
    );
    const texture = getRepresentativeTexture(bodyPreset?.texture ?? "custom");
    const starCount = 220;
    const starX: number[] = [];
    const starY: number[] = [];
    const starZ: number[] = [];
    const starSizes: number[] = [];
    const starColors: string[] = [];
    for (let index = 0; index < starCount; index += 1) {
      const normalizedZ = 1 - 2 * (index + 0.5) / starCount;
      const longitude = index * Math.PI * (3 - Math.sqrt(5));
      const radialFactor = Math.sqrt(1 - normalizedZ**2);
      const shellRadius = span * (0.9 + 0.08 * ((index * 37) % 11) / 10);
      starX.push(shellRadius * radialFactor * Math.cos(longitude));
      starY.push(shellRadius * radialFactor * Math.sin(longitude));
      starZ.push(shellRadius * normalizedZ);
      starSizes.push(index % 29 === 0 ? 3 : index % 7 === 0 ? 2 : 1.1);
      starColors.push(index % 13 === 0 ? "#a9d9ff" : index % 17 === 0 ? "#ffe0a8" : "#e8f4fa");
    }
    const traces: Plotly.Data[] = [
      {
        type: "scatter3d",
        mode: "markers",
        name: "Star field",
        x: starX,
        y: starY,
        z: starZ,
        marker: { size: starSizes, color: starColors, opacity: 0.78 },
        hoverinfo: "skip",
        showlegend: false,
      },
      {
        type: "surface",
        name: "Reference XY plane",
        x: [[-span, span], [-span, span]],
        y: [[-span, -span], [span, span]],
        z: [[0, 0], [0, 0]],
        opacity: 0.055,
        showscale: false,
        hoverinfo: "skip",
        colorscale: [[0, "#4f7b8f"], [1, "#4f7b8f"]],
      } as unknown as Plotly.Data,
      {
        type: "scatter3d",
        mode: "lines",
        name: data.orbit.closed ? "Osculating orbit" : "Osculating trajectory",
        x: axis(0),
        y: axis(1),
        z: axis(2),
        line: { color: "#cfec92", width: 6 },
        hovertemplate: "Osculating conic<extra></extra>",
      },
      {
        type: "scatter3d",
        mode: "markers",
        name: "Periapsis",
        x: [periapsis[0]], y: [periapsis[1]], z: [periapsis[2]],
        marker: { color: "#ee8e62", size: 5, symbol: "diamond" },
        hovertemplate: "Periapsis<extra></extra>",
      },
      {
        type: "scatter3d",
        mode: "markers",
        name: "Input state",
        x: [data.state.position_km[0]],
        y: [data.state.position_km[1]],
        z: [data.state.position_km[2]],
        marker: { color: "#edf4f6", size: 5, symbol: "circle-open", line: { width: 2 } },
        hovertemplate: "Supplied state<extra></extra>",
      },
      {
        type: "scatter3d",
        mode: "markers",
        name: "Animated point",
        x: [animatedPosition[0]], y: [animatedPosition[1]], z: [animatedPosition[2]],
        marker: { color: "#f5d998", size: 6 },
        hovertemplate: `ν = ${data.orbit.true_anomaly_deg[frame].toFixed(1)}°<extra></extra>`,
      },
    ];

    if (bodyRadius !== null) {
      const longitudeSteps = 37;
      const latitudeSteps = 19;
      const x: number[][] = [];
      const y: number[][] = [];
      const z: number[][] = [];
      const surfaceColor: number[][] = [];
      for (let latitudeIndex = 0; latitudeIndex < latitudeSteps; latitudeIndex += 1) {
        const latitude = Math.PI * latitudeIndex / (latitudeSteps - 1);
        const geographicLatitude = Math.PI / 2 - latitude;
        const xRow: number[] = [];
        const yRow: number[] = [];
        const zRow: number[] = [];
        const colorRow: number[] = [];
        for (let longitudeIndex = 0; longitudeIndex < longitudeSteps; longitudeIndex += 1) {
          const longitude = 2 * Math.PI * longitudeIndex / (longitudeSteps - 1);
          xRow.push(bodyRadius * Math.sin(latitude) * Math.cos(longitude));
          yRow.push(bodyRadius * Math.sin(latitude) * Math.sin(longitude));
          zRow.push(bodyRadius * Math.cos(latitude));
          colorRow.push(texture.valueAt(geographicLatitude, longitude - Math.PI));
        }
        x.push(xRow);
        y.push(yRow);
        z.push(zRow);
        surfaceColor.push(colorRow);
      }
      traces.splice(3, 0, {
        type: "surface",
        name: `${bodyName} mean-radius sphere`,
        x,
        y,
        z,
        surfacecolor: surfaceColor,
        colorscale: texture.colorscale,
        cmin: 0,
        cmax: 1,
        showscale: false,
        opacity: 1,
        lighting: { ambient: 0.55, diffuse: 0.9, specular: 0.2, roughness: 0.72 },
        lightposition: { x: -span, y: -span, z: span * 1.5 },
        hovertemplate: `${bodyName}<br>Mean radius ${bodyRadius.toLocaleString()} km<extra></extra>`,
      } as unknown as Plotly.Data);
      if (bodyPreset?.hasRings) {
        const ringX: number[][] = [];
        const ringY: number[][] = [];
        const ringZ: number[][] = [];
        const ringColor: number[][] = [];
        const radialSteps = 12;
        const angleSteps = 73;
        for (let radialIndex = 0; radialIndex < radialSteps; radialIndex += 1) {
          const fraction = radialIndex / (radialSteps - 1);
          const radius = bodyRadius * (1.25 + 1.05 * fraction);
          const xRow: number[] = [];
          const yRow: number[] = [];
          const zRow: number[] = [];
          const colorRow: number[] = [];
          for (let angleIndex = 0; angleIndex < angleSteps; angleIndex += 1) {
            const angle = 2 * Math.PI * angleIndex / (angleSteps - 1);
            xRow.push(radius * Math.cos(angle));
            yRow.push(radius * Math.sin(angle));
            zRow.push(0);
            colorRow.push(0.18 + 0.7 * fraction + 0.08 * Math.sin(32 * fraction));
          }
          ringX.push(xRow);
          ringY.push(yRow);
          ringZ.push(zRow);
          ringColor.push(colorRow);
        }
        traces.splice(4, 0, {
          type: "surface",
          name: "Representative rings",
          x: ringX,
          y: ringY,
          z: ringZ,
          surfacecolor: ringColor,
          colorscale: [[0, "#554a3d"], [0.3, "#aa9777"], [0.58, "#e3d3ad"], [0.78, "#7b6b57"], [1, "#d8c9a7"]],
          cmin: 0,
          cmax: 1,
          opacity: 0.78,
          showscale: false,
          hovertemplate: "Representative Saturn ring plane<extra></extra>",
        } as unknown as Plotly.Data);
      }
    } else {
      traces.splice(3, 0, {
        type: "scatter3d",
        mode: "markers",
        name: bodyName,
        x: [0], y: [0], z: [0],
        marker: { color: "#7bb4c9", size: 10 },
        hovertemplate: `${bodyName}<extra></extra>`,
      });
    }

    if (data.elements.apoapsis_radius_km !== null) {
      traces.splice(traces.length - 2, 0, {
        type: "scatter3d",
        mode: "markers",
        name: "Apoapsis",
        x: [apoapsis[0]], y: [apoapsis[1]], z: [apoapsis[2]],
        marker: { color: "#71b6dd", size: 5, symbol: "diamond" },
        hovertemplate: `Apoapsis<br>${data.elements.apoapsis_radius_km.toLocaleString()} km<extra></extra>`,
      });
    }
    return traces;
  }, [bodyName, data, frame]);

  return (
    <div className="coe-orbit-view">
      <div className="animation-bar">
        <button
          type="button"
          className="icon-button"
          onClick={() => { if (frame >= lastFrame) setFrame(0); setPlaying((current) => !current); }}
          aria-label={playing ? "Pause orbit sketch" : "Play orbit sketch"}
        >
          {playing ? <Pause size={15} /> : <Play size={15} />}
        </button>
        <input
          type="range"
          aria-label="Representative true anomaly"
          min={0}
          max={lastFrame}
          value={frame}
          onChange={(event) => {
            setPlaying(false);
            setFrame(Number(event.target.value));
          }}
        />
        <span>ν = {data.orbit.true_anomaly_deg[frame].toFixed(1)}°</span>
      </div>
      <Plot
        data={traces}
        layout={{
          autosize: true,
          height: 450,
          margin: { l: 0, r: 0, b: 0, t: 18 },
          paper_bgcolor: "#080d0b",
          plot_bgcolor: "#080d0b",
          font: { color: "#91a2ab", family: "Inter, sans-serif", size: 13 },
          legend: { orientation: "h", x: 0, y: 1, bgcolor: "rgba(3,10,17,.52)" },
          scene: {
            aspectmode: "data",
            bgcolor: "#080d0b",
            xaxis: { title: { text: "X · km" }, gridcolor: "rgba(120,160,180,.14)", showbackground: false, zerolinecolor: "rgba(120,160,180,.22)" },
            yaxis: { title: { text: "Y · km" }, gridcolor: "rgba(120,160,180,.14)", showbackground: false, zerolinecolor: "rgba(120,160,180,.22)" },
            zaxis: { title: { text: "Z · km" }, gridcolor: "rgba(120,160,180,.14)", showbackground: false, zerolinecolor: "rgba(120,160,180,.22)" },
          },
        }}
        config={{ responsive: true, displaylogo: false, scrollZoom: true }}
        style={{ width: "100%" }}
        useResizeHandler
      />
      <p className="chart-note">
        Central sphere uses the supplied mean radius at the same coordinate scale as the conic. Animation is uniform in true anomaly—not time-accurate propagation.
      </p>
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
          <div className="control-heading"><span>INPUT PARAMETERS</span><span>KM · KM/S</span></div>
          <div className="conversion-tabs" role="group" aria-label="Conversion direction">
            <button type="button" aria-pressed={mode === "state-to-elements"} className={mode === "state-to-elements" ? "active" : ""} onClick={() => { setMode("state-to-elements"); setDirty(true); }}>State → COE</button>
            <button type="button" aria-pressed={mode === "elements-to-state"} className={mode === "elements-to-state" ? "active" : ""} onClick={() => { setMode("elements-to-state"); setDirty(true); }}>COE → State</button>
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
              <label>Semi-major axis <span>km</span><input type="number" step="any" value={elementInput.semi_major_axis_km} onChange={(event) => setElementInput({ ...elementInput, semi_major_axis_km: Number(event.target.value) })} required /></label>
              <label>Eccentricity <span>—</span><input type="number" min="0" step="any" value={elementInput.eccentricity} onChange={(event) => setElementInput({ ...elementInput, eccentricity: Number(event.target.value) })} required /></label>
              <label>Inclination, i <span>deg</span><input type="number" min="0" max="180" step="any" value={elementInput.inclination_deg} onChange={(event) => setElementInput({ ...elementInput, inclination_deg: Number(event.target.value) })} required /></label>
              <label>RAAN, Ω <span>deg</span><input type="number" min="-360" max="360" step="any" value={elementInput.raan_deg} onChange={(event) => setElementInput({ ...elementInput, raan_deg: Number(event.target.value) })} required /></label>
              <label>Argument of periapsis, ω <span>deg</span><input type="number" min="-360" max="360" step="any" value={elementInput.argument_of_periapsis_deg} onChange={(event) => setElementInput({ ...elementInput, argument_of_periapsis_deg: Number(event.target.value) })} required /></label>
              <label>True anomaly, ν <span>deg</span><input type="number" min="-360" max="360" step="any" value={elementInput.true_anomaly_deg} onChange={(event) => setElementInput({ ...elementInput, true_anomaly_deg: Number(event.target.value) })} required /></label>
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
          {result ? <><div className="live-orbit-heading"><h2>Orbit visualization</h2><span>{result.elements.orbit_type} · {resultBody}</span></div><OrbitAnimation key={JSON.stringify(result.state)} data={result} bodyName={resultBody} /></> : null}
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
            <p className="eyebrow">Classical orbital elements</p>
            <h2>Osculating COE</h2>
            <dl>
              <div><dt>Semi-major axis, a</dt><dd>{elements.semi_major_axis_km === null ? "Not finite" : `${formatNumber(elements.semi_major_axis_km, 5)} km`}</dd></div>
              <div><dt>Semi-latus rectum, p</dt><dd>{formatNumber(elements.semi_latus_rectum_km, 5)} km</dd></div>
              <div><dt>Eccentricity, e</dt><dd>{formatNumber(elements.eccentricity, 8)}</dd></div>
              <div><dt>Inclination, i</dt><dd>{formatNumber(elements.inclination_deg, 6)}°</dd></div>
              <div><dt>RAAN, Ω</dt><dd>{formatNumber(elements.raan_deg, 6)}°</dd></div>
              <div><dt>Argument of periapsis, ω</dt><dd>{formatNumber(elements.argument_of_periapsis_deg, 6)}°</dd></div>
              <div><dt>True anomaly, ν</dt><dd>{formatNumber(elements.true_anomaly_deg, 6)}°</dd></div>
            </dl>
          </div>
          <div className="panel coe-result-card">
            <p className="eyebrow">Cartesian state & invariants</p>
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

"use client";

import { useEffect, useMemo, useRef, useState } from "react";

import { ChartPanel, Choice, Lab, Readout, Stats, Takeaway, type LabResultBase, type LabValues } from "@/components/lab";
import { format, LineChart, useWidth } from "@/components/line-chart";
import { PlaybackBar, usePlayback } from "@/components/playback";
import { StationKeeping } from "@/components/labs/station-keeping";
import { EARTH_AT_MINUS_X, sampleAt, SpaceScene, type SceneMarker, type SceneTrack } from "@/components/space-scene";

interface Grid { x_km: [number, number]; y_km: [number, number]; rows: string[] }
interface Result extends LabResultBase {
  point: number; family: string; family_name: string;
  orbit: {
    elapsed_days: number[]; path_km: number[][]; distance_to_moon_km: number[]; speed_km_s: number[]; period_days: number; jacobi: number; stability: number; largest_multiplier: number;
    perilune_altitude_km: number; apolune_radius_km: number; max_out_of_plane_km: number; revolutions_per_synodic_month: number;
  };
  family_members: { period_days: number[]; stability: number[]; perilune_altitude_km: number[]; jacobi: number[]; selected: number };
  drift: { elapsed_days: number[]; deviation_km: number[]; path_km: number[][]; velocity_error_cm_s: number; days_to_100_km: number | null; days_to_1000_km: number | null; ten_fold_days: number | null; impact: boolean; stopped_at_km: number };
  manifolds: { available: boolean; unstable: number[][][]; stable: number[][][] };
  gates: { name: string; jacobi: number; open: boolean }[];
  zero_velocity: { wide: Grid; near: Grid };
  libration_points_km: { name: string; position_km: number[] }[];
  earth_km: number[]; earth_radius_km: number; moon_radius_km: number;
}

type View = "orbit" | "drift" | "manifolds" | "system";
type Metric = "stability" | "perilune" | "period";
const COLORS = { orbit: "#cfec92", drift: "#f0805a", unstable: "#ffb35c", stable: "#6db7ee", point: "#e8c27a", earth: "#3f8fcb", moon: "#c9c7c0" };
const days = (value: number) => `${format(value, value < 10 ? 2 : 1)} d`;
const km = (value: number) => `${format(value, 0)} km`;

function Results({ data }: { data: Result }) {
  const { orbit, drift, manifolds } = data;
  const [view, setView] = useState<View>("orbit");
  const [metric, setMetric] = useState<Metric>("stability");
  const play = usePlayback(orbit.path_km.length, { seconds: 12, loop: true });
  const flow = usePlayback(drift.path_km.length, { seconds: 14, auto: false });
  const active = view === "drift" ? flow : play;
  const home = data.libration_points_km[data.point - 1];
  const scene = useMemo(() => {
    const unstable: SceneTrack[] = manifolds.unstable.map((points, index) => ({ name: "Unstable manifold: leaving", points, color: COLORS.unstable, width: 1, legend: index === 0 }));
    const stable: SceneTrack[] = manifolds.stable.map((points, index) => ({ name: "Stable manifold: arriving", points, color: COLORS.stable, width: 1, legend: index === 0 }));
    // The periodic orbit at each drift sample, for the side-by-side replay.
    const step = (orbit.path_km.length - 1) / orbit.period_days;
    const nominal = drift.elapsed_days.map((time) => sampleAt(orbit.path_km, (time % orbit.period_days) * step));
    return { unstable, stable, nominal };
  }, [manifolds, orbit, drift]);
  // Planar orbits and the whole Earth–Moon system read best from above, with Earth on the left.
  const flat = data.family === "lyapunov" || view === "system";
  const points: SceneMarker[] = data.libration_points_km.filter((item) => view === "system" || item.name === home.name)
    .map((item) => ({ name: item.name, at: item.position_km, color: COLORS.point, shape: "diamond" }));
  const tracks: SceneTrack[] = [{ name: "Periodic orbit", points: orbit.path_km, color: COLORS.orbit, width: 2.6, trail: view === "orbit" }];
  if (view === "drift") tracks.push({ name: `With a ${format(drift.velocity_error_cm_s, 2)} cm/s error`, points: drift.path_km, color: COLORS.drift, width: 2, trail: true });
  if (view === "manifolds" || view === "system") tracks.push(...scene.unstable, ...scene.stable);
  const fit = useMemo(() => {
    if (view === "drift") return [...orbit.path_km, ...drift.path_km];
    if (view === "system") return [data.earth_km, ...data.libration_points_km.slice(0, 3).map((item) => item.position_km), ...orbit.path_km];
    if (view === "manifolds") return [...orbit.path_km, ...manifolds.unstable.flat(), ...manifolds.stable.flat()];
    return [...orbit.path_km, home.position_km];
  }, [view, orbit, drift, manifolds, data, home]);
  const now = active.index;
  const time = view === "drift" ? drift.elapsed_days[now] : orbit.elapsed_days[now];
  const stable = orbit.stability < 3;
  const views: [View, string][] = [["orbit", "Orbit"], ["drift", "Without corrections"], ...(manifolds.available ? [["manifolds", "Manifolds"] as [View, string]] : []), ["system", "Earth–Moon"]];
  // Members are ordered along the family, so the x-axis matches the "Position in the family" input.
  const family = useMemo(() => {
    const members = data.family_members;
    const last = Math.max(1, members.period_days.length - 1);
    return {
      x: members.period_days.map((_, index) => index / last * 100),
      cursor: members.selected / last * 100,
      stability: [{ name: "Stability index", values: members.stability }],
      perilune: [{ name: "Closest approach", values: members.perilune_altitude_km, slot: 3 as const }],
      period: [{ name: "Period", values: members.period_days, slot: 4 as const }],
    };
  }, [data]);
  const deviation = useMemo(() => [{ name: "Distance from the periodic orbit", values: drift.deviation_km, slot: 2 as const }], [drift]);
  const growth = drift.days_to_100_km === null
    ? <>A {format(drift.velocity_error_cm_s, 2)} cm/s error stays below 100 km for the {days(drift.elapsed_days[drift.elapsed_days.length - 1])} studied.</>
    : <>A {format(drift.velocity_error_cm_s, 2)} cm/s velocity error grows to 100 km after {days(drift.days_to_100_km)}{drift.ten_fold_days ? <>, and errors grow tenfold every {days(drift.ten_fold_days)}</> : null}.</>;
  return <>
    <Takeaway tone={stable ? "good" : "warn"} title={`A ${days(orbit.period_days).replace(" d", "-day")} ${data.family_name} orbit around L${data.point}`}>
      It passes {km(orbit.perilune_altitude_km)} above the Moon and repeats {format(orbit.revolutions_per_synodic_month, 2)} times per lunar month. {growth}{" "}
      {stable ? "The orbit is nearly stable, so correction burns can be small and infrequent." : "The orbit is strongly unstable, so it needs regular correction burns, but the same instability opens cheap paths towards and away from it."}
    </Takeaway>
    <section className="stage">
      <header><h2>The orbit seen from the Moon</h2><Choice label="Scene" value={view} onChange={setView} options={views} /></header>
      <SpaceScene key={flat ? "flat" : "tilted"} label="Cislunar orbit in the rotating Earth–Moon frame" frame={active.frame} tall top={flat} azimuth={flat ? -90 : -30} elevation={flat ? 90 : 18} centerOnBody={false} fit={fit}
        body={{ name: "Moon", radius: data.moon_radius_km, texture: "moon", minimum: 4, rotation: EARTH_AT_MINUS_X }}
        tracks={tracks} markers={points}
        movers={view === "drift"
          ? [{ name: "Periodic", points: scene.nominal, color: COLORS.orbit, ship: true }, { name: "With error", points: drift.path_km, color: COLORS.drift, ship: true }]
          : [...(view === "system" ? [{ name: "Earth", points: [data.earth_km], color: COLORS.earth, size: 7 }] : []), { name: "Spacecraft", points: orbit.path_km, color: COLORS.orbit, ship: true }]}
        overlay={<Readout items={view === "drift"
          ? [["Time", days(time)], ["Off the orbit", km(drift.deviation_km[now])]]
          : [["Time", days(time)], ["From the Moon", km(orbit.distance_to_moon_km[now])], ["Speed", `${format(orbit.speed_km_s[now], 3)} km/s`]]} />}
        note={view === "manifolds" ? `Orange paths leave the orbit after a tiny push; blue paths are the ones that arrive on it without a burn.${stable ? " This orbit is nearly stable, so both stay close to it for weeks." : ""}` : view === "system" ? "Earth is on the left. The frame turns with the Moon, so Earth and Moon stay fixed." : "The frame turns with the Moon. x points away from Earth, z is north of the Moon’s orbit."} />
      <PlaybackBar play={active} name={view === "drift" ? "drift" : "orbit"} label={`${days(time)} of ${days(view === "drift" ? drift.elapsed_days[drift.elapsed_days.length - 1] : orbit.period_days)}`} />
    </section>
    <Stats items={[
      { label: "Period", value: format(orbit.period_days, 3), unit: "days", note: `${format(orbit.revolutions_per_synodic_month, 2)} per lunar month` },
      { label: "Closest to the Moon", value: format(orbit.perilune_altitude_km, 0), unit: "km", note: "Altitude above the surface" },
      { label: "Farthest from the Moon", value: format(orbit.apolune_radius_km, 0), unit: "km", note: "From the Moon’s centre" },
      { label: "Stability index", value: format(orbit.stability, orbit.stability < 10 ? 2 : 0), note: "1 is stable; larger is faster drift" },
    ]} />
    <div className="chart-pair">
      <ChartPanel title="Error growth without corrections" note={drift.impact ? "The perturbed spacecraft hits the Moon or Earth, so the curve ends early." : Math.max(...drift.deviation_km) >= drift.stopped_at_km ? `The study stops once the error reaches ${format(drift.stopped_at_km, 0)} km.` : `The largest error in ${days(drift.elapsed_days[drift.elapsed_days.length - 1])} is ${km(Math.max(...drift.deviation_km))}. It rises and falls because the spacecraft runs early or late along the same path.`}>
        <LineChart title="Distance from the periodic orbit" x={drift.elapsed_days} series={deviation} xLabel="Time, days" unit="km" log cursor={view === "drift" ? time : undefined} limits={[{ value: 100, label: "100 km" }]} digits={2} />
      </ChartPanel>
      <ChartPanel title={`The ${data.family_name} family around L${data.point}`} action={<Choice label="Family metric" value={metric} onChange={setMetric} options={[["stability", "Stability"], ["perilune", "Closest approach"], ["period", "Period"]]} />}
        note={`${data.family_members.period_days.length} computed orbits. The cursor marks yours. Orbits close to the Moon are the near-rectilinear halo orbits (NRHOs).`}>
        <LineChart title="Orbit family" x={family.x} series={family[metric]} xLabel="Position in the family, % (100 is closest to the Moon)" unit={{ stability: "ν", perilune: "km", period: "days" }[metric]} log={metric === "stability"} cursor={family.cursor} digits={{ stability: 2, perilune: 0, period: 2 }[metric]} formatX={(value) => format(value, 0)} />
      </ChartPanel>
    </div>
    <EnergyMap data={data} />
    <StationKeeping key={`${data.point}-${data.family}-${orbit.period_days}`} point={data.point} family={data.family} periodDays={orbit.period_days} />
  </>;
}

/** Shades the plane-slice cells that the API marks as unreachable at this Jacobi constant. */
function EnergyMap({ data }: { data: Result }) {
  const [zoom, setZoom] = useState<"near" | "wide">("wide");
  const [box, width] = useWidth<HTMLDivElement>();
  const canvas = useRef<HTMLCanvasElement>(null);
  const grid = data.zero_velocity[zoom];
  const height = Math.round(Math.min(460, width * (grid.y_km[1] - grid.y_km[0]) / (grid.x_km[1] - grid.x_km[0])));
  useEffect(() => {
    const element = canvas.current;
    const ctx = element?.getContext("2d");
    if (!element || !ctx || !width) return;
    const ratio = window.devicePixelRatio || 1;
    element.width = Math.round(width * ratio);
    element.height = Math.round(height * ratio);
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    const [x0, x1] = grid.x_km;
    const [y0, y1] = grid.y_km;
    const scale = Math.min(width / (x1 - x0), height / (y1 - y0));
    const left = (width - (x1 - x0) * scale) / 2;
    const top = (height - (y1 - y0) * scale) / 2;
    const at = (x: number, y: number) => [left + (x - x0) * scale, top + (y1 - y) * scale];
    ctx.fillStyle = "#070c0a";
    ctx.fillRect(0, 0, width, height);
    const [rows, columns] = [grid.rows.length, grid.rows[0].length];
    const [cw, ch] = [(x1 - x0) * scale / (columns - 1), (y1 - y0) * scale / (rows - 1)];
    // One pixel per API cell, scaled up with smoothing so the boundary reads as a curve.
    const mask = document.createElement("canvas");
    mask.width = columns;
    mask.height = rows;
    const cells = mask.getContext("2d")!.createImageData(columns, rows);
    grid.rows.forEach((row, r) => {
      for (let c = 0; c < columns; c += 1) {
        const at = (r * columns + c) * 4;
        cells.data.set([42, 61, 99, row[c] === "1" ? 255 : 0], at);
      }
    });
    mask.getContext("2d")!.putImageData(cells, 0, 0);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.filter = `blur(${(Math.min(cw, ch) * 0.6).toFixed(1)}px)`;
    ctx.drawImage(mask, left - cw / 2, top - ch / 2, columns * cw, rows * ch);
    ctx.filter = "none";
    ctx.strokeStyle = COLORS.orbit;
    ctx.lineWidth = 2;
    ctx.beginPath();
    data.orbit.path_km.forEach(([x, y], index) => { const [px, py] = at(x, y); if (index) ctx.lineTo(px, py); else ctx.moveTo(px, py); });
    ctx.stroke();
    const body = (x: number, radius: number, color: string, name: string) => {
      const [px, py] = at(x, 0);
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(px, py, Math.max(4, radius * scale), 0, 7);
      ctx.fill();
      label(name, px, py + Math.max(4, radius * scale) + 15);
    };
    function label(text: string, x: number, y: number) {
      if (x < 0 || x > width || y < 0 || y > height) return;
      ctx!.font = "600 12px 'Helvetica Neue', Arial, sans-serif";
      ctx!.textAlign = "center";
      ctx!.lineWidth = 4;
      ctx!.strokeStyle = "#070c0add";
      ctx!.strokeText(text, x, y);
      ctx!.fillStyle = "#dce8e4";
      ctx!.fillText(text, x, y);
    }
    body(data.earth_km[0], data.earth_radius_km, COLORS.earth, "Earth");
    body(0, data.moon_radius_km, COLORS.moon, "Moon");
    for (const point of data.libration_points_km) {
      const [px, py] = at(point.position_km[0], point.position_km[1]);
      ctx.fillStyle = COLORS.point;
      ctx.beginPath();
      ctx.moveTo(px, py - 5); ctx.lineTo(px + 5, py); ctx.lineTo(px, py + 5); ctx.lineTo(px - 5, py); ctx.closePath();
      ctx.fill();
      label(point.name, px, py - 10);
    }
  }, [grid, width, height, data]);
  const open = data.gates.filter((gate) => gate.open).map((gate) => gate.name);
  const closed = data.gates.filter((gate) => !gate.open).map((gate) => gate.name);
  const summary = open.length
    ? `The ${open.join(" and ")} ${open.length > 1 ? "necks are" : "neck is"} open${closed.length ? `; ${closed.join(" and ")} ${closed.length > 1 ? "are" : "is"} still closed` : ""}.`
    : "Every neck is closed: the spacecraft is trapped near the Moon or near Earth.";
  return (
    <ChartPanel title="Where this energy can reach" action={<Choice label="Map extent" value={zoom} onChange={setZoom} options={[["wide", "Earth–Moon"], ["near", "Near the Moon"]]} />}
      note={<>Shaded areas are unreachable at this energy (Jacobi constant C = {format(data.orbit.jacobi, 4)}), in the Moon’s orbital plane. A neck opens when C drops below its value: {data.gates.map((gate) => `${gate.name} ${format(gate.jacobi, 4)}`).join(", ")}. {summary}</>}>
      <div ref={box} className="energy-map"><canvas ref={canvas} style={{ height }} role="img" aria-label={`Zero-velocity map. ${summary}`} /></div>
    </ChartPanel>
  );
}

const payload = (v: LabValues) => ({
  point: v.point, family: v.family, position_percent: v.position, period_days: v.exact ? v.period : null,
  velocity_error_cm_s: v.error, drift_periods: v.periods, manifold_days: v.manifoldDays, manifold_count: v.manifolds, manifold_offset_km: v.offset,
});

export function CislunarLab() {
  return <Lab<Result> path="cislunar/analyze" action="Compute the orbit" waiting="Computing the orbit family…" payload={payload}
    defaults={{ point: 2, family: "southern-halo", exact: true, period: 6.5624, position: 50, error: 1, periods: 6, manifoldDays: 20, manifolds: 12, offset: 50 }}
    presets={[
      { name: "Gateway-like NRHO", values: {} },
      { name: "L1 halo", values: { point: 1, family: "northern-halo", exact: false, position: 25 } },
      { name: "L2 Lyapunov", values: { point: 2, family: "lyapunov", exact: false, position: 30, manifoldDays: 25 } },
      { name: "Near-Moon L1 orbit", values: { point: 1, family: "southern-halo", exact: false, position: 95 } },
    ]}
    groups={[
      { title: "Orbit", fields: [
        { key: "point", label: "Libration point", kind: "select", options: [[1, "L1, between Earth and Moon"], [2, "L2, beyond the Moon"]] },
        { key: "family", label: "Family", kind: "select", options: [["southern-halo", "Southern halo"], ["northern-halo", "Northern halo"], ["lyapunov", "Planar Lyapunov"]] },
        { key: "position", label: "Position in the family", unit: "%", min: 0, max: 100, wide: true, hint: "0 is the small orbit near the point, 100 the orbit closest to the Moon" },
        { key: "exact", label: "Use an exact period", kind: "check", hint: "Overrides the position. 6.5624 days repeats 9 times in 2 lunar months." },
        { key: "period", label: "Period", unit: "days", min: 1, max: 40, wide: true },
      ] },
      { title: "Drift study", fields: [
        { key: "error", label: "Velocity error", unit: "cm/s", min: 0.01, max: 100 },
        { key: "periods", label: "Duration", unit: "orbits", min: 1, max: 12 },
      ] },
      { title: "Manifolds", advanced: true, fields: [
        { key: "manifolds", label: "Paths per direction", min: 4, max: 40 },
        { key: "manifoldDays", label: "Follow for", unit: "days", min: 1, max: 60 },
        { key: "offset", label: "Starting offset", unit: "km", min: 1, max: 500, wide: true },
      ] },
    ]}>{(data) => <Results data={data} />}</Lab>;
}

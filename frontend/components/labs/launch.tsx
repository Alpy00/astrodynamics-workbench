"use client";

import { useMemo, useState, type ReactNode } from "react";

import { ChartPanel, Choice, Compare, Lab, plain, Readout, Stats, Takeaway, type Before, type LabResultBase, type LabValues } from "@/components/lab";
import { LineChart, steady } from "@/components/line-chart";
import { PlaybackBar, usePlayback } from "@/components/playback";
import { sampleAt, SpaceScene } from "@/components/space-scene";
import { ROCKET, UPPER_STAGE } from "@/lib/craft-models";

interface Path { height_km: number[]; ground_km: number[]; angle_deg: number[]; speed_m_s: number[] }
interface Flight extends Path {
  lean_deg: number; outcome: "orbit" | "low" | "falls" | "crashed"; end: "fast enough" | "empty" | "crashed";
  stop_s: number; stop_height_km: number; stop_speed_m_s: number; stop_path_deg: number; orbit_speed_m_s: number;
  low_km: number; high_km: number | null; top_km: number | null; down_s: number | null; down_distance_km: number | null;
  stage_height_km: number; stage_speed_m_s: number; stage_distance_km: number;
  peak_pressure_kpa: number; peak_pressure_s: number; peak_pressure_height_km: number; propellant_left_kg: number;
  budget_m_s: { ideal: number; engine: number; gravity: number; air: number; lean: number; ground_speed: number };
  pressure_kpa: number[]; long: Path;
}
interface Result extends LabResultBase {
  times_s: number[]; long_times_s: number[]; flights: [Flight, Flight]; stage_s: number; lean_start_s: number;
  lift_off_mass_kg: number; thrust_to_weight: number; ideal_m_s: [number, number]; ground_spin_m_s: number;
  scan: { lean_deg: number[]; low_km: number[]; stop_height_km: number[] };
  best: { lean_deg: number; low_km: number; stop_height_km: number; window_deg: [number, number] | null };
  safe_perigee_km: number; site: [number, number]; earth_radius_km: number;
}

const COLORS = ["#cfec92", "#7cc4ee"], FLAME = "#ff9d4d", NAMES = ["Your flight", "Other flight"];
const clock = (seconds: number) => { const total = Math.round(seconds); return total < 3600 ? `${Math.floor(total / 60)} min ${String(total % 60).padStart(2, "0")} s` : `${Math.floor(total / 3600)} h ${String(Math.floor(total / 60) % 60).padStart(2, "0")} min`; };
const tall = (km: number) => km < 1 ? `${plain(km * 1000)} m` : `${steady(km, km < 10 ? 1 : 0)} km`;
/** A range of angles, rounded so that both ends still lie inside it. */
const inward = ([from, to]: [number, number]) => { const [a, b] = [Math.ceil(from * 100 - 1e-6) / 100, Math.floor(to * 100 + 1e-6) / 100]; return a < b ? `${plain(a, 2)}° to ${plain(b, 2)}°` : `about ${plain((from + to) / 2, 3)}°`; };
const lean = (value: number) => value === 0 ? "straight up" : `${plain(value, 2)}° lean`;

function fate(flight: Flight): ReactNode {
  if (flight.outcome === "orbit") return <>in orbit, {plain(flight.low_km)} to {plain(flight.high_km ?? 0)} km high</>;
  if (flight.outcome === "low") return <>goes round, but dips to {plain(flight.low_km)} km, where the air brings it down within about a day</>;
  if (flight.outcome === "crashed") return <>hits the ground after {clock(flight.stop_s)}</>;
  return <>{flight.top_km === null ? "leaves the Earth" : <>climbs to {plain(flight.top_km)} km and falls back after {clock(flight.down_s ?? 0)}</>}</>;
}

/** Axes of the launch plane at the site: east, north and up, written in Earth-fixed axes. */
function siteAxes([latitude, longitude]: [number, number]): number[][] {
  const [a, o] = [latitude * Math.PI / 180, longitude * Math.PI / 180];
  return [[-Math.sin(o), Math.cos(o), 0], [-Math.sin(a) * Math.cos(o), -Math.sin(a) * Math.sin(o), Math.cos(a)], [Math.cos(a) * Math.cos(o), Math.cos(a) * Math.sin(o), Math.sin(a)]];
}

function Climb({ data }: { data: Result }) {
  const { earth_radius_km: radius, times_s: times, flights } = data;
  const holds = useMemo(() => [data.lean_start_s, data.stage_s].map((time) => times.findIndex((value) => value >= time)).filter((index) => index > 0), [data, times]);
  const play = usePlayback(times.length, { seconds: 32, holds });
  const time = sampleAt(times.map((value) => [value]), play.frame)[0];
  const paths = useMemo(() => flights.map((flight) => flight.height_km.map((height, index) => {
    const angle = flight.ground_km[index] / radius, r = radius + Math.max(0, height);
    return [r * Math.sin(angle), 0, r * Math.cos(angle)];
  })), [flights, radius]);
  const at = paths.map((path) => sampleAt(path, play.frame));
  const heights = flights.map((flight) => sampleAt(flight.height_km.map((value) => [value]), play.frame)[0]);
  const speeds = flights.map((flight) => sampleAt(flight.speed_m_s.map((value) => [value]), play.frame)[0]);
  const xs = [0, ...at.map((point) => point[0])], zs = [radius, ...at.map((point) => point[2])];
  const size = Math.max(0.45, 0.1 * Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...zs) - Math.min(...zs)));
  // Room on the left for the text, so that a steep flight does not run through it.
  const wide = Math.max(...zs) - Math.min(...zs) + 2 * size;
  const fit = [[Math.min(...xs) - Math.max(size, wide * 0.75), 0, Math.min(...zs) - size * 0.4], [Math.max(...xs) + size, 0, Math.max(...zs) + size]];
  const dropped = time >= data.stage_s, burning = flights.map((flight) => time < flight.stop_s && (time < data.stage_s || time > data.stage_s + 4));
  const headings = paths.map((path) => {
    const next = sampleAt(path, Math.min(play.last, play.frame + 1)), before = sampleAt(path, Math.max(0, play.frame - 1));
    const [x, z] = [next[0] - before[0], next[2] - before[2]], length = Math.hypot(x, z);
    return time <= data.lean_start_s || length < 1e-6 ? [0, 0, 1] : [x / length, 0, z / length];
  });
  const rotation = useMemo(() => siteAxes(data.site).flat(), [data.site]);
  const first = flights[0];
  const [title, text]: [string, ReactNode] = time <= data.lean_start_s ? ["Straight up", <>Both rockets do the same. Each weighs {plain(data.lift_off_mass_kg / 1000)} tonnes, and most of that is propellant.</>]
    : time < data.lean_start_s + 10 ? ["One small lean", <>Your rocket tips over by {plain(first.lean_deg, 2)}°. That is the only time it is steered.</>]
    : !dropped ? ["Gravity does the turning", <>The engine always pushes along the flight path. Gravity bends that path a little more every second.</>]
    : time < Math.max(...flights.map((flight) => flight.stop_s)) ? ["The empty stage is gone", <>The lower stage was dropped after {plain(data.stage_s)} s. The small upper stage does most of the speeding up.</>]
    : ["Engines off", <>Your flight: {fate(first)}. The other one: {fate(flights[1])}.</>];
  return <>
    <SpaceScene label="Two rockets climbing from the same launch site" frame={play.frame} tall azimuth={-90} elevation={4} closeUp centerOnBody={false} fit={fit}
      body={{ name: "Earth", radius, texture: "earth", rotation }}
      tracks={paths.flatMap((path, index) => [
        { name: `${NAMES[index]}, ${lean(flights[index].lean_deg)}`, points: [...path.slice(0, play.index + 1), at[index]], color: COLORS[index], width: 3 },
        ...(burning[index] ? [{ name: "Engine", points: [at[index].map((value, axis) => value - headings[index][axis] * size * 0.16), at[index].map((value, axis) => value - headings[index][axis] * Math.min(size * 0.62, size * 0.16 + Math.max(0, heights[index])))], color: FLAME, width: 5, legend: false }] : []),
      ])}
      movers={paths.map((path, index) => ({ name: NAMES[index], points: path, color: COLORS[index], model: dropped ? UPPER_STAGE : ROCKET, pixels: dropped ? 26 : 44, onboard: false,
        hidden: flights[index].outcome === "crashed" && time > flights[index].stop_s, pose: [headings[index], [0, 1, 0], [-headings[index][2], 0, headings[index][0]]] }))}
      markers={[{ name: "Launch site", at: [0, 0, radius], color: "#ffffff", shape: "diamond", label: heights[0] < 400 }, ...flights.flatMap((flight, index) => flight.outcome === "crashed" && time > flight.stop_s ? [{ name: "Hits the ground", at: at[index], color: "#ff5c5c", shape: "flash" as const }] : [])]}
      overlay={<><div className="step-text"><strong>{title}</strong><p>{text}</p></div>
        <div className="launch-table"><table><thead><tr><th scope="col" /><th scope="col">Height</th><th scope="col">Speed</th></tr></thead><tbody>{flights.map((flight, index) => <tr key={index}><th scope="row"><i style={{ background: COLORS[index] }} />{NAMES[index]}</th><td>{tall(Math.max(0, heights[index]))}</td><td>{plain(speeds[index])} m/s</td></tr>)}</tbody></table></div></>}
      note={`Heights and distances are to scale, the rockets are not. Speeds include the ${plain(data.ground_spin_m_s)} m/s that the turning Earth gives for free.`} />
    <PlaybackBar play={play} name="climb" label={clock(time)} />
  </>;
}

function Later({ data }: { data: Result }) {
  const { earth_radius_km: radius, long_times_s: times, flights } = data;
  const play = usePlayback(times.length, { seconds: 22 });
  const paths = useMemo(() => flights.map((flight) => flight.long.height_km.map((height, index) => {
    const angle = flight.long.angle_deg[index] * Math.PI / 180, r = radius + Math.max(0, height);
    return [r * Math.sin(angle), 0, r * Math.cos(angle)];
  })), [flights, radius]);
  const time = times[play.index], turn = 7.2921159e-5 * time, axes = useMemo(() => siteAxes(data.site), [data.site]);
  const rotation = axes.flatMap(([x, y, z]) => [x * Math.cos(turn) + y * Math.sin(turn), -x * Math.sin(turn) + y * Math.cos(turn), z]);
  const down = flights.map((flight) => flight.down_s !== null && time >= flight.down_s);
  const top = Math.min(6, 1.25 + Math.max(...flights.map((flight) => (flight.top_km ?? 40000) / radius)) * 0.9) * radius;
  return <>
    <SpaceScene label="Both flights around the whole Earth" frame={play.frame} tall azimuth={-90} elevation={12} fit={[[-top, 0, -radius], [top, 0, top]]}
      body={{ name: "Earth", radius, texture: "earth", rotation }}
      tracks={paths.map((path, index) => ({ name: `${NAMES[index]}, ${lean(flights[index].lean_deg)}`, points: path, color: COLORS[index], width: 2.5, trail: true }))}
      movers={paths.map((path, index) => ({ name: NAMES[index], points: path, color: COLORS[index], model: UPPER_STAGE, pixels: 22, hidden: down[index], onboard: flights[index].outcome === "orbit" || flights[index].outcome === "low" }))}
      markers={flights.flatMap((flight, index) => down[index] ? [{ name: `${NAMES[index]} came down here`, at: paths[index][play.index], color: COLORS[index], shape: "diamond" as const }] : [])}
      overlay={<><div className="step-text"><strong>{flights[0].outcome === "orbit" ? "One lap, without any engine" : flights[0].outcome === "low" ? "One lap, but not many more" : "It comes back down"}</strong><p>Your flight: {fate(flights[0])}. The other one: {fate(flights[1])}.</p></div>
        <Readout items={flights.map((flight, index): [string, ReactNode] => [`Height, ${NAMES[index].toLowerCase()}`, down[index] ? "on the ground" : `${plain(Math.max(0, flight.long.height_km[play.index]))} km`])} /></>}
      note="To scale, apart from the rockets. The Earth turns below the flight paths. What the air does to a falling stage is left out." />
    <PlaybackBar play={play} name="lap" label={clock(time)} />
  </>;
}

const VIEWS = [["climb", "The climb"], ["later", "What happens next"]] as const;

function Scene({ data }: { data: Result }) {
  const [view, setView] = useState<"climb" | "later">("climb");
  return <section className="stage">
    <header><h2>The same rocket, twice</h2><Choice label="View" value={view} onChange={setView} options={VIEWS} /></header>
    {view === "climb" ? <Climb data={data} /> : <Later data={data} />}
  </section>;
}

function Budget({ data }: { data: Result }) {
  const [mine, other] = data.flights.map((flight) => flight.budget_m_s);
  const rows: [string, string, "gravity" | "air" | "engine" | "ground_speed"][] = [
    ["Speed over the ground", "The part that is left", "ground_speed"], ["Fighting gravity", "Lost while pointing upward", "gravity"],
    ["Thick air at the engines", "They push less near the ground", "engine"], ["Air drag", "Lost to the wind of the flight", "air"],
  ];
  const most = Math.max(...rows.flatMap(([, , key]) => [mine[key], other[key]]), 1);
  return <ChartPanel title="Where the engine’s work goes" note={`With no gravity and no air, all the propellant would give ${plain(data.ideal_m_s[0] + data.ideal_m_s[1])} m/s. Your flight burned enough for ${plain(mine.ideal)} m/s.`}>
    <ul className="budget launch-budget">{rows.map(([name, note, key]) => <li key={key}><span>{name}<small>{note}</small></span>
      <div>{[mine, other].map((flight, index) => <p key={index}><i><b style={{ width: `${Math.max(0.6, flight[key] / most * 100)}%`, background: index ? "var(--s2)" : "var(--s1)" }} /></i><strong>{plain(flight[key])} m/s</strong></p>)}</div></li>)}</ul>
    <p className="launch-key"><i style={{ background: "var(--s1)" }} />Your flight <i style={{ background: "var(--s2)" }} />Other flight</p>
  </ChartPanel>;
}

function Results({ data, values, change, before }: { data: Result; values: LabValues; change: (next: LabValues) => void; before: Before<Result> | null }) {
  const [mine, other] = data.flights, { best } = data;
  const charts = useMemo(() => {
    const pair = (pick: (flight: Flight) => number[]) => data.flights.map((flight, index) => ({ name: NAMES[index], values: pick(flight).map((value, k) => data.times_s[k] > flight.stop_s && flight.outcome === "crashed" ? null : value), slot: (index + 1) as 1 | 2 }));
    return { minutes: data.times_s.map((value) => value / 60), height: pair((flight) => flight.height_km), speed: pair((flight) => flight.speed_m_s), pressure: pair((flight) => flight.pressure_kpa),
      scan: [{ name: "Lowest point of the orbit", values: data.scan.low_km.map((value) => Math.max(0, value)), slot: 1 as const, area: true }] };
  }, [data]);
  const needed = useMemo(() => [{ value: mine.orbit_speed_m_s, label: "Needed to stay up" }], [mine]);
  const safe = useMemo(() => [{ value: data.safe_perigee_km, label: "Above the air" }], [data]);
  const found = best.window_deg !== null, there = Math.abs(Number(values.lean_deg) - best.lean_deg) < 0.006;
  const title = mine.outcome === "orbit" ? "Your rocket reaches orbit" : mine.outcome === "low" ? "It goes round, but too low to stay" : mine.outcome === "crashed" ? "It leans too far and comes down" : mine.end === "empty" ? "The tank is empty before it is fast enough" : "Fast enough, but on the wrong path";
  return <>
    <Takeaway tone={mine.outcome === "orbit" ? "good" : "warn"} title={title}>
      {mine.outcome === "orbit" ? <>One lean of {plain(mine.lean_deg, 2)}° was enough. Its orbit is {plain(mine.low_km)} to {plain(mine.high_km ?? 0)} km high, and {plain(mine.propellant_left_kg / 1000, 1)} tonnes of propellant are left. </>
        : mine.outcome === "low" ? <>Its orbit is {plain(mine.low_km)} to {plain(mine.high_km ?? 0)} km high. The thin air at the lowest point slows it down a little on every lap, and it falls within about a day. </>
        : mine.outcome === "crashed" ? <>Gravity bends a leaning rocket further and further. This one flew into the ground after {clock(mine.stop_s)}. </>
        : mine.end === "empty" ? <>It ends at {plain(mine.stop_speed_m_s)} m/s and needs {plain(mine.orbit_speed_m_s)} m/s. {mine.low_km < 0 ? <>It {mine.top_km === null ? "leaves the Earth" : <>climbs to {plain(mine.top_km)} km and falls back</>}. </> : null}</>
        : <>It has the speed of an orbit, but it still points {plain(Math.abs(mine.stop_path_deg), 1)}° {mine.stop_path_deg > 0 ? "upward" : "downward"}. The low point of its path is {mine.low_km < 0 ? "inside the Earth" : `at ${plain(mine.low_km)} km, where the air stops it`}. </>}
      {found ? <>This rocket reaches orbit with a lean of {inward(best.window_deg!)}. </> : <>No lean up to 30° brings this rocket into orbit. Give it less payload or more propellant. </>}
      Height does not keep a rocket up. Speed to the side does.
    </Takeaway>
    {before ? <Compare changes={before.changes} rows={[
      { label: "Lowest point of the path", was: Math.max(0, before.result.flights[0].low_km), now: Math.max(0, mine.low_km), show: (value) => value === 0 ? "in the ground" : `${plain(value)} km`, more: "better" },
      { label: "Speed lost to gravity", was: before.result.flights[0].budget_m_s.gravity, now: mine.budget_m_s.gravity, show: (value) => `${plain(value)} m/s`, more: "worse" },
      { label: "Propellant left", was: before.result.flights[0].propellant_left_kg, now: mine.propellant_left_kg, show: (value) => `${plain(value / 1000, 1)} t`, more: "better" },
    ]} /> : null}
    <Scene data={data} />
    <Stats items={[
      { label: "Speed at engine stop", value: plain(mine.stop_speed_m_s), unit: "m/s", note: `${plain(mine.orbit_speed_m_s)} m/s keep it up at that height` },
      { label: "Strongest air pressure", value: plain(mine.peak_pressure_kpa), unit: "kPa", note: `After ${plain(mine.peak_pressure_s)} s, ${plain(mine.peak_pressure_height_km)} km up` },
      { label: "Lost to gravity", value: plain(mine.budget_m_s.gravity), unit: "m/s", note: `${plain(other.budget_m_s.gravity)} m/s on the other flight` },
      { label: "Payload share", value: plain(Number(values.payload_kg) / data.lift_off_mass_kg * 100, 1), unit: "%", note: `${plain(Number(values.payload_kg) / 1000, 1)} of ${plain(data.lift_off_mass_kg / 1000)} tonnes` },
    ]} />
    <ChartPanel title="Which lean works?" action={found && !there ? <button type="button" className="button secondary" onClick={() => change({ lean_deg: best.lean_deg })}>Use the best lean</button> : undefined}
      note="Zero means the path ends in the ground. The hill is steep because this rocket is steered only once. Real rockets correct their path all the way up.">
      <LineChart title="Lowest point of the orbit, by lean" x={data.scan.lean_deg} series={charts.scan} xLabel="Lean in degrees" unit="km" zero digits={0} limits={safe} cursor={Math.min(data.scan.lean_deg[data.scan.lean_deg.length - 1], mine.lean_deg)} formatX={(value) => plain(value, 2)} />
    </ChartPanel>
    <div className="chart-pair">
      <ChartPanel title="How high" note="Climbing steeply gives height quickly, but that height is not worth much."><LineChart title="Height" x={charts.minutes} series={charts.height} xLabel="Minutes after lift-off" unit="km" zero digits={0} formatX={(value) => plain(value, 1)} /></ChartPanel>
      <ChartPanel title="How fast" note="The short flat part is the pause between the two stages."><LineChart title="Speed" x={charts.minutes} series={charts.speed} xLabel="Minutes after lift-off" unit="m/s" zero digits={0} limits={needed} formatX={(value) => plain(value, 1)} /></ChartPanel>
    </div>
    <div className="chart-pair">
      <Budget data={data} />
      <ChartPanel title="The hardest second for the hull" note="Below, the rocket is slow. Above, the air is thin. In between, the pressure peaks. Engineers call this moment max Q."><LineChart title="Air pressure from the flight" x={charts.minutes} series={charts.pressure} xLabel="Minutes after lift-off" unit="kPa" zero digits={1} yMax={Math.min(80, 1.15 * Math.max(...data.flights.map((flight) => flight.peak_pressure_kpa)))} formatX={(value) => plain(value, 1)} /></ChartPanel>
    </div>
  </>;
}

export function LaunchLab() {
  return <Lab<Result> path="launch/analyze" action="Launch both rockets" waiting="Flying to orbit…"
    defaults={{ lean_deg: 2.5, lean_start_s: 10, other_deg: 0, payload_kg: 15000, latitude_deg: 28.5, longitude_deg: -80.6, lower_propellant_kg: 410900, lower_dry_kg: 22200, lower_thrust_kn: 7607, lower_isp_sea_s: 282, lower_isp_vacuum_s: 311, upper_propellant_kg: 107500, upper_dry_kg: 4000, upper_thrust_kn: 934, upper_isp_s: 348, width_m: 3.7, drag_coefficient: 0.3 }}
    presets={[
      { name: "A small lean and none", values: {} },
      { name: "One degree more", values: { other_deg: 3.5 } },
      { name: "A heavy payload", values: { payload_kg: 22800, lean_deg: 1.9, other_deg: 2.5 } },
      { name: "Far too heavy", values: { payload_kg: 45000, lean_deg: 1, other_deg: 0.5 } },
    ]}
    groups={[
      { title: "The lean", fields: [
        { key: "lean_deg", label: "Your lean", unit: "°", min: 0, max: 30 }, { key: "other_deg", label: "Other flight", unit: "°", min: 0, max: 30 },
        { key: "lean_start_s", label: "Lean begins", unit: "s", min: 3, max: 60, hint: "Seconds after lift-off" },
      ] },
      { title: "What it carries", fields: [{ key: "payload_kg", label: "Payload", unit: "kg", min: 0, max: 1000000, wide: true }] },
      { title: "Launch site", advanced: true, fields: [{ key: "latitude_deg", label: "Latitude", unit: "°", min: -90, max: 90 }, { key: "longitude_deg", label: "Longitude", unit: "°", min: -180, max: 180 }] },
      { title: "The education rocket", advanced: true, fields: [
        { key: "lower_propellant_kg", label: "Lower stage propellant", unit: "kg", min: 1, max: 10000000 }, { key: "lower_dry_kg", label: "Lower stage, empty", unit: "kg", min: 1, max: 1000000 },
        { key: "lower_thrust_kn", label: "Lower stage thrust", unit: "kN", min: 0.1, max: 100000 }, { key: "lower_isp_sea_s", label: "Specific impulse at sea level", unit: "s", min: 50, max: 500 }, { key: "lower_isp_vacuum_s", label: "Specific impulse in vacuum", unit: "s", min: 100, max: 500 },
        { key: "upper_propellant_kg", label: "Upper stage propellant", unit: "kg", min: 1, max: 10000000 }, { key: "upper_dry_kg", label: "Upper stage, empty", unit: "kg", min: 1, max: 1000000 },
        { key: "upper_thrust_kn", label: "Upper stage thrust", unit: "kN", min: 0.1, max: 100000 }, { key: "upper_isp_s", label: "Upper specific impulse", unit: "s", min: 100, max: 500 },
        { key: "width_m", label: "Rocket width", unit: "m", min: 0.2, max: 20 }, { key: "drag_coefficient", label: "Drag coefficient", min: 0, max: 2 },
      ] },
    ]}>{(data, values, change, before) => <Results data={data} values={values} change={change} before={before} />}</Lab>;
}

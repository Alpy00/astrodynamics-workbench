"use client";

import { useMemo, useState, type ReactNode } from "react";

import { ChartPanel, Choice, Lab, Readout, Stats, Takeaway, type LabResultBase, type LabValues } from "@/components/lab";
import { DataTable, format, LineChart, steady } from "@/components/line-chart";
import { PlaybackBar, usePlayback } from "@/components/playback";
import { useChallengeAsked } from "@/components/challenge";
import { sampleAt, SpaceScene, type SceneMover } from "@/components/space-scene";
import { StepText, Steps } from "@/components/story";
import { CHALLENGES } from "@/lib/challenges";
import { SHIP, targetModel } from "@/lib/craft-models";

type Phase = "catch-up" | "climb" | "hold" | "hop" | "near" | "final";
interface Result extends LabResultBase {
  time_s: number[]; phase: Phase[]; phase_start: Record<Phase, number>; relative_km: number[][]; range_km: number[]; closing_m_s: number[]; station_radius_km: number;
  space: { height_scale: number; ship_km: number[][]; station_km: number[][]; ship_turning_km: number[][]; station_angle_deg: number[]; station_orbit_km: number[][]; ship_orbit_km: number[][] };
  burns: { name: string; delta_v_m_s: number; frame: number }[]; total_delta_v_m_s: number; propellant_kg: number; duration_h: number; catch_up_km_per_lap: number; catch_up_laps: number;
  hop_min: number; final_min: number; contact_speed_m_s: number; period_min: number;
  failures: { at: string; frame: number; closest_m: number; clear: boolean; path_km: number[][] }[];
  straight_push: { speed_m_s: number; path_km: number[][]; closest_m: number; after_one_lap_km: number };
  /** The battery of the station in the challenge, on the same clock as the flight. */
  rescue?: { time_h: number[]; battery_percent: number[]; frame_battery_percent: number[]; frame_sunlit: boolean[]; dock_h: number; empty_h: number | null };
}

type Target = "iss" | "tiangong" | "hubble";
/** Keyed by the height of the destination in the form, km. */
const TARGETS: Record<number, Target> = { 390: "tiangong", 420: "iss", 470: "hubble" };
const NAMES: Record<Target, [name: string, noun: string]> = { iss: ["Station", "station"], tiangong: ["Station", "station"], hubble: ["Hubble", "telescope"] };
const EARTH = 6378.137, STATION = "#8fd0ff", CRAFT = "#ffd36b";
const PHASES: Phase[] = ["catch-up", "climb", "hold", "hop", "near", "final"];
const VIEWS = [["story", "Follow the story"], ["side", "Beside the ship"], ["window", "Out of the window"], ["laps", "Around the Earth"]] as const;
type View = typeof VIEWS[number][0];
const LEVEL = [[1, 0, 0], [0, 1, 0], [0, 0, 1]], UPRIGHT = [[0, 0, 1], [0, 1, 0], [-1, 0, 0]];

const far = (km: number) => km >= 10 ? `${format(km, 0)} km` : km >= 1 ? `${format(km, 1)} km` : `${format(km * 1000, km < 0.02 ? 1 : 0)} m`;
const clock = (seconds: number) => { const minutes = Math.round(seconds / 60); return minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} h ${String(minutes % 60).padStart(2, "0")} min`; };

function story(data: Result, below: boolean, noun: string): Record<Phase, [string, ReactNode]> {
  const [climb, stop, hop, brake] = data.burns.map((burn) => format(burn.delta_v_m_s, 1));
  return {
    "catch-up": ["Catch up", <>The ship waits on a lower orbit. Lower orbits are faster, so it gains {format(data.catch_up_km_per_lap, 0)} km on the {noun} every lap.</>],
    climb: ["Climb", <>A push of {climb} m/s lifts the far side of the orbit until it touches the {noun}’s height, half a lap later.</>],
    hold: ["Stop and check", <>A second push of {stop} m/s matches the {noun}’s speed. The ship now stays {far(data.range_km[data.phase_start.hold])} behind without using fuel.</>],
    hop: ["Hop closer", <>A gentle push of {hop} m/s. The ship drifts along a curve for {format(data.hop_min, 0)} minutes with its engines off.</>],
    near: ["Last stop", <>{brake} m/s stops the ship {far(data.range_km[data.phase_start.near])} {below ? "below" : "behind"} the {noun}. This is the last chance to wait.</>],
    final: ["Final approach", <>From here it flies in a straight line, slower and slower, and touches at {format(data.contact_speed_m_s, 2)} m/s. Meanwhile both race around the Earth at more than 7 km/s.</>],
  };
}

function Flight({ data, below, target }: { data: Result; below: boolean; target: Target }) {
  const last = data.time_s.length;
  const [name, noun] = NAMES[target];
  const holds = useMemo(() => [data.phase_start.climb, data.phase_start.hop, data.phase_start.final], [data]);
  const play = usePlayback(last, { seconds: last / 13, holds });
  const [view, setView] = useState<View>("story");
  const now = play.index, phase = data.phase[now], order = PHASES.indexOf(phase);
  const texts = useMemo(() => story(data, below, noun), [data, below, noun]);
  const radius = data.station_radius_km;

  // Scene axes: x along the flight, y out of the orbit plane, z up. The station stands still at the top.
  const ship = useMemo(() => {
    const switchAt = data.phase_start.hold;
    return data.relative_km.map(([up, along, side], index) => index < switchAt
      ? [data.space.ship_turning_km[index][1], 0, data.space.ship_turning_km[index][0]] : [along, side, radius + up]);
  }, [data, radius]);
  // The far part is drawn with a larger height difference, so each part of the path is shown only in its own scale.
  const close = now >= data.phase_start.hold;
  const track = useMemo(() => close ? ship.slice(data.phase_start.hold) : ship.slice(0, data.phase_start.hold), [ship, close, data]);
  const station = useMemo(() => targetModel(target, below ? "below" : "behind"), [target, below]);
  const port = useMemo(() => [0, 0, radius], [radius]);
  const at = sampleAt(ship, play.frame);
  const begin = close ? data.phase_start.hold : 0;
  const flown = [...ship.slice(begin, Math.floor(play.frame) + 1), at];
  const gap = Math.hypot(at[0], at[1], at[2] - radius);
  const inside = phase === "near" || phase === "final";
  const window = (view === "window" && order >= 2) || (view === "story" && phase === "final" && play.frame > data.phase_start.final + 45);
  const laps = view === "laps";

  const fit = useMemo(() => {
    if (window) { const size = (Math.max(gap, 0.004) + 0.012) / 4.65; return [[0, -size, radius - size], [0, size, radius + size], [size, 0, radius], [-size, 0, radius]]; }
    // The camera frames the ship and the station, so it closes in by itself.
    const size = Math.max(0.062, gap * 0.12);
    return [[at[0] - size, 0, at[2] - size], [at[0] - size * 0.4, 0, at[2] + size], [below ? 0.05 : 0.075, 0, radius - 0.03], [0.02, 0, radius + Math.max(0.05, gap * 0.1)]];
  }, [at, gap, window, radius, below]);
  const spin = data.space.station_angle_deg[now] * Math.PI / 180;
  const firing = data.burns.some((burn, index) => index < 4 && Math.abs(play.frame - burn.frame) < 1.2);
  const pose = below && inside ? UPRIGHT : LEVEL;
  const movers: SceneMover[] = laps ? [
    { name, points: data.space.station_km, color: STATION, model: station, pixels: 58 }, { name: "Ship", points: data.space.ship_km, color: CRAFT, model: SHIP, onboard: false, pixels: 38 },
  ] : [
    { name, points: [port], color: STATION, model: station, pixels: 44, pose: LEVEL, label: gap > 0.4 }, { name: "Ship", points: ship, color: CRAFT, model: SHIP, onboard: false, pixels: 34, pose, hidden: window, label: gap > 0.12 },
  ];
  const [title, text] = texts[phase];
  return <section className="stage">
    <header><h2>The flight to the {noun}</h2><Choice label="View" value={view} onChange={setView} options={VIEWS} /></header>
    <SpaceScene key={laps ? "laps" : window ? "window" : "side"} label={laps ? "Both orbits around the Earth" : "The ship approaching the station"} frame={play.frame} tall
      azimuth={laps ? -70 : window ? 180 : -96} elevation={laps ? 38 : window ? (below ? -89.9 : 0) : 7} centerOnBody={laps} closeUp={!laps}
      fit={laps ? undefined : fit}
      body={{ name: "Earth", radius: EARTH, texture: "earth", rotation: laps ? undefined : [Math.cos(spin), 0, -Math.sin(spin), 0, 1, 0, Math.sin(spin), 0, Math.cos(spin)], light: laps ? undefined : [0.5, -0.75, 0.55] }}
      tracks={laps
        ? [{ name: `${name}’s orbit`, points: data.space.station_orbit_km, color: STATION, width: 1.8 }, { name: "Ship’s lower orbit", points: data.space.ship_orbit_km, color: CRAFT, width: 1.8, dash: [6, 5] }]
        : window ? [] : [{ name: "Path still to fly", points: track, color: CRAFT, width: 1.8, dash: [5, 6], legend: false }, { name: "Path of the ship", points: flown, color: CRAFT, width: 3 }]}
      movers={movers}
      markers={firing && !window ? [{ name: "Engine on", at: laps ? sampleAt(data.space.ship_km, play.frame) : at, color: "#ffb35c", shape: "flash" }] : []}
      overlay={<><StepText step={order + 1} of={PHASES.length} title={title}>{text}</StepText><Readout items={[["Distance", far(data.range_km[now])], ["Closing speed", `${steady(data.closing_m_s[now], data.closing_m_s[now] < 10 ? 2 : 0)} m/s`], ...(data.rescue ? [["Station’s battery", `${steady(data.rescue.frame_battery_percent[now], 0)}%`], ["Light", data.rescue.frame_sunlit[now] ? "Day" : "Earth’s shadow"]] as [string, string][] : [])]} /></>}
      note={laps ? `Height difference drawn ${data.space.height_scale}× larger, and both craft far larger than life.` : window ? "The view from the ship’s nose, at true scale." : order < 2 ? `The view travels with the station. Height difference drawn ${data.space.height_scale}× larger; both craft are enlarged while they are far apart.` : "True scale. The view travels with the station, so the Earth moves below."} />
    <PlaybackBar play={play} name="flight" label={clock(data.time_s[now])} />
    <Steps active={order} items={PHASES.map((name, index) => ({ title: texts[name][0], detail: clock((data.time_s[(index < 5 ? data.phase_start[PHASES[index + 1]] : last) - 1]) - data.time_s[data.phase_start[name]]), go: () => play.seek(data.phase_start[name]) }))} />
  </section>;
}

function WhatIf({ data, below, target }: { data: Result; below: boolean; target: Target }) {
  const [name, noun] = NAMES[target];
  const [chosen, setChosen] = useState("push");
  const station = useMemo(() => targetModel(target, below ? "below" : "behind"), [target, below]);
  const push = data.straight_push;
  const drift = chosen === "push" ? null : data.failures[Number(chosen)];
  const path = useMemo(() => (drift?.path_km ?? push.path_km).map(([up, along, side]) => [along, side, up]), [drift, push]);
  const play = usePlayback(path.length, { seconds: 9, auto: false });
  const at = sampleAt(path, play.frame);
  const minutes = data.period_min * play.frame / Math.max(1, play.last);
  const stays = drift && Math.hypot(...path[path.length - 1].map((value, axis) => value - path[0][axis])) < 0.002;
  const names = data.failures.map((item, index) => [String(index), ["At the first stop", "After the hop", "In the final approach", "Just before contact"][index] ?? item.at] as const);
  return <section className="stage">
    <header><h2>What if…</h2><Choice label="Situation" value={chosen} onChange={(next) => { setChosen(next); play.seek(0); }} options={[["push", "You fly straight at it"], ...names]} /></header>
    <SpaceScene key={chosen} label="Drifting path near the station" frame={play.frame} azimuth={-96} elevation={9} fit={[...path, [0, 0, 0], [0.06, 0, 0.05], [-0.06, 0, -0.05]]}
      tracks={[{ name: "Path for one lap", points: path, color: chosen === "push" ? CRAFT : drift?.clear ? "#9fd9a0" : "#ff8a66", width: 2.4, trail: true }]}
      movers={[{ name, points: [[0, 0, 0]], color: STATION, model: station, pixels: 40, pose: LEVEL }, { name: "Ship", points: path, color: CRAFT, model: SHIP, onboard: false, pixels: 30, pose: LEVEL }]}
      overlay={<Readout items={[["Time", `${steady(minutes, 0)} min`], ["Distance", far(Math.hypot(...at))]]} />}
      note="Right is the direction of flight and up is away from the Earth. True scale, except that small craft are enlarged." />
    <PlaybackBar play={play} name="what-if" label={`${steady(minutes, 0)} of ${steady(data.period_min, 0)} min`} />
    <p className="stage-verdict">{drift
      ? <><strong>{drift.clear ? "Safe." : "Not safe."}</strong> {drift.at}: if the engines stop here, the ship {stays ? <>stays where it is, {far(drift.closest_m / 1000)} from the port.</> : drift.clear ? <>drifts past and never comes closer than {far(drift.closest_m / 1000)}.</> : <>drifts to {far(drift.closest_m / 1000)} from the port. Backup thrusters must push it away.</>}</>
      : <><strong>It does not work.</strong> Pushing toward the {noun} at {format(push.speed_m_s, 0)} m/s also lifts the ship into a higher, slower orbit. It never gets closer than {far(push.closest_m / 1000)}, and one lap later it is {far(Math.abs(push.after_one_lap_km))} behind.</>}</p>
  </section>;
}

function Battery({ rescue }: { rescue: NonNullable<Result["rescue"]> }) {
  const series = useMemo(() => [{ name: "Battery", values: rescue.battery_percent, slot: 1 as const }], [rescue]);
  const limits = useMemo(() => [{ value: 5, label: "Goal" }], []);
  return <ChartPanel title="How long does the battery last?" note={<>The steps come from day and night: in the Earth’s shadow the last panels give nothing. {rescue.empty_h === null ? <>You dock after {format(rescue.dock_h, 1)} hours, and from then on your ship feeds the station.</> : <>The battery is empty after {format(rescue.empty_h, 1)} hours, but you dock only after {format(rescue.dock_h, 1)}.</>}</>}>
    <LineChart title="Charge of the station’s battery" x={rescue.time_h} series={series} xLabel="Hours since the start" unit="%" zero digits={0} yMax={100} limits={limits} cursor={rescue.dock_h} formatX={(value) => format(value, 1)} />
  </ChartPanel>;
}

function Results({ data, below, target }: { data: Result; below: boolean; target: Target }) {
  const late = data.rescue?.empty_h;
  return <>
    {data.rescue && typeof late === "number" ? <Takeaway tone="warn" title={`The station goes dark after ${format(late, 1)} hours`}>
      You reach it after {format(data.rescue.dock_h, 1)} hours. Start lower: a lower orbit is faster.
    </Takeaway> : <Takeaway tone="good" title={`Docked after ${clock(data.duration_h * 3600)}, using ${format(data.propellant_kg, 0)} kg of propellant`}>
      Most of that time is waiting. The engines change the speed by only {format(data.total_delta_v_m_s, 1)} m/s in total, because the orbit itself does the travelling.
    </Takeaway>}
    <Flight data={data} below={below} target={target} />
    {data.rescue ? <Battery rescue={data.rescue} /> : null}
    <Stats items={[
      { label: "Whole trip", value: format(data.duration_h, 1), unit: "hours", note: `${format(data.catch_up_laps, 1)} laps of catching up` },
      { label: "Speed change", value: format(data.total_delta_v_m_s, 1), unit: "m/s", note: "All burns together" },
      { label: "Propellant", value: format(data.propellant_kg, 0), unit: "kg", note: "Without reserves" },
      { label: "Contact speed", value: format(data.contact_speed_m_s * 100, 0), unit: "cm/s", note: `After ${format(data.final_min, 0)} min of final approach` },
    ]} />
    <WhatIf data={data} below={below} target={target} />
    <ChartPanel title="Every engine burn"><DataTable head={["Burn", "When", "Speed change"]} rows={data.burns.map((burn) => [burn.name, clock(data.time_s[burn.frame]), `${format(burn.delta_v_m_s, 2)} m/s`])} /></ChartPanel>
  </>;
}

const payload = (v: LabValues) => ({ station_altitude_km: v.station, behind_km: v.behind, below_km: v.below, side: v.side, mass_kg: v.ship, hold_km: v.hold, near_m: v.near, contact_speed_m_s: Number(v.contact) / 100, isp_s: v.isp, ...(v.challenge ? { challenge: true } : {}) });

export function RendezvousLab() {
  const asked = useChallengeAsked();
  return <Lab<Result> path="rendezvous/docking" action="Plan the flight" waiting="Planning the flight…" payload={payload}
    defaults={{ station: 420, ship: 12000, behind: 600, below: 20, side: "behind", hold: 2, near: 250, contact: 10, isp: 300 }}
    presets={[{ name: "Crew to the Space Station", values: {} }, { name: "Dock from below", values: { side: "below" } }, { name: "Cargo from far away", values: { ship: 20000, behind: 4000, below: 60 } }, { name: "Visit Hubble", values: { station: 470, behind: 1500, below: 40, contact: 4 } }]}
    challenge={{ text: CHALLENGES.rescue, open: asked, hidden: [], fixed: ["station", "behind", "ship", "contact", "isp"], start: { behind: 4000 }, solution: { below: 65, near: 500 } }}
    groups={[
      { title: "Where to", fields: [
        { key: "station", label: "Destination", kind: "select", wide: true, options: [[420, "International Space Station, 420 km"], [390, "Tiangong space station, 390 km"], [470, "Hubble’s orbit, 470 km"]] },
        { key: "side", label: "Dock from", kind: "select", wide: true, options: [["behind", "Behind, along the flight path"], ["below", "Below, from the Earth’s side"]] },
      ] },
      { title: "Where from", fields: [
        { key: "behind", label: "Start behind", unit: "km", min: 10, max: 15000 }, { key: "below", label: "Start below", unit: "km", min: 2, max: 100 },
        { key: "ship", label: "Ship", kind: "select", wide: true, options: [[7000, "Small crew ship, 7 t"], [12000, "Crew capsule, 12 t"], [20000, "Large cargo ship, 20 t"]] },
      ] },
      { title: "Stops on the way", fields: [
        { key: "hold", label: "First stop", unit: "km", min: 0.5, max: 10 }, { key: "near", label: "Last stop", unit: "m", min: 100, max: 1000 },
      ] },
      { title: "More settings", advanced: true, fields: [
        { key: "contact", label: "Contact speed", unit: "cm/s", min: 2, max: 50 }, { key: "isp", label: "Specific impulse", unit: "s", min: 50, max: 500 },
      ] },
    ]}>{(data, values) => <Results data={data} below={values.side === "below"} target={TARGETS[Number(values.station)] ?? "iss"} />}</Lab>;
}

"use client";

import { useMemo, type ReactNode } from "react";

import { ChartPanel, Compare, Lab, plain, Readout, Stats, Takeaway, type Before, type LabResultBase, type LabValues } from "@/components/lab";
import { LineChart, steady } from "@/components/line-chart";
import { PlaybackBar, usePlayback } from "@/components/playback";
import { SpaceScene } from "@/components/space-scene";
import { SATELLITE } from "@/lib/craft-models";

type State = "taken" | "blurred" | "skipped";
interface Picture { number: number; time_s: number; angle_deg: number; needed_s: number; given_s: number; error_deg: number | null; state: State; ground_km: number[] }
interface Result extends LabResultBase {
  pictures: Picture[];
  summary: { taken: number; blurred: number; skipped: number; turn_s: number; settle_s: number; ready_s: number; given_s: number; peak_rate_deg_s: number; coasts: boolean; largest_fill_percent: number; torque_needed_nm: number; momentum_needed_nms: number; wheels_full_h: number | null };
  inertia_kg_m2: number[];
  flight: { time_s: number[]; pose: number[][][]; angle_deg: number[]; error_deg: number[]; rate_deg_s: number[]; wheel_percent: number[][]; torque_percent: number[] };
  angles: { turn_deg: number[]; ready_s: number[] };
  strength: { strength_hz: number[]; ready_s: (number | null)[]; remaining_error_deg: number[]; turn_s: number };
  lap_rate_rad_s: number; orbit_radius_km: number; earth_radius_km: number;
}

const COLORS: Record<State, string> = { taken: "#cfec92", blurred: "#ffb35c", skipped: "#9aa3b8" };
const WORDS: Record<State, string> = { taken: "Sharp", blurred: "Blurred", skipped: "Skipped" };
const small = (value: number) => value >= 0.1 ? `${plain(value, 2)}°` : value >= 0.001 ? `${plain(value, 4)}°` : "under 0.001°";
/** The ground below in the middle of the row: Istanbul, with the satellite flying south. */
const [LATITUDE, LONGITUDE, HEADING] = [41, 29, 190].map((value) => value * Math.PI / 180);
const GROUND = (() => {
  const [sa, ca, so, co, sh, ch] = [Math.sin(LATITUDE), Math.cos(LATITUDE), Math.sin(LONGITUDE), Math.cos(LONGITUDE), Math.sin(HEADING), Math.cos(HEADING)];
  const up = [ca * co, ca * so, sa], north = [-sa * co, -sa * so, ca], east = [-so, co, 0];
  return [north.map((value, axis) => value * ch + east[axis] * sh), north.map((value, axis) => value * sh - east[axis] * ch), up];
})();
const pitch = ([x, y, z]: number[], angle: number) => [x * Math.cos(angle) + z * Math.sin(angle), y, -x * Math.sin(angle) + z * Math.cos(angle)];

function Scene({ data, limit }: { data: Result; limit: number }) {
  const { flight, pictures, orbit_radius_km: radius } = data;
  const last = flight.time_s.length - 1, end = flight.time_s[last];
  const frameOf = useMemo(() => (seconds: number) => Math.min(last, seconds / end * last), [last, end]);
  const holds = useMemo(() => pictures.filter((item) => item.state !== "skipped").map((item) => Math.round(frameOf(item.time_s))), [pictures, frameOf]);
  const play = usePlayback(last + 1, { seconds: Math.max(18, Math.min(45, end / 6)), holds });
  const time = play.frame / last * end, now = play.index, craft = [0, 0, radius];
  const next = Math.min(last, now + 1), share = play.frame - now;
  const pose = flight.pose[now].map((axis, row) => {
    const mixed = axis.map((value, index) => value + (flight.pose[next][row][index] - value) * share), size = Math.hypot(...mixed);
    return mixed.map((value) => value / size);
  });
  const camera = pose[2].map((value) => -value);
  // Where the camera's line meets the ground.
  const along = radius * camera[2], beam = -along - Math.sqrt(Math.max(0, along ** 2 - radius ** 2 + data.earth_radius_km ** 2));
  const spot = craft.map((value, axis) => value + camera[axis] * beam);
  const spin = data.lap_rate_rad_s * (end / 2 - time);
  const columns = [0, 1, 2].map((column) => pitch(GROUND.map((row) => row[column]), spin));
  const rotation = [0, 1, 2].flatMap((row) => columns.map((column) => column[row]));
  const current = pictures.find((item) => item.time_s + 1.5 >= time) ?? pictures[pictures.length - 1];
  const shooting = pictures.find((item) => Math.abs(item.time_s - time) <= 1.6 && item.state !== "skipped");
  const aim = pictures.find((item) => item.time_s + 1.5 >= time && item.state !== "skipped");
  const error = flight.error_deg[now], turning = flight.rate_deg_s[now] > 0.25 || Boolean(aim) && Math.abs(flight.angle_deg[now] - aim!.angle_deg) > 0.1;
  const [title, text]: [string, ReactNode] = shooting ? shooting.state === "taken"
      ? [`Picture ${shooting.number}`, <>The error is {small(shooting.error_deg ?? 0)}. Up to {small(limit)} is allowed.</>]
      : [`Picture ${shooting.number} is blurred`, <>The error reaches {small(shooting.error_deg ?? 0)}, but only {small(limit)} is allowed.</>]
    : current.state === "skipped" && time > current.time_s - current.given_s ? [`Picture ${current.number} is skipped`, <>It needs {plain(current.needed_s)} s to get there and to rest, but has only {plain(Math.max(0, current.given_s))} s. {aim ? <>So it goes for picture {aim.number}.</> : null}</>]
    : turning ? ["Turning", <>The wheels spin up in one direction, and the satellite turns in the other. Halfway they brake again.</>]
    : aim ? ["Waiting", <>It already points at picture {aim.number} and holds still.</>] : ["Done", <>The row of pictures is over.</>];
  const targets = pictures.filter((item) => item.time_s > time - 25 && item.time_s < time + 110).map((item) => ({
    name: `${item.number}`, at: pitch(item.ground_km, data.lap_rate_rad_s * (item.time_s - time)), color: time > item.time_s + 1.5 || item.state === "skipped" ? COLORS[item.state] : "#ffffff", shape: item === shooting ? "flash" as const : item.state === "skipped" ? "ring" as const : "diamond" as const,
  }));
  return <section className="stage">
    <header><h2>A row of pictures</h2></header>
    <SpaceScene label="The satellite turning from picture to picture" frame={play.frame} tall azimuth={180} elevation={55} lens={0.72} closeUp centerOnBody={false} fit={[[-0.009, -0.0085, radius - 0.003], [0.009, 0.0085, radius + 0.003]]}
      body={{ name: "Earth", radius: data.earth_radius_km, texture: "earth", rotation }} scaleBar={false}
      tracks={[{ name: "Where the camera looks", points: [craft, spot], color: shooting ? COLORS[shooting.state] : "#ffd36b", width: shooting ? 4 : 2 }]}
      movers={[{ name: "Satellite", points: [craft], color: "#ffffff", model: SATELLITE, pixels: 60, pose, label: false, onboard: false }]}
      markers={targets}
      overlay={<><div className="step-text"><strong>{title}</strong><p>{text}</p></div><Readout items={[["Turning speed", `${steady(flight.rate_deg_s[now], 1)}°/s`], ["Pointing error", small(error)], ["Fullest wheel", `${steady(Math.max(...flight.wheel_percent[now].map(Math.abs)), 0)}%`]]} /></>}
      note="You look from behind and above. The numbers on the ground are the pictures it should take. The satellite’s shape is only an example." />
    <PlaybackBar play={play} name="turns" label={`${steady(time, 0)} s`} events={pictures.map((item) => ({ frame: frameOf(item.time_s), label: `Picture ${item.number}: ${WORDS[item.state].toLowerCase()}` }))} />
    <ol className="picture-row">{pictures.map((item) => <li key={item.number}><button type="button" data-state={item.state} onClick={() => play.seek(Math.max(0, frameOf(item.time_s - Math.min(item.given_s, 12))))}><strong>{item.number}</strong><span>{WORDS[item.state]}<small>{item.state === "skipped" ? `${plain(item.needed_s)} s needed` : small(item.error_deg ?? 0)}</small></span></button></li>)}</ol>
  </section>;
}

function Results({ data, values, change, before }: { data: Result; values: LabValues; change: (next: LabValues) => void; before: Before<Result> | null }) {
  const { summary, flight, strength, angles, pictures } = data, limit = Number(values.error_limit_deg), all = pictures.length;
  const charts = useMemo(() => ({
    error: [{ name: "Pointing error", values: flight.error_deg.map((value) => Math.max(value, 1e-4)), slot: 2 as const }],
    wheels: ["Rolls left and right", "Nods forward and back", "Turns around"].map((name, axis) => ({ name, values: flight.wheel_percent.map((row) => row[axis]), slot: (axis + 1) as 1 | 2 | 3 })),
    angles: [{ name: "Ready after", values: angles.ready_s, slot: 1 as const }],
    strengthX: strength.strength_hz.map((value) => Math.log10(value)), strength: [{ name: "Ready after", values: strength.ready_s, slot: 1 as const }],
  }), [flight, angles, strength]);
  const allowed = useMemo(() => [{ value: limit, label: "Allowed" }], [limit]);
  const given = useMemo(() => [{ value: summary.given_s, label: "Time it has" }], [summary]);
  const full = useMemo(() => [{ value: 100, label: "Full" }, { value: -100, label: "Full, the other way" }], []);
  const best = strength.ready_s.reduce<number | null>((top, value, index) => value === null ? top : top === null || value < strength.ready_s[top]! - 0.5 ? index : top, null);
  const own = Number(values.strength_hz), nearest = strength.strength_hz.reduce((top, value, index) => Math.abs(Math.log(value / own)) < Math.abs(Math.log(strength.strength_hz[top] / own)) ? index : top, 0);
  const better = best !== null && (strength.ready_s[nearest] === null || strength.ready_s[nearest]! > strength.ready_s[best]! + 1);
  const missing = summary.skipped > 0 && (summary.torque_needed_nm > Number(values.wheel_torque_nm) || summary.momentum_needed_nms > Number(values.wheel_momentum_nms));
  return <>
    <Takeaway tone={summary.taken === all ? "good" : "warn"} title={summary.taken === all ? "It gets every picture" : `It misses ${plain(all - summary.taken)} of ${plain(all)} pictures`}>
      A turn of {plain(Number(values.turn_deg), 1)}° takes {plain(summary.turn_s)} seconds, and resting takes about {plain(summary.settle_s, summary.settle_s < 10 ? 1 : 0)} more. The satellite has {plain(summary.given_s)} seconds between two pictures.
      {summary.blurred ? <> {plain(summary.blurred)} {summary.blurred === 1 ? "picture is" : "pictures are"} blurred, because the satellite does not hold still enough.</> : null}
      {missing ? <> To get them all, a wheel needs {plain(summary.torque_needed_nm, summary.torque_needed_nm < 1 ? 3 : 1)} N·m of torque and room for {plain(summary.momentum_needed_nms, summary.momentum_needed_nms < 10 ? 1 : 0)} N·m·s.</> : null}
    </Takeaway>
    {before ? <Compare changes={before.changes} rows={[
      { label: "Sharp pictures", was: before.result.summary.taken, now: summary.taken, show: (value) => plain(value), more: "better" },
      { label: "Ready after a turn", was: before.result.summary.ready_s, now: summary.ready_s, show: (value) => `${plain(value)} s`, more: "worse" },
      { label: "Fullest wheel", was: before.result.summary.largest_fill_percent, now: summary.largest_fill_percent, show: (value) => `${plain(value)}%`, more: "worse" },
    ]} /> : null}
    <Scene data={data} limit={limit} />
    <Stats items={[
      { label: "Time for one turn", value: plain(summary.turn_s), unit: "s", note: `Up to ${plain(summary.peak_rate_deg_s, 1)}° per second` },
      { label: "Time it has", value: plain(summary.given_s), unit: "s", note: `${plain(summary.ready_s)} s needed, with resting` },
      { label: "Fullest wheel", value: plain(summary.largest_fill_percent), unit: "%", note: summary.coasts ? "The wheels limit its speed" : "Enough room in the wheels" },
      { label: "Wheels full after", value: summary.wheels_full_h === null ? "never" : summary.wheels_full_h < 48 ? plain(summary.wheels_full_h, 1) : plain(summary.wheels_full_h / 24), unit: summary.wheels_full_h === null ? undefined : summary.wheels_full_h < 48 ? "hours" : "days", note: "From the steady push of the surroundings" },
    ]} />
    <div className="chart-pair">
      <ChartPanel title="How still does it hold?" note="During a turn the error may be large. It only has to be small at the moment of the picture.">
        <LineChart title="Pointing error" x={flight.time_s} series={charts.error} xLabel="Seconds" unit="°" log digits={4} limits={allowed} formatX={(value) => plain(value)} />
      </ChartPanel>
      <ChartPanel title="How full are the wheels?" action={missing ? <button type="button" className="button secondary" onClick={() => change({ wheel_torque_nm: Number((summary.torque_needed_nm * 1.02).toPrecision(3)), wheel_momentum_nms: Number((summary.momentum_needed_nms * 1.02).toPrecision(3)) })}>Give it enough wheel</button> : undefined}
        note="A wheel can only spin so fast. When it is full, it cannot push any more in that direction.">
        <LineChart title="Momentum in the wheels" x={flight.time_s} series={charts.wheels} xLabel="Seconds" unit="%" digits={0} limits={full} formatX={(value) => plain(value)} />
      </ChartPanel>
    </div>
    <div className="chart-pair">
      <ChartPanel title="How far can it turn in time?" note="Twice the angle does not take twice the time, unless the wheels are full before the middle of the turn.">
        <LineChart title="Time until the satellite rests again, by angle" x={angles.turn_deg} series={charts.angles} xLabel="Turn in degrees" unit="s" zero digits={0} limits={given} cursor={Number(values.turn_deg)} formatX={(value) => `${plain(value)}°`} />
      </ChartPanel>
      <ChartPanel title="Gentle or strong control?" action={better ? <button type="button" className="button secondary" onClick={() => change({ strength_hz: strength.strength_hz[best!] })}>Use the best strength</button> : undefined}
        note="Too gentle, and an error fades slowly. Too strong, and the satellite answers to noise and to its own delay, and starts to shake. No line means it never rests.">
        <LineChart title="Time until the error stays small, by control strength" x={charts.strengthX} series={charts.strength} xLabel="Control strength in Hz" unit="s" zero digits={0} cursor={Math.max(-2, Math.min(Math.log10(1.8), Math.log10(own)))} formatX={(value) => plain(10 ** value, value < -1 ? 3 : 2)} />
      </ChartPanel>
    </div>
  </>;
}

export function PointingLab() {
  return <Lab<Result> path="pointing/analyze" action="Turn the satellite" waiting="Turning the satellite…"
    defaults={{ mass_kg: 120, width_m: 0.8, height_m: 1, panel_mass_kg: 8, panel_span_m: 4, wheel_torque_nm: 0.2, wheel_momentum_nms: 4, wheel_fill_percent: 0, turn_deg: 60, interval_s: 45, pictures: 6, strength_hz: 0.08, damping: 0.8, error_limit_deg: 0.05, noise_arcsec: 10, model_error_percent: 5, outside_torque_nm: 0.0001, altitude_km: 510, seed: 1 }}
    presets={[
      { name: "A small satellite", values: {} },
      { name: "Large, with weak wheels", values: { mass_kg: 1500, width_m: 2, height_m: 3, panel_mass_kg: 80, panel_span_m: 12, wheel_torque_nm: 0.3, wheel_momentum_nms: 25 } },
      { name: "Wheels almost full", values: { wheel_fill_percent: 70 } },
      { name: "Control too strong", values: { strength_hz: 1.2 } },
      { name: "Control too gentle", values: { strength_hz: 0.02 } },
    ]}
    groups={[
      { title: "The pictures", fields: [
        { key: "turn_deg", label: "Turn between pictures", unit: "°", min: 0.5, max: 120 }, { key: "interval_s", label: "Time between pictures", unit: "s", min: 5, max: 300 },
      ] },
      { title: "The satellite", fields: [
        { key: "mass_kg", label: "Mass", unit: "kg", min: 1, max: 20000 }, { key: "panel_span_m", label: "Panel span", unit: "m", min: 0, max: 60 },
        { key: "width_m", label: "Body width", unit: "m", min: 0.1, max: 10 }, { key: "height_m", label: "Body height", unit: "m", min: 0.1, max: 15 },
      ] },
      { title: "The wheels", fields: [
        { key: "wheel_torque_nm", label: "Wheel strength", unit: "N·m", min: 0.00001, max: 1000 }, { key: "wheel_momentum_nms", label: "Wheel room", unit: "N·m·s", min: 0.0001, max: 10000 },
        { key: "wheel_fill_percent", label: "Already full", unit: "%", min: 0, max: 95, wide: true },
      ] },
      { title: "Control", advanced: true, fields: [
        { key: "strength_hz", label: "Control strength", unit: "Hz", min: 0.005, max: 3 }, { key: "damping", label: "Damping", min: 0.05, max: 3, hint: "Below 1 it swings past" },
        { key: "error_limit_deg", label: "Allowed error", unit: "°", min: 0.0001, max: 10 }, { key: "noise_arcsec", label: "Sensor noise", unit: "arcsec", min: 0, max: 3600 },
        { key: "model_error_percent", label: "Error in the known mass", unit: "%", min: -40, max: 40 }, { key: "outside_torque_nm", label: "Steady outside push", unit: "N·m", min: 0, max: 10, hint: "Air, sunlight and magnetism" },
      ] },
      { title: "More settings", advanced: true, fields: [
        { key: "pictures", label: "Pictures", min: 1, max: 10 }, { key: "panel_mass_kg", label: "Panel mass", unit: "kg", min: 0, max: 2000 }, { key: "altitude_km", label: "Height of the orbit", unit: "km", min: 200, max: 2000 }, { key: "seed", label: "Random start value", min: 0, max: 1000000 },
      ] },
    ]}>{(data, values, change, before) => <Results data={data} values={values} change={change} before={before} />}</Lab>;
}

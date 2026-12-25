"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";

import { OrbitFigure } from "@/components/figure";
import { ChartPanel, Choice, plain, Readout, Stats, type LabResultBase, type Stat } from "@/components/lab";
import { LineChart } from "@/components/line-chart";
import { PlaybackBar, usePlayback } from "@/components/playback";
import { sampleAt, SpaceScene, type SceneMarker, type SceneMover, type SceneTrack } from "@/components/space-scene";
import { calculate } from "@/lib/api";
import { FIGURES } from "@/lib/figures";
import { MISSIONS } from "@/lib/missions";

interface FlightEvent { index: number; day: number; utc: string; name: string; text: string; speed_change_m_s: number | null }
interface Base extends LabResultBase { mission: string; days: number[]; speed_km_s: number[]; events: FlightEvent[]; deviation: { days: number[]; km: number[] } | null }
interface MoonFlight extends Base {
  kind: "moon"; craft_km: number[][]; moon_km: number[][]; turning_km: number[][]; moon_turning_km: number[]; near_moon_km: number[][];
  earth_distance_km: number[]; moon_distance_km: number[]; flown_km: number[][] | null;
  table: { label: string; published: number; computed: number; unit: string; used_as_input: boolean }[];
  summary: Record<string, number>;
}
interface Tour extends Base {
  kind: "tour"; craft_au: number[][]; bodies_au: Record<string, number[][]>; sun_distance_au: number[]; flown_au: number[][];
  flybys: { body: string; bend_deg: number; sun_speed_before_km_s: number; sun_speed_after_km_s: number; implied_distance_km: number; tracked_distance_km: number }[];
  summary: Record<string, number>;
}
type Flight = MoonFlight | Tour;
type View = "earth" | "turning" | "moon";

const CRAFT = "#cfec92", FLOWN = "#ffffff", MOON = "#c9cdd8";
const PLANETS: Record<string, string> = { earth: "#6db7ee", mars: "#f0805a", jupiter: "#e0a878", saturn: "#e8d09a", uranus: "#8fd6d9", neptune: "#7f9cf0" };
const title = (name: string) => name[0].toUpperCase() + name.slice(1);
const KM_PER_AU = 149597870.7;
/** The scene draws its scale bar from kilometres. */
const auToKm = (points: number[][]) => points.map((point) => point.map((value) => value * KM_PER_AU));
const km = (value: number) => `${plain(value, 0)} km`;

function Replay({ data }: { data: Flight }) {
  const [view, setView] = useState<View>(data.mission === "capstone" ? "earth" : "turning");
  const play = usePlayback(data.days.length, { seconds: data.kind === "tour" ? 26 : 32 });
  const near = useMemo(() => {
    if (data.kind === "tour") return null;
    // The close view shows only the part of the flight spent near the Moon.
    const limit = data.mission === "apollo-11" ? 9000 : 90000;
    return data.near_moon_km.map((point, index) => data.moon_distance_km[index] < limit ? point : null).filter((point): point is number[] => point !== null);
  }, [data]);
  const scene = useMemo(() => {
    const markers: SceneMarker[] = [];
    const movers: SceneMover[] = [];
    const tracks: SceneTrack[] = [];
    let points: number[][];
    if (data.kind === "tour") {
      points = auToKm(data.craft_au);
      for (const [name, path] of Object.entries(data.bodies_au)) {
        const flown = auToKm(path);
        tracks.push({ name: title(name), points: flown, color: PLANETS[name] ?? MOON, width: 1.3 });
        movers.push({ name: title(name), points: flown, color: PLANETS[name] ?? MOON, size: name === "earth" || name === "mars" ? 6 : 8 });
      }
      tracks.push({ name: "Tracked by JPL", points: auToKm(data.flown_au), color: FLOWN, width: 1.6, dash: [2, 7] });
    } else if (view === "moon") {
      points = data.near_moon_km;
    } else if (view === "turning") {
      points = data.turning_km;
      const moon = data.moon_turning_km.map((distance) => [distance, 0, 0]);
      movers.push({ name: "Moon", points: moon, color: MOON, size: 7 });
    } else {
      points = data.craft_km;
      tracks.push({ name: "Moon", points: data.moon_km, color: MOON, width: 1.2, dash: [4, 6] });
      movers.push({ name: "Moon", points: data.moon_km, color: MOON, size: 7 });
      if (data.flown_km) tracks.push({ name: "Tracked by JPL", points: data.flown_km, color: FLOWN, width: 1.6, dash: [2, 7] });
    }
    tracks.push({ name: "Our calculation", points, color: CRAFT, width: 2.4, trail: true });
    for (const event of data.events) if (event.speed_change_m_s && event.speed_change_m_s > 10) markers.push({ name: event.name, at: points[event.index], color: "#ffb35c", shape: "diamond", label: false });
    movers.push({ name: MISSIONS.find((item) => item.key === data.mission)!.name, points, color: CRAFT, ship: true });
    return { markers, movers, tracks };
  }, [data, view]);
  const { index } = play;
  const event = [...data.events].reverse().find((item) => item.index <= index + 0.5) ?? data.events[0];
  const day = data.days[0] + sampleAt(data.days.map((value) => [value]), play.frame)[0];
  const years = data.days.at(-1)! > 800;
  const clock = years ? `Year ${plain(day / 365.25, 1)}` : `Day ${plain(day, 1)}`;
  const readout: [string, string][] = data.kind === "tour"
    ? [["Time since launch", clock], ["Distance from the Sun", `${plain(data.sun_distance_au[index], 2)} × Earth's`], ["Speed around the Sun", `${plain(data.speed_km_s[index], 1)} km/s`]]
    : [["Mission time", clock], ["To the Earth's centre", km(data.earth_distance_km[index])], ["To the Moon's centre", km(data.moon_distance_km[index])], ["Speed", `${plain(data.speed_km_s[index], 2)} km/s`]];
  const flat = data.kind === "tour" ? 62 : view === "moon" ? undefined : view === "turning" ? 84 : 58;
  return (
    <div className="replay">
      <section className="stage">
        <header><h2>{data.kind === "tour" ? "Seen from above the Sun" : view === "earth" ? "Seen from above the Earth" : view === "turning" ? "Turning with the Moon" : "Close to the Moon"}</h2>
          {data.kind === "moon" ? <Choice label="Point of view" value={view} options={[["turning", "Turning view"], ["earth", "Fixed view"], ["moon", "At the Moon"]] as const} onChange={setView} /> : null}</header>
        <SpaceScene key={`${data.mission}-${view}`} label={`${title(data.mission)} flight path`} frame={play.frame} tall tracks={scene.tracks} movers={scene.movers} markers={scene.markers}
          body={data.kind === "tour" ? { name: "Sun", radius: 695700, minimum: 9, texture: "sun", glow: "#ffcc66" } : view === "moon" ? { name: "Moon", radius: 1737.4, texture: "moon", minimum: 4 } : { name: "Earth", radius: 6378.137, texture: "earth", minimum: 5 }}
          fit={view === "moon" && near ? near : undefined} centerOnBody={data.kind === "tour" || view === "moon"} azimuth={data.kind === "tour" ? -70 : -90} elevation={flat}
          overlay={<Readout items={readout} />}
          note="The clock runs slower near a planet or the Moon, where a lot happens in a short time." />
        <PlaybackBar play={play} name="mission" label={clock} events={data.events.map((item) => ({ frame: item.index, label: item.name }))} />
      </section>
      <ol className="events" aria-label="What happened">{data.events.map((item) => (
        <li key={item.index}><button type="button" aria-current={item === event ? "step" : undefined} onClick={() => play.seek(item.index)}>
          <time>{item.utc}</time><strong>{item.name}</strong><span>{item.text}</span>{item.speed_change_m_s ? <small>Speed change {plain(item.speed_change_m_s, item.speed_change_m_s < 10 ? 1 : 0)} m/s</small> : null}
        </button></li>
      ))}</ol>
    </div>
  );
}

function Proof({ data }: { data: Flight }) {
  const { summary, deviation } = data;
  const stats: Stat[] = data.kind === "tour" ? [
    { label: "Usual distance from the tracked path", value: plain(summary.typical_miss_percent, 2), unit: "%", note: "of the distance from the Sun" },
    { label: "Flight time", value: plain(summary.duration_days / (summary.duration_days > 800 ? 365.25 : 1), 1), unit: summary.duration_days > 800 ? "years" : "days" },
    { label: "Planet flybys on the way", value: data.flybys.length },
  ] : data.deviation ? [
    { label: "Usual distance from the tracked path", value: plain(summary.typical_miss_km, 0), unit: "km", note: `on a flight that reached ${km(summary.farthest_from_earth_km)}` },
    { label: "Largest distance from it", value: plain(summary.largest_miss_km, 0), unit: "km" },
    { label: "Longest stretch with no engine", value: plain(summary.longest_coast_days, 1), unit: "days", note: `ends ${km(summary.longest_coast_miss_km)} from the real place` },
  ] : [
    { label: "Change needed to NASA's starting speed", value: plain(summary.injection_change_m_s, 1), unit: "m/s", note: `out of ${plain(summary.injection_speed_m_s, 0)} m/s` },
    { label: "Flight time", value: plain(summary.duration_days, 1), unit: "days" },
    { label: "Farthest from the Earth", value: plain(summary.farthest_from_earth_km, 0), unit: "km" },
  ];
  return <>
    <section className="proof"><h2>How close is this to the real flight?</h2>
      <p>{data.kind === "tour" ? "We only tell the program when each planet was reached. It finds the path by itself, and we compare it with the one JPL published."
        : data.deviation ? "After each real burn we let gravity do the rest. Then we compare our spacecraft with the tracking data that JPL published."
          : "No tracking file exists for this flight. We use the numbers NASA printed after the mission and check the ones the program did not see."}</p></section>
    <Stats items={stats} />
    {deviation && data.kind === "moon" ? <ChartPanel title="Distance between our path and the real one" note="The line falls back to zero at each engine burn, because the calculation restarts from the tracked state there.">
      <LineChart title="Distance from the tracked path" x={deviation.days} xLabel="Days" unit="km" zero series={[{ name: "Distance from the tracked path", values: deviation.km }]} /></ChartPanel> : null}
    {data.kind === "tour" ? <ChartPanel title="Speed around the Sun" note={data.flybys.length ? "Each jump is a planet sharing a little of its own motion. The planet slows down too, by far less than anyone could measure." : "The rover cruises away from the Sun and slows down, like a ball rolling uphill."}>
      <LineChart title="Speed" x={data.days.map((value) => summary.duration_days > 800 ? value / 365.25 : value)} xLabel={summary.duration_days > 800 ? "Years since launch" : "Days since launch"} unit="km/s" series={[{ name: "Speed around the Sun", values: data.speed_km_s }]} /></ChartPanel> : null}
    {data.kind === "tour" && data.flybys.length ? <ChartPanel title="The planet flybys" note="The program never sees the flyby distance. It works out how close the probe must have passed for the path to bend this much.">
      <div className="table-scroll"><table className="facts-table"><thead><tr><th>Planet</th><th>Path bent by</th><th>Speed before</th><th>Speed after</th><th>Distance we work out</th><th>Distance tracked</th></tr></thead>
        <tbody>{data.flybys.map((row) => <tr key={row.body}><th scope="row">{title(row.body)}</th><td>{plain(row.bend_deg, 0)}°</td><td>{plain(row.sun_speed_before_km_s, 1)} km/s</td><td>{plain(row.sun_speed_after_km_s, 1)} km/s</td><td>{km(row.implied_distance_km)}</td><td>{km(row.tracked_distance_km)}</td></tr>)}</tbody></table></div></ChartPanel> : null}
    {data.kind === "moon" && data.table.length ? <ChartPanel title="Our numbers next to NASA's" note="Rows marked “used” helped to set up the flight. All other rows are real tests.">
      <div className="table-scroll"><table className="facts-table"><thead><tr><th>Quantity</th><th>NASA</th><th>This program</th><th>Unit</th><th>Role</th></tr></thead>
        <tbody>{data.table.map((row) => <tr key={row.label}><th scope="row">{row.label}</th><td>{plain(row.published, 1)}</td><td>{plain(row.computed, 1)}</td><td>{row.unit}</td><td>{row.used_as_input ? "Used" : "Test"}</td></tr>)}</tbody></table></div></ChartPanel> : null}
    <details className="panel lab-model"><summary>Model limits and reference frame</summary><p>{data.frame}</p><ul>{data.notices.map((notice) => <li key={notice}>{notice}</li>)}</ul></details>
  </>;
}

export function MissionReplay() {
  const router = useRouter();
  const asked = useSearchParams().get("mission");
  const card = MISSIONS.find((item) => item.key === asked) ?? MISSIONS[2];
  const [done, setDone] = useState<{ key: string; data?: Flight; error?: string } | null>(null);
  useEffect(() => {
    let active = true;
    calculate<Flight>("missions/replay", { mission: card.key }).then(
      (data) => { if (active) setDone({ key: card.key, data }); },
      (reason: Error) => { if (active) setDone({ key: card.key, error: reason.message }); },
    );
    return () => { active = false; };
  }, [card.key]);
  const ready = done?.key === card.key ? done : null;
  return (
    <div className="missions">
      <div className="mission-picker" role="group" aria-label="Mission">{MISSIONS.map((item) => (
        <button type="button" key={item.key} aria-pressed={item === card} onClick={() => router.replace(`/tools/mission-replay?mission=${item.key}`, { scroll: false })}><OrbitFigure figure={FIGURES.missions[item.key]} /><strong>{item.name}</strong><small>{item.when}</small></button>
      ))}</div>
      <section className="story"><h2>{card.name}<small>{card.when}</small></h2><dl><div><dt>The flight</dt><dd>{card.story}</dd></div><div><dt>What to look for</dt><dd>{card.look}</dd></div></dl></section>
      {ready?.error ? <div className="error-banner lab-error" role="alert">{ready.error}</div> : null}
      {ready?.data ? <div className="lab-output" key={card.key}><Replay data={ready.data} /><Proof data={ready.data} /></div>
        : ready ? null : <div className="panel lab-loading" role="status"><div className="orbit-loader"><i /><i /></div><h2>Flying the mission</h2></div>}
    </div>
  );
}

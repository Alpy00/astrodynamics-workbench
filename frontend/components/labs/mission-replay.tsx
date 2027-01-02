"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";

import { OrbitFigure } from "@/components/figure";
import { ChartPanel, Choice, plain, Readout, Stats, type LabResultBase, type Stat } from "@/components/lab";
import { LineChart } from "@/components/line-chart";
import { PlaybackBar, usePlayback } from "@/components/playback";
import { EARTH_AT_MINUS_X, sampleAt, SpaceScene, type SceneMarker, type SceneMover, type SceneTrack } from "@/components/space-scene";
import { calculate } from "@/lib/api";
import { FIGURES } from "@/lib/figures";
import { MISSIONS, SHELVES } from "@/lib/missions";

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
  /** Only for the flight with an ion engine. */
  without_engine_au: number[][] | null; engine: { days: number[]; total_m_s: number[] } | null;
  engine_burns: { utc: string; computed_m_s: number; tracked_m_s: number }[];
  flybys: { body: string; utc: string; bend_deg: number; sun_speed_before_km_s: number; sun_speed_after_km_s: number; implied_distance_km: number; tracked_distance_km: number }[];
  summary: Record<string, number>;
}
type Flight = MoonFlight | Tour;
type View = "earth" | "turning" | "moon";

const CRAFT = "#cfec92", FLOWN = "#ffffff", MOON = "#c9cdd8";
const PLANETS: Record<string, string> = { venus: "#f3dcae", "comet 67P": "#a9d9c9", ryugu: "#c4a88f", earth: "#6db7ee", mars: "#f0805a", jupiter: "#e0a878", saturn: "#e8d09a", uranus: "#8fd6d9", neptune: "#7f9cf0" };
/** Slow, wide paths are clear in the fixed view and turn into a spiral in the turning one. */
const FIXED = ["capstone", "chandrayaan-3", "danuri", "hakuto-r"];
/** How far from the Moon the close view reaches, km. The default holds the wide orbits. */
const NEAR: Record<string, number> = { "apollo-11": 9000, "im-1": 12000, "hakuto-r": 14000, "chandrayaan-3": 24000, danuri: 14000 };
const SMALL = ["venus", "earth", "mars", "comet 67P", "ryugu"];
const title = (name: string) => name[0].toUpperCase() + name.slice(1);
const KM_PER_AU = 149597870.7;
/** The scene draws its scale bar from kilometres. */
const auToKm = (points: number[][]) => points.map((point) => point.map((value) => value * KM_PER_AU));
const km = (value: number) => `${plain(value, 0)} km`;

function Replay({ data }: { data: Flight }) {
  const [view, setView] = useState<View>(FIXED.includes(data.mission) ? "earth" : "turning");
  const play = usePlayback(data.days.length, { seconds: data.kind === "tour" ? 26 : 32 });
  const near = useMemo(() => {
    if (data.kind === "tour") return null;
    // The close view shows only the part of the flight spent near the Moon.
    const limit = NEAR[data.mission] ?? 90000;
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
        movers.push({ name: title(name), points: flown, color: PLANETS[name] ?? MOON, size: SMALL.includes(name) ? 6 : 8 });
      }
      if (data.flown_au.length) tracks.push({ name: "Tracked by JPL", points: auToKm(data.flown_au), color: FLOWN, width: 1.6, dash: [2, 7] });
      if (data.without_engine_au) {
        const ghost = auToKm(data.without_engine_au);
        tracks.push({ name: "Without the ion engine", points: ghost, color: "#ff9d7a", width: 1.5, dash: [4, 6] });
        movers.push({ name: "Without the engine", points: ghost, color: "#ff9d7a", size: 5 });
      }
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
      if (data.flown_km?.length) tracks.push({ name: "Tracked by JPL", points: data.flown_km, color: FLOWN, width: 1.6, dash: [2, 7] });
    }
    tracks.push({ name: data.kind === "tour" && data.engine ? "Tracked path" : "Our calculation", points, color: CRAFT, width: 2.4, trail: true });
    for (const event of data.events) if (event.speed_change_m_s && event.speed_change_m_s > 10) markers.push({ name: event.name, at: points[event.index], color: "#ffb35c", shape: "diamond", label: false });
    movers.push({ name: MISSIONS.find((item) => item.key === data.mission)!.name, points, color: CRAFT, ship: true });
    return { markers, movers, tracks };
  }, [data, view]);
  const { index } = play;
  const event = [...data.events].reverse().find((item) => item.index <= index + 0.5) ?? data.events[0];
  const list = useRef<HTMLOListElement>(null);
  useEffect(() => {
    // Keep the current event in sight without moving the page.
    const box = list.current, item = box?.querySelector<HTMLElement>("[aria-current]")?.parentElement;
    if (box && item) box.scrollTo({ top: item.offsetTop - box.clientHeight / 3, left: item.offsetLeft - 16, behavior: "smooth" });
  }, [event.index]);
  const day = data.days[0] + sampleAt(data.days.map((value) => [value]), play.frame)[0];
  const years = data.days.at(-1)! > 800;
  const clock = years ? `Year ${plain(day / 365.25, 1)}` : `Day ${plain(day, 1)}`;
  const readout: [string, string][] = data.kind === "tour"
    ? [["Mission time", clock], ["Distance from the Sun", `${plain(data.sun_distance_au[index], 2)} × Earth's`], ["Speed around the Sun", `${plain(data.speed_km_s[index], 1)} km/s`]]
    : [["Mission time", clock], ["To the Earth's centre", km(data.earth_distance_km[index])], ["To the Moon's centre", km(data.moon_distance_km[index])], ["Speed", `${plain(data.speed_km_s[index], 2)} km/s`]];
  const flat = data.kind === "tour" ? 62 : view === "moon" ? undefined : view === "turning" ? 84 : 58;
  return (
    <div className="replay">
      <section className="stage">
        <header><h2>{data.kind === "tour" ? "Seen from above the Sun" : view === "earth" ? "Seen from above the Earth" : view === "turning" ? "Turning with the Moon" : "Close to the Moon"}</h2>
          {data.kind === "moon" ? <Choice label="Point of view" value={view} options={[["turning", "Turning view"], ["earth", "Fixed view"], ["moon", "At the Moon"]] as const} onChange={setView} /> : null}</header>
        <SpaceScene key={`${data.mission}-${view}`} label={`${title(data.mission)} flight path`} frame={play.frame} tall tracks={scene.tracks} movers={scene.movers} markers={scene.markers}
          body={data.kind === "tour" ? { name: "Sun", radius: 695700, minimum: 9, texture: "sun", glow: "#ffcc66" } : view === "moon" ? { name: "Moon", radius: 1737.4, texture: "moon", minimum: 4, rotation: EARTH_AT_MINUS_X } : { name: "Earth", radius: 6378.137, texture: "earth", minimum: 5 }}
          fit={view === "moon" && near ? near : undefined} centerOnBody={data.kind === "tour" || view === "moon"} azimuth={data.kind === "tour" ? -70 : -90} elevation={flat}
          overlay={<Readout items={readout} />}
          zoom={data.kind === "tour" ? 0.9 : undefined}
          note={data.kind === "moon" ? "The clock runs slower near a planet or the Moon, where a lot happens in a short time." : undefined} />
        <PlaybackBar play={play} name="mission" label={clock} events={data.events.map((item) => ({ frame: item.index, label: item.name }))} />
      </section>
      <ol className="events" aria-label="What happened" ref={list}>{data.events.map((item) => (
        <li key={item.index}><button type="button" aria-current={item === event ? "step" : undefined} onClick={() => play.seek(item.index)}>
          <time>{item.utc}</time><strong>{item.name}</strong><span>{item.text}</span>{item.speed_change_m_s ? <small>Speed change {plain(item.speed_change_m_s, item.speed_change_m_s < 10 ? 1 : 0)} m/s</small> : null}
        </button></li>
      ))}</ol>
    </div>
  );
}

function Proof({ data }: { data: Flight }) {
  const { summary, deviation } = data;
  const years = summary.duration_days > 800;
  const flightTime: Stat = { label: "Flight time", value: plain(summary.duration_days / (years ? 365.25 : 1), 1), unit: years ? "years" : "days" };
  const farthest: Stat = { label: "Farthest from the Earth’s centre", value: plain(summary.farthest_from_earth_km, 0), unit: "km" };
  let how: string, stats: Stat[];
  if (data.kind === "tour" && data.engine) {
    how = "An ion engine pushes for months, so this path comes from the tracking data. Our part is to take out the Sun's pull. What is left is the push of the engine, and JAXA published its total.";
    stats = [
      { label: "Engine push on the way out", value: plain(summary.outward_push_m_s, 0), unit: "m/s", note: `JAXA published ${plain(summary.published_outward_push_m_s, 0)} m/s` },
      { label: "Engine push on the way home", value: plain(summary.return_push_m_s, 0), unit: "m/s" },
      { label: "Would have missed the asteroid by", value: plain(summary.missed_ryugu_km / 1e6, 0), unit: "million km", note: "without the ion engine after the Earth flyby" },
    ];
  } else if (data.kind === "tour") {
    how = data.mission === "roadster"
      ? "One position and one speed from a month after launch go in. The Sun's pull does the rest for ten years, and we compare the result with JPL's own forecast."
      : `We only tell the program when each planet was reached${data.engine_burns.length ? ", and where the large engine burns took place" : ""}. It finds the path by itself, and we compare it with the one JPL published.`;
    stats = [
      { label: "Usual distance from the tracked path", value: plain(summary.typical_miss_percent, 2), unit: "%", note: "of the distance from the Sun" },
      flightTime,
      data.mission === "roadster" ? { label: "One lap around the Sun", value: plain(summary.lap_days, 0), unit: "days" } : { label: "Planet flybys on the way", value: data.flybys.length },
    ];
  } else if (deviation) {
    how = "After each real burn we let gravity do the rest. Then we compare our spacecraft with the tracking data that JPL published.";
    stats = [
      { label: "Usual distance from the tracked path", value: plain(summary.typical_miss_km, 0), unit: "km", note: `on a flight that reached ${km(summary.farthest_from_earth_km)}` },
      { label: "Largest distance from it", value: plain(summary.largest_miss_km, 0), unit: "km" },
      { label: "Longest stretch with no engine", value: plain(summary.longest_coast_days, 1), unit: "days", note: `ends ${km(summary.longest_coast_miss_km)} from the real place` },
    ];
  } else if (data.mission === "apollo-11") {
    how = "No tracking file exists for this flight. We use the numbers NASA printed after the mission and check the ones the program did not see.";
    stats = [{ label: "Change needed to NASA's starting speed", value: plain(summary.injection_change_m_s, 1), unit: "m/s", note: `out of ${plain(summary.injection_speed_m_s, 0)} m/s` }, flightTime, farthest];
  } else {
    how = "The company published dates and orbit heights, but no tracking file. So this is our own path that fits them, not a record of the real one. The numbers we did not use are the test.";
    stats = [{ ...flightTime, note: `the real flight took ${plain(summary.real_duration_days, 1)} days` }, farthest, { label: "Braking at the Moon", value: plain(summary.capture_m_s, 0), unit: "m/s" }];
  }
  const speedNote = data.kind !== "tour" ? "" : data.flybys.length ? "Each jump is a trade with a planet. A ship that passes behind the planet gains speed and the planet loses a little. A ship that passes in front loses speed and the planet gains it. The planet is so heavy that nobody could measure its share."
    : data.engine || data.mission === "roadster" ? "Falling toward the Sun makes it faster and climbing away makes it slower, once in every lap." : "The ship climbs away from the Sun and slows down, like a ball rolling uphill.";
  return <>
    <section className="proof"><h2>How close is this to the real flight?</h2>
      <p>{how}</p></section>
    <Stats items={stats} />
    {deviation && data.kind === "moon" ? <ChartPanel title="Distance between our path and the real one" note="The line falls back to zero at each engine burn, because the calculation restarts from the tracked state there.">
      <LineChart title="Distance from the tracked path" x={deviation.days} xLabel="Days" unit="km" zero series={[{ name: "Distance from the tracked path", values: deviation.km }]} /></ChartPanel> : null}
    {data.kind === "tour" && data.engine ? <ChartPanel title="How much the ion engine has pushed" note="The engine works in three long phases on the way out and once more on the way home. Before the Earth flyby it only made short pushes, 81 m/s in all. The flat parts are pure coasting.">
      <LineChart title="Total push" x={data.engine.days.map((value) => value / 365.25)} xLabel="Years since launch" unit="m/s" zero series={[{ name: "Total push of the engine", values: data.engine.total_m_s }]} /></ChartPanel> : null}
    {data.kind === "tour" ? <ChartPanel title="Speed around the Sun" note={speedNote}>
      <LineChart title="Speed" x={data.days.map((value) => years ? value / 365.25 : value)} xLabel={years ? "Years since launch" : "Days since launch"} unit="km/s" series={[{ name: "Speed around the Sun", values: data.speed_km_s }]} /></ChartPanel> : null}
    {data.kind === "tour" && data.flybys.length ? <ChartPanel title="The planet flybys" note="The program never sees the flyby distance. It works out how close the probe must have passed for the path to bend this much. Distances are from the planet's centre.">
      <div className="table-scroll"><table className="facts-table"><thead><tr><th>Planet</th><th>Date</th><th>Path bent by</th><th>Speed before</th><th>Speed after</th><th>Distance we work out</th><th>Distance tracked</th></tr></thead>
        <tbody>{data.flybys.map((row) => <tr key={row.utc}><th scope="row">{title(row.body)}</th><td>{row.utc}</td><td>{plain(row.bend_deg, 0)}°</td><td>{plain(row.sun_speed_before_km_s, 1)} km/s</td><td>{plain(row.sun_speed_after_km_s, 1)} km/s</td><td>{km(row.implied_distance_km)}</td><td>{km(row.tracked_distance_km)}</td></tr>)}</tbody></table></div></ChartPanel> : null}
    {data.kind === "tour" && data.engine_burns.length ? <ChartPanel title="The large engine burns" note="Where two legs meet at a burn, the jump in speed is the size of the burn. The other column is the jump that is left in the tracked path once gravity is taken out.">
      <div className="table-scroll"><table className="facts-table"><thead><tr><th>Date</th><th>Burn from our legs</th><th>Burn in the tracked path</th></tr></thead>
        <tbody>{data.engine_burns.map((row) => <tr key={row.utc}><th scope="row">{row.utc}</th><td>{plain(row.computed_m_s, 0)} m/s</td><td>{plain(row.tracked_m_s, 0)} m/s</td></tr>)}</tbody></table></div></ChartPanel> : null}
    {data.kind === "moon" && data.table.length ? <ChartPanel title="Our numbers next to the published ones" note="Rows marked “used” helped to set up the flight. All other rows are real tests.">
      <div className="table-scroll"><table className="facts-table"><thead><tr><th>Quantity</th><th>Published</th><th>This program</th><th>Unit</th><th>Role</th></tr></thead>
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
      <div className="mission-picker">{SHELVES.map((shelf) => <section key={shelf.id} aria-label={shelf.name}><h2>{shelf.name}</h2><div>{MISSIONS.filter((item) => item.shelf === shelf.id).map((item) => (
        <button type="button" key={item.key} aria-pressed={item === card} onClick={() => router.replace(`/tools/mission-replay?mission=${item.key}`, { scroll: false })}><OrbitFigure figure={FIGURES.missions[item.key]} /><strong>{item.name}</strong><small>{item.agency}</small></button>
      ))}</div></section>)}</div>
      <section className="story"><h2>{card.name}<small>{card.agency}. {card.when}</small></h2><dl><div><dt>The flight</dt><dd>{card.story}</dd></div><div><dt>What to look for</dt><dd>{card.look}</dd></div></dl></section>
      {ready?.error ? <div className="error-banner lab-error" role="alert">{ready.error}</div> : null}
      {ready?.data ? <div className="lab-output" key={card.key}><Replay data={ready.data} /><Proof data={ready.data} />
        <section className="mission-sources"><h2>Where the facts come from</h2><ul>{card.sources.map(([name, url]) => <li key={name}><a href={url} target="_blank" rel="noreferrer">{name}</a></li>)}</ul></section></div>
        : ready ? null : <div className="panel lab-loading" role="status"><div className="orbit-loader"><i /><i /></div><h2>Flying the mission</h2></div>}
    </div>
  );
}

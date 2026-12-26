"use client";

import { useMemo, useState, type KeyboardEvent, type MouseEvent, type ReactNode } from "react";

import { ExpandButton } from "@/components/expand-button";
import { ChartPanel, Choice, Lab, plain, Readout, Stats, Takeaway, type LabResultBase, type LabValues } from "@/components/lab";
import { format, LineChart } from "@/components/line-chart";
import { PlaybackBar, usePlayback } from "@/components/playback";
import { sampleAt, SpaceScene } from "@/components/space-scene";
import { StepText, Steps } from "@/components/story";
import { SurfaceMap } from "@/components/surface-map";
import { ASCENT_STAGE } from "@/lib/craft-models";

type Phase = "rise" | "climb" | "coast" | "wait" | "orbit" | "fall";
interface Burn { name: string; delta_v_m_s: number; propellant_kg: number; done: boolean }
interface Result extends LabResultBase {
  outcome: "orbit" | "unfinished" | "falls"; launch_utc: string; waited_days: number; azimuth_deg: number | null; thrust_to_weight: number;
  burns: Burn[]; total_delta_v_m_s: number; propellant_needed_kg: number; propellant_left_kg: number; burn_s: number; engine_ran_s: number;
  insertion: { altitude_km: number; speed_m_s: number; downrange_km: number; orbit_km: [number, number] };
  losses: { gained_m_s: number; gravity_m_s: number; steering_m_s: number }; tilt_change_deg: number;
  reached: { inclination_deg: number; lap_min: number; speed_m_s: number };
  windows_days: number[]; plane_distance: { days: number[]; angle_deg: number[]; delta_v_m_s: number[] } | null;
  ascent: { time_s: number[]; altitude_km: number[]; downrange_km: number[]; horizontal_m_s: number[]; vertical_m_s: number[]; tilt_deg: number[]; load_g: number[]; propellant_kg: number[] };
  engine_sweep: { thrust_to_weight: number[]; delta_v_m_s: number[]; propellant_kg: number[]; burn_s: number[] };
  flight: { time_s: number[]; phase: Phase[]; phase_start: Partial<Record<Phase, number>>; position_km: number[][]; nose: number[][]; altitude_km: number[]; speed_m_s: number[]; longitude_deg: number[]; latitude_deg: number[]; moon_angle_deg: number[]; site_km: number[][] };
  launch_axes: number[][]; target_orbit_km: number[][]; sun_direction: number[]; sun_height_deg: number; earth_height_deg: number; moon_radius_km: number;
}

const SHIP = "#ffd36b", TARGET = "#8fd0ff", FLAME = "#ff9d4d";
/** Landing sites as published by the LROC team and the agencies. Latitude, longitude. */
const SITES: [string, number, number][] = [
  ["Apollo 11, Sea of Tranquility", 0.674, 23.473], ["Apollo 12, Ocean of Storms", -3.013, -23.422], ["Apollo 14, Fra Mauro", -3.646, -17.472], ["Apollo 15, Hadley Rille", 26.132, 3.633],
  ["Apollo 16, Descartes", -8.973, 15.501], ["Apollo 17, Taurus-Littrow", 20.191, 30.772], ["Chang’e 4, far side", -45.445, 177.599], ["Chang’e 5, Mons Rümker", 43.06, -51.92], ["Chang’e 6, far side", -41.64, -153.99],
  ["Chandrayaan-3, near the south pole", -69.373, 32.319], ["South pole ridge", -89.5, -137],
];
const WINDS = ["north", "north-east", "east", "south-east", "south", "south-west", "west", "north-west"];
const wind = (azimuth: number) => WINDS[Math.round(azimuth / 45) % 8];
const clock = (seconds: number) => { const total = Math.round(seconds); return total < 3600 ? `${Math.floor(total / 60)} min ${String(total % 60).padStart(2, "0")} s` : `${Math.floor(total / 3600)} h ${String(Math.floor(total / 60) % 60).padStart(2, "0")} min`; };
const placeName = (latitude: number, longitude: number) => SITES.find((site) => Math.abs(site[1] - latitude) < 0.05 && Math.abs(site[2] - longitude) < 0.05)?.[0];

/** A small Moon map. A click sets the launch site, and so do the arrow keys. */
function SitePicker({ values, change }: { values: LabValues; change: (next: LabValues) => void }) {
  const latitude = Number(values.latitude), longitude = Number(values.longitude);
  const set = (lat: number, lon: number) => change({ latitude: Number(Math.max(-90, Math.min(90, lat)).toFixed(3)), longitude: Number((((lon + 540) % 360) - 180).toFixed(3)) });
  function click(event: MouseEvent<HTMLDivElement>) {
    const box = event.currentTarget.getBoundingClientRect();
    const [x, y] = [(event.clientX - box.left) / box.width, (event.clientY - box.top) / box.height];
    const [lat, lon] = [90 - 180 * y, 360 * x - 180];
    const near = SITES.find((site) => Math.hypot((site[2] - lon) / 360 * box.width, (site[1] - lat) / 180 * box.height) < 8);
    if (near) set(near[1], near[2]); else set(Math.round(lat), Math.round(lon));
  }
  function key(event: KeyboardEvent<HTMLDivElement>) {
    const step = { ArrowUp: [2, 0], ArrowDown: [-2, 0], ArrowLeft: [0, -2], ArrowRight: [0, 2] }[event.key];
    if (step) { event.preventDefault(); set(latitude + step[0], longitude + step[1]); }
  }
  const at = (lat: number, lon: number) => ({ left: `${(lon + 180) / 3.6}%`, top: `${(90 - lat) / 1.8}%` });
  return <div className="site-picker">
    <div className="site-map" role="application" tabIndex={0} aria-label="Map of the Moon. Click to choose the launch site, or use the arrow keys." onClick={click} onKeyDown={key}>
      {SITES.map(([name, lat, lon]) => <i key={name} title={name} style={at(lat, lon)} />)}
      {Number.isFinite(latitude + longitude) ? <b style={at(latitude, longitude)} /> : null}
    </div>
    <p>{placeName(latitude, longitude) ?? "Click anywhere on the Moon. Dots are real landing sites."}</p>
  </div>;
}

function story(data: Result): Partial<Record<Phase, [string, ReactNode]>> {
  const { insertion, burns } = data, round = burns.find((burn) => burn.name === "Make it round"), turn = burns.find((burn) => burn.name === "Turn the orbit");
  const oval = data.outcome === "unfinished" && !round?.done;
  return {
    rise: ["Straight up", <>For ten seconds or so the ship only climbs, to get clear of rocks and of the lander it stood on.</>],
    climb: ["Tip over and speed up", <>Height alone does not keep you up. The engine now pushes mostly sideways, until the ship moves at {plain(insertion.speed_m_s)} m/s.</>],
    coast: ["Engine off, coast up", <>The orbit is an oval, {plain(insertion.orbit_km[0])} km high here and {plain(insertion.orbit_km[1])} km on the far side of the Moon. The ship drifts there for free.</>],
    wait: ["Round orbit, wrong tilt", <>A push of {plain(round?.delta_v_m_s ?? 0)} m/s made the orbit round. It must still be turned by {plain(data.tilt_change_deg, 1)}°, which works only where the two orbits cross.</>],
    orbit: oval ? ["Stuck in an oval orbit", <>The tank is empty. The ship stays up, but it keeps diving to {plain(insertion.orbit_km[0])} km.</>]
      : data.outcome === "unfinished" ? ["Safe, but in the wrong orbit", <>The orbit is round now. Turning it by {plain(data.tilt_change_deg, 1)}° would take {plain(turn?.delta_v_m_s ?? 0)} m/s more, and there is not enough propellant.</>]
      : ["In orbit", <>{turn ? <>The last push of {plain(turn.delta_v_m_s)} m/s turned the orbit.</> : round ? <>One last push of {plain(round.delta_v_m_s)} m/s made the orbit round.</> : null} Every lap now takes {plain(data.reached.lap_min)} minutes, without any engine.</>],
    fall: ["Out of propellant", <>The engine stopped too early. The ship is too slow to stay up, so it follows an arc back to the ground.</>],
  };
}

const VIEWS = [["story", "Follow the story"], ["behind", "Behind the ship"], ["moon", "Whole Moon"], ["map", "On the map"]] as const;
type View = typeof VIEWS[number][0];

function Flight({ data }: { data: Result }) {
  const { flight, launch_axes: axes, moon_radius_km: radius } = data;
  const order = useMemo(() => (Object.keys(flight.phase_start) as Phase[]).sort((a, b) => flight.phase_start[a]! - flight.phase_start[b]!), [flight]);
  const holds = useMemo(() => order.slice(2).map((phase) => flight.phase_start[phase]!), [order, flight]);
  const play = usePlayback(flight.time_s.length, { seconds: flight.time_s.length / 13, holds });
  const [view, setView] = useState<View>("story");
  const [aboard, setAboard] = useState(false);
  const now = play.index, phase = flight.phase[now], texts = useMemo(() => story(data), [data]);
  const powered = phase === "rise" || phase === "climb";
  const side = view === "story" && !aboard && (powered || phase === "fall");

  // For the close view everything is turned so that the launch direction points right and the sky is up.
  const turn = useMemo(() => (point: number[]) => axes.map((row) => row.reduce((sum, value, axis) => sum + value * point[axis], 0)), [axes]);
  const local = useMemo(() => ({ ship: flight.position_km.map(turn), pad: flight.site_km.map(turn), sun: turn(data.sun_direction) }), [flight, turn, data.sun_direction]);
  const path = side ? local.ship : flight.position_km, pad = side ? local.pad : flight.site_km;
  const at = sampleAt(path, play.frame), home = sampleAt(pad, play.frame);
  const angle = flight.moon_angle_deg[now] * Math.PI / 180, [c, s] = [Math.cos(angle), Math.sin(angle)];
  const spin = [[c, -s, 0], [s, c, 0], [0, 0, 1]];
  const rotation = side ? axes.flatMap((row) => [0, 1, 2].map((column) => row.reduce((sum, value, k) => sum + value * spin[k][column], 0))) : spin.flat();

  const nose = sampleAt(flight.nose, play.frame), up = side ? turn(nose) : nose;
  const pose = useMemo(() => {
    const across = side ? [0, 1, 0] : axes[1];
    const lean = across.reduce((sum, value, axis) => sum + value * up[axis], 0);
    const flat = across.map((value, axis) => value - lean * up[axis]), size = Math.hypot(...flat) || 1, left = flat.map((value) => value / size);
    return [[left[1] * up[2] - left[2] * up[1], left[2] * up[0] - left[0] * up[2], left[0] * up[1] - left[1] * up[0]], left, up];
  }, [axes, side, up]);
  const gap = Math.hypot(...at.map((value, axis) => value - home[axis]));
  const size = Math.max(1.6, gap * 0.13);
  const fit = side ? [[home[0] - size, home[1], home[2] - size * 0.4], [home[0], home[1], home[2] + size], [at[0] + size, at[1], at[2] - size * 0.4], [at[0], at[1], at[2] + size]] : data.target_orbit_km;
  // Seen from high above the orbit, turned a little toward the ship: it never slips behind the Moon.
  const looking = (frame: number, cone: number) => {
    const sign = axes[1][2] < 0 ? -1 : 1, ship = sampleAt(flight.position_km, frame), far = Math.hypot(...ship);
    const [x, y, z] = ship.map((value, axis) => Math.cos(cone) * sign * axes[1][axis] + Math.sin(cone) * value / far);
    return [Math.atan2(y, x), Math.asin(Math.max(-1, Math.min(1, z / Math.hypot(x, y, z))))].map((value) => value * 180 / Math.PI);
  };
  const cone = (view === "story" ? Math.abs(axes[1][2]) > 0.7 ? 66 : 32 : 18) * Math.PI / 180;
  const first = flight.phase_start.climb ?? 0, home0 = looking(first, cone), live = view === "story" ? looking(play.frame, cone) : home0;
  const sunlit = side && data.sun_height_deg > 4;
  const flame = powered && view !== "map" ? [{ name: "Engine", points: [at, at.map((value, axis) => value - up[axis] * (side ? Math.min(size * 0.3, gap + 0.05) : 60))], color: FLAME, width: 5, legend: false }] : [];
  const [title, text] = texts[phase]!;
  const height = flight.altitude_km[now];
  const readout: [string, ReactNode][] = [["Time", clock(flight.time_s[now])], ["Height", height < 1 ? `${plain(Math.max(0, height) * 1000)} m` : `${format(height, height < 10 ? 2 : 0)} km`], ["Speed", `${plain(flight.speed_m_s[now])} m/s`]];
  const overlay = <><StepText step={order.indexOf(phase) + 1} of={order.length} title={title}>{text}</StepText><Readout items={readout} /></>;
  const names: Record<Phase, string> = { rise: "Straight up", climb: "Speed up", coast: "Coast up", wait: "Go to the crossing", orbit: data.outcome === "orbit" ? "In orbit" : "Not there yet", fall: "Falling" };
  return <section className="stage">
    <header><h2>From the ground to orbit</h2><Choice label="View" value={view} onChange={(next) => { setAboard(false); setView(next); }} options={VIEWS} />{view === "map" ? <ExpandButton /> : null}</header>
    {view === "map" ? <><SurfaceMap body="moon" label="Moon map with the path of the ship" longitude={flight.longitude_deg} latitude={flight.latitude_deg} frame={play.frame}>
      {({ x, y }) => { const [cx, cy] = [x(flight.longitude_deg[0]), y(flight.latitude_deg[0])]; return <><path d={`M${cx},${cy - 8}l7,8l-7,8l-7,-8Z`} className="map-station" /><text x={cx + 12} y={cy + 5} className="map-label">Launch site</text></>; }}
    </SurfaceMap><div className="stage-readout"><Readout items={readout} /></div></>
    : <SpaceScene key={side ? "side" : view} label={side ? "The ship climbing from the Moon’s surface" : "The Moon with the ship’s path and the target orbit"} frame={play.frame} tall
        azimuth={side ? -96 : home0[0]} elevation={side ? 5 : home0[1]} swing={side ? undefined : [live[0] - home0[0], live[1] - home0[1]]} closeUp={side} centerOnBody={!side} fit={fit}
        follow={aboard ? "Ship/onboard" : view === "behind" ? "Ship/chase" : undefined} onBoard={setAboard}
        body={{ name: "Moon", radius, texture: "moon", rotation, light: sunlit ? local.sun : undefined }}
        tracks={[
          ...(side ? [] : [{ name: "Target orbit", points: data.target_orbit_km, color: TARGET, width: 1.6, dash: [6, 5] }]),
          { name: "Path still to fly", points: side ? path.slice(0, (flight.phase_start.coast ?? path.length - 1) + 1) : path, color: SHIP, width: 1.4, dash: [4, 6], legend: false },
          { name: "Path of the ship", points: [...path.slice(0, now + 1), at], color: SHIP, width: 3 }, ...flame,
        ]}
        movers={[{ name: "Ship", points: path, color: SHIP, model: ASCENT_STAGE, pixels: side ? 46 : 34, pose, chase: true, label: !side }]}
        markers={[{ name: "Launch site", at: home, color: "#ffffff", shape: "diamond" }]}
        overlay={overlay}
        zoom={side ? 1 : 0.92}
        note={side ? `Heights and distances are to scale. The ship is drawn far larger than life. Moon map: NASA LRO${sunlit ? "." : ". It is night here at launch, but the ground is drawn lit."}` : "The orbits are to scale. The ship is drawn far larger than life. Moon map: NASA LRO, evenly lit."} />}
    <PlaybackBar play={play} name="flight" label={clock(flight.time_s[now])} />
    <Steps active={order.indexOf(phase)} items={order.map((name, index) => ({ title: names[name], detail: clock(flight.time_s[index + 1 < order.length ? flight.phase_start[order[index + 1]]! - 1 : flight.time_s.length - 1] - flight.time_s[Math.max(0, flight.phase_start[name]! - (index ? 1 : 0))]), go: () => play.seek(flight.phase_start[name]!) }))} />
  </section>;
}

/** Where the engine's work goes, as simple bars. */
function Budget({ data }: { data: Result }) {
  const rows: [string, number, string][] = [["Speed to stay in orbit", data.losses.gained_m_s, "The part you keep"], ["Fighting gravity", data.losses.gravity_m_s, "Lost while climbing"], ["Pushing at an angle", data.losses.steering_m_s, "Holds the ship up instead of speeding it up"], ...data.burns.slice(1).map((burn): [string, number, string] => [burn.name, burn.delta_v_m_s, burn.done ? "After the climb" : "Not enough propellant"])];
  const most = Math.max(...rows.map((row) => row[1]));
  return <ChartPanel title="Where the engine’s work goes" note="A faster climb loses less to gravity. That is why the ship tips over as early as it can.">
    <ul className="budget">{rows.map(([name, value, note]) => <li key={name}><span>{name}<small>{note}</small></span><i><b style={{ width: `${Math.max(0.6, value / most * 100)}%` }} /></i><strong>{plain(value)} m/s</strong></li>)}</ul>
  </ChartPanel>;
}

function Results({ data, values }: { data: Result; values: LabValues }) {
  const latitude = Number(values.latitude), longitude = Number(values.longitude);
  const name = placeName(latitude, longitude)?.split(",")[0];
  const place = name ? name.startsWith("South") ? "the south pole ridge" : `the ${name} site` : "this place";
  const charts = useMemo(() => ({
    minutes: data.ascent.time_s.map((value) => value / 60),
    height: [{ name: "Height", values: data.ascent.altitude_km, area: true }],
    speed: [{ name: "Sideways", values: data.ascent.horizontal_m_s, slot: 1 as const }, { name: "Upward", values: data.ascent.vertical_m_s, slot: 3 as const }],
    sweep: [{ name: "Propellant needed", values: data.engine_sweep.propellant_kg, slot: 2 as const }],
    wait: data.plane_distance ? [{ name: "Extra speed change", values: data.plane_distance.delta_v_m_s, slot: 3 as const, area: true }] : [],
  }), [data]);
  const carried = Number(values.propellant), short = -data.propellant_left_kg, turn = data.burns.find((burn) => burn.name === "Turn the orbit");
  const least = Math.abs(latitude), days = (value: number) => value < 1 ? `${plain(value * 24)} hours` : `${plain(value, 1)} days`;
  const title = data.outcome === "orbit" ? `You reach orbit with ${plain(data.propellant_left_kg)} kg of propellant to spare`
    : data.outcome === "falls" ? `It falls back: ${plain(short)} kg of propellant is missing` : `It stays up, but not in the orbit you wanted: ${plain(short)} kg is missing`;
  return <>
    <Takeaway tone={data.outcome === "orbit" ? "good" : "warn"} title={title}>
      {data.waited_days > 0.02 ? <>First you wait {days(data.waited_days)}, until the Moon’s rotation carries the site under the waiting ship’s orbit. </> : null}
      {data.outcome === "falls" ? <>The engine stops after {clock(data.engine_ran_s)}, but it would have to burn for {clock(data.burn_s)}.</>
        : <>From {place} the engine burns for {clock(data.burn_s)}{data.azimuth_deg === null ? "" : `, flying ${wind(data.azimuth_deg)}`}.</>} All burns together change the speed by {plain(data.total_delta_v_m_s)} m/s and need {plain(data.propellant_needed_kg)} of the {plain(carried)} kg on board.
      {turn && data.tilt_change_deg > 0.5 ? <> {plain(turn.delta_v_m_s)} m/s of that only turns the orbit. {values.waiting ? "Launching when the orbit passes overhead would save it." : `From this latitude, an orbit tilted by at least ${plain(least)}° needs no turn.`}</> : null}
    </Takeaway>
    <Flight data={data} />
    <Stats items={[
      { label: "Engine time to orbit", value: clock(data.burn_s), note: `Thrust is ${format(data.thrust_to_weight, 1)} times the weight` },
      { label: "Launch direction", value: data.azimuth_deg === null ? "Any" : `${plain(data.azimuth_deg)}°`, note: data.azimuth_deg === null ? "At a pole every way is the same" : `Toward the ${wind(data.azimuth_deg)}` },
      { label: "Strongest push on the crew", value: format(Math.max(...data.ascent.load_g), 2), unit: "g", note: "Standing on the Earth is 1 g" },
      { label: "Light at the site", value: data.sun_height_deg > 0 ? "Day" : "Night", note: data.earth_height_deg > 0 ? `Sun ${plain(data.sun_height_deg)}°, Earth ${plain(data.earth_height_deg)}° high` : `Sun ${plain(data.sun_height_deg)}° high, no Earth in the sky` },
    ]} />
    {data.plane_distance ? <ChartPanel title="When can you launch?" note={<>The waiting ship’s orbit stays fixed in space while the Moon turns once in 27 days. {data.windows_days.length ? <>The site passes under it after {data.windows_days.map((value) => days(value)).join(" and ")}. On other days the orbit must be turned, which costs this much.</> : <>This orbit never passes over the site, because it is tilted less than {plain(least, 1)}°. Turning the orbit cannot be avoided.</>}</>}>
      <LineChart title="Extra speed change by launch day" x={data.plane_distance.days} series={charts.wait} xLabel="Days after the date you chose" unit="m/s" zero digits={0} cursor={data.waited_days} formatX={(v) => format(v, 0)} />
    </ChartPanel> : null}
    <div className="chart-pair">
      <ChartPanel title="Height during the climb"><LineChart title="Height" x={data.ascent.downrange_km} series={charts.height} xLabel="Distance over the ground, km" unit="km" zero digits={1} formatX={(v) => format(v, 0)} /></ChartPanel>
      <ChartPanel title="Speed during the climb"><LineChart title="Speed" x={charts.minutes} series={charts.speed} xLabel="Minutes after lift-off" unit="m/s" zero digits={0} formatX={(v) => format(v, 1)} /></ChartPanel>
    </div>
    <div className="chart-pair">
      <Budget data={data} />
      <ChartPanel title="Would a stronger engine help?" note="The same ship with other engines. A weak engine wastes propellant by hanging in the air for too long. Beyond about three times the weight there is little left to gain.">
        <LineChart title="Propellant needed for the climb" x={data.engine_sweep.thrust_to_weight} series={charts.sweep} xLabel="Thrust, times the ship’s weight on the Moon" unit="kg" digits={0} cursor={data.thrust_to_weight} formatX={(v) => format(v, 1)} />
      </ChartPanel>
    </div>
  </>;
}

const payload = (v: LabValues) => ({
  launch_utc: `${v.launch}:00Z`, latitude_deg: v.latitude, longitude_deg: v.longitude, orbit_altitude_km: v.height, inclination_deg: v.tilt, heading: v.heading,
  waiting_ship: v.waiting, node_longitude_deg: v.node, wait_for_plane: v.patient, insertion_altitude_km: Math.min(Number(v.cutoff), Number(v.height)),
  mass_kg: v.mass, propellant_kg: v.propellant, thrust_n: v.thrust, isp_s: v.isp, rise_s: v.rise,
});

export function LunarAscentLab() {
  const small = { mass: 700, propellant: 400, thrust: 3000, isp: 310 };
  return <Lab<Result> path="lunar-ascent/plan" action="Launch" waiting="Flying the climb…" payload={payload}
    defaults={{ latitude: 0.674, longitude: 23.473, height: 110, tilt: 179, heading: "north", waiting: false, node: 100, patient: true, mass: 4960, propellant: 2350, thrust: 15570, isp: 311, launch: "2028-03-05T12:00", cutoff: 18.3, rise: 10 }}
    presets={[
      { name: "Like Apollo 11", values: {} },
      { name: "From the south pole", values: { latitude: -89.5, longitude: -137, tilt: 90, height: 100 } },
      { name: "Samples from the far side", values: { ...small, latitude: -41.64, longitude: -153.99, tilt: 137, height: 200, launch: "2028-03-18T12:00" } },
      { name: "A ship is waiting", values: { latitude: 26.132, longitude: 3.633, tilt: 90, waiting: true, height: 100 } },
      { name: "Wrong orbit for this place", values: { latitude: 43.06, longitude: -51.92, tilt: 10, height: 100 } },
      { name: "Not enough propellant", values: { propellant: 1700 } },
    ]}
    groups={[
      { title: "Where from?", picker: (values, change) => <SitePicker values={values} change={change} />, fields: [{ key: "latitude", label: "Latitude", unit: "° north", min: -90, max: 90 }, { key: "longitude", label: "Longitude", unit: "° east", min: -180, max: 180 }] },
      { title: "Where to?", fields: [{ key: "height", label: "Orbit height", unit: "km", min: 20, max: 5000 }, { key: "tilt", label: "Orbit tilt", unit: "deg", min: 0, max: 180 },
        { key: "heading", label: "Set off toward", kind: "select", wide: true, options: [["north", "The north side"], ["south", "The south side"]], when: (v) => !v.waiting },
        { key: "waiting", label: "A ship is waiting there", kind: "check", hint: "Then its orbit is already fixed in space" },
        { key: "node", label: "Its orbit crosses the equator at", unit: "° east", min: -180, max: 180, wide: true, when: (v) => Boolean(v.waiting) },
        { key: "patient", label: "Wait for the right day", kind: "check", hint: "Off: launch at once and turn the orbit later", when: (v) => Boolean(v.waiting) }] },
      { title: "Your ship", fields: [{ key: "mass", label: "Lift-off mass", unit: "kg", min: 50, max: 200000 }, { key: "propellant", label: "Propellant", unit: "kg", min: 1, max: 199000 }, { key: "thrust", label: "Thrust", unit: "N", min: 50, max: 2000000 }, { key: "isp", label: "Specific impulse", unit: "s", min: 150, max: 470 }] },
      { title: "More settings", advanced: true, fields: [{ key: "launch", label: "Date and time", unit: "UTC", kind: "datetime" }, { key: "cutoff", label: "Engine off at", unit: "km", min: 5, max: 100 }, { key: "rise", label: "Straight up for", unit: "s", min: 1, max: 30 }] },
    ]}>{(data, values) => <Results data={data} values={values} />}</Lab>;
}

"use client";

import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { Eye, Moon, Sun } from "lucide-react";

import { ExpandButton } from "@/components/expand-button";
import { Choice, Lab, plain, Readout, Stats, Takeaway, type LabResultBase, type LabValues } from "@/components/lab";
import { PlaybackBar, usePlayback } from "@/components/playback";
import { sampleAt, SpaceScene } from "@/components/space-scene";
import { SurfaceMap } from "@/components/surface-map";
import { CITIES, likelyCity } from "@/lib/cities";
import { SATELLITE, targetModel } from "@/lib/craft-models";

interface Pass {
  start_utc: string; peak_utc: string; end_utc: string; duration_s: number; peak_elevation_deg: number; peak_distance_km: number; start_azimuth_deg: number; peak_azimuth_deg: number; end_azimuth_deg: number;
  sun_elevation_deg: number; reason: "visible" | "daylight" | "shadow"; visible: { start_utc: string; end_utc: string; duration_s: number; peak_elevation_deg: number; fades_into_shadow: boolean } | null; cut: boolean;
  path: { utc: string[]; azimuth_deg: number[]; elevation_deg: number[]; distance_km: number[]; sunlit: boolean[]; seen: boolean[]; dark_sky: boolean[]; position_km: number[][] }; sun_direction: number[];
}
interface Result extends LabResultBase {
  satellite: string; live_data: boolean; passes: Pass[]; visible_count: number; contact_minutes_per_day: number; station_km: number[]; track: { longitude_deg: number[]; latitude_deg: number[] };
  orbit: { period_min: number; height_km: number; inclination_deg: number; westward_shift_deg: number }; data: { epoch_utc: string; age_days: number }; start_utc: string; days: number;
}

const WINDS = ["north", "north-east", "east", "south-east", "south", "south-west", "west", "north-west"];
const wind = (azimuth: number) => WINDS[Math.round(azimuth / 45) % 8];
const minutes = (seconds: number) => seconds < 90 ? `${Math.round(seconds / 10) * 10} seconds` : `${plain(seconds / 60, 0)} minutes`;
const REASON = { visible: "You can see it", daylight: "Sky too bright", shadow: "In the Earth’s shadow" };
const ICON = { visible: Eye, daylight: Sun, shadow: Moon };
const SEEN = "#ffd36b", LIT = "#9db4d8", DARK = "#5a6d99";
const ring = (elevation: number) => Array.from({ length: 91 }, (_, index) => spot(index * 4, elevation));
/** A direction in the sky as a point on a dome around the observer: x east, y north, z up. */
function spot(azimuth: number, elevation: number, reach = 1000) {
  const [a, e] = [azimuth, elevation].map((value) => value * Math.PI / 180);
  return [reach * Math.cos(e) * Math.sin(a), reach * Math.cos(e) * Math.cos(a), reach * Math.sin(e)];
}

function useNow() {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const timer = window.setInterval(() => setNow(Date.now()), 1000); return () => window.clearInterval(timer); }, []);
  return now;
}
function until(ms: number) {
  if (ms <= 0) return "now";
  const total = Math.floor(ms / 60000), days = Math.floor(total / 1440), hours = Math.floor(total / 60) % 24;
  return days ? `in ${days} d ${hours} h` : hours ? `in ${hours} h ${total % 60} min` : total ? `in ${total} min` : "in under a minute";
}

function Sky({ pass, name, zone, place, craft, data }: { pass: Pass; name: string; zone?: string; place: string; craft: string; data: Result }) {
  const [view, setView] = useState<"sky" | "space">("sky");
  const { path } = pass;
  // Start a little before the satellite rises above the lowest useful angle.
  const play = usePlayback(path.utc.length, { seconds: 16 });
  const now = play.index;
  const station = craft === "iss" || craft === "tiangong";
  const model = useMemo(() => craft === "iss" || craft === "tiangong" || craft === "hubble" ? targetModel(craft, "behind") : SATELLITE, [craft]);
  const colors = useMemo(() => path.seen.map((seen, index) => seen ? SEEN : path.sunlit[index] ? LIT : DARK), [path]);
  const above = useMemo(() => path.elevation_deg.map((value, index) => ({ value, index })).filter(({ value }) => value >= 0), [path]);
  const dome = useMemo(() => path.azimuth_deg.map((azimuth, index) => spot(azimuth, Math.max(0, path.elevation_deg[index]))), [path]);
  const [first, last] = [above[0].index, above[above.length - 1].index];
  const up = path.elevation_deg[now] > 0;
  const state = !up ? "Below the horizon" : path.seen[now] ? "Shining in sunlight" : path.sunlit[now] ? path.dark_sky[now] ? "Too low to see well" : "Lost in the bright sky" : "Dark, in the Earth’s shadow";
  const time = new Date(path.utc[now]).toLocaleTimeString("en-GB", { timeZone: zone, hour: "2-digit", minute: "2-digit", second: "2-digit" });
  const lookAt = (pass.peak_azimuth_deg + 180) % 360;
  const overlay = <Readout items={[["Local time", time], ["Look toward", up ? wind(path.azimuth_deg[now]) : "—"], ["Height in the sky", up ? `${plain(path.elevation_deg[now])}°` : "—"], ["Distance", `${plain(path.distance_km[now])} km`], ["", state]]} />;
  const trail = { points: view === "sky" ? dome.slice(first, last + 1) : path.position_km, colors: view === "sky" ? colors.slice(first, last + 1) : colors };
  const at = sampleAt(view === "sky" ? dome : path.position_km, play.frame);
  const legend = [{ name: "You can see it", color: SEEN }, { name: "Sunlit, but too low or the sky is bright", color: LIT }, { name: "In shadow, not visible", color: DARK }].map((item) => ({ ...item, points: [] }));
  const fit = useMemo(() => [...path.position_km, data.station_km], [path, data]);
  return <section className="stage">
    <header><h2>{view === "sky" ? `The sky above ${place}` : "The same pass from space"}</h2><Choice label="View" value={view} onChange={setView} options={[["sky", "Your sky"], ["space", "From space"]]} /></header>
    {view === "sky"
      ? <SpaceScene key="sky" label={`Dome of the sky with the path of ${name}`} frame={play.frame} tall azimuth={90 - lookAt} elevation={24} fit={[...ring(0), [0, 0, 1000]]} zoom={0.84} scaleBar={false}
          tracks={[...legend, { name: "Horizon", points: ring(0), color: "#7f8cb0", width: 2, legend: false }, ...[30, 60].map((value) => ({ name: `${value}°`, points: ring(value), color: "#3c486a", width: 1, legend: false })),
            ...[0, 90].map((value) => ({ name: "Meridian", points: Array.from({ length: 37 }, (_, index) => spot(value, index * 5)), color: "#2c3654", width: 1, legend: false })),
            { name: "Path", points: trail.points, colors: trail.colors, color: SEEN, width: 5, legend: false }, ...(up ? [{ name: "Look", points: [[0, 0, 0], at], color: "#ffffff", width: 1.2, dash: [3, 5], legend: false }] : [])]}
          markers={[{ name: "You", at: [0, 0, 0], color: "#ffffff", shape: "diamond" }, ...["North", "East", "South", "West"].map((label, index) => ({ name: label, at: spot(index * 90, 0, 1060), color: "#c8d2ea" })), { name: "Straight up", at: [0, 0, 1000], color: "#7f8cb0" }, { name: "30° up", at: spot(lookAt + 62, 30), color: "#53618a" }]}
          movers={up ? [{ name, points: dome, color: colors[now], ship: true, onboard: false }] : []}
          overlay={overlay} note="The dome is the sky around you, seen from outside. Your outstretched fist covers about 10°." />
      : <SpaceScene key="space" label={`${name} passing over ${place}`} frame={play.frame} tall azimuth={Math.atan2(data.station_km[1], data.station_km[0]) * 180 / Math.PI - 40} elevation={22} fit={fit} closeUp centerOnBody={false}
          body={{ name: "Earth", radius: 6378.137, texture: "earth", rotation: [1, 0, 0, 0, 1, 0, 0, 0, 1], light: pass.sun_direction }}
          tracks={[...legend, { name: "Path", points: trail.points, colors: trail.colors, color: SEEN, width: 3.4, legend: false }, ...(up ? [{ name: "Line of sight", points: [data.station_km, at], color: "#ffffff", width: 1.2, dash: [3, 5], legend: false }] : [])]}
          markers={[{ name: place, at: data.station_km, color: "#ffb35c", shape: "diamond" }]} movers={[{ name, points: path.position_km, color: SEEN, model, pixels: station ? 96 : 72, chase: true }]}
          overlay={overlay} note="Day and night are where they will be at that moment. The satellite is drawn far larger than life." />}
    <PlaybackBar play={play} name="pass" label={time} />
  </section>;
}

function LiveMap({ data, now, place, latitude, longitude, zone }: { data: Result; now: number; place: string; latitude: number; longitude: number; zone?: string }) {
  const minute = (now - Date.parse(data.start_utc)) / 60000;
  const total = data.track.longitude_deg.length - 1;
  const [ahead, setAhead] = useState(0);
  const from = Math.max(0, Math.min(total, minute + ahead));
  const whole = Math.floor(from), next = Math.min(total, whole + 1), share = from - whole;
  const mix = (values: number[]) => Math.abs(values[next] - values[whole]) > 180 ? values[whole] : values[whole] + share * (values[next] - values[whole]);
  const here = [mix(data.track.longitude_deg), mix(data.track.latitude_deg)];
  const stop = Math.min(total, whole + Math.round(data.orbit.period_min * 2));
  const past = Math.max(0, whole - Math.round(data.orbit.period_min / 3));
  return <section className="stage">
    <header><h2>{ahead ? "Where it will be" : data.live_data ? "Where it is right now" : "Where it would be"}</h2><ExpandButton /></header>
    <SurfaceMap label={`World map with the position of ${data.satellite}`}>{({ x, y, line }) => {
      const [sx, sy] = [x(here[0]), y(here[1])], [cx, cy] = [x(longitude), y(latitude)];
      return <>
        <path d={line(data.track.longitude_deg.slice(whole, stop + 1), data.track.latitude_deg.slice(whole, stop + 1))} className="map-track" />
        <path d={line(data.track.longitude_deg.slice(past, whole + 1), data.track.latitude_deg.slice(past, whole + 1))} className="map-flown" />
        <path d={`M${cx},${cy - 8}l7,8l-7,8l-7,-8Z`} className="map-station" /><text x={cx + 12} y={cy + 5} className="map-label">{place}</text>
        <circle cx={sx} cy={sy} r={15} className="map-halo" /><circle cx={sx} cy={sy} r={6} className="map-ship" />
      </>;
    }}</SurfaceMap>
    <div className="playback"><span className="live-dot" data-live={!ahead || undefined}>{ahead ? `+${Math.floor(ahead / 60)} h ${String(ahead % 60).padStart(2, "0")} min` : "Live"}</span>
      <div className="playback-track"><input type="range" min={0} max={Math.max(0, Math.floor(total - minute - 1))} step={1} value={ahead} onChange={(event) => setAhead(Number(event.target.value))} aria-label="Time from now" aria-valuetext={`${ahead} minutes from now`} /></div>
      <output className="playback-label">{new Date(now + ahead * 60000).toLocaleTimeString("en-GB", { timeZone: zone, hour: "2-digit", minute: "2-digit" })}</output>
      {ahead ? <button type="button" className="scene-button wide" onClick={() => setAhead(0)}>Now</button> : null}</div>
    <div className="stage-caption"><p>White is the next two laps. The Earth turns while the satellite goes around, so each lap crosses {plain(data.orbit.westward_shift_deg)}° further west. Map: NASA Blue Marble.</p></div>
  </section>;
}

function Results({ data, values }: { data: Result; values: LabValues }) {
  const now = useNow();
  const city = CITIES.find((item) => item.name === values.city);
  const place = city?.name ?? "your place", zone = city?.zone;
  const upcoming = data.passes.filter((pass) => Date.parse(pass.end_utc) > now);
  const nextSeen = upcoming.find((pass) => pass.visible);
  const [onlySeen, setOnlySeen] = useState<"all" | "seen">(data.visible_count ? "seen" : "all");
  const [chosen, setChosen] = useState<string | null>(null);
  const list = upcoming.filter((pass) => onlySeen === "all" || pass.visible);
  const pass = data.passes.find((item) => item.start_utc === chosen) ?? nextSeen ?? upcoming[0];
  const own = !data.live_data, name = data.satellite;
  const clock = (iso: string) => new Date(iso).toLocaleTimeString("en-GB", { timeZone: zone, hour: "2-digit", minute: "2-digit" });
  const date = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { timeZone: zone, weekday: "short", day: "numeric", month: "short" });
  const daily = data.passes.length / data.days;
  return <>
    {own ? <Takeaway tone={data.passes.length ? "good" : "warn"} title={data.passes.length ? `About ${plain(daily, 1)} passes a day, ${plain(data.contact_minutes_per_day)} minutes of contact` : "This satellite never comes into view here"}>
      {data.passes.length ? <>A ground station near {place} could talk to it only during these passes. The exact times are an example, because your satellite has no real launch date yet.</> : <>An orbit tilted by {plain(data.orbit.inclination_deg)}° only passes between {plain(Math.min(data.orbit.inclination_deg, 180 - data.orbit.inclination_deg))}° north and south, and is seen a little beyond that. Tilt it more, raise it, or accept lower passes.</>}
    </Takeaway> : nextSeen?.visible ? <Takeaway tone="good" title={`Look up on ${date(nextSeen.visible.start_utc)} at ${clock(nextSeen.visible.start_utc)}`}>
      From {place}, the {name.replace(/^The /, "")} becomes visible toward the {wind(nextSeen.path.azimuth_deg[Math.max(0, nextSeen.path.seen.indexOf(true))])} and shines for about {minutes(nextSeen.visible.duration_s)}. It climbs to {plain(nextSeen.visible.peak_elevation_deg)}° above the horizon{nextSeen.visible.fades_into_shadow ? ", then fades as it enters the Earth’s shadow" : ""}. That is {until(Date.parse(nextSeen.visible.start_utc) - now)}.
    </Takeaway> : <Takeaway tone="warn" title={data.passes.length ? `No pass you can see in the next ${plain(data.days)} days` : `It never rises high enough over ${place}`}>
      {data.passes.length ? <>It does fly over {plain(data.passes.length)} times, but always in daylight or inside the Earth’s shadow. To see it by eye you need a dark sky while the satellite is still in sunlight, shortly after dusk or before dawn.</> : <>Its orbit is tilted by {plain(data.orbit.inclination_deg)}°, and none of its passes here climbs above your limit. Try another satellite or a lower limit under “More settings”.</>}
    </Takeaway>}
    {pass ? <Sky key={pass.start_utc} pass={pass} name={name} zone={zone} place={place} data={data} craft={String(values.satellite)} /> : null}
    {data.passes.length ? <section className="panel pass-panel"><header><h2>{own ? "Example passes" : "Next passes"}</h2>{data.visible_count ? <Choice label="Passes" value={onlySeen} onChange={setOnlySeen} options={[["seen", "Visible by eye"], ["all", "All passes"]]} /> : null}</header>
      {list.length ? <ul className="pass-list">{list.slice(0, 24).map((item) => { const Icon = ICON[item.reason]; return <li key={item.start_utc}><button type="button" aria-pressed={item === pass} onClick={() => setChosen(item.start_utc)}>
        <span className="pass-when"><strong>{clock(item.visible?.start_utc ?? item.start_utc)}</strong><small>{date(item.visible?.start_utc ?? item.start_utc)}</small></span>
        <span><strong>{plain((item.visible?.duration_s ?? item.duration_s) / 60, 1)} min</strong><small>{item.visible ? "visible" : "above the horizon limit"}</small></span>
        <span><strong>{plain(item.visible?.peak_elevation_deg ?? item.peak_elevation_deg)}°</strong><small>highest point</small></span>
        <span><strong>{wind(item.start_azimuth_deg)} to {wind(item.end_azimuth_deg)}</strong><small>direction</small></span>
        <span className={`pass-reason ${item.reason}`}><Icon size={17} aria-hidden="true" />{REASON[item.reason]}</span>
      </button></li>; })}</ul> : <p className="notice">No visible pass is left in this period. Show all passes, or calculate again.</p>}
      <p className="chart-note">Times are local to {city ? city.name : "this computer"}. Choose a pass to see it above.</p></section> : null}
    <LiveMap data={data} now={now} place={place} latitude={city?.latitude ?? Number(values.latitude)} longitude={city?.longitude ?? Number(values.longitude)} zone={zone} />
    <Stats items={[
      { label: "One lap", value: plain(data.orbit.period_min, 1), unit: "min", note: `${plain(1440 / data.orbit.period_min, 1)} laps a day` },
      { label: "Height", value: plain(data.orbit.height_km), unit: "km" },
      { label: "Contact time", value: plain(data.contact_minutes_per_day), unit: "min a day", note: "For a radio station at this place" },
      own ? { label: "Orbit tilt", value: plain(data.orbit.inclination_deg, 1), unit: "°" } : { label: "Orbit data", value: plain(Math.abs(data.data.age_days) * 24), unit: "hours old", note: "From CelesTrak" },
    ]} />
  </>;
}

const payload = (v: LabValues) => {
  const city = CITIES.find((item) => item.name === v.city);
  return { satellite: v.satellite, latitude_deg: city?.latitude ?? v.latitude, longitude_deg: city?.longitude ?? v.longitude, minimum_elevation_deg: v.lowest, days: v.days, orbit_height_km: v.height, orbit_tilt_deg: v.tilt };
};
const still = () => () => undefined;

export function SatellitePassesLab() {
  // The time zone is only known in the browser, so the form waits for it.
  const zone = useSyncExternalStore(still, () => Intl.DateTimeFormat().resolvedOptions().timeZone, () => null);
  if (zone === null) return <div className="panel lab-loading" role="status"><div className="orbit-loader"><i /><i /></div><h2>Looking up the sky…</h2></div>;
  const city = likelyCity(zone);
  const own = (v: LabValues) => v.satellite === "own", custom = (v: LabValues) => v.city === "custom";
  return <Lab<Result> path="ground-tracks/passes" action="Find passes" waiting="Following the satellite…" payload={payload}
    defaults={{ satellite: "iss", city: city.name, latitude: city.latitude, longitude: city.longitude, lowest: 10, days: 5, height: 550, tilt: 53 }}
    presets={[{ name: "Space Station", values: {} }, { name: "Hubble", values: { satellite: "hubble" } }, { name: "Earth-watching satellite", values: { satellite: "landsat-9" } }, { name: "My own satellite", values: { satellite: "own", days: 3 } }]}
    groups={[
      { title: "What and where", fields: [
        { key: "satellite", label: "Satellite", kind: "select", wide: true, options: [["iss", "International Space Station"], ["tiangong", "Tiangong space station"], ["hubble", "Hubble Space Telescope"], ["landsat-9", "Landsat 9"], ["sentinel-2a", "Sentinel-2A"], ["noaa-20", "NOAA-20 weather satellite"], ["own", "My own satellite"]] },
        { key: "city", label: "Your place", kind: "select", wide: true, options: [...CITIES.map((item) => [item.name, item.name] as [string, string]), ["custom", "Another place…"]] },
        { key: "latitude", label: "Latitude", unit: "° north", min: -90, max: 90, when: custom }, { key: "longitude", label: "Longitude", unit: "° east", min: -180, max: 180, when: custom },
      ] },
      { title: "Your satellite", fields: [{ key: "height", label: "Height", unit: "km", min: 200, max: 5000, when: own, hint: "Counted from the Earth’s radius at the equator. The mean height over the ground is a few km more." }, { key: "tilt", label: "Orbit tilt", unit: "deg", min: 0, max: 180, when: own }] },
      { title: "More settings", advanced: true, fields: [{ key: "days", label: "Days ahead", unit: "days", min: 0.1, max: 10 }, { key: "lowest", label: "Lowest angle", unit: "deg", min: 0, max: 89 }] },
    ]}>{(data, values) => <Results data={data} values={values} />}</Lab>;
}

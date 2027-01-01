"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";
import { useMemo, useState, type ReactNode } from "react";

import { ChartPanel, Compare, day, Lab, plain, Readout, Stats, Takeaway, type Before, type LabResultBase, type LabValues } from "@/components/lab";
import { LineChart, steady } from "@/components/line-chart";
import { PlaybackBar, usePlayback } from "@/components/playback";
import { sampleAt, SpaceScene } from "@/components/space-scene";
import { list, locate, short, span, split, StationPicker } from "@/components/stations";
import { StepText } from "@/components/story";
import { SATELLITE } from "@/lib/craft-models";

type State = "delivered" | "taken" | "lost" | "night";
interface Geometry { offset_s: number[]; track_km: number[][]; look_deg: number[]; distance_km: number[]; left_km: number[][]; right_km: number[][]; strip_km: number[][]; strip_width_km: number }
export interface Chance {
  time_s: number; utc: string; day: number; solar_hour: number; reach_s: number; look_deg: number; elevation_deg: number; sun_deg: number; distance_km: number;
  pixel_m: number; detail_m: number; daylight: boolean; state: State; arrives_s?: number | null; geometry?: Geometry;
}
interface Study { days_with_picture: number[]; longest_wait_days: number[] }
export interface ObservationResult extends LabResultBase {
  chances: Chance[]; days: number; calendar_days: number;
  summary: { days_with_picture: number; longest_wait_days: number; wait_from_s: number; wait_open: boolean; pictures: number; chances: number; chances_in_daylight: number; lost_pictures: number; detail_best_m: number | null; detail_worst_m: number | null; arrival_median_s: number | null; arrival_longest_s: number | null };
  camera: { pixel_m: number; blur_m: number; detail_m: number; limited_by: "mirror" | "pixels"; swath_km: number; mirror_for_pixel_m: number; mirror_for_one_metre_m: number; data_rate_mbit_s: number; picture_s: number; picture_gbit: number };
  orbit: { inclination_deg: number; lap_minutes: number; laps_per_day: number; ground_speed_km_s: number };
  memory: { time_s: number[]; level_gbit: number[]; made_gbit: number; delivered_gbit: number; stored_gbit: number; lost_gbit: number; made_gbit_day: number; room_gbit_day: number; full_share: number };
  stations: { name: string; contact_minutes_per_day: number }[]; place_km: number[];
  looks: Study & { look_deg: number[] }; heights: Study & { height_km: number[]; detail_m: number[] };
  earth_radius_km: number; epoch_utc: string; first_day: string;
}

const REACH = "#7cc4ee", PATH = "#cfec92", SHOT = "#ffd36b";
const STATES: Record<State | "none", string> = { delivered: "Picture on the ground", taken: "Picture still on board", lost: "Lost, the memory was full", night: "In reach only when it is dark", none: "Not in reach" };
const ORDER: State[] = ["delivered", "taken", "lost", "night"];
const hour = (value: number) => `${String(Math.floor(value)).padStart(2, "0")}:${String(Math.floor(value % 1 * 60)).padStart(2, "0")}`;
const metres = (value: number) => value < 10 ? `${plain(value, value < 1 ? 2 : 1)} m` : `${plain(value)} m`;
const place = (values: LabValues) => short(locate(String(values.place)).name);
/** Date of a solar day at the place, counted from the day of the start. */
const dayName = (first: string, index: number) => day(new Date(Date.parse(first) + index * 86400000).toISOString());

export function PicturePass({ data, chance, name }: { data: ObservationResult; chance: Chance; name: string }) {
  const geometry = chance.geometry!, { place_km: site, earth_radius_km: radius } = data;
  const middle = (geometry.offset_s.length - 1) / 2, step = geometry.offset_s[1] - geometry.offset_s[0];
  const holds = useMemo(() => [middle], [middle]);
  const play = usePlayback(geometry.offset_s.length, { seconds: 16, holds });
  const offset = geometry.offset_s[0] + play.frame * step, at = sampleAt(geometry.track_km, play.frame);
  const left = sampleAt(geometry.left_km, play.frame), right = sampleAt(geometry.right_km, play.frame);
  const look = sampleAt(geometry.look_deg.map((value) => [value]), play.frame)[0], distance = sampleAt(geometry.distance_km.map((value) => [value]), play.frame)[0];
  const inReach = Math.abs(offset) < chance.reach_s / 2, shot = Math.abs(offset) < 1.5 * step, done = offset >= 0;
  const view = useMemo(() => {
    const longitude = Math.atan2(site[1], site[0]) * 180 / Math.PI, latitude = Math.asin(site[2] / Math.hypot(...site)) * 180 / Math.PI;
    const low = Math.max(0, Math.round(middle - 9)), high = Math.round(middle + 9);
    return { azimuth: longitude - 38, elevation: Math.max(-60, latitude - 26), fit: [geometry.track_km[low], geometry.track_km[high], geometry.left_km[low], geometry.right_km[high]] };
  }, [geometry, middle, site]);
  const [step4, title, text]: [number, string, ReactNode] = shot && inReach ? [3, "The picture", <>{plain(data.camera.picture_s, 1)} seconds are enough for a strip {plain(geometry.strip_width_km, 1)} km wide. The smallest detail it shows is {metres(chance.detail_m)}.</>]
    : inReach ? [done ? 3 : 2, "In reach", <>{name} lies {plain(look)}° away from straight down. The satellite may look up to {plain(Math.max(chance.look_deg, sampleAt(geometry.look_deg.map((value) => [value]), middle - chance.reach_s / 2 / step)[0]))}° to the side.</>]
    : done ? [4, "Out of reach again", <>{chance.state === "lost" ? "The memory was full, so this picture was lost." : chance.arrives_s != null ? <>The picture is on the ground {span(chance.arrives_s)} after it was taken.</> : "The picture waits in the memory until a station sees the satellite."}</>]
    : [1, "Coming closer", <>The place is still too far to the side. It will be in reach for {plain(chance.reach_s)} seconds.</>];
  return <>
    <SpaceScene label={`The satellite passing ${name}`} frame={play.frame} tall azimuth={view.azimuth} elevation={view.elevation} closeUp centerOnBody={false} fit={view.fit}
      body={{ name: "Earth", radius, texture: "earth" }}
      tracks={[
        { name: "Satellite", points: geometry.track_km, color: PATH, width: 2.4, trail: true },
        { name: "How far to the side it can look", points: geometry.left_km, color: REACH, width: 1.6, dash: [6, 5] }, { name: "Right edge", points: geometry.right_km, color: REACH, width: 1.6, dash: [6, 5], legend: false },
        { name: "Left limit", points: [at, left], color: REACH, width: 1, legend: false }, { name: "Right limit", points: [at, right], color: REACH, width: 1, legend: false },
        ...(inReach ? [{ name: "Line of sight", points: [at, site], color: SHOT, width: shot ? 4 : 2 }] : []),
        ...(done ? [{ name: "Photographed strip", points: geometry.strip_km, color: SHOT, width: 3 }] : []),
      ]}
      movers={[{ name: "Satellite", points: geometry.track_km, color: PATH, model: SATELLITE, pixels: 40, chase: true }]}
      markers={[{ name, at: site, color: "#ffffff", shape: shot && inReach ? "flash" : "diamond" }]}
      overlay={<><StepText step={step4} of={4} title={title}>{text}</StepText><Readout items={[["Side look", `${steady(look, 0)}°`], ["Distance", `${plain(distance)} km`], ["Sun above the horizon", `${plain(chance.sun_deg)}°`]]} /></>}
      note="Heights and distances are to scale. The satellite is drawn far larger than life." />
    <PlaybackBar play={play} name="pass" label={`${offset < 0 ? "−" : "+"}${plain(Math.abs(offset))} s`} events={[{ frame: middle, label: "Picture" }]} />
  </>;
}

/** One square per day. A click opens the picture of that day. */
function Calendar({ data, chosen, choose }: { data: ObservationResult; chosen: number; choose: (index: number) => void }) {
  const cells = useMemo(() => Array.from({ length: data.calendar_days }, (_, index) => {
    const own = data.chances.map((chance, at) => ({ chance, at })).filter((item) => item.chance.day === index);
    const best = ORDER.map((state) => own.find((item) => item.chance.state === state)).find(Boolean);
    return { index, best };
  }), [data]);
  const used = [...ORDER, "none" as const].filter((state) => cells.some((cell) => (cell.best?.chance.state ?? "none") === state));
  return <ChartPanel title="Day by day" note={`Days follow the Sun at the place. ${plain(data.summary.chances_in_daylight)} of ${plain(data.summary.chances)} chances are in daylight.`}>
    <div className="day-grid">{cells.map(({ index, best }) => {
      const state = best?.chance.state ?? "none", label = `${dayName(data.first_day, index)}: ${STATES[state]}`;
      const inner = <><b>{index + 1}</b></>;
      return best?.chance.geometry ? <button key={index} type="button" data-state={state} aria-pressed={best.at === chosen} aria-label={label} title={label} onClick={() => choose(best.at)}>{inner}</button> : <span key={index} data-state={state} title={label} role="img" aria-label={label}>{inner}</span>;
    })}</div>
    <ul className="day-key">{used.map((state) => <li key={state}><i data-state={state} />{STATES[state]}</li>)}</ul>
  </ChartPanel>;
}

/** A car and a bus, cut into squares of the size the camera can tell apart. */
function Sharpness({ data, detail }: { data: ObservationResult; detail: number }) {
  const { camera } = data, wide = 30, tall = 13;
  const things = [{ x: 3.5, y: 7.6, w: 4.5, h: 1.8 }, { x: 13, y: 3, w: 12, h: 2.55 }];
  const size = Math.max(detail, 0.25), columns = Math.ceil(wide / size), rows = Math.ceil(tall / size);
  const overlap = (a: number, b: number, c: number, d: number) => Math.max(0, Math.min(b, d) - Math.max(a, c));
  const cells = Array.from({ length: rows * columns }, (_, index) => {
    const [x, y] = [index % columns * size, Math.floor(index / columns) * size];
    return { x, y, share: things.reduce((sum, item) => sum + overlap(x, x + size, item.x, item.x + item.w) * overlap(y, y + size, item.y, item.y + item.h), 0) / size ** 2 };
  });
  const most = Math.max(camera.pixel_m, camera.blur_m);
  return <ChartPanel title="How sharp is it?" note={camera.limited_by === "mirror" ? `The mirror is the limit here. One of ${plain(camera.mirror_for_pixel_m * 100)} cm would be as sharp as the pixels.` : "The pixels are the limit here. A longer focal length or smaller pixels would show more."}>
    <svg className="sharpness" viewBox={`0 0 ${wide} ${tall}`} role="img" aria-label={`A car and a bus in squares of ${metres(detail)}`}>
      <rect width={wide} height={tall} className="sharpness-road" />
      {cells.filter((cell) => cell.share > 0.01).map((cell) => <rect key={`${cell.x},${cell.y}`} x={cell.x} y={cell.y} width={size * 1.01} height={size * 1.01} className="sharpness-cell" style={{ opacity: cell.share }} />)}
      {things.map((item) => <rect key={item.x} x={item.x} y={item.y} width={item.w} height={item.h} className="sharpness-true" />)}
    </svg>
    <p className="sharpness-key">A car and a bus from above. The lines show their true size, the squares what the camera records at {metres(detail)}.</p>
    <ul className="budget">{([["One pixel covers", camera.pixel_m, "Set by focal length, pixel size and height"], ["The mirror blurs", camera.blur_m, "Set by mirror width and height"]] as const).map(([name, value, note]) => <li key={name}><span>{name}<small>{note}</small></span><i><b style={{ width: `${value / most * 100}%` }} /></i><strong>{metres(value)}</strong></li>)}</ul>
  </ChartPanel>;
}

function Memory({ data, capacity, chance }: { data: ObservationResult; capacity: number; chance?: Chance }) {
  const { memory } = data;
  const view = useMemo(() => {
    const total = memory.time_s[memory.time_s.length - 1], start = Math.min(Math.max(0, (chance?.time_s ?? 0) - 43200), Math.max(0, total - 2 * 86400)), end = start + 2 * 86400;
    const inside = memory.time_s.map((time, index) => ({ time, level: memory.level_gbit[index] })).filter((item) => item.time >= start && item.time <= end);
    return { x: inside.map((item) => item.time / 86400 + 1), series: [{ name: "Data on board", values: inside.map((item) => item.level), slot: 1 as const, area: true }] };
  }, [memory, chance]);
  const full = useMemo(() => [{ value: capacity, label: "Full" }], [capacity]);
  const parts: [string, number, string][] = [["Sent to the ground", memory.delivered_gbit, "var(--s1)"], ["Still on board", memory.stored_gbit, "var(--s2)"], ["Lost", memory.lost_gbit, "var(--s3)"]];
  return <ChartPanel title="Is there room in the memory?" note={`Two days around the chosen picture. The camera makes ${plain(memory.made_gbit_day)} Gbit a day, and the stations could take ${plain(memory.room_gbit_day)} Gbit a day.`}>
    <LineChart title="Data on board" x={view.x} series={view.series} xLabel="Day of the study" unit="Gbit" zero digits={0} limits={full} cursor={chance ? chance.time_s / 86400 + 1 : undefined} formatX={(value) => `Day ${Math.floor(value)}, ${hour(value % 1 * 24)} UTC`} />
    <div className="share-bar" role="img" aria-label={parts.map(([name, value]) => `${name} ${plain(value / memory.made_gbit * 100)} percent`).join(", ")}>{parts.filter(([, value]) => value > 0).map(([name, value, color]) => <i key={name} style={{ flexGrow: value / memory.made_gbit, background: color }} />)}</div>
    <ul className="day-key">{parts.map(([name, value, color]) => <li key={name}><i style={{ background: color }} />{name}: {plain(value / memory.made_gbit * 100, value && value / memory.made_gbit < 0.1 ? 1 : 0)}%</li>)}</ul>
  </ChartPanel>;
}

function Results({ data, values, change, before }: { data: ObservationResult; values: LabValues; change: (next: LabValues) => void; before: Before<ObservationResult> | null }) {
  const { summary, camera, orbit, memory, heights, looks } = data, name = place(values);
  const open = useMemo(() => data.chances.map((chance, index) => ({ chance, index })).filter((item) => item.chance.geometry), [data]);
  const [picked, setPicked] = useState(0);
  const at = Math.min(picked, Math.max(0, open.length - 1)), current = open[at];
  const charts = useMemo(() => ({
    looks: [{ name: "Days with a picture", values: looks.days_with_picture, slot: 1 as const }],
    heights: [{ name: "Days with a picture", values: heights.days_with_picture, slot: 1 as const }],
  }), [looks, heights]);
  const best = heights.days_with_picture.reduce((top, value, index) => value > heights.days_with_picture[top] || (value === heights.days_with_picture[top] && heights.longest_wait_days[index] < heights.longest_wait_days[top]) ? index : top, 0);
  const height = Number(values.altitude_km), most = Math.max(...heights.days_with_picture, 1);
  const good = summary.days_with_picture > 0, loops = Math.abs(orbit.laps_per_day - Math.round(orbit.laps_per_day)) < 0.03;
  return <>
    <Takeaway tone={good && !summary.lost_pictures ? "good" : "warn"} title={good ? `It can photograph ${name} on ${plain(summary.days_with_picture)} of ${plain(data.days)} days` : summary.lost_pictures ? "Every picture is lost" : `It never gets a picture of ${name}`}>
      {good ? <>The longest wait is {plain(summary.longest_wait_days, 1)} days. The pictures show details of {metres(summary.detail_best_m!)}{summary.detail_worst_m! - summary.detail_best_m! > 0.05 ? <> to {metres(summary.detail_worst_m!)}</> : null}{summary.arrival_median_s !== null ? <>, and usually reach the ground after {span(summary.arrival_median_s)}</> : <>, but no station ever receives them</>}. </>
        : summary.lost_pictures ? <>The satellite passes on time, but its memory is already full. </>
        : summary.chances ? <>It comes into reach {plain(summary.chances)} times, but only when the Sun is too low. </>
        : loops ? <>At this height it flies almost exactly {plain(Math.round(orbit.laps_per_day))} laps a day. It repeats the same lines over the ground, and {name} lies between them. </>
        : <>The place is never close enough to its path. Let it look further to the side. </>}
      {good && summary.lost_pictures ? <>{plain(summary.lost_pictures)} more pictures were lost because the memory was full. </> : null}
      Clouds are not counted.
    </Takeaway>
    {before ? <Compare changes={before.changes} rows={[
      { label: "Days with a picture", was: before.result.summary.days_with_picture, now: summary.days_with_picture, show: (value) => plain(value), more: "better" },
      { label: "Longest wait", was: before.result.summary.longest_wait_days, now: summary.longest_wait_days, show: (value) => `${plain(value, 1)} days`, more: "worse" },
      { label: "Smallest detail, straight down", was: before.result.camera.detail_m, now: camera.detail_m, show: metres, more: "worse" },
      { label: "Data lost", was: before.result.memory.lost_gbit / before.result.memory.made_gbit * 100, now: memory.lost_gbit / memory.made_gbit * 100, show: (value) => `${plain(value)}%`, more: "worse" },
    ]} /> : null}
    <section className="stage">
      <header><h2>{current ? `${dayName(data.first_day, current.chance.day)}, ${hour(current.chance.solar_hour)} by the Sun` : `No daylight pass of ${name}`}</h2>
        {open.length > 1 ? <div className="picture-steps"><button type="button" onClick={() => setPicked(Math.max(0, at - 1))} disabled={at === 0} aria-label="Picture before"><ChevronLeft size={18} /></button><span>Picture {at + 1} of {open.length}</span><button type="button" onClick={() => setPicked(Math.min(open.length - 1, at + 1))} disabled={at === open.length - 1} aria-label="Next picture"><ChevronRight size={18} /></button></div> : null}
      </header>
      {current ? <PicturePass key={current.chance.time_s} data={data} chance={current.chance} name={name} /> : <p className="stage-message">There is nothing to show. Change the height, the side look or the crossing time.</p>}
    </section>
    <Stats items={[
      { label: "Smallest detail", value: metres(camera.detail_m), note: `Straight down. The strip is ${plain(camera.swath_km, 1)} km wide` },
      { label: "Longest wait", value: plain(summary.longest_wait_days, 1), unit: "days", note: summary.wait_open ? "May go on outside the study" : "Between two pictures" },
      { label: "Picture on the ground", value: summary.arrival_median_s === null ? "never" : span(summary.arrival_median_s), note: summary.arrival_longest_s === null ? "No station gets it" : `${span(summary.arrival_longest_s)} at worst` },
      { label: "Laps per day", value: plain(orbit.laps_per_day, 2), note: `${plain(orbit.lap_minutes)} minutes each, tilt ${plain(orbit.inclination_deg, 1)}°` },
    ]} />
    <Calendar data={data} chosen={current?.index ?? -1} choose={(index) => setPicked(open.findIndex((item) => item.index === index))} />
    <div className="chart-pair">
      <Sharpness data={data} detail={current?.chance.detail_m ?? camera.detail_m} />
      <Memory data={data} capacity={Number(values.memory_gbit)} chance={current?.chance} />
    </div>
    <div className="chart-pair">
      <ChartPanel title="Look further to the side" note="A satellite that can turn further reaches its place more often. The picture gets less sharp, because the place is farther away and seen at an angle.">
        <LineChart title="Days with a picture, by side look" x={looks.look_deg} series={charts.looks} xLabel="Side look in degrees" unit="days" zero digits={0} yMax={Math.min(Math.ceil(data.days), Math.max(...looks.days_with_picture, 1) * 1.15)} cursor={Number(values.max_look_deg)} formatX={(value) => `${plain(value, 1)}°`} />
      </ChartPanel>
      <ChartPanel title="Fly higher or lower" action={height !== heights.height_km[best] && heights.days_with_picture[best] > summary.days_with_picture ? <button type="button" className="button secondary" onClick={() => change({ altitude_km: heights.height_km[best] })}>Use the best height</button> : undefined}
        note="The height sets how many laps fit into a day. If the number is whole, the satellite flies the same lines every day and misses everything between them.">
        <LineChart title="Days with a picture, by height" x={heights.height_km} series={charts.heights} xLabel="Height in km" unit="days" zero digits={0} yMax={most * 1.15} cursor={height >= 400 && height <= 800 ? height : undefined} formatX={(value) => `${plain(value)} km`} />
      </ChartPanel>
    </div>
    {data.stations.length ? <p className="lab-aside">Contact per day: {list(data.stations.map((station) => `${short(station.name)} ${plain(station.contact_minutes_per_day)} minutes`))}.</p> : null}
  </>;
}

const payload = (v: LabValues) => {
  const spot = (entry: string) => { const item = locate(entry); return { name: item.name, latitude_deg: item.latitude, longitude_deg: item.longitude }; };
  const { place: target, stations, epoch, lowest, daytime, ...rest } = v;
  return { ...rest, northbound: daytime === "north", epoch_utc: `${epoch}T00:00:00Z`, place: spot(String(target)), stations: split(stations).map((entry) => ({ ...spot(entry), minimum_elevation_deg: lowest })) };
};

export function EarthObservationLab() {
  return <Lab<ObservationResult> path="earth-observation/analyze" action="Plan the pictures" waiting="Following the satellite…" payload={payload}
    defaults={{ place: "Istanbul", altitude_km: 510, crossing_hour: 10.5, max_look_deg: 30, days: 30, epoch: "2027-06-01", focal_length_m: 3.6, aperture_m: 0.35, pixel_um: 6.5, pixels_across: 8000, bits_per_pixel: 12, stations: "Istanbul|Svalbard, Norway", lowest: 10, memory_gbit: 1000, downlink_mbit_s: 300, other_minutes: 1.5, strip_km: 20, lowest_sun_deg: 15, daytime: "south", start_position_deg: 0 }}
    presets={[
      { name: "A camera over Istanbul", values: {} },
      { name: "Look further to the side", values: { max_look_deg: 45 } },
      { name: "15 laps a day", values: { altitude_km: 560 } },
      { name: "Only a station in Istanbul", values: { stations: "Istanbul" } },
      { name: "A tiny camera", values: { focal_length_m: 0.6, aperture_m: 0.09, pixel_um: 3.5, pixels_across: 4000 } },
    ]}
    groups={[
      { title: "The place", picker: (values, change) => <StationPicker values={values} change={change} most={1} field="place" />, fields: [] },
      { title: "Orbit", fields: [
        { key: "altitude_km", label: "Height", unit: "km", min: 300, max: 1500 }, { key: "crossing_hour", label: "Crossing time", unit: "h", min: 0, max: 24, hint: "10.5 is half past ten" },
        { key: "max_look_deg", label: "Side look", unit: "°", min: 1, max: 60, wide: true },
      ] },
      { title: "Camera", fields: [
        { key: "focal_length_m", label: "Focal length", unit: "m", min: 0.01, max: 50 }, { key: "aperture_m", label: "Mirror width", unit: "m", min: 0.005, max: 10 },
        { key: "pixel_um", label: "Pixel size", unit: "µm", min: 0.5, max: 100 }, { key: "pixels_across", label: "Pixels across", min: 10, max: 200000 },
      ] },
      { title: "Stations", picker: (values, change) => <StationPicker values={values} change={change} />, fields: [] },
      { title: "Data", advanced: true, fields: [
        { key: "memory_gbit", label: "Memory", unit: "Gbit", min: 0.1, max: 1000000 }, { key: "downlink_mbit_s", label: "Download speed", unit: "Mbit/s", min: 0.001, max: 100000 },
        { key: "other_minutes", label: "Other pictures per lap", unit: "min", min: 0, max: 40 }, { key: "bits_per_pixel", label: "Bits per pixel", unit: "bit", min: 0.1, max: 200 },
        { key: "strip_km", label: "Length of the picture", unit: "km", min: 1, max: 2000 }, { key: "lowest", label: "Lowest angle at stations", unit: "°", min: 0, max: 80 },
      ] },
      { title: "Study", advanced: true, fields: [
        { key: "epoch", label: "Start", kind: "date" }, { key: "days", label: "Days", min: 1, max: 90 }, { key: "lowest_sun_deg", label: "Lowest Sun", unit: "°", min: -5, max: 80 },
        { key: "daytime", label: "Flies by day toward", kind: "select", options: [["south", "South"], ["north", "North"]] }, { key: "start_position_deg", label: "Start on the lap", unit: "°", min: 0, max: 360 },
      ] },
    ]}>{(data, values, change, before) => <Results data={data} values={values} change={change} before={before} />}</Lab>;
}

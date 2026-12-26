"use client";

import { useEffect, useMemo, useState, type PointerEvent } from "react";
import { Plus, X } from "lucide-react";

import { ExpandButton } from "@/components/expand-button";
import { Choice, Lab, plain, Readout, Stats, Takeaway, type LabResultBase, type LabValues } from "@/components/lab";
import { PlaybackBar, usePlayback } from "@/components/playback";
import { SpaceScene } from "@/components/space-scene";
import { SurfaceMap } from "@/components/surface-map";
import { calculate } from "@/lib/api";
import { CITIES, REMOTE_PLACES } from "@/lib/cities";
import { SATELLITE } from "@/lib/craft-models";

interface Station { name: string; latitude_deg: number; longitude_deg: number; position_km: number[]; circle: { longitude_deg: number[]; latitude_deg: number[] } | null; passes: { start_s: number; end_s: number; peak_elevation_deg: number }[] }
interface Network { stations: number[]; merged_windows: [number, number][]; total_access_s: number; availability_fraction: number; overlap_s: number; longest_gap_s: number; longest_gap: { start_s: number; end_s: number; open: boolean } | null }
interface Result extends LabResultBase {
  stations: Station[]; networks: Network[]; duration_s: number; period_s: number; epoch_utc: string;
  track: { elapsed_s: number[]; longitude_deg: number[]; latitude_deg: number[]; position_km: number[][]; earth_angle_deg: number[] };
}
interface Sites extends LabResultBase {
  latitude_deg: number[]; longitude_deg: number[]; cell_deg: number; longest_gap_s: number[][]; current_longest_gap_s: number;
  candidates: { name: string; longest_gap_s: number }[];
}
type View = "map" | "space" | "best";

const MOST = 6, CONTACT = "#cfec92", SILENCE = "#ffb35c";
const PLACES = [...CITIES, ...REMOTE_PLACES];
const degrees = (value: number, [plus, minus]: [string, string]) => `${plain(Math.abs(value), 1)}° ${value >= 0 ? plus : minus}`;
const spot = (latitude: number, longitude: number) => `${degrees(latitude, ["N", "S"])}, ${degrees(longitude, ["E", "W"])}`;

/** The chosen stations travel as one text value: city names or "latitude,longitude", divided by "|". */
const split = (value: LabValues[string]) => String(value).split("|").filter(Boolean);
function locate(entry: string) {
  const known = PLACES.find((item) => item.name === entry);
  if (known) return known;
  const [latitude, longitude] = entry.split(",").map(Number);
  return { name: spot(latitude, longitude), latitude, longitude };
}
const span = (seconds: number) => {
  const [value, unit] = seconds < 5400 ? [plain(seconds / 60), "minute"] : [plain(seconds / 3600, 1), "hour"];
  return `${value} ${unit}${value === "1" ? "" : "s"}`;
};
const clock = (seconds: number) => {
  const minutes = Math.floor(seconds / 60);
  return `Day ${Math.floor(minutes / 1440) + 1}, ${String(Math.floor(minutes / 60) % 24).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
};
const list = (names: string[]) => names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
const short = (name: string) => name.split(",")[0].includes("°") ? name : name.split(",")[0];

function StationPicker({ values, change }: { values: LabValues; change: (next: LabValues) => void }) {
  const entries = split(values.stations);
  const save = (next: string[]) => change({ stations: next.join("|") });
  const spare = ["Los Angeles", "Sydney", "Santiago", "Tokyo", "Honolulu", "Cape Town", "Istanbul"].find((name) => !entries.includes(name)) ?? "London";
  return <div className="station-picker">
    {entries.map((entry, index) => {
      const custom = entry.includes(",") && !PLACES.some((item) => item.name === entry);
      const [latitude, longitude] = custom ? entry.split(",") : [];
      const set = (next: string) => save(entries.map((item, at) => at === index ? next : item));
      return <div key={index} className="station-row">
        <select aria-label={`Station ${index + 1}`} value={custom ? "custom" : entry} onChange={(event) => { const now = locate(entry); set(event.target.value === "custom" ? `${now.latitude},${now.longitude}` : event.target.value); }}>
          <optgroup label="Cities">{CITIES.map((item) => <option key={item.name}>{item.name}</option>)}</optgroup>
          <optgroup label="Near the poles">{REMOTE_PLACES.map((item) => <option key={item.name}>{item.name}</option>)}</optgroup>
          <option value="custom">Another place…</option>
        </select>
        <button type="button" onClick={() => save(entries.filter((_, at) => at !== index))} disabled={entries.length === 1} aria-label={`Remove station ${index + 1}`} title="Remove"><X size={16} /></button>
        {custom ? <div className="station-place">
          <label>Latitude, ° north<input type="number" required step="any" min={-90} max={90} value={latitude} onChange={(event) => set(`${event.target.value},${longitude}`)} /></label>
          <label>Longitude, ° east<input type="number" required step="any" min={-180} max={180} value={longitude} onChange={(event) => set(`${latitude},${event.target.value}`)} /></label>
        </div> : null}
      </div>;
    })}
    {entries.length < MOST ? <button type="button" className="station-add" onClick={() => save([...entries, spare])}><Plus size={16} />Add a station</button> : null}
  </div>;
}

/** Contact as coloured strips: one row per station, and all of them together at the bottom. */
function Strips({ data, on, toggle, network, time, seek }: { data: Result; on: boolean[]; toggle: (index: number) => void; network: Network; time: number; seek: (seconds: number) => void }) {
  const total = data.duration_s, gap = network.longest_gap;
  const days = Array.from({ length: Math.ceil(total / 86400) }, (_, index) => index);
  const jump = (event: PointerEvent<SVGSVGElement>) => { const box = event.currentTarget.getBoundingClientRect(); seek(Math.max(0, Math.min(1, (event.clientX - box.left) / box.width)) * total); };
  const strip = (windows: [number, number][], label: string, quiet?: Network["longest_gap"]) => <div className="strip">
    <svg viewBox={`0 0 ${total} 1`} preserveAspectRatio="none" role="img" aria-label={label} onPointerDown={jump}>
      {days.slice(1).map((day) => <path key={day} d={`M${day * 86400} 0V1`} className="strip-day" />)}
      {quiet ? <rect x={quiet.start_s} width={quiet.end_s - quiet.start_s} height={1} className="strip-gap" /> : null}
      {windows.map(([start, end]) => <rect key={start} x={start} width={end - start} height={1} className="strip-contact" />)}
    </svg>
    <i style={{ left: `${time / total * 100}%` }} />
  </div>;
  return <div className="strips">
    <div className="strip-row strip-scale" aria-hidden="true"><span /><div>{days.map((day) => <span key={day} style={{ left: `${day * 86400 / total * 100}%` }}>Day {day + 1}</span>)}</div><span /></div>
    {data.stations.map((station, index) => {
      const own = data.networks.find((item) => item.stations.length === 1 && item.stations[0] === index)!;
      return <div key={index} className="strip-row" data-off={!on[index] || undefined}>
        <label><input type="checkbox" checked={on[index]} onChange={() => toggle(index)} /><span>{short(station.name)}</span></label>
        {strip(own.merged_windows, `Contact of ${station.name}`)}
        <small>{plain(own.total_access_s / 60)} min</small>
      </div>;
    })}
    <div className="strip-row strip-total">
      <strong>All together</strong>{strip(network.merged_windows, "Contact of the whole network", gap)}<small>{plain(network.total_access_s / 60)} min</small>
      {gap ? <button type="button" onClick={() => seek(gap.start_s)}><i />Longest silence: {span(network.longest_gap_s)}, from {clock(gap.start_s)}</button> : null}
    </div>
  </div>;
}

/** The world, coloured by the silence that would remain with one more station at each place. */
function BestPlace({ orbit, lowest, stations, full, left, add }: { orbit: Record<string, unknown>; lowest: number; left: number; stations: { name: string; latitude_deg: number; longitude_deg: number }[]; full: boolean; add: (entry: string) => void }) {
  const [sites, setSites] = useState<{ key: string; data?: Sites; error?: string } | null>(null);
  const [chosen, setChosen] = useState<[number, number] | null>(null);
  const [over, setOver] = useState<[number, number] | null>(null);
  const request = JSON.stringify({ ...orbit, stations, minimum_elevation_deg: lowest, candidates: PLACES.map((item) => ({ name: item.name, latitude_deg: item.latitude, longitude_deg: item.longitude, minimum_elevation_deg: lowest })) });
  useEffect(() => {
    let live = true;
    calculate<Sites>("ground-network/sites", JSON.parse(request))
      .then((data) => { if (live) setSites({ key: request, data }); }, (reason: Error) => { if (live) setSites({ key: request, error: reason.message }); });
    return () => { live = false; };
  }, [request]);
  const data = sites?.data;
  const steps = 7;
  const shades = useMemo(() => {
    if (!data) return null;
    const best = Math.min(...data.longest_gap_s.map((row) => Math.min(...row))), most = data.current_longest_gap_s;
    const bins: [number, number][][] = Array.from({ length: steps }, () => []);
    data.longest_gap_s.forEach((row, y) => row.forEach((value, x) => {
      const gain = most > best ? (most - value) / (most - best) : 0;
      if (gain > 0.02) bins[Math.min(steps - 1, Math.floor(gain * steps))].push([x, y]);
    }));
    return { best, most, bins };
  }, [data]);
  if (sites?.error) return <p className="stage-message" role="alert">{sites.error}</p>;
  if (!data || !shades) return <p className="stage-message" role="status">Trying every place on Earth…</p>;
  const at = ([latitude, longitude]: [number, number]) => data.longest_gap_s[Math.min(data.latitude_deg.length - 1, Math.max(0, Math.floor((latitude + 90) / data.cell_deg)))][Math.min(data.longitude_deg.length - 1, Math.max(0, Math.floor((longitude + 180) / data.cell_deg)))];
  const place = (event: PointerEvent<SVGRectElement>): [number, number] => { const box = event.currentTarget.getBoundingClientRect(); return [90 - (event.clientY - box.top) / box.height * 180, (event.clientX - box.left) / box.width * 360 - 180]; };
  const shown = over ?? chosen, better = data.candidates.filter((item) => item.longest_gap_s < data.current_longest_gap_s - 60).slice(0, 3);
  return <div className="best-place">
    <SurfaceMap label="World map coloured by the longest silence with one more station at each place">{({ x, y, width }) => {
      const half = data.cell_deg / 2;
      return <>
        <rect width={width} height={width / 2} className="map-dim" />
        {shades.bins.map((cells, index) => <path key={index} fill={CONTACT} fillOpacity={0.12 + 0.7 * index / (steps - 1)} d={cells.map(([column, row]) => {
          const [left, right] = [x(data.longitude_deg[column] - half), x(data.longitude_deg[column] + half)], [top, bottom] = [y(data.latitude_deg[row] + half), y(data.latitude_deg[row] - half)];
          return `M${left.toFixed(1)},${top.toFixed(1)}H${right.toFixed(1)}V${bottom.toFixed(1)}H${left.toFixed(1)}Z`;
        }).join("")} />)}
        {stations.map((item, index) => <g key={index}><path d={`M${x(item.longitude_deg)},${y(item.latitude_deg) - 8}l7,8l-7,8l-7,-8Z`} className="map-station" /><text x={x(item.longitude_deg) + 12} y={y(item.latitude_deg) + 5} className="map-label">{short(item.name)}</text></g>)}
        {chosen ? <g className="map-chosen"><circle cx={x(chosen[1])} cy={y(chosen[0])} r={11} /><circle cx={x(chosen[1])} cy={y(chosen[0])} r={2.5} /></g> : null}
        <rect width={width} height={width / 2} fill="transparent" className="map-pick" onPointerMove={(event) => { if (event.pointerType === "mouse") setOver(place(event)); }} onPointerLeave={() => setOver(null)} onClick={(event) => { setChosen(place(event as unknown as PointerEvent<SVGRectElement>)); setOver(null); }} />
      </>;
    }}</SurfaceMap>
    <div className="best-tools">
      <div className="best-key"><span>{span(shades.most)}</span>{shades.bins.map((_, index) => <i key={index} style={{ opacity: 0.12 + 0.7 * index / (steps - 1) }} />)}<span>{span(shades.best)}</span></div>
      <p>{shown ? <><strong>{spot(...shown)}</strong> would leave {span(at(shown))} of silence.</> : "Bright places shorten the longest silence most. Point at the map, or click a place to choose it."}</p>
      {left ? <p>Stations that are switched off are left out here, and also when you add a new one.</p> : null}
      {full ? <p>The network already has {MOST} stations. Remove one to add another.</p> : <div className="best-choices">
        {chosen ? <button type="button" className="chosen" onClick={() => add(`${chosen[0].toFixed(1)},${chosen[1].toFixed(1)}`)}><Plus size={15} />Put a station here</button> : null}
        {better.map((item) => <button type="button" key={item.name} onClick={() => add(item.name)}><Plus size={15} />{short(item.name)}<small>{span(item.longest_gap_s)}</small></button>)}
      </div>}
    </div>
  </div>;
}

function Headline({ data, network, active, tilt }: { data: Result; network: Network; active: number[]; tilt: number }) {
  const days = plain(data.duration_s / 86400, 1), period = days === "1" ? "a day" : `${days} days`;
  const names = active.map((index) => short(data.stations[index].name));
  const find = (chosen: number[]) => data.networks.find((item) => item.stations.join() === chosen.join())!;
  if (!active.length) return <Takeaway tone="warn" title="Nobody is listening">Every station is switched off. Tick at least one of them below the picture.</Takeaway>;
  if (!network.total_access_s) return <Takeaway tone="warn" title="The satellite never comes into view">An orbit tilted by {plain(tilt, 1)}° only passes between {plain(Math.min(tilt, 180 - tilt), 1)}° north and south. Tilt it more, raise it, or move the station closer to the equator.</Takeaway>;
  const daily = `${plain(network.total_access_s / 60 / (data.duration_s / 86400))} minutes a day`;
  if (active.length === 1) return <Takeaway title={`${names[0]} alone hears nothing for up to ${span(network.longest_gap_s)}`}>
    In {period} the satellite rises above {names[0]} {data.stations[active[0]].passes.length} times, for {daily} in all. On all other laps the turning Earth has carried the station away from its path. A second station can fill that silence, if it stands in the right place.
  </Takeaway>;
  const first = find(active.slice(0, 1)), saved = first.longest_gap_s - network.longest_gap_s;
  const shared = network.overlap_s / Math.max(1, network.total_access_s);
  const rest = names.length === 2 ? names[1] : `${["Two", "Three", "Four", "Five"][names.length - 3]} more stations`;
  if (saved < 60) return <Takeaway tone="warn" title={`${rest} ${names.length === 2 ? "does" : "do"} not shorten the longest silence`}>
    It still lasts {span(network.longest_gap_s)}. {shared > 0.4 ? `The stations stand so close together that they see the same passes: ${plain(shared * 100)}% of the contact time is covered twice.` : "The extra contact falls at other times."} Open “Best place” to see where a station would help.
  </Takeaway>;
  return <Takeaway tone="good" title={first.total_access_s ? `${rest} ${names.length === 2 ? "cuts" : "cut"} the longest silence from ${span(first.longest_gap_s)} to ${span(network.longest_gap_s)}` : `${rest} ${names.length === 2 ? "gives" : "give"} the satellite its first contact`}>
    {list(names)} together reach the satellite for {daily}, {plain(network.availability_fraction * 100, 1)}% of the time. {names[0]} alone had {plain(first.total_access_s / 60 / (data.duration_s / 86400))} minutes a day.
  </Takeaway>;
}

function Results({ data, values, change, view, setView }: { data: Result; values: LabValues; change: (next: LabValues) => void; view: View; setView: (view: View) => void }) {
  const [on, setOn] = useState(() => data.stations.map(() => true));
  const active = on.flatMap((yes, index) => yes ? [index] : []);
  const find = (chosen: number[]) => data.networks.find((item) => item.stations.join() === chosen.join())!;
  const network = find(active), { track } = data;
  const play = usePlayback(track.elapsed_s.length, { seconds: Math.max(20, data.duration_s / 86400 * 40) });
  const time = play.frame / (track.elapsed_s.length - 1) * data.duration_s;
  const seek = (seconds: number) => play.seek(seconds / data.duration_s * (track.elapsed_s.length - 1));
  const lap = Math.round(data.period_s / data.duration_s * (track.elapsed_s.length - 1));
  const from = Math.floor(play.frame), next = Math.min(track.elapsed_s.length - 1, from + 1), share = play.frame - from;
  const mix = (series: number[], turn: number) => { let step = series[next] - series[from]; if (Math.abs(step) > turn / 2) step -= Math.sign(step) * turn; return series[from] + share * step; };
  const here = [mix(track.longitude_deg, 360), mix(track.latitude_deg, 1000)];
  const angle = mix(track.earth_angle_deg, 360) * Math.PI / 180, [cos, sin] = [Math.cos(angle), Math.sin(angle)];
  const turned = ([x, y, z]: number[]) => [cos * x - sin * y, sin * x + cos * y, z];
  const hears = (index: number) => on[index] && data.stations[index].passes.some((pass) => pass.start_s <= time && time <= pass.end_s);
  const talking = active.filter(hears);
  const before = network.merged_windows.filter(([, end]) => end <= time).pop()?.[1] ?? 0;
  const at = track.position_km[from].map((value, axis) => value + share * (track.position_km[next][axis] - value));
  const ring = useMemo(() => track.position_km.slice(0, lap + 1), [track, lap]);
  const chosen = split(values.stations);
  const stage = { map: "One satellite, seen from above", space: "The Earth turns below the orbit", best: "Where should the next station stand?" }[view];
  const worth = active.map((index) => ({ index, without: find(active.filter((item) => item !== index)) }));
  return <>
    <Headline data={data} network={network} active={active} tilt={Number(values.inclination_deg)} />
    <section className="stage">
      <header><h2>{stage}</h2><div className="stage-actions"><Choice label="View" value={view} onChange={setView} options={[["map", "Map"], ["space", "From space"], ["best", "Best place"]]} />{view === "space" ? null : <ExpandButton />}</div></header>
      {view === "best" ? <BestPlace orbit={orbitOf(values)} lowest={Number(values.lowest)} stations={active.map((index) => ({ name: data.stations[index].name, latitude_deg: data.stations[index].latitude_deg, longitude_deg: data.stations[index].longitude_deg, minimum_elevation_deg: Number(values.lowest) }))} full={active.length >= MOST} left={data.stations.length - active.length}
        add={(entry) => { setView("map"); change({ stations: [...active.map((index) => chosen[index]), entry].join("|") }); }} />
        : view === "map" ? <SurfaceMap label="World map with the satellite and the ground stations">{({ x, y, line }) => {
          const [sx, sy] = [x(here[0]), y(here[1])];
          const piece = (start: number, stop: number) => line(track.longitude_deg.slice(Math.max(0, start), stop), track.latitude_deg.slice(Math.max(0, start), stop));
          return <>
            <path d={piece(from, from + lap + 1)} className="map-track" /><path d={piece(from - Math.round(lap / 3), from + 1)} className="map-flown" />
            {data.stations.map((station, index) => <g key={index} className="map-antenna" data-off={!on[index] || undefined} data-contact={hears(index) || undefined}>
              {station.circle ? <path d={line(station.circle.longitude_deg, station.circle.latitude_deg)} className="map-circle" /> : null}
              {hears(index) && Math.abs(station.longitude_deg - here[0]) < 180 ? <path d={`M${x(station.longitude_deg)},${y(station.latitude_deg)}L${sx},${sy}`} className="map-link" /> : null}
              <path d={`M${x(station.longitude_deg)},${y(station.latitude_deg) - 8}l7,8l-7,8l-7,-8Z`} className="map-station" />
              <text x={x(station.longitude_deg) + (station.longitude_deg > 140 ? -12 : 12)} y={y(station.latitude_deg) + 5} textAnchor={station.longitude_deg > 140 ? "end" : "start"} className="map-label">{short(station.name)}</text>
            </g>)}
            <circle cx={sx} cy={sy} r={15} className="map-halo" /><circle cx={sx} cy={sy} r={6} className="map-ship" />
          </>;
        }}</SurfaceMap>
        : <SpaceScene label="The satellite's orbit with the turning Earth and the ground stations" frame={play.frame} tall azimuth={-60} elevation={26} fit={ring}
          body={{ name: "Earth", radius: 6378.137, texture: "earth", rotation: [cos, -sin, 0, sin, cos, 0, 0, 0, 1] }}
          tracks={[{ name: "Orbit", points: ring, color: "#aebbd8", width: 2 }, ...talking.map((index) => ({ name: "In contact", points: [turned(data.stations[index].position_km), at], color: CONTACT, width: 2.4, legend: false }))]}
          markers={data.stations.flatMap((station, index) => on[index] ? [{ name: short(station.name), at: turned(station.position_km), color: hears(index) ? CONTACT : SILENCE, shape: "diamond" as const }] : [])}
          movers={[{ name: "Satellite", points: track.position_km, color: talking.length ? CONTACT : "#ffffff", model: SATELLITE, pixels: 72, chase: true }]}
          overlay={<Readout items={[["Time", clock(time)], [talking.length ? "In contact with" : "Silent for", talking.length ? list(talking.map((index) => short(data.stations[index].name))) : span(time - before)]]} />}
          note="Orbit and Earth are to scale; the satellite is drawn far larger than life. Watch the stations ride around with the Earth." />}
      {view === "best" ? null : <>
        <PlaybackBar play={play} name="satellite" label={clock(time)} />
        {view === "map" ? <p className="contact-now" data-contact={talking.length > 0 || undefined}><i />{talking.length ? `In contact with ${list(talking.map((index) => short(data.stations[index].name)))}` : active.length ? `Silent for ${span(time - before)}` : "Every station is switched off"}</p> : null}
        <Strips data={data} on={on} toggle={(index) => setOn(on.map((yes, item) => item === index ? !yes : yes))} network={network} time={time} seek={seek} />
      </>}
      {view === "map" ? <div className="stage-caption"><p>{data.stations[0].circle ? "While the satellite is inside a circle, that station can talk to it. " : "This orbit is stretched, so the reach of a station changes with the height and no circle is drawn. "}White is the next lap. Map: NASA Blue Marble.</p></div> : null}
    </section>
    {worth.length > 1 ? <section className="panel station-worth"><h2>What each station is worth</h2>
      <ul>{worth.map(({ index, without }) => {
        const minutes = (network.total_access_s - without.total_access_s) / 60, longer = without.longest_gap_s - network.longest_gap_s;
        return <li key={index}><strong>{short(data.stations[index].name)}</strong><span>{minutes < 0.5 ? "adds no contact time" : `adds ${plain(minutes)} minutes of contact`}</span><span>{longer < 60 ? "without it, the longest silence stays the same" : `without it, the longest silence grows to ${span(without.longest_gap_s)}`}</span></li>;
      })}</ul>
      <p className="chart-note">Minutes that another station covers at the same time do not count here.</p></section> : null}
    <Stats items={[
      { label: "Longest silence", value: plain(network.longest_gap_s / 3600, 1), unit: "hours", note: network.longest_gap?.open ? "It touches the edge of the study, so it may last longer" : network.longest_gap ? `From ${clock(network.longest_gap.start_s)}` : "The satellite is always in contact" },
      { label: "Contact", value: plain(network.total_access_s / 60 / (data.duration_s / 86400)), unit: "min a day", note: `${plain(network.availability_fraction * 100, 1)}% of the time` },
      { label: "Two stations at once", value: plain(network.overlap_s / 60), unit: "min", note: "Counted once in the contact time" },
      { label: "One lap", value: plain(data.period_s / 60, 1), unit: "min", note: `${plain(86400 / data.period_s, 1)} laps a day` },
    ]} />
  </>;
}

const orbitOf = (v: LabValues) => ({ perigee_altitude_km: Math.min(Number(v.low), Number(v.high)), apogee_altitude_km: Math.max(Number(v.low), Number(v.high)), inclination_deg: v.inclination_deg, raan_deg: v.raan_deg, argument_of_periapsis_deg: v.argument_deg, duration_hours: Number(v.days) * 24, epoch_utc: `${String(v.epoch).slice(0, 16)}:00Z` });
function payload(v: LabValues) {
  return { ...orbitOf(v), stations: split(v.stations).map(locate).map((item) => ({ name: item.name, latitude_deg: item.latitude, longitude_deg: item.longitude, minimum_elevation_deg: v.lowest })) };
}

export function GroundNetworkLab() {
  const [view, setView] = useState<View>("map");
  return <Lab<Result> path="ground-network/analyze" action="Find the silences" waiting="Following every lap…" payload={payload}
    defaults={{ stations: "Istanbul|Los Angeles", low: 420, high: 420, inclination_deg: 51.6, lowest: 10, days: 3, epoch: "2026-12-26T00:00", raan_deg: 40, argument_deg: 0 }}
    presets={[{ name: "Two sides of the world", values: {} }, { name: "Two stations next door", values: { stations: "Istanbul|Ankara" } }, { name: "Over the poles", values: { stations: "Istanbul|Svalbard, Norway", low: 600, high: 600, inclination_deg: 97.8 } }, { name: "Six stations", values: { stations: "Istanbul|Los Angeles|Santiago|Sydney|Tokyo|Honolulu", low: 550, high: 550, inclination_deg: 53 } }, { name: "Never in view", values: { stations: "Istanbul", low: 550, high: 550, inclination_deg: 5 } }]}
    groups={[
      { title: "Your stations", picker: (values, change) => <StationPicker values={values} change={change} />, fields: [{ key: "lowest", label: "Lowest angle", unit: "deg", min: 0, max: 89, wide: true }] },
      { title: "The satellite", fields: [{ key: "low", label: "Lowest height", unit: "km", min: 150, max: 100000 }, { key: "high", label: "Highest height", unit: "km", min: 150, max: 100000 }, { key: "inclination_deg", label: "Orbit tilt", unit: "deg", min: 0, max: 180, wide: true }] },
      { title: "More settings", advanced: true, fields: [{ key: "days", label: "Days to follow", unit: "days", min: 0.1, max: 3 }, { key: "epoch", label: "Start", unit: "UTC", kind: "datetime" }, { key: "raan_deg", label: "RAAN", unit: "deg", min: -360, max: 360 }, { key: "argument_deg", label: "Argument of perigee", unit: "deg", min: -360, max: 360 }] },
    ]}>{(data, values, change) => <Results data={data} values={values} change={change} view={view} setView={setView} />}</Lab>;
}

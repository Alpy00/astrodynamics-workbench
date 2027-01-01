"use client";

import { useMemo, useState, type PointerEvent } from "react";
import { ArrowRight } from "lucide-react";

import { Choice, Compare, Lab, plain, Readout, Stats, Takeaway, type Before, type LabResultBase, type LabValues } from "@/components/lab";
import { useWidth } from "@/components/line-chart";
import { PlaybackBar, usePlayback } from "@/components/playback";
import { SpaceScene, type SceneTrack } from "@/components/space-scene";
import { clock, locate, short, span, split, spot, StationPicker, Strip, StripDays, type Span } from "@/components/stations";
import { SurfaceMap } from "@/components/surface-map";
import { SATELLITE } from "@/lib/craft-models";

interface Arrangement { planes: number; per_plane: number; phase_steps: number; longest_gap_s: number; share: number; closest_km: number | null; meets: boolean; chosen: boolean }
interface Level { count: number; windows: Span[]; share: number; longest_gap_s: number; longest_gap: { start_s: number; end_s: number; open: boolean } | null }
interface Result extends LabResultBase {
  total: number; planes: number; per_plane: number; phase_steps: number; phase_step_deg: number;
  place: { name: string; latitude_deg: number; longitude_deg: number; minimum_elevation_deg: number; position_km: number[]; circle: { reach_deg: number; longitude_deg: number[]; latitude_deg: number[]; sky_km: number[][] } };
  satellites: { plane: number; start: number; windows: Span[] }[]; steps: { start_s: number; end_s: number; count: number }[]; levels: Level[];
  fewest: number; most: number; average: number; arrangements: Arrangement[]; closest_km: number | null; meets: boolean; meeting_km: number;
  widest_hole_deg: number | null; always_covered_altitude_km: number | null;
  map: { latitude_deg: number[]; longitude_deg: number[]; cell_deg: number; longest_gap_s: number[][]; always_share: number; never_share: number; worst_gap_s: number };
  scene: { rings_km: number[][][]; below_deg: [number, number][][]; step_s: number; earth_step_deg: number };
  altitude_km: number; period_s: number; duration_s: number;
}
type View = "space" | "map";

const CONTACT = "#cfec92", SILENCE = "#ffb35c";
const wait = (seconds: number) => seconds < 90 ? `${plain(seconds)} seconds` : span(seconds);
const many = (count: number, thing: string) => `${count} ${thing}${count === 1 ? "" : "s"}`;
const shape = (item: { planes: number; per_plane: number }) => item.per_plane === 1 ? `${item.planes} planes of 1` : `${many(item.planes, "plane")} of ${item.per_plane}`;
/** A place without a name of its own is called "your place" in sentences. */
const called = (name: string) => name.includes("°") ? "your place" : short(name);
const opening = (text: string) => text[0].toUpperCase() + text.slice(1);
const pick = (item: Arrangement): LabValues => ({ planes: item.planes, per_plane: item.per_plane, shift: item.phase_steps });
/** The arrangement with the shortest silence in which no two satellites meet. Among equals, the one that keeps them farthest apart. */
const bestOf = (items: Arrangement[]) => items.filter((item) => !item.meets).reduce<Arrangement | null>((best, item) => !best || item.longest_gap_s < best.longest_gap_s - 1 || (item.longest_gap_s < best.longest_gap_s + 1 && (item.closest_km ?? 0) > (best.closest_km ?? 0) + 1) ? item : best, null);
/** What to recommend. The reader's own number of planes is kept when it is as good as the best, give or take 5%. */
const advised = (data: Result) => {
  const best = bestOf(data.arrangements), own = bestOf(data.arrangements.filter((item) => item.planes === data.planes));
  return own && best && own.longest_gap_s <= Math.max(best.longest_gap_s * 1.05, best.longest_gap_s + 1) ? own : best;
};

/** Every plane as an upright line, unrolled, with its satellites as dots. It shows what the shift does before anything runs. */
function Pattern({ values }: { values: LabValues }) {
  const planes = Math.round(Number(values.planes)), each = Math.round(Number(values.per_plane)), shift = Math.round(Number(values.shift)), total = planes * each;
  if (!(planes >= 1 && each >= 1 && total <= 72 && shift >= 0)) return null;
  const wide = 300, high = 104, x = (plane: number) => 14 + (planes === 1 ? 0.5 : plane / (planes - 1)) * (wide - 28);
  return <figure className="pattern">
    <svg viewBox={`0 0 ${wide} ${high + 12}`} role="img" aria-label={`${many(planes, "plane")} with ${many(each, "satellite")} each. Every plane is ${plain(shift % planes * 360 / total, 1)} degrees ahead of the one before.`}>
      {Array.from({ length: planes }, (_, plane) => <path key={plane} d={`M${x(plane)} 6V${high + 6}`} />)}
      {Array.from({ length: total }, (_, index) => { const plane = index % planes, seat = Math.floor(index / planes); return <circle key={index} cx={x(plane)} cy={high + 6 - (seat * planes + plane * shift) % total / total * high} r={total > 40 ? 2.6 : 4} data-first={seat === 0 || undefined} />; })}
    </svg>
    <figcaption>{many(total, "satellite")}. Each line is one plane, unrolled from the equator round to the equator.{planes > 1 ? ` The filled dots show the shift: ${plain(shift % planes * 360 / total, 1)}° from plane to plane.` : ""}</figcaption>
  </figure>;
}

/** Every arrangement of the same satellites as one dot, sorted into rows by the number of planes. */
function Arrangements({ data, change }: { data: Result; change: (next: LabValues) => void }) {
  const [box, width] = useWidth<HTMLDivElement>();
  const [over, setOver] = useState<Arrangement | null>(null);
  const radius = data.total > 24 ? 4 : 5.5, gap = radius * 2 + 2;
  const rows = useMemo(() => [...new Set(data.arrangements.map((item) => item.planes))].map((planes) => data.arrangements.filter((item) => item.planes === planes)), [data]);
  const best = advised(data), chosen = data.arrangements.find((item) => item.chosen)!;
  const never = (item: Arrangement) => item.longest_gap_s < 1;
  // Arrangements without any silence get a block of their own at the left, so they do not pile up on one spot.
  const deep = 5, most = Math.max(...rows.map((row) => row.filter(never).length)), block = most ? Math.max(86, Math.ceil(most / deep) * gap + 22) : 0;
  const waits = data.arrangements.filter((item) => !never(item)).map((item) => item.longest_gap_s);
  const low = Math.min(3600, ...waits) * 0.88, top = Math.max(7200, ...waits);
  const x = (seconds: number) => block + radius + 3 + Math.log(seconds / low) / Math.log(top / low) * Math.max(10, width - block - 2 * radius - 8);
  const laid = rows.map((row) => {
    const placed: { item: Arrangement; x: number; level: number }[] = [];
    row.filter(never).forEach((item, index) => placed.push({ item, x: radius + 3 + Math.floor(index / deep) * gap, level: [0, 1, -1, 2, -2][index % deep] }));
    for (const item of row.filter((option) => !never(option)).sort((a, b) => a.longest_gap_s - b.longest_gap_s)) {
      const at = x(item.longest_gap_s);
      const level = [0, 1, -1, 2, -2, 3, -3].find((step) => !placed.some((other) => other.level === step && Math.abs(other.x - at) < gap)) ?? 0;
      placed.push({ item, x: at, level });
    }
    return { row, placed, height: Math.max(34, (2 * Math.max(0, ...placed.map((dot) => Math.abs(dot.level))) + 1) * gap + 10) };
  });
  const ticks = [1, 10, 60, 300, 600, 1200, 1800, 3600, 7200, 14400, 28800, 43200, 86400, 172800, 259200].filter((value) => value >= low && value <= top)
    .reduce<number[]>((kept, value) => kept.length && x(value) - x(kept[kept.length - 1]) < 58 ? kept : [...kept, value], []);
  const nearest = (event: PointerEvent<SVGSVGElement>, index: number) => {
    const area = event.currentTarget.getBoundingClientRect(), [px, py] = [event.clientX - area.left, event.clientY - area.top - laid[index].height / 2];
    const dots = laid[index].placed.map((dot) => ({ dot, away: Math.hypot(dot.x - px, dot.level * gap - py) })).sort((a, b) => a.away - b.away);
    return dots[0] && dots[0].away < 26 ? dots[0].dot.item : null;
  };
  const shown = over ?? chosen;
  const unseen = (row: Arrangement[]) => row.every((item) => item.longest_gap_s >= data.duration_s - 1);
  const silence = (item: Arrangement) => never(item) ? "never silent" : item.longest_gap_s >= data.duration_s - 1 ? "never in view" : `longest silence ${wait(item.longest_gap_s)}`;
  return <section className="panel arrangements">
    <h2>Every way to arrange the same {data.total} satellites</h2>
    <p>Each dot is one arrangement, and further left is better. In one row only the shift between the planes differs. Click a dot to try it.</p>
    <div className="arrange-rows">
      {laid.map(({ row, placed, height }, index) => { const top = bestOf(row); return <div key={row[0].planes} className="arrange-row" data-chosen={row[0].planes === chosen.planes || undefined}>
        <strong>{shape(row[0])}</strong>
        <div className="arrange-plot" ref={index === 0 ? box : undefined}>{width ? <svg width={width} height={height} aria-hidden="true" onPointerMove={(event) => { if (event.pointerType === "mouse") setOver(nearest(event, index)); }} onPointerLeave={() => setOver(null)} onClick={(event) => { const item = nearest(event as unknown as PointerEvent<SVGSVGElement>, index); if (item && !item.chosen) change(pick(item)); }} style={{ cursor: over ? "pointer" : undefined }}>
          <path d={`M${block} ${height / 2}H${width}`} className="arrange-line" />
          {ticks.map((value) => <path key={value} d={`M${x(value)} 0V${height}`} className="arrange-grid" />)}
          {[...placed].sort((a, b) => Number(a.item.chosen) - Number(b.item.chosen)).map(({ item, x: at, level }) => <circle key={item.phase_steps} cx={at} cy={height / 2 + level * gap} r={item === over ? radius + 1.5 : radius} data-meets={item.meets || undefined} data-chosen={item.chosen || undefined} />)}
        </svg> : null}</div>
        {top && !unseen(row) ? <button type="button" disabled={top.chosen} onClick={() => change(pick(top))}>{row.length > 1 ? `Best: shift ${top.phase_steps}` : "Only way"}<small>{never(top) ? "never silent" : wait(top.longest_gap_s)}</small></button> : unseen(row) ? <span className="arrange-none">Never in view</span> : <span className="arrange-none">Satellites always meet</span>}
      </div>; })}
      <div className="arrange-row arrange-axis" aria-hidden="true"><span /><div>{width ? <svg width={width} height={24}>
        {block ? <text x={2} y={16}>Never silent</text> : null}
        {ticks.map((value) => <text key={value} x={x(value)} y={16} textAnchor={x(value) > width - 26 ? "end" : x(value) < block + 24 ? "start" : "middle"}>{value < 60 ? `${value} s` : value < 3600 ? `${value / 60} min` : `${value / 3600} h`}</text>)}
      </svg> : null}</div><span /></div>
    </div>
    <p className="arrange-now" role="status"><i data-meets={shown.meets || undefined} data-chosen={shown.chosen || undefined} />{shown.chosen ? "Yours: " : ""}{shape(shown)}{shown.planes > 1 ? `, shift ${shown.phase_steps}` : ""}: {silence(shown)}.{shown.closest_km === null ? "" : shown.meets ? shown.closest_km < 1 ? " Two satellites would meet." : ` Two satellites would pass only ${plain(shown.closest_km)} km apart.` : ` Satellites stay at least ${plain(shown.closest_km)} km apart.`}</p>
    <div className="arrange-foot">
      <ul className="arrange-key"><li><i data-chosen />Yours</li><li><i />Works</li><li><i data-meets />Two satellites would meet</li></ul>
      {best && !best.chosen && best.longest_gap_s < chosen.longest_gap_s - 1 ? <button type="button" className="button" onClick={() => change(pick(best))}>Use the best one: {shape(best)}{best.planes > 1 ? `, shift ${best.phase_steps}` : ""}<ArrowRight size={16} /></button> : null}
    </div>
    <p className="chart-note">Seen from {called(data.place.name)}. Equal steps to the right multiply the silence.</p>
  </section>;
}

/** Fixed classes, so two maps can be compared by eye. */
const CLASSES = [[0.5, "Never"], [600, "10 min"], [1800, "30 min"], [3600, "1 h"], [10800, "3 h"], [Infinity, "longer"]] as const;
const strength = (index: number) => [0.86, 0.66, 0.49, 0.34, 0.21, 0.1][index];

function WorldMap({ data, frame, choose }: { data: Result; frame: number; choose: (entry: string) => void }) {
  const [over, setOver] = useState<[number, number] | null>(null);
  const { map, place, scene } = data;
  const bins = useMemo(() => {
    const cells: [number, number][][] = CLASSES.map(() => []);
    data.map.longest_gap_s.forEach((row, y) => row.forEach((value, x) => { if (value < data.duration_s - 1) cells[CLASSES.findIndex(([limit]) => value <= limit)].push([x, y]); }));
    return cells;
  }, [data]);
  const at = ([latitude, longitude]: [number, number]) => map.longest_gap_s[Math.min(map.latitude_deg.length - 1, Math.max(0, Math.floor((latitude + 90) / map.cell_deg)))][Math.min(map.longitude_deg.length - 1, Math.max(0, Math.floor((longitude + 180) / map.cell_deg)))];
  const point = (event: PointerEvent<SVGRectElement>): [number, number] => { const box = event.currentTarget.getBoundingClientRect(); return [90 - (event.clientY - box.top) / box.height * 180, (event.clientX - box.left) / box.width * 360 - 180]; };
  const points = scene.below_deg[0].length - 1, turned = scene.earth_step_deg * frame;
  const below = data.satellites.map(({ plane, start }) => {
    const spot = (start + frame) % points, index = Math.floor(spot), part = spot - index, [a, b] = [scene.below_deg[plane][index], scene.below_deg[plane][index + 1]];
    const step = ((b[0] - a[0] + 540) % 360) - 180, longitude = a[0] + part * step - turned;
    return [((longitude + 180) % 360 + 360) % 360 - 180, a[1] + part * (b[1] - a[1])];
  });
  const silent = over ? at(over) : 0;
  return <div className="best-place">
    <SurfaceMap label="World map coloured by the longest silence at each place">{({ x, y, width, line }) => {
      const half = map.cell_deg / 2, right = place.longitude_deg > 130;
      return <>
        <rect width={width} height={width / 2} className="map-dim" />
        {bins.map((cells, index) => <path key={index} fill={CONTACT} fillOpacity={strength(index)} d={cells.map(([column, row]) => {
          const [left, end] = [x(map.longitude_deg[column] - half), x(map.longitude_deg[column] + half)], [top, bottom] = [y(map.latitude_deg[row] + half), y(map.latitude_deg[row] - half)];
          return `M${left.toFixed(1)},${top.toFixed(1)}H${end.toFixed(1)}V${bottom.toFixed(1)}H${left.toFixed(1)}Z`;
        }).join("")} />)}
        <path d={line(place.circle.longitude_deg, place.circle.latitude_deg)} className="map-reach" />
        {below.map(([longitude, latitude], index) => <circle key={index} cx={x(longitude)} cy={y(latitude)} r={width > 600 ? 4.5 : 3} className="map-sat" />)}
        <path d={`M${x(place.longitude_deg)},${y(place.latitude_deg) - 8}l7,8l-7,8l-7,-8Z`} className="map-station map-own" />
        <text x={x(place.longitude_deg) + (right ? -12 : 12)} y={y(place.latitude_deg) + 5} textAnchor={right ? "end" : "start"} className="map-label">{short(place.name)}</text>
        <rect width={width} height={width / 2} fill="transparent" className="map-pick" onPointerMove={(event) => { if (event.pointerType === "mouse") setOver(point(event)); }} onPointerLeave={() => setOver(null)} onClick={(event) => { const [latitude, longitude] = point(event as unknown as PointerEvent<SVGRectElement>); choose(`${latitude.toFixed(1)},${longitude.toFixed(1)}`); }} />
      </>;
    }}</SurfaceMap>
    <div className="best-tools">
      <ul className="silence-key"><li>Longest silence</li>{CLASSES.map(([, name], index) => <li key={name}><i style={{ opacity: strength(index) }} />{index === 0 ? "none" : index === CLASSES.length - 1 ? name : `up to ${name}`}</li>)}{map.never_share > 0 ? <li><i data-empty />never in view</li> : null}</ul>
      <p>{over ? <><strong>{spot(...over)}</strong>: {silent < 1 ? "a satellite is always in view" : silent >= data.duration_s - 1 ? "no satellite ever comes into view" : `silent for up to ${wait(silent)}`}</> : "Point at the map to read a place, or click it to move there. White dots are the satellites. One that is inside the circle is in view of your place."}</p>
    </div>
  </div>;
}

/** Rounded down near 100%, so that only full cover is called 100%. */
const covered = (share: number) => share > 0.99 && share < 1 ? plain(Math.floor(share * 1000) / 10, 1) : plain(share * 100);

function Headline({ data, tilt }: { data: Result; tilt: number }) {
  const [first] = data.levels, name = called(data.place.name), best = advised(data), quiet = first.longest_gap_s;
  const gain = best ? quiet - best.longest_gap_s : 0, same = best?.planes === data.planes;
  const change = best ? same ? `with ${best.phase_steps} instead of ${data.phase_steps} as the shift between the planes` : `in ${shape(best)}${best.planes > 1 ? ` with shift ${best.phase_steps}` : ""}` : "";
  if (!first.windows.length) return <Takeaway tone="warn" title={`${data.total === 1 ? "This satellite never rises" : "These satellites never rise"} above ${name}`}>Orbits tilted by {plain(tilt, 1)}° only pass between {plain(Math.min(tilt, 180 - tilt), 1)}° north and south. Tilt them more or fly higher.</Takeaway>;
  if (data.meets) return <Takeaway tone="warn" title="Two satellites would meet in this arrangement">
    Where two planes cross, one satellite arrives {data.closest_km! < 1 ? "at the same moment as another" : `only ${plain(data.closest_km)} km from another`}. The shift between the planes decides that, so another shift keeps them apart.{best ? ` The same ${data.total} satellites ${change} never come closer than ${plain(best.closest_km)} km, and ${best.longest_gap_s < 1 ? "leave no silence" : `${name} waits at most ${wait(best.longest_gap_s)}`}.` : ""}
  </Takeaway>;
  if (quiet < 1) return <Takeaway tone="good" title={data.fewest === 1 ? `${opening(name)} always has a satellite in view` : `${opening(name)} always has at least ${data.fewest} satellites in view`}>
    {data.fewest >= 4 ? "Four at once are enough to work out a position, as with satellite navigation. " : ""}{data.average >= 1.05 ? `On average there are ${plain(data.average, 1)}. ` : ""} {data.map.worst_gap_s < 1 ? "The same is true everywhere: no place on Earth is ever without one." : `${covered(data.map.always_share)}% of the Earth is never without one.`}
  </Takeaway>;
  if (data.total > 1 && best && gain > Math.max(60, 0.1 * quiet)) return <Takeaway tone="warn" title={`${opening(name)} waits up to ${wait(quiet)}, but the same ${data.total} satellites could ${best.longest_gap_s < 1 ? "leave no silence" : `cut that to ${wait(best.longest_gap_s)}`}`}>
    No extra satellite is needed. Flown {change}, they take turns above {name} instead of coming all at once.
  </Takeaway>;
  if (data.total === 1) return <Takeaway title={`One satellite leaves ${name} silent for up to ${wait(quiet)}`}>Add satellites in the same plane and in other planes, and watch the silence shrink.</Takeaway>;
  return <Takeaway tone="good" title={`${opening(name)} waits at most ${wait(quiet)}, about as short as ${data.total} satellites allow at this height and tilt`}>
    A satellite is in view {plain(first.share * 100)}% of the time. To shorten the silence further you need more satellites, a higher orbit or another tilt.
  </Takeaway>;
}

function Results({ data, values, change, before, view, setView }: { data: Result; values: LabValues; change: (next: LabValues) => void; before: Before<Result> | null; view: View; setView: (view: View) => void }) {
  const { scene, place, satellites } = data, name = called(place.name), [first] = data.levels;
  const points = scene.rings_km[0].length - 1, last = Math.floor(data.duration_s / scene.step_s), laps = data.duration_s / data.period_s;
  const play = usePlayback(last + 1, { seconds: Math.max(30, Math.min(200, laps * 5)) });
  const time = play.frame * scene.step_s, seek = (seconds: number) => play.seek(Math.min(last, seconds / scene.step_s));
  const angle = scene.earth_step_deg * play.frame * Math.PI / 180, [cos, sin] = [Math.cos(angle), Math.sin(angle)];
  const turned = ([x, y, z]: number[]) => [cos * x - sin * y, sin * x + cos * y, z];
  // Every satellite flies the same closed ring again and again, so one lap of points is enough.
  const paths = useMemo(() => satellites.map(({ plane, start }) => { const ring = scene.rings_km[plane]; return [...ring.slice(start, points), ...ring.slice(0, start + 1)]; }), [satellites, scene, points]);
  const frame = play.frame % points, whole = Math.floor(frame), part = frame - whole;
  const seen = satellites.flatMap(({ windows }, index) => windows.some(([start, end]) => start <= time && time <= end) ? [index] : []);
  const here = turned(place.position_km), lastSeen = first.windows.filter(([, end]) => end <= time).pop()?.[1] ?? 0;
  const status = seen.length ? `${many(seen.length, "satellite")} above ${name}` : `${opening(name)} has been silent for ${wait(time - lastSeen)}`;
  const rings = useMemo<SceneTrack[]>(() => { const step = data.planes > 16 ? 4 : 1; return scene.rings_km.map((ring) => ({ name: "Planes", points: ring.filter((_, index) => index % step === 0), color: "#aebbd8", width: data.planes > 16 ? 0.7 : 1.3, legend: false })); }, [scene, data.planes]);
  const fit = useMemo(() => scene.rings_km.flat(), [scene]);
  const full = data.always_covered_altitude_km, { map } = data;
  return <>
    <Headline data={data} tilt={Number(values.inclination_deg)} />
    {before ? <Compare changes={before.changes.map((text) => text === "Stations changed" ? "Your place changed" : text)} rows={[
      { label: "Longest silence", was: before.result.levels[0].longest_gap_s, now: first.longest_gap_s, show: (value) => value < 1 ? "none" : wait(value), more: "worse" },
      { label: "In view", was: before.result.levels[0].share * 100, now: first.share * 100, show: (value) => `${plain(value)}%`, more: "better" },
      { label: "Earth never silent", was: before.result.map.always_share * 100, now: map.always_share * 100, show: (value) => `${plain(value)}%`, more: "better" },
    ]} /> : null}
    <section className="stage">
      <header><h2>{view === "space" ? `${data.total === 1 ? "One satellite" : `${data.total} satellites`} in ${many(data.planes, "plane")}` : "How long is the silence elsewhere?"}</h2><Choice label="View" value={view} onChange={setView} options={[["space", "Around the Earth"], ["map", "World map"]]} /></header>
      {view === "space" ? <SpaceScene label="The Earth with all satellites, their orbits and the chosen place" frame={frame} tall azimuth={place.longitude_deg - 24} elevation={Math.max(-35, Math.min(35, place.latitude_deg * 0.6))} fit={fit} zoom={1.12}
        body={{ name: "Earth", radius: 6378.137, texture: "earth", rotation: [cos, -sin, 0, sin, cos, 0, 0, 0, 1] }}
        tracks={[...rings, { name: `Satellites inside this ring are in view of ${name}`, points: place.circle.sky_km.map(turned), color: seen.length ? CONTACT : SILENCE, width: 2.2 },
          ...seen.map((index) => ({ name: "In view", points: [here, paths[index][whole].map((value, axis) => value + part * (paths[index][whole + 1][axis] - value))], color: CONTACT, width: 2.4, legend: false }))]}
        markers={[{ name: short(place.name), at: here, color: seen.length ? CONTACT : SILENCE, shape: "diamond" }]}
        movers={paths.map((path, index) => ({ name: `Satellite ${index + 1}`, points: path, color: seen.includes(index) ? CONTACT : "#ffffff", model: SATELLITE, pixels: data.total > 40 ? 26 : data.total > 14 ? 34 : 44, label: false, ghost: false, follow: index === 0, onboard: index === 0, chase: index === 0 }))}
        overlay={<Readout items={[["Time", clock(time)], [`Above ${name}`, seen.length ? many(seen.length, "satellite") : "nothing"]]} />}
        note="Earth and orbits are to scale. The satellites are drawn far larger than life." />
        : <WorldMap data={data} frame={play.frame} choose={(entry) => change({ stations: entry })} />}
      <PlaybackBar play={play} name="satellites" label={clock(time)} />
      <p className="contact-now" data-contact={seen.length > 0 || undefined}><i />{status}</p>
      <div className="strips">
        <StripDays total={data.duration_s} />
        {data.levels.filter((level) => level.count === 1 || level.windows.length).map((level) => <div key={level.count} className="strip-row">
          <span className="strip-name">{level.count === 1 ? "At least one" : `${["Two", "Three", "Four"][level.count - 2]} or more`}</span>
          <Strip total={data.duration_s} windows={level.windows} quiet={level.count === 1 ? level.longest_gap : null} label={`Times with ${level.count} or more satellites above ${name}`} time={time} seek={seek} />
          <small>{plain(level.share * 100)}%</small>
        </div>)}
        {first.longest_gap && first.windows.length ? <div className="strip-row strip-total"><button type="button" onClick={() => seek(first.longest_gap!.start_s)}><i />Longest silence: {wait(first.longest_gap_s)}, from {clock(first.longest_gap.start_s)}</button></div> : null}
      </div>
    </section>
    {data.total > 1 ? <Arrangements data={data} change={change} /> : null}
    <Stats items={[
      { label: "Longest silence", value: first.longest_gap_s < 1 ? "None" : first.longest_gap_s < 5400 ? plain(first.longest_gap_s / 60, 1) : plain(first.longest_gap_s / 3600, 1), unit: first.longest_gap_s < 1 ? undefined : first.longest_gap_s < 5400 ? "min" : "hours", note: first.longest_gap?.open ? "It touches the edge of the study, so it may last longer" : `At ${name}` },
      { label: "Satellites in view", value: data.fewest === data.most ? plain(data.most) : `${data.fewest} to ${data.most}`, note: `${plain(data.average, 1)} on average` },
      { label: "Closest two satellites", value: data.closest_km === null ? "—" : plain(data.closest_km), unit: data.closest_km === null ? undefined : "km", note: data.closest_km === null ? "There is only one" : data.meets ? "Too close: they would meet" : "They never come nearer" },
      { label: "Earth never silent", value: covered(map.always_share), unit: "%", note: map.worst_gap_s < 1 ? "A satellite is in view everywhere, always" : map.never_share > 0.001 ? `${plain(map.never_share * 100)}% never sees a satellite` : `The worst place waits ${wait(map.worst_gap_s)}` },
      { label: "Height for the whole Earth", value: full === null ? "—" : plain(Number(full.toPrecision(3))), unit: full === null ? undefined : "km", note: full === null ? "This arrangement leaves a hole at any height" : data.altitude_km >= full ? "You fly higher than that" : "From there up, no place would ever be silent" },
      { label: "One lap", value: data.period_s < 10800 ? plain(data.period_s / 60, 1) : plain(data.period_s / 3600, 1), unit: data.period_s < 10800 ? "min" : "hours", note: `${plain(86400 / data.period_s, 1)} laps a day` },
    ]} />
  </>;
}

const payload = (v: LabValues) => {
  const place = locate(split(v.stations)[0]);
  return { planes: v.planes, per_plane: v.per_plane, phase_steps: v.shift, altitude_km: v.height, inclination_deg: v.inclination_deg, spread_deg: v.spread, first_node_deg: v.node, duration_days: v.days, epoch_utc: `${String(v.epoch).slice(0, 16)}:00Z`,
    place: { name: place.name, latitude_deg: place.latitude, longitude_deg: place.longitude, minimum_elevation_deg: v.lowest } };
};

export function ConstellationsLab() {
  const [view, setView] = useState<View>("space");
  return <Lab<Result> path="constellations/analyze" action="Fly them together" waiting="Following every satellite…" payload={payload}
    defaults={{ planes: 6, per_plane: 2, shift: 5, height: 1200, inclination_deg: 53, stations: "Istanbul", lowest: 10, spread: 360, node: 0, days: 1, epoch: "2026-12-26T00:00" }}
    presets={[
      { name: "Twelve satellites", values: {} },
      { name: "The same twelve, shifted", values: { shift: 1 } },
      { name: "All in one plane", values: { planes: 1, per_plane: 12, shift: 0 } },
      { name: "Two of them meet", values: { shift: 0 } },
      { name: "Like Iridium", values: { planes: 6, per_plane: 11, shift: 3, height: 780, inclination_deg: 86.4, spread: 189.6, lowest: 8.2 } },
      { name: "Like Galileo", values: { planes: 3, per_plane: 8, shift: 1, height: 23222, inclination_deg: 56, days: 3 } },
      { name: "Five for the whole Earth", values: { planes: 5, per_plane: 1, shift: 1, height: 30000, inclination_deg: 43.7, days: 3 } },
    ]}
    groups={[
      { title: "The satellites", picker: (values) => <Pattern values={values} />, fields: [
        { key: "planes", label: "Orbit planes", min: 1, max: 72 }, { key: "per_plane", label: "Satellites per plane", min: 1, max: 72 },
        { key: "shift", label: "Shift between planes", unit: "steps", min: 0, max: 72, wide: true, hint: "One step is a full lap divided by the number of satellites" }] },
      { title: "Their orbits", fields: [{ key: "height", label: "Height", unit: "km", min: 150, max: 60000 }, { key: "inclination_deg", label: "Orbit tilt", unit: "deg", min: 0, max: 180 }] },
      { title: "Your place", picker: (values, change) => <StationPicker values={values} change={change} most={1} />, fields: [{ key: "lowest", label: "Lowest angle", unit: "deg", min: 0, max: 80, wide: true }] },
      { title: "More settings", advanced: true, fields: [{ key: "spread", label: "Planes spread over", unit: "deg", min: 1, max: 360 }, { key: "node", label: "RAAN", unit: "deg", min: -360, max: 360 }, { key: "days", label: "Days to follow", unit: "days", min: 0.1, max: 3 }, { key: "epoch", label: "Start", unit: "UTC", kind: "datetime" }] },
    ]}>{(data, values, change, before) => <Results data={data} values={values} change={change} before={before} view={view} setView={setView} />}</Lab>;
}

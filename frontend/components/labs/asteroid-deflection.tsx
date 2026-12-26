"use client";

import { useMemo, useState } from "react";

import { ChartPanel, Choice, Compare, day, Lab, plain, Readout, Stats, Takeaway, type Before, type LabResultBase, type LabValues } from "@/components/lab";
import { LineChart, steady, useWidth } from "@/components/line-chart";
import { PlaybackBar, usePlayback } from "@/components/playback";
import { sampleAt, SpaceScene } from "@/components/space-scene";
import { ROCK } from "@/lib/craft-models";

interface Result extends LabResultBase {
  missed: boolean; closest_km: number; closest_height_km: number; displacement_km: number; capture_km: number; delay_s: number;
  change_cm_s: number; needed_cm_s: number; needed_impactor_kg: number | null; latest_years: number | null; best_years: number | null; best_displacement_km: number;
  approach_speed_km_s: number; impact_speed_km_s: number; asteroid_mass_kg: number; energy_megatons: number;
  period_years: number; nearest_sun_au: number; farthest_sun_au: number; push_date: string; earth_radius_km: number;
  scan: { years: number[]; displacement_km: number[]; t_km: number[]; r_km: number[]; needed_cm_s: number[] };
  plane: { t_km: number; r_km: number };
  sun_view: { years_to_hit: number[]; asteroid_au: number[][]; earth_au: number[][]; asteroid_orbit_au: number[][]; earth_orbit_au: number[][] };
  earth_view: { hours: number[]; planned_km: number[][]; new_km: number[][]; new_hit_h: number | null; axes: number[][]; sun_direction: number[] };
}
const AU = 149597870.7, PLANNED = "#ff8a5c", PUSHED = "#cfec92", EARTH_LINE = "#7cc4ee";
const years = (value: number) => value < 0.15 ? `${plain(value * 365.25)} days` : value < 1.95 ? `${plain(value * 12, value < 0.5 ? 1 : 0)} months` : `${plain(value, 1)} years`;
const span = (hours: number) => Math.abs(hours) < 48 ? `${Math.floor(Math.abs(hours))} h ${String(Math.floor(Math.abs(hours) % 1 * 60)).padStart(2, "0")} min` : `${steady(Math.abs(hours) / 24, 1)} days`;
const lateness = (seconds: number) => { const size = Math.abs(seconds); return size < 90 ? `${plain(size)} seconds` : size < 5400 ? `${plain(size / 60)} minutes` : `${plain(size / 3600, 1)} hours`; };
/** The pace of a push in words a reader can picture. */
const pace = (cm: number) => cm * 36 < 1000 ? `${plain(cm * 36, cm < 0.3 ? 1 : 0)} metres per hour` : `${plain(cm * 0.036, 1)} km/h`;

const VIEWS = [["earth", "At the Earth"], ["sun", "Around the Sun"]] as const;

function Passage({ data }: { data: Result }) {
  const { earth_view: view, earth_radius_km: radius } = data;
  const play = usePlayback(view.hours.length, { seconds: 16 });
  const hours = view.hours[play.index], gone = hours >= 0, hit = view.new_hit_h !== null && hours >= view.new_hit_h;
  const camera = useMemo(() => {
    // Look at a right angle to the approach, so that the gap between the two paths is seen in full.
    const [s, t, r] = view.axes, side = [data.plane.t_km, data.plane.r_km], size = Math.hypot(...side) || 1;
    const away = t.map((value, axis) => size > 1 ? (value * side[0] + r[axis] * side[1]) / size : value);
    let normal = [s[1] * away[2] - s[2] * away[1], s[2] * away[0] - s[0] * away[2], s[0] * away[1] - s[1] * away[0]];
    // Of the two sides, take the one from which the asteroid leaves to the right, away from the text.
    const last = view.new_km[view.new_km.length - 1];
    if (-normal[1] * last[0] + normal[0] * last[1] < 0) normal = normal.map((value) => -value);
    const reach = Math.max(4.5 * radius, Math.min(5 * Math.max(data.closest_km, radius), 1.4e6));
    const fit = [-1, 1].flatMap((along) => [-0.55, 0.55].map((across) => s.map((value, axis) => value * along * reach + away[axis] * (across * reach + Math.min(data.closest_km, reach) * 0.3))));
    return { azimuth: Math.atan2(normal[1], normal[0]) * 180 / Math.PI, elevation: Math.max(-78, Math.min(78, Math.asin(normal[2]) * 180 / Math.PI)), fit };
  }, [data, radius, view]);
  const now = sampleAt(view.new_km, play.frame), distance = Math.hypot(...now) - radius;
  const text = hit ? <>The push was too small. The asteroid still hits, {lateness((view.new_hit_h ?? 0) * 3600)} {(view.new_hit_h ?? 0) >= 0 ? "later" : "earlier"} than before.</>
    : gone && data.missed ? <>Without the push it would be over now. The asteroid flies past, bent a little by the Earth’s pull.</>
    : <>Both paths look the same from far away. Orange is the old path, green the one after the push.</>;
  return <>
    <SpaceScene label="The asteroid’s old and new path near the Earth" frame={play.frame} tall azimuth={camera.azimuth} elevation={camera.elevation} fit={camera.fit} closeUp centerOnBody={false}
      body={{ name: "Earth", radius, texture: "earth", light: view.sun_direction }}
      tracks={[{ name: "Path without the push", points: view.planned_km, color: PLANNED, width: 2, dash: [6, 6] }, { name: "Path after the push", points: view.new_km, color: PUSHED, width: 3, trail: true }]}
      movers={[{ name: "Asteroid without the push", points: view.planned_km, color: PLANNED, size: 4, label: false, hidden: gone, follow: false, onboard: false }, { name: "Asteroid", points: view.new_km, color: PUSHED, model: ROCK, pixels: 26, hidden: hit, onboard: false }]}
      markers={[...(gone ? [{ name: "Would have hit here", at: view.planned_km[view.planned_km.length - 1], color: PLANNED, shape: "flash" as const }] : []), ...(hit ? [{ name: "Hits here", at: now, color: "#ff5c5c", shape: "flash" as const, label: !gone }] : [])]}
      overlay={<><div className="step-text"><strong>{gone ? `${span(hours)} after the planned hit` : `${span(hours)} before the planned hit`}</strong><p>{text}</p></div><Readout items={[["Height above the ground", hit ? "0 km" : `${plain(Math.max(0, distance))} km`]]} /></>}
      note="The Earth and both paths are to scale. The asteroid is drawn far larger than life, or you could not see it. This asteroid is invented." />
    <PlaybackBar play={play} name="passage" label={`${gone ? "+" : "−"}${span(hours)}`} />
  </>;
}

function Orbits({ data }: { data: Result }) {
  const { sun_view: view } = data;
  const play = usePlayback(view.years_to_hit.length, { seconds: 20 });
  const km = useMemo(() => Object.fromEntries((["asteroid_au", "earth_au", "asteroid_orbit_au", "earth_orbit_au"] as const).map((key) => [key, view[key].map((point) => point.map((value) => value * AU))])) as Record<string, number[][]>, [view]);
  const last = km.earth_au.length - 1, left = view.years_to_hit[play.index];
  return <>
    <SpaceScene label="The orbits of the Earth and of the asteroid around the Sun" frame={play.frame} tall azimuth={-70} elevation={52}
      body={{ name: "Sun", radius: 695700, minimum: 11, texture: "sun", glow: "#ffcc66" }}
      tracks={[{ name: "Orbit of the Earth", points: km.earth_orbit_au, color: EARTH_LINE, width: 1.5 }, { name: "Orbit of the asteroid", points: km.asteroid_orbit_au, color: PUSHED, width: 1.8 }]}
      movers={[{ name: "Earth", points: km.earth_au, color: EARTH_LINE, size: 5, onboard: false }, { name: "Asteroid", points: km.asteroid_au, color: PUSHED, model: ROCK, pixels: 22, onboard: false }]}
      markers={[{ name: "Push", at: km.asteroid_au[0], color: "#ffc46b", shape: play.frame < 30 ? "flash" : "ring" }, { name: "They meet here", at: km.earth_au[last], color: PLANNED, shape: "diamond" }]}
      overlay={<><div className="step-text"><strong>{play.frame < 30 ? `The push, ${day(data.push_date)}` : left < 0.02 ? "They meet" : `${years(left)} left`}</strong><p>{play.frame < 30 ? <>The asteroid’s speed changes by {plain(data.change_cm_s, 2)} cm/s. Nothing seems to happen.</> : <>One lap of the asteroid takes {plain(data.period_years, 2)} years. The new orbit is so close to the old one that both would be one line here.</>}</p></div>
        <Readout items={[["Time to the planned hit", years(Math.max(0, left))]]} /></>}
      note="Orbits are to scale. The Sun, the Earth and the asteroid are drawn larger. This asteroid is invented." />
    <PlaybackBar play={play} name="orbits" label={`${years(Math.max(0, left))} left`} />
  </>;
}

function Scene({ data }: { data: Result }) {
  const [view, setView] = useState<"earth" | "sun">("earth");
  return <section className="stage">
    <header><h2>{view === "earth" ? "The day it was meant to hit" : "From the push to the Earth"}</h2><Choice label="View" value={view} onChange={setView} options={VIEWS} /></header>
    {view === "earth" ? <Passage data={data} /> : <Orbits data={data} />}
  </section>;
}

/** The Earth as the asteroid sees it on its way in, with the arrival point for every moment of the push. */
function Target({ data }: { data: Result }) {
  const [box, width] = useWidth<HTMLDivElement>();
  const height = Math.min(width, 380), { t_km: t, r_km: r } = data.plane, { scan } = data;
  const extent = Math.max(data.capture_km * 1.25, Math.min(1.15 * Math.max(...scan.displacement_km), 4 * data.capture_km), Math.min(1.15 * data.displacement_km, 12 * data.capture_km));
  const scale = height / 2 / extent, x = (value: number) => width / 2 + value * scale, y = (value: number) => height / 2 + value * scale;
  const inside = Math.abs(t) < extent * width / height && Math.abs(r) < extent;
  return <div ref={box} className="target-plane">{width ? <svg width={width} height={height} role="img" aria-label="Target plane at the Earth">
    <circle cx={x(0)} cy={y(0)} r={data.capture_km * scale} className="target-reach" />
    <circle cx={x(0)} cy={y(0)} r={data.earth_radius_km * scale} className="target-earth" />
    <path d={scan.t_km.map((value, index) => `${index ? "L" : "M"}${x(value).toFixed(1)},${y(scan.r_km[index]).toFixed(1)}`).join("")} className="target-track" />
    {data.earth_radius_km * scale > 26 ? <text x={x(0)} y={y(0) + data.earth_radius_km * scale - 10} textAnchor="middle">Earth</text> : null}
    <text x={x(0)} y={y(0) - data.capture_km * scale - 8} textAnchor="middle">Inside this ring it is pulled in</text>
    <circle cx={x(0)} cy={y(0)} r={4} className="target-old" />
    {inside ? <g className={data.missed ? "target-new" : "target-new hits"} transform={`translate(${x(t)} ${y(r)})`}><circle r={7} /><text y={-14} textAnchor="middle">Your push</text></g> : null}
  </svg> : null}{inside ? null : <p>Your push moves the asteroid far outside this picture.</p>}</div>;
}

function Results({ data, values, change, before }: { data: Result; values: LabValues; change: (next: LabValues) => void; before: Before<Result> | null }) {
  const { scan } = data, impactor = values.method === "impactor", warning = Number(values.warning_years);
  const charts = useMemo(() => ({
    needed: [{ name: "Push that just misses", values: scan.needed_cm_s.map((value) => value >= 1e5 ? null : value), slot: 2 as const }], moved: [{ name: "Your push moves it by", values: scan.displacement_km, slot: 1 as const }],
  }), [scan]);
  const push = useMemo(() => [{ value: data.change_cm_s, label: "Your push" }], [data]);
  const enough = useMemo(() => [{ value: data.capture_km, label: "Enough to miss" }], [data]);
  return <>
    <Takeaway tone={data.missed ? "good" : "warn"} title={data.missed ? `It misses the Earth by ${plain(data.closest_height_km)} km` : data.change_cm_s === 0 ? "Without a push it hits the Earth" : "It still hits the Earth"}>
      {data.change_cm_s === 0 ? <>This invented asteroid would hit at {plain(data.impact_speed_km_s, 1)} km/s. </> : <>
        The push changes its speed by only {pace(data.change_cm_s)}. Over {years(warning)} this adds up to {plain(data.displacement_km)} km, and it arrives {lateness(data.delay_s)} {data.delay_s >= 0 ? "late" : "early"}{data.missed ? <>, when the Earth is no longer in the way</> : <>. It takes {plain(data.capture_km)} km to get past, because the Earth pulls it in</>}. </>}
      {!data.missed ? <>On that day it would take {plain(data.needed_cm_s, 2)} cm/s{impactor && data.needed_impactor_kg ? <>, a spacecraft of {plain(data.needed_impactor_kg)} kg</> : null}. </> : null}
      {!data.missed && data.latest_years !== null && data.latest_years > warning ? <>The same push would have been enough {years(data.latest_years)} before the hit.</> : null}
    </Takeaway>
    {before ? <Compare changes={before.changes} rows={[
      { label: "Moved at the Earth", was: before.result.displacement_km, now: data.displacement_km, show: (value) => `${plain(value)} km`, more: "better" },
      { label: "Push needed to miss", was: before.result.needed_cm_s, now: data.needed_cm_s, show: (value) => `${plain(value, 2)} cm/s`, more: "worse" },
    ]} /> : null}
    <Scene data={data} />
    <Stats items={[
      { label: "Moved at the Earth", value: plain(data.displacement_km), unit: "km", note: `${plain(data.capture_km)} km are needed` },
      { label: "Push needed to miss", value: plain(data.needed_cm_s, data.needed_cm_s < 10 ? 2 : 0), unit: "cm/s", note: `${years(warning)} before the hit` },
      impactor ? { label: "Spacecraft needed", value: plain(data.needed_impactor_kg ?? 0), unit: "kg", note: `Yours gives ${plain(data.change_cm_s, 3)} cm/s` } : { label: "Mass of the asteroid", value: plain(data.asteroid_mass_kg / 1e9, 1), unit: "million tonnes", note: `${plain(Number(values.diameter_m))} m wide` },
      { label: "Energy of the hit", value: plain(data.energy_megatons, data.energy_megatons < 10 ? 1 : 0), unit: "megatons", note: `At ${plain(data.impact_speed_km_s, 1)} km/s. One megaton is a million tonnes of TNT` },
    ]} />
    <div className="chart-pair">
      <ChartPanel title="What the asteroid flies toward" action={data.best_years !== null && data.best_displacement_km > data.displacement_km * 1.05 ? <button type="button" className="button secondary" onClick={() => change({ warning_years: data.best_years! })}>Find the best moment</button> : undefined}
        note="The Earth, seen by the asteroid. The line shows where it arrives if the same push comes earlier or later. The Earth’s pull makes the dangerous ring larger than the Earth.">
        <Target data={data} />
      </ChartPanel>
      <ChartPanel title="The price of waiting" note="The curve is wavy because a push works best where the asteroid is close to the Sun and fast. Each further lap adds the same shift again.">
        <LineChart title="Push that just misses, by warning time" x={scan.years} series={charts.needed} xLabel="Years before the hit" unit="cm/s" log digits={2} limits={data.change_cm_s > 0 ? push : undefined} cursor={warning} formatX={(value) => plain(value, 1)} />
      </ChartPanel>
    </div>
    <ChartPanel title="How far your push moves it" note="A small push needs time. It changes the length of every lap a little, so the asteroid falls further behind, or gets further ahead, with each one.">
      <LineChart title="Shift at the Earth, by warning time" x={scan.years} series={charts.moved} xLabel="Years before the hit" unit="km" zero digits={0} limits={enough} cursor={warning} formatX={(value) => plain(value, 1)} />
    </ChartPanel>
  </>;
}

const pushing = (v: LabValues) => v.method === "push", hitting = (v: LabValues) => v.method === "impactor";

export function AsteroidDeflectionLab() {
  return <Lab<Result> path="asteroid-deflection/analyze" action="Push the asteroid" waiting="Following the asteroid…"
    defaults={{ impact_date: "2045-06-15", warning_years: 8, method: "push", speed_change_cm_s: 1.2, impactor_mass_kg: 580, impactor_speed_km_s: 6.1, momentum_factor: 3.6, diameter_m: 160, density_kg_m3: 2400, speed_up: true, semi_major_axis_au: 1.35, eccentricity: 0.32, inclination_deg: 6, outbound: true }}
    presets={[
      { name: "Eight years ahead", values: {} },
      { name: "The same push, one year ahead", values: { warning_years: 1 } },
      { name: "One month ahead", values: { warning_years: 0.083 } },
      { name: "One spacecraft like DART", values: { method: "impactor" } },
      { name: "A heavier spacecraft", values: { method: "impactor", impactor_mass_kg: 4000 } },
    ]}
    groups={[
      { title: "The push", fields: [
        { key: "warning_years", label: "Years before the hit", unit: "years", min: 0.02, max: 40, wide: true },
        { key: "method", label: "How to push", kind: "select", wide: true, options: [["push", "Give the speed change"], ["impactor", "Hit it with a spacecraft"]] },
        { key: "speed_change_cm_s", label: "Speed change", unit: "cm/s", min: 0, max: 1000, wide: true, when: pushing },
        { key: "impactor_mass_kg", label: "Spacecraft mass", unit: "kg", min: 0, max: 1000000, when: hitting }, { key: "impactor_speed_km_s", label: "Speed of the hit", unit: "km/s", min: 0, max: 60, when: hitting },
        { key: "momentum_factor", label: "Boost from thrown-out rock", min: 1, max: 10, wide: true, when: hitting, hint: "1 means none. DART reached about 3.6" },
      ] },
      { title: "The asteroid", fields: [
        { key: "diameter_m", label: "Asteroid width", unit: "m", min: 1, max: 20000 }, { key: "density_kg_m3", label: "Density", unit: "kg/m³", min: 500, max: 8000 },
        { key: "impact_date", label: "Day of the hit", kind: "date" },
      ] },
      { title: "Its invented orbit", advanced: true, fields: [
        { key: "semi_major_axis_au", label: "Orbit size", unit: "au", min: 0.55, max: 5 }, { key: "eccentricity", label: "Stretch", min: 0, max: 0.95 }, { key: "inclination_deg", label: "Orbit tilt", unit: "°", min: 0, max: 90 },
        { key: "outbound", label: "Hits on its way out", kind: "check", hint: "Off means on its way toward the Sun" }, { key: "speed_up", label: "Push it forward", kind: "check", hint: "Off means against its motion" },
      ] },
    ]}>{(data, values, change, before) => <Results data={data} values={values} change={change} before={before} />}</Lab>;
}

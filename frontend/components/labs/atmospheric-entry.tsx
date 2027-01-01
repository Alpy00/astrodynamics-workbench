"use client";

import { useMemo } from "react";

import { ChartPanel, Compare, Lab, plain, Stats, Takeaway, type Before, type LabResultBase, type LabValues } from "@/components/lab";
import { LineChart, steady } from "@/components/line-chart";
import { PlaybackBar, usePlayback } from "@/components/playback";
import { sampleAt, SpaceScene } from "@/components/space-scene";
import { CAPSULE } from "@/lib/craft-models";

interface Flight {
  angle_deg: number; outcome: "down" | "out" | "flying"; ends_s: number; end_speed_km_s: number; ground_distance_km: number; lowest_km: number;
  peak_load_g: number; peak_load_height_km: number; peak_load_s: number; rule_of_thumb_g: number;
  peak_heating_w_cm2: number; peak_heating_height_km: number; peak_heating_s: number; peak_glow_w_cm2: number; total_heat_j_cm2: number; skin_temperature_k: number;
  seconds_above_limit: number; returns_after_s: number | null;
  height_km: number[]; ground_km: number[]; speed_km_s: number[]; load_g: number[]; heating_w_cm2: number[];
}
interface Corridor { shallow_deg: number | null; steep_deg: number; width_deg: number; open: boolean; /** What lies beyond the steep end. */ steep_edge: "load" | "skip" | "none" }
interface Result extends LabResultBase {
  times_s: number[]; flights: Flight[]; ballistic_kg_m2: number; corridor: Corridor; steered_corridor: Corridor; steered_lift: number; one_degree_steeper_km: number | null;
  scan: { angle_deg: number[]; peak_load_g: number[]; stays: boolean[]; peak_heating_w_cm2: number[]; total_heat_j_cm2: number[]; ground_distance_km: number[] };
  nose: { radius_m: number[]; touch_w_cm2: number[]; glow_w_cm2: number[]; total_w_cm2: number[] };
  entry_height_km: number; parachute_height_km: number; earth_radius_km: number;
}
/** One colour per flight, the same in the picture, the cards and the charts. The picture is dark in both themes. */
const COLORS = ["#cfec92", "#7cc4ee", "#ff9a6b"];
const SLOTS = [1, 2, 3] as const;
const NAMES = ["Shallow", "Middle", "Steep"];
/** Turns the globe so that the flights cross Turkey and end near Kazakhstan, where crews from the Space Station often land. */
const GLOBE = (() => {
  const [lat, lon] = [44, 50].map((value) => value * Math.PI / 180), [s, c, S, C] = [Math.sin(lat), Math.cos(lat), Math.sin(lon), Math.cos(lon)];
  return [-S, C, 0, -s * C, -s * S, c, c * C, c * S, s];
})();
const clock = (seconds: number) => `${Math.floor(seconds / 60)} min ${String(Math.floor(seconds % 60)).padStart(2, "0")} s`;
const wait = (seconds: number) => seconds < 7200 ? `${plain(seconds / 60)} minutes` : seconds < 172800 ? `${plain(seconds / 3600)} hours` : `${plain(seconds / 86400)} days`;
const glow = (heating: number, most: number) => { const share = heating / most; return share > 0.6 ? "#fff3d6" : share > 0.25 ? "#ffc46b" : "#ff7a45"; };

function Descent({ data, limit }: { data: Result; limit: number }) {
  const { flights, earth_radius_km: radius } = data;
  const play = usePlayback(data.times_s.length, { seconds: 22 });
  const now = play.index, time = data.times_s[now];
  const view = useMemo(() => {
    const longest = Math.max(...flights.map((flight) => flight.ground_distance_km));
    // Real heights would be a thin line above such a long path, so they are drawn larger.
    const scale = Math.max(1, Math.min(8, Math.round(longest * 0.24 / data.entry_height_km)));
    const middle = longest / 2 / radius, apart = longest * 0.045;
    const place = (ground: number, height: number, row: number) => {
      const angle = ground / radius - middle, r = radius + Math.max(0, height) * scale;
      return [r * Math.sin(angle), -row * apart, r * Math.cos(angle)];
    };
    const paths = flights.map((flight, index) => flight.ground_km.map((ground, at) => place(ground, flight.height_km[at], index - 1)));
    const top = Array.from({ length: 61 }, (_, index) => place(longest * index / 60, data.entry_height_km, 0));
    return { scale, paths, top, fit: [place(0, 0, 1), place(longest, 0, 1), place(0, data.entry_height_km * 1.25, -1), place(longest, data.entry_height_km * 1.25, -1)] };
  }, [flights, data.entry_height_km, radius]);
  const hottest = Math.max(...flights.map((flight) => flight.peak_heating_w_cm2)), hardest = Math.max(limit, ...flights.map((flight) => flight.peak_load_g));
  const ended = flights.map((flight) => time >= flight.ends_s);
  const trails = flights.flatMap((flight, index) => {
    const heat = flight.heating_w_cm2[now];
    if (ended[index] || heat < 0.04 * hottest) return [];
    const from = Math.max(0, now - 3 - Math.round(9 * heat / hottest));
    return [{ name: `Glow ${index}`, points: [...view.paths[index].slice(from, now + 1), sampleAt(view.paths[index], play.frame)], color: glow(heat, hottest), width: 4 + 6 * heat / hottest, legend: false }];
  });
  const poses = flights.map((_, index) => {
    const path = view.paths[index], a = path[Math.min(now, path.length - 2)], b = path[Math.min(now, path.length - 2) + 1];
    const step = b.map((value, axis) => value - a[axis]), size = Math.hypot(...step);
    const nose = size > 1e-6 ? step.map((value) => value / size) : [0, 0, -1];
    return [nose, [0, 1, 0], [-nose[2], 0, nose[0]]];
  });
  return <section className="stage">
    <header><h2>Three ways home</h2></header>
    <SpaceScene label="Three capsules entering the air at different angles" frame={play.frame} tall azimuth={-90} elevation={9} closeUp centerOnBody={false} fit={view.fit} scaleBar={false}
      body={{ name: "Earth", radius, texture: "earth", rotation: GLOBE }}
      tracks={[
        { name: "Edge of the air, 125 km", points: view.top, color: "#7f8cb0", width: 1.2, dash: [3, 6] },
        ...flights.map((flight, index) => ({ name: `${NAMES[index]}, ${plain(flight.angle_deg, 2)}°`, points: view.paths[index], color: COLORS[index], width: 2, trail: true })), ...trails,
      ]}
      movers={flights.map((flight, index) => ({ name: `${NAMES[index]} capsule`, points: view.paths[index], color: COLORS[index], model: CAPSULE, pixels: 30, pose: poses[index], label: false, onboard: false }))}
      markers={flights.flatMap((flight, index) => ended[index] ? [{ name: flight.outcome === "out" ? "Back in space" : "Parachute", at: view.paths[index][view.paths[index].length - 1], color: COLORS[index], shape: "ring" as const }] : [])}
      note={`Heights are drawn ${view.scale === 1 ? "true to scale" : `${view.scale} times larger`}. The three capsules fly side by side only so that you can compare them. The place on the globe is an example.`} />
    <PlaybackBar play={play} name="entry" label={clock(time)} />
    <div className="entry-cards">{flights.map((flight, index) => {
      const load = flight.load_g[now], heat = flight.heating_w_cm2[now], done = ended[index];
      return <section key={index} style={{ "--flight": COLORS[index] } as React.CSSProperties}>
        <h3><i />{NAMES[index]}, {plain(flight.angle_deg, 2)}°</h3>
        <p>{!done ? <>{steady(flight.height_km[now], 0)} km up at {steady(flight.speed_km_s[now], 1)} km/s</> : flight.outcome === "out" ? "Bounced back into space" : flight.outcome === "down" ? `Parachute after ${clock(flight.ends_s)}` : "Still flying"}</p>
        <Meter label="Load" value={done ? 0 : load} most={hardest} peak={flight.peak_load_g} unit="g" digits={1} limit={limit} />
        <Meter label="Heating" value={done ? 0 : heat} most={hottest} peak={flight.peak_heating_w_cm2} unit="W/cm²" digits={0} />
      </section>;
    })}</div>
  </section>;
}

/** The value now as a bar, the highest value of the flight as a tick. */
function Meter({ label, value, most, peak, unit, digits, limit }: { label: string; value: number; most: number; peak: number; unit: string; digits: number; limit?: number }) {
  const at = (amount: number) => `${Math.min(100, amount / most * 100)}%`;
  return <div className="entry-meter" data-over={limit !== undefined && value > limit ? true : undefined}>
    <span>{label}</span><strong>{steady(value, digits)} {unit}</strong>
    <div><b style={{ width: at(value) }} /><i style={{ left: at(peak) }} />{limit !== undefined ? <em style={{ left: at(limit) }} title={`Limit ${plain(limit)} g`} /> : null}</div>
    <small>Highest {plain(peak, digits)} {unit}{limit !== undefined && peak > limit ? ", above your limit" : ""}</small>
  </div>;
}

const between = (item: Corridor) => !item.open ? "No angle works"
  : item.steep_edge === "none" ? item.shallow_deg === null ? `Any angle up to ${plain(item.steep_deg)}°` : `${plain(item.shallow_deg, 1)}° or steeper`
  : item.shallow_deg === null ? `Up to ${plain(item.steep_deg, 1)}°` : `${plain(item.shallow_deg, 1)}° to ${plain(item.steep_deg, 1)}°`;

function Results({ data, values, before }: { data: Result; values: LabValues; before: Before<Result> | null }) {
  const { flights, corridor, scan, nose } = data, limit = Number(values.limit_g);
  const [shallow, middle, steep] = flights;
  const charts = useMemo(() => {
    const cut = (flight: Flight, list: number[]) => list.map((value, index) => data.times_s[index] > flight.ends_s ? null : value);
    const line = (pick: (flight: Flight) => number[]) => flights.map((flight, index) => ({ name: `${NAMES[index]}, ${plain(flight.angle_deg, 2)}°`, values: cut(flight, pick(flight)), slot: SLOTS[index] }));
    return { load: line((flight) => flight.load_g), heat: line((flight) => flight.heating_w_cm2) };
  }, [data, flights]);
  const byAngle = useMemo(() => [{ name: "Highest load", values: scan.peak_load_g.map((value, index) => scan.stays[index] ? value : null), slot: 2 as const }], [scan]);
  const limits = useMemo(() => [{ value: limit, label: `Your limit, ${plain(limit)} g` }], [limit]);
  const byNose = useMemo(() => [{ name: "Both together", values: nose.total_w_cm2, slot: 2 as const }, { name: "Hot air touching it", values: nose.touch_w_cm2, slot: 1 as const, dashed: true }, { name: "Glow of the air", values: nose.glow_w_cm2, slot: 3 as const, dashed: true }], [nose]);
  const title = !corridor.open ? `No entry angle keeps the load below ${plain(limit)} g`
    : corridor.steep_edge === "none" ? corridor.shallow_deg === null ? `Every angle up to ${plain(corridor.steep_deg)}° keeps the load below ${plain(limit)} g` : `Come in at ${plain(corridor.shallow_deg, 1)}° or steeper`
    : corridor.shallow_deg === null ? `Come in at ${plain(corridor.steep_deg, 1)}° or less` : `Come in between ${plain(corridor.shallow_deg, 1)}° and ${plain(corridor.steep_deg, 1)}°`;
  const skipped = flights.filter((flight) => flight.outcome === "out");
  const text = <>
    {skipped.length ? <>At {plain(skipped[skipped.length - 1].angle_deg, 2)}° the capsule skips off the air like a stone off water{skipped[skipped.length - 1].returns_after_s ? <> and comes back only {wait(skipped[skipped.length - 1].returns_after_s!)} later</> : <> and never comes back</>}. </> : <>The shallow flight takes {plain(shallow.total_heat_j_cm2 / steep.total_heat_j_cm2, 1)} times as much heat in total as the steep one, but the load stays at {plain(shallow.peak_load_g, 1)} g. </>}
    At {plain(steep.angle_deg, 2)}° everyone on board weighs {plain(steep.peak_load_g)} times as much as usual{steep.peak_load_g > limit ? <>, which is above your limit of {plain(limit)} g</> : null}.
  </>;
  return <>
    <Takeaway tone={corridor.open ? "good" : "warn"} title={title}>
      {text}{corridor.steep_edge === "skip" ? <> Steeper than {plain(corridor.steep_deg, 1)}°, its own lift throws it out of the air again.</> : corridor.steep_edge === "none" ? <> Angles above {plain(corridor.steep_deg)}° were not tried.</> : null}{corridor.shallow_deg !== null && Number(values.lift_to_drag) < 0.3 ? <> A capsule that can steer like Apollo could use {data.steered_corridor.open ? <>{between(data.steered_corridor)}</> : "no angle either"}.</> : null}
    </Takeaway>
    {before ? <Compare changes={before.changes} rows={[
      { label: "Highest load, middle flight", was: before.result.flights[1].peak_load_g, now: middle.peak_load_g, show: (value) => `${plain(value, 1)} g`, more: "worse" },
      { label: "Highest heating, middle flight", was: before.result.flights[1].peak_heating_w_cm2, now: middle.peak_heating_w_cm2, show: (value) => `${plain(value)} W/cm²`, more: "worse" },
      { label: "Width of the safe angles", was: before.result.corridor.width_deg, now: corridor.width_deg, show: (value) => `${plain(value, 2)}°`, more: "better" },
    ]} /> : null}
    <Descent data={data} limit={limit} />
    <Stats items={[
      { label: "Safe entry angles", value: between(corridor), note: !corridor.open ? "Each one skips out or brakes too hard" : scan.stays.every(Boolean) ? "No angle makes it skip back into space" : corridor.shallow_deg === null ? "Even the flattest angle works" : corridor.steep_edge === "none" ? `Nothing above ${plain(corridor.steep_deg)}° was tried` : `Only ${plain(corridor.width_deg, 1)}° wide` },
      { label: "With steering", value: between(data.steered_corridor), note: `Lift of ${data.steered_lift} times the drag, up or down as needed` },
      { label: "Skin of the nose", value: plain(middle.skin_temperature_k - 273.15, 0), unit: "°C", note: `Middle flight, if the heat shield only glowed` },
      { label: "Missing the angle by 1°", value: data.one_degree_steeper_km === null ? "—" : plain(Math.abs(data.one_degree_steeper_km), Math.abs(data.one_degree_steeper_km) < 20 ? 1 : 0), unit: data.one_degree_steeper_km === null ? undefined : "km",
        note: data.one_degree_steeper_km === null ? "One of the two flights does not come down" : `${data.one_degree_steeper_km < 0 ? "Longer" : "Shorter"} middle flight when it comes in 1° steeper` },
    ]} />
    <div className="chart-pair">
      <ChartPanel title="What the crew feels" note="1 g is your normal weight. The air is so thin at first that nothing happens for a while, and then the braking comes all at once.">
        <LineChart title="Load during the flight" x={data.times_s} series={charts.load} xLabel="Seconds after 125 km" unit="g" digits={1} zero limits={limits} />
      </ChartPanel>
      <ChartPanel title="What the heat shield feels" note="The hottest point of the nose. The heat peaks earlier than the load, because it grows with the third power of the speed.">
        <LineChart title="Heating during the flight" x={data.times_s} series={charts.heat} xLabel="Seconds after 125 km" unit="W/cm²" digits={0} zero />
      </ChartPanel>
      <ChartPanel title="Every angle at this speed" note={scan.stays[0] ? "Even the flattest entry from orbit costs several g without lift." : "The line starts where the capsule stops skipping back into space."}>
        <LineChart title="Highest load by entry angle" x={scan.angle_deg} series={byAngle} xLabel="Entry angle, degrees" unit="g" digits={1} zero limits={limits} cursor={middle.angle_deg} />
      </ChartPanel>
      <ChartPanel title="Why capsules are blunt" note={middle.peak_glow_w_cm2 > 1 ? "A blunt nose keeps the hot air away from the skin. Above 9 km/s that air also glows, and a blunt nose has more glowing air in front of it." : "A blunt nose pushes the hot air ahead of it and stays cooler. A pointed one would touch it. The glow of the air matters only above 9 km/s."}>
        <LineChart title="Highest heating by nose radius" x={nose.radius_m} series={byNose} xLabel="Nose radius, m (middle flight)" unit="W/cm²" digits={0} zero cursor={Number(values.nose_radius_m)} />
      </ChartPanel>
    </div>
  </>;
}

const payload = (v: LabValues) => ({
  speed_km_s: v.speed_km_s, angles_deg: [v.shallow, v.middle, v.steep].map(Number).sort((a, b) => a - b), mass_kg: v.mass_kg, diameter_m: v.diameter_m,
  nose_radius_m: v.nose_radius_m, drag_coefficient: v.drag_coefficient, lift_to_drag: v.lift_to_drag, limit_g: v.limit_g,
});

export function AtmosphericEntryLab() {
  return <Lab<Result> path="atmospheric-entry/analyze" action="Fly all three" waiting="Falling through the air…" payload={payload}
    defaults={{ speed_km_s: 7.8, shallow: 1.5, middle: 4, steep: 12, mass_kg: 5500, diameter_m: 3.9, nose_radius_m: 4.7, drag_coefficient: 1.3, lift_to_drag: 0, limit_g: 12 }}
    presets={[
      { name: "Crew from low orbit", values: {} },
      { name: "Crew from the Moon", values: { speed_km_s: 11, shallow: 5, middle: 6, steep: 12 } },
      { name: "The same, with lift", values: { lift_to_drag: 0.3 } },
      { name: "Stardust, 2006", values: { speed_km_s: 12.6, shallow: 5, middle: 8.4, steep: 12, mass_kg: 45.8, diameter_m: 0.811, nose_radius_m: 0.2286, drag_coefficient: 1.5, limit_g: 40 } },
    ]}
    groups={[
      { title: "Coming in", fields: [
        { key: "speed_km_s", label: "Entry speed", unit: "km/s", min: 6, max: 16, wide: true, hint: "7.8 from low orbit, 11 from the Moon" },
        { key: "shallow", label: "Shallow angle", unit: "°", min: 0.3, max: 60 }, { key: "middle", label: "Middle angle", unit: "°", min: 0.3, max: 60 }, { key: "steep", label: "Steep angle", unit: "°", min: 0.3, max: 60 },
      ] },
      { title: "The capsule", fields: [
        { key: "mass_kg", label: "Mass", unit: "kg", min: 1, max: 200000 }, { key: "diameter_m", label: "Width", unit: "m", min: 0.1, max: 15 },
        { key: "nose_radius_m", label: "Nose radius", unit: "m", min: 0.02, max: 15, hint: "Large means blunt" }, { key: "limit_g", label: "Highest load allowed", unit: "g", min: 2, max: 200 },
      ] },
      { title: "More settings", advanced: true, fields: [{ key: "drag_coefficient", label: "Drag coefficient", min: 0.3, max: 2.5 }, { key: "lift_to_drag", label: "Lift over drag", min: 0, max: 1, hint: "0 falls like a stone, 0.3 like Apollo" }] },
    ]}>{(data, values, _change, before) => <Results data={data} values={values} before={before} />}</Lab>;
}

"use client";

import { useMemo, type ReactNode } from "react";

import { ChartPanel, Compare, Lab, plain, Stats, Takeaway, type Before, type LabResultBase, type LabValues } from "@/components/lab";
import { LineChart } from "@/components/line-chart";
import { SpaceScene, type SceneMarker, type SceneMover } from "@/components/space-scene";
import { designedSatellite, PERSON } from "@/lib/craft-models";

type Source = "input" | "estimate" | "computed";
interface Part { key: string; name: string; kg: number; source: Source }
interface Load { key: string; name: string; working_w: number | null; minutes_per_lap: number | null; average_w: number; source: Source }
interface Size { width: number; height: number; span: number; mirror: number; antenna: number }
interface Settled {
  converged: true; total_kg: number; dry_kg: number; parts: Part[]; loads: Load[]; load_w: number; extra_per_kg: number | null;
  changes: { input: string; change: string; added_kg: number | null }[];
  antenna_study: { antenna_m: number[]; total_kg: (number | null)[]; radio_w: number[] };
  camera: { detail_m: number };
  radio: { rate_mbit_s: number; transmitter_w: number; gain_dbi: number; half_beam_deg: number; distance_km: number; antenna_kg: number };
  power: { array_m2: number; battery_wh: number; shadow_min: number; lap_min: number };
  wheels: { torque_nm: number; momentum_nms: number; inertia_kg_m2: number; outside_table: boolean };
  fuel: { drag_m_s: number; down_m_s: number; reserve_m_s: number };
  size_m: Size;
}
type Result = LabResultBase & { rounds: number; gap_kg: number | null; history_kg: (number | null)[] } & (Settled | { converged: false });

const SOURCES: Record<Source, [name: string, meaning: string]> = {
  input: ["You chose", "A number from the form."], estimate: ["Rule of thumb", "Estimated from a few real parts."], computed: ["Calculated", "Follows from the other numbers by physics."],
};
const kilo = (value: number) => `${plain(value, value < 100 ? 1 : 0)} kg`;
const watt = (value: number) => `${plain(value, value < 0.95 ? 2 : value < 100 ? 1 : 0)} W`;
const LEVEL = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];

function Tag({ source }: { source: Source }) {
  return <em className="source-tag" data-source={source} title={SOURCES[source][1]}>{SOURCES[source][0]}</em>;
}

/** What each part needs, with the change since the last design. */
function Shares({ rows, show }: { rows: { key: string; name: string; note?: ReactNode; value: number; was?: number; source: Source }[]; show: (value: number) => string }) {
  const most = Math.max(...rows.map((row) => Math.max(row.value, row.was ?? 0)), 1e-9);
  return <ul className="budget shares">{rows.map(({ key, name, note, value, was, source }) => {
    const change = was === undefined || show(value) === show(was) ? null : value - was;
    return <li key={key}>
      <span>{name}<small><Tag source={source} />{note ? <> {note}</> : null}</small></span>
      <i>{was !== undefined && change !== null ? <u style={{ width: `${was / most * 100}%` }} /> : null}<b data-key={key} style={{ width: `${value / most * 100}%` }} /></i>
      <strong>{show(value)}{change === null ? null : <small>{change > 0 ? "+" : "−"}{show(Math.abs(change))}</small>}</strong>
    </li>;
  })}</ul>;
}

function Scene({ now, before }: { now: Settled; before: Settled | null }) {
  const size = now.size_m, old = before?.size_m;
  const changed = old && (["width", "height", "span", "mirror", "antenna"] as const).some((key) => Math.abs(old[key] / size[key] - 1) > 0.01) ? old : null;
  const { movers, markers, fit } = useMemo(() => {
    const reach = Math.max(size.span, size.width) / 2, person = -(reach + 0.75), past = changed ? reach + Math.max(changed.span, changed.width) / 2 + 0.5 : 0;
    const low = -Math.max(size.height / 2 + size.mirror * 0.55, 0.875), floor = (tall: number) => (low + tall) / 1000;
    const movers: SceneMover[] = [
      { name: "This design", points: [[0, 0, floor(size.height / 2 + size.mirror * 0.55)]], color: "#cfec92", model: designedSatellite(size), pose: LEVEL, onboard: false, label: false },
      { name: "A person", points: [[0, person / 1000, floor(0.875)]], color: "#9aa3b8", model: PERSON, pose: [[0, 1, 0], [-1, 0, 0], [0, 0, 1]], onboard: false, label: false, follow: false },
      ...(changed ? [{ name: "Last design", points: [[0, past / 1000, floor(changed.height / 2 + changed.mirror * 0.55)]], color: "#9aa3b8", model: designedSatellite(changed, "#8189a0"), pose: LEVEL, onboard: false, label: false }] : []),
    ];
    const under = (y: number, name: string, color: string): SceneMarker => ({ name, at: [0, y / 1000, (low - 0.12) / 1000], color, shape: "dot" });
    const markers = [under(0, "This design", "#cfec92"), under(person, "1.75 m", "#9aa3b8"), ...(changed ? [under(past, "Last design", "#9aa3b8")] : [])];
    const top = Math.max(size.height, changed?.height ?? 0, 0.9) + low;
    const fit = [[0, (person - 0.3) / 1000, low / 1000], [0, (changed ? past + changed.span / 2 : reach + 0.4) / 1000, top / 1000]];
    return { movers, markers, fit };
  }, [size, changed]);
  return <section className="stage">
    <header><h2>{changed ? "Before and now" : "Your satellite"}</h2></header>
    <SpaceScene key={changed ? "two" : "one"} label="The satellite next to a person" unit="m" azimuth={-24} elevation={9} fit={fit} centerOnBody={false} movers={movers} markers={markers}
      overlay={<><div><small>Weight</small><strong>{kilo(now.total_kg)}</strong></div><div><small>Body</small><strong>{plain(size.width, 2)} × {plain(size.height, 2)} m</strong></div><div><small>Wing tip to wing tip</small><strong>{plain(size.span, 1)} m</strong></div></>}
      note="Drawn from the calculated sizes, true to scale. The camera and the antenna look down." />
  </section>;
}

function Rounds({ data }: { data: Result }) {
  const x = useMemo(() => data.history_kg.map((_, index) => index), [data]);
  const series = useMemo(() => [{ name: "Weight", values: data.history_kg, slot: 1 as const }], [data]);
  return <ChartPanel title={data.converged ? "How it settles" : "It never settles"} note={data.converged
    ? <>A heavier satellite needs a bigger frame, stronger wheels and more fuel, which makes it heavier again. After {plain(data.rounds)} rounds nothing changes any more.</>
    : <>Each round starts with the weight from the round before. A real design would come to rest on one value.</>}>
    <LineChart title="Weight after each round of the calculation" x={x} series={series} xLabel="Round" unit="kg" digits={0} zero formatX={(value) => plain(value)} />
  </ChartPanel>;
}

function Results({ data, values, change, before }: { data: Result; values: LabValues; change: (next: LabValues) => void; before: Before<Result> | null }) {
  const old = before?.result.converged ? before.result : null;
  const antenna = useMemo(() => data.converged ? [{ name: "Power while sending", values: data.antenna_study.radio_w, slot: 2 as const }] : [], [data]);
  if (!data.converged) return <>
    <Takeaway tone="warn" title="There is no such satellite">
      The calculation finds no weight that fits. After {plain(data.rounds)} rounds, {data.gap_kg === null ? <>the weight has grown without end.</> : <>one round still added {kilo(data.gap_kg)}.</>} So there are no results to show. Use less fuel, a smaller frame or a stronger engine.
    </Takeaway>
    <div className="chart-pair"><Rounds data={data} /></div>
  </>;
  const was = (key: string) => old?.parts.find((part) => part.key === key)?.kg, drew = (key: string) => old?.loads.find((load) => load.key === key)?.average_w;
  const { size_m: size, power, radio, wheels, fuel } = data;
  const notes: Record<string, ReactNode> = {
    camera: <>shows {plain(data.camera.detail_m, 2)} m</>, array: <>{plain(power.array_m2, 2)} m²</>, battery: <>{plain(power.battery_wh)} Wh</>,
    wheels: <>4 × {plain(wheels.momentum_nms, 1)} N·m·s</>, fuel: <>{plain(fuel.drag_m_s + fuel.down_m_s + fuel.reserve_m_s)} m/s</>, margin: <>added once</>,
  };
  const largest = data.changes[0], most = Math.max(...data.changes.map((item) => Math.abs(item.added_kg ?? 0)), 1e-6);
  return <>
    <Takeaway title={<>It weighs {kilo(data.total_kg)}</>}>
      {data.extra_per_kg ? <>One more kilogram in the camera makes the whole satellite {plain(data.extra_per_kg, 1)} kg heavier, because the frame, the wheels and the fuel grow with it. </> : null}
      {largest?.added_kg ? <>{largest.change} would add {kilo(largest.added_kg)}, more than any other change below.</> : null}
    </Takeaway>
    {before && old ? <Compare changes={before.changes} rows={[
      { label: "Weight", was: old.total_kg, now: data.total_kg, show: kilo, more: "worse" },
      { label: "Power it needs", was: old.load_w, now: data.load_w, show: watt, more: "worse" },
      { label: "Fuel", was: old.parts.find((part) => part.key === "fuel")!.kg, now: data.parts.find((part) => part.key === "fuel")!.kg, show: kilo, more: "worse" },
    ]} /> : null}
    <Scene now={data} before={old} />
    <Stats items={[
      { label: "Weight", value: plain(data.total_kg, data.total_kg < 100 ? 1 : 0), unit: "kg", note: `${kilo(data.dry_kg)} without fuel` },
      { label: "Power it needs", value: plain(data.load_w), unit: "W", note: "Average over one lap, with margin" },
      { label: "Solar panels", value: plain(power.array_m2, 2), unit: "m²", note: `Up to ${plain(power.shadow_min)} of ${plain(power.lap_min)} minutes are dark` },
      { label: "Smallest detail", value: plain(data.camera.detail_m, 2), unit: "m", note: "Straight down, set by the mirror" },
    ]} />
    <div className="chart-pair">
      <ChartPanel title="Where the weight goes" note={wheels.outside_table ? "These wheels are outside the range of the real ones behind the rule of thumb." : old ? "The grey bars show your last design." : undefined}>
        <Shares show={kilo} rows={data.parts.map((part) => ({ key: part.key, name: part.name, value: part.kg, was: was(part.key), source: part.source, note: notes[part.key] }))} />
      </ChartPanel>
      <div className="chart-stack">
        <ChartPanel title="Where the power goes" note="Averages over one lap. A camera that works for a few minutes adds little, even if it draws a lot.">
          <Shares show={watt} rows={data.loads.map((load) => ({ key: load.key, name: load.name, value: load.average_w, was: drew(load.key), source: load.source, note: load.working_w === null ? "added once" : <>{watt(load.working_w)} for {plain(load.minutes_per_lap!, 1)} min</> }))} />
        </ChartPanel>
        <Rounds data={data} />
      </div>
    </div>
    <div className="chart-pair">
      <ChartPanel title="What would change it most?" note="Each line changes one input and calculates the whole satellite again.">
        <ul className="budget shares">{data.changes.map((item) => <li key={item.input}>
          <span>{item.change}</span><i><b style={{ width: `${Math.max(0, item.added_kg ?? most) / most * 100}%` }} /></i>
          <strong>{item.added_kg === null ? "impossible" : `${item.added_kg < -0.05 ? "−" : "+"}${kilo(Math.abs(item.added_kg))}`}</strong>
        </li>)}</ul>
      </ChartPanel>
      <ChartPanel title="A small antenna needs more power" action={size.antenna > 0.11 ? <button type="button" className="button secondary" onClick={() => change({ antenna_cm: Math.max(5, Math.round(Number(values.antenna_cm) / 2)) })}>Halve the antenna</button> : undefined}
        note={<>It sends {plain(radio.rate_mbit_s)} Mbit/s over {plain(radio.distance_km)} km. Half the width needs four times the power, but only while it sends. A large antenna must also be aimed better: this one may miss by {plain(radio.half_beam_deg, 1)}°.</>}>
        <LineChart title="Power of the radio while it sends, by antenna width" x={data.antenna_study.antenna_m} series={antenna} xLabel="Antenna width in m" unit="W" log digits={1} cursor={Math.max(0.1, Math.min(1.5, size.antenna))} formatX={(value) => plain(value, 1)} />
      </ChartPanel>
    </div>
  </>;
}

const known = (values: LabValues) => Boolean(values.camera_known);

export function SpacecraftBudgetLab() {
  return <Lab<Result> path="spacecraft-budget/analyze" action="Weigh the satellite" waiting="Adding up the parts…"
    defaults={{ mirror_cm: 35, camera_known: false, camera_mass_kg: 57, camera_power_w: 116, data_gbit_day: 1000, antenna_cm: 20, other_mass_kg: 20, other_power_w: 100, turn_deg: 60, turn_s: 40, altitude_km: 510, years: 5, reserve_m_s: 30, mass_margin_percent: 20, power_margin_percent: 20, structure_percent: 25, body_density_kg_m3: 250, camera_minutes: 4, contact_minutes_day: 60, ground_dish_m: 3.7, frequency_ghz: 8.2, isp_s: 220, crossing_hour: 10.5, air_factor: 1, array_efficiency: 22, battery_wh_kg: 130, depth_limit_percent: 30 }}
    presets={[
      { name: "A camera satellite", values: {} },
      { name: "See twice as sharp", values: { mirror_cm: 70 } },
      { name: "Turn twice as fast", values: { turn_s: 20 } },
      { name: "Send all day long", values: { data_gbit_day: 20000, contact_minutes_day: 1440, ground_dish_m: 0.6 } },
      { name: "Fly lower", values: { altitude_km: 400 } },
      { name: "Far too much fuel", values: { reserve_m_s: 3000 } },
    ]}
    payload={({ mirror_cm, antenna_cm, array_efficiency, camera_known, camera_mass_kg, camera_power_w, ...rest }) => ({
      ...rest, mirror_m: Number(mirror_cm) / 100, antenna_m: Number(antenna_cm) / 100, array_efficiency: Number(array_efficiency) / 100, ...(camera_known ? { camera_mass_kg, camera_power_w } : {}),
    })}
    groups={[
      { title: "Camera", fields: [
        { key: "mirror_cm", label: "Mirror width", unit: "cm", min: 1, max: 300, wide: true }, { key: "camera_known", label: "I know the camera’s weight", kind: "check", wide: true },
        { key: "camera_mass_kg", label: "Camera weight", unit: "kg", min: 0, max: 10000, when: known }, { key: "camera_power_w", label: "Camera power", unit: "W", min: 0, max: 20000, when: known },
      ] },
      { title: "Radio", fields: [
        { key: "data_gbit_day", label: "Data per day", unit: "Gbit", min: 0, max: 1000000 }, { key: "antenna_cm", label: "Antenna width", unit: "cm", min: 5, max: 500 },
      ] },
      { title: "Other equipment", fields: [
        { key: "other_power_w", label: "Power", unit: "W", min: 1, max: 20000 }, { key: "other_mass_kg", label: "Weight", unit: "kg", min: 0, max: 10000 },
      ] },
      { title: "Turning", fields: [
        { key: "turn_deg", label: "Turn", unit: "°", min: 0.5, max: 180 }, { key: "turn_s", label: "Time for it", unit: "s", min: 2, max: 3600 },
      ] },
      { title: "Orbit and fuel", fields: [
        { key: "altitude_km", label: "Height", unit: "km", min: 250, max: 1500 }, { key: "years", label: "Years in orbit", min: 0, max: 25 }, { key: "reserve_m_s", label: "Fuel reserve", unit: "m/s", min: 0, max: 10000, wide: true },
      ] },
      { title: "Margins and frame", advanced: true, fields: [
        { key: "mass_margin_percent", label: "Weight margin", unit: "%", min: 0, max: 100 }, { key: "power_margin_percent", label: "Power margin", unit: "%", min: 0, max: 100 },
        { key: "structure_percent", label: "Frame share", unit: "%", min: 0, max: 95, hint: "Of the weight without fuel" }, { key: "body_density_kg_m3", label: "Body density", unit: "kg/m³", min: 20, max: 3000 },
      ] },
      { title: "More settings", advanced: true, fields: [
        { key: "camera_minutes", label: "Camera on, per lap", unit: "min", min: 0, max: 90 }, { key: "contact_minutes_day", label: "Contact per day", unit: "min", min: 1, max: 1440 },
        { key: "ground_dish_m", label: "Dish on the ground", unit: "m", min: 0.5, max: 40 }, { key: "frequency_ghz", label: "Frequency", unit: "GHz", min: 1, max: 50 },
        { key: "isp_s", label: "Engine strength", unit: "s", min: 30, max: 5000 }, { key: "air_factor", label: "Air density factor", min: 0, max: 20, hint: "About 3 in active years" },
        { key: "array_efficiency", label: "Panel efficiency", unit: "%", min: 2, max: 50 }, { key: "battery_wh_kg", label: "Battery", unit: "Wh/kg", min: 5, max: 1000 },
        { key: "depth_limit_percent", label: "Deepest discharge", unit: "%", min: 5, max: 100 }, { key: "crossing_hour", label: "Crossing time", unit: "h", min: 0, max: 24 },
      ] },
    ]}>{(data, values, change, before) => <Results data={data} values={values} change={change} before={before} />}</Lab>;
}

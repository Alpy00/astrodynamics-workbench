"use client";

import { useMemo } from "react";

import { ChartPanel, Lab, plain, Readout, Stats, Takeaway, type LabResultBase, type LabValues } from "@/components/lab";
import { format, LineChart } from "@/components/line-chart";
import { PlaybackBar, usePlayback } from "@/components/playback";
import { SpaceScene } from "@/components/space-scene";
import { SATELLITE } from "@/lib/craft-models";

interface Result extends LabResultBase {
  elapsed_s: number[]; positions_km: number[][]; sun_direction: number[][]; illumination: number[]; generated_w: number[]; battery_percent: number[]; load_w: number;
  eclipses: { start_s: number; end_s: number; duration_min: number }[]; longest_eclipse_min: number; sunlit_fraction: number; beta_deg: number; average_generation_w: number; minimum_battery_percent: number; final_battery_percent: number; battery_change_wh: number; lap_change_wh: number | null; unmet_energy_wh: number; period_s: number;
  sizing: { array_area_m2: number | null; battery_wh: number | null; depth_limit_percent: number | null };
  year: { day: number[]; beta_deg: number[]; eclipse_minutes_per_orbit: number[]; node_rate_deg_day: number }; epoch_utc: string;
}
const EARTH = 6378.137, DAY = "#ffd36b", NIGHT = "#6f86bd";
const shade = (light: number) => light > 0.99 ? DAY : light < 0.01 ? NIGHT : "#c79a72";
const watts = (value: number) => value >= 10000 ? `${plain(value / 1000, 1)} kW` : `${plain(value, value < 20 ? 1 : 0)} W`;
const energy = (value: number) => value >= 10000 ? `${plain(value / 1000, 1)} kWh` : `${plain(value, value < 10 ? 1 : 0)} Wh`;
const area = (value: number) => value < 0.5 ? `${plain(value * 10000)} cm²` : `${plain(value, 2)} m²`;

/** The battery as a battery: how full it is, and which way the energy flows. */
function Battery({ percent, net }: { percent: number; net: number }) {
  const flow = percent >= 99.95 && net >= 0 ? "Full" : net >= 0 ? `Charging, +${watts(net)}` : `Draining, −${watts(-net)}`;
  return <div className="battery"><small>Battery</small><div className="battery-shell" data-low={percent < 25 || undefined}><i style={{ width: `${percent}%` }} /><strong>{plain(percent)}%</strong></div><small>{flow}</small></div>;
}

function Results({ data, values }: { data: Result; values: LabValues }) {
  // The scene replays the first three laps; the charts cover the whole study.
  const count = Math.max(2, Math.min(data.elapsed_s.length, data.elapsed_s.findIndex((value) => value > 3 * data.period_s) + 1 || data.elapsed_s.length));
  const play = usePlayback(count, { seconds: 24 });
  const points = useMemo(() => data.positions_km.slice(0, count), [data, count]);
  const colors = useMemo(() => data.illumination.slice(0, count).map(shade), [data, count]);
  const hours = useMemo(() => data.elapsed_s.map((value) => value / 3600), [data]);
  const series = useMemo(() => ({ battery: [{ name: "Battery charge", values: data.battery_percent, area: true }], power: [{ name: "Solar power", values: data.generated_w, slot: 3 as const, area: true }], year: [{ name: "Time in shadow", values: data.year.eclipse_minutes_per_orbit, slot: 2 as const, area: true }], load: [{ value: data.load_w, label: `The satellite uses ${watts(data.load_w)}` }] }), [data]);
  const now = play.index, sun = data.sun_direction[now], light = data.illumination[now];
  const reach = Math.max(...points.map((point) => Math.hypot(...point)));
  const shadow = [-1, 1].map((side) => {
    // Edges of the simple cylindrical shadow, for orientation only.
    const flat = Math.hypot(sun[0], sun[1]) || 1;
    const edge = [-sun[1] / flat * EARTH * side, sun[0] / flat * EARTH * side, 0];
    return [edge, edge.map((value, axis) => value - sun[axis] * reach * 1.25)];
  });
    const dark = data.year.eclipse_minutes_per_orbit, clear = dark.filter((value) => value === 0).length, worst = Math.max(...dark);
  const date = (value: number) => new Date(Date.parse(data.epoch_utc) + value * 86400000).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
  const { sizing } = data;
  const have = { array: Number(values.array_area_m2), battery: Number(values.battery_wh) };
  const enough = { array: sizing.array_area_m2 !== null && have.array >= sizing.array_area_m2 * 0.999, battery: sizing.battery_wh !== null && have.battery >= sizing.battery_wh * 0.999 };
  // The same point of the orbit one lap earlier tells whether the battery runs down. Less than one lap has no such point.
  const powered = data.unmet_energy_wh <= 0, lap = data.load_w * data.period_s / 3600;
  const holding = data.lap_change_wh === null ? enough.array || data.load_w === 0 : data.lap_change_wh >= -0.01 * lap;
  const why = !holding ? "The panels make less than the satellite uses over a lap. Make them larger, or use less power."
    : enough.battery ? "The panels are large enough, but the battery starts too empty." : "The panels make enough over a whole lap, but the battery is too small to bridge the time without it. Choose a larger one, or use less power.";
  return <>
    <Takeaway tone={powered && holding ? "good" : "warn"} title={!powered ? "The power fails: the battery runs empty" : holding ? `Yes, it lasts. The battery never drops below ${plain(data.minimum_battery_percent)}%` : "It lasts for now, but the battery empties a little more on every lap"}>
      {data.eclipses.length ? <>On every lap the satellite spends up to {plain(data.longest_eclipse_min)} minutes in the Earth’s shadow and lives from its battery. {powered && holding ? "The panels fill it up again before the next night." : why}</> : <>On this date the orbit never enters the Earth’s shadow. {powered && holding ? "The panels alone carry the satellite." : why}</>}
    </Takeaway>
    <section className="stage">
      <header><h2>Day and night in orbit</h2></header>
      <SpaceScene label="Orbit coloured by sunlight and shadow" frame={play.frame} tall azimuth={Math.atan2(data.sun_direction[0][1], data.sun_direction[0][0]) * 180 / Math.PI + 105} elevation={24}
        tracks={[{ name: "In sunlight", points, color: DAY, colors, width: 3, trail: true }, { name: "In shadow", points: points.slice(0, 1), color: NIGHT }, ...shadow.map((edge) => ({ name: "Edge of the Earth’s shadow", points: edge, color: "#48608c", width: 1.4, dash: [4, 5] }))]}
        fit={points} body={{ name: "Earth", radius: EARTH, texture: "earth", light: sun }}
        arrows={[{ from: sun.map((value) => value * EARTH * 1.12), to: sun.map((value) => value * Math.max(reach, EARTH * 1.5) * 1.02), color: DAY, label: "To the Sun" }]}
        movers={[{ name: "Satellite", points, color: shade(light), model: SATELLITE, pixels: 80, chase: true }]}
        overlay={<><div className="step-text"><strong>{light > 0.99 ? "In sunlight" : light < 0.01 ? "In the Earth’s shadow" : "Sunrise or sunset"}</strong><p>{light > 0.5 ? `The panels make ${watts(data.generated_w[now])}. The satellite uses ${watts(data.load_w)}.` : `No sunlight. The battery feeds all ${watts(data.load_w)}.`}</p></div><Battery percent={data.battery_percent[now]} net={data.generated_w[now] - data.load_w} /><Readout items={[["Time", `${plain(data.elapsed_s[now] / 60)} min`]]} /></>}
        note="Orbit and Earth are to scale; the satellite is drawn far larger than life. The Earth’s map is not turned to the time of day." />
      <PlaybackBar play={play} name="orbit" label={`Lap ${plain(data.elapsed_s[now] / data.period_s + 1, 1)}`} events={data.eclipses.filter((item) => item.start_s > 0 && item.start_s < data.elapsed_s[count - 1]).map((item, index) => ({ frame: item.start_s / data.elapsed_s[count - 1] * (count - 1), label: `night ${index + 1}` }))} />
    </section>
    {sizing.array_area_m2 !== null && sizing.battery_wh !== null ? <section className="panel need"><h2>What this satellite needs</h2>
      <div className="need-grid">
        <div data-ok={enough.array}><small>Solar panels</small><strong>{area(sizing.array_area_m2)}</strong><p>You have {area(have.array)}. {enough.array ? "That is enough." : `Add ${area(sizing.array_area_m2 - have.array)}.`}</p></div>
        <div data-ok={enough.battery}><small>Battery</small><strong>{energy(sizing.battery_wh)}</strong><p>You have {energy(have.battery)}. {enough.battery ? "That is enough." : `Add ${energy(sizing.battery_wh - have.battery)}.`}</p></div>
        <div data-ok={worst <= data.longest_eclipse_min + 1}><small>Longest night of the year</small><strong>{plain(worst)} min</strong><p>{worst > data.longest_eclipse_min + 1 ? `Longer than the ${plain(data.longest_eclipse_min)} min on this date. Check that season too.` : "This date is about as bad as it gets."}</p></div>
      </div>
      <p className="chart-note">The smallest sizes that balance on this date, with the battery used to no more than {plain(sizing.depth_limit_percent)}% of its capacity so that it survives thousands of cycles. Real designs add a margin.</p></section> : null}
    <div className="chart-pair">
      <ChartPanel title="Battery charge"><LineChart title="Battery charge" x={hours} series={series.battery} xLabel="Time, hours" unit="%" zero digits={1} cursor={hours[now]} /></ChartPanel>
      <ChartPanel title="Power from the panels"><LineChart title="Solar power" x={hours} series={series.power} xLabel="Time, hours" unit="W" zero digits={0} limits={series.load} cursor={hours[now]} /></ChartPanel>
    </div>
    <ChartPanel title="Nights through the year" note={`${clear ? `On ${clear} of ${dark.length} days this orbit has no night at all. ` : "This orbit has a night on every lap, all year. "}The Earth’s bulge turns the orbit by ${format(data.year.node_rate_deg_day, 2)}° per day, and the Sun moves too, so the length of the night keeps changing.`}>
      <LineChart title="Shadow minutes per lap over a year" x={data.year.day} series={series.year} xLabel="Date" unit="min per lap" zero digits={1} formatX={date} />
    </ChartPanel>
    <Stats items={[
      { label: "One lap", value: plain(data.period_s / 60), unit: "min", note: `${plain(data.sunlit_fraction * 100)}% of it in sunlight` },
      { label: "Lowest charge", value: plain(data.minimum_battery_percent), unit: "%" },
      { label: "Average power", value: watts(data.average_generation_w), note: `The satellite uses ${watts(data.load_w)}` },
      { label: "Sun angle (β)", value: format(data.beta_deg, 1), unit: "°", note: "Sun above the orbit plane" },
    ]} />
  </>;
}

const payload = ({ height, ...v }: LabValues) => ({ ...v, perigee_altitude_km: height, apogee_altitude_km: height, epoch_utc: `${String(v.epoch_utc).slice(0, 16)}:00Z`, array_efficiency: Number(v.array_efficiency) / 100, charge_efficiency: Number(v.charge_efficiency) / 100 });

export function EclipsePowerLab() {
  return <Lab<Result> path="eclipse-power/analyze" action="Check the power" waiting="Finding the nights…" payload={payload}
    defaults={{ height: 500, inclination_deg: 51.6, raan_deg: 40, argument_of_periapsis_deg: 0, true_anomaly_deg: 0, epoch_utc: "2026-12-16T00:00", duration_hours: 12, samples: 1441, array_area_m2: 2, array_efficiency: 28, sun_tracking: true, load_w: 250, battery_wh: 400, charge_efficiency: 90, initial_charge_percent: 100, depth_limit_percent: 40 }}
    presets={[{ name: "Small satellite", values: {} }, { name: "CubeSat with fixed panels", values: { array_area_m2: 0.12, sun_tracking: false, load_w: 6, battery_wh: 40 } }, { name: "Too little battery", values: { battery_wh: 90 } }, { name: "TV satellite, equinox", values: { height: 35786, inclination_deg: 0, epoch_utc: "2027-03-20T00:00", duration_hours: 48, array_area_m2: 50, load_w: 12000, battery_wh: 24000 } }]}
    groups={[
      { title: "Satellite", fields: [{ key: "load_w", label: "Power it uses", unit: "W", min: 0, max: 1000000 }, { key: "battery_wh", label: "Battery", unit: "Wh", min: 1, max: 10000000 }, { key: "array_area_m2", label: "Solar panels", unit: "m²", min: 0.001, max: 1000, wide: true }, { key: "sun_tracking", label: "Panels follow the Sun", hint: "Off: panels face away from the Earth", kind: "check" }] },
      { title: "Orbit", fields: [{ key: "height", label: "Height", unit: "km", min: 150, max: 100000 }, { key: "inclination_deg", label: "Orbit tilt", unit: "deg", min: 0, max: 180 }, { key: "epoch_utc", label: "Date and time", unit: "UTC", kind: "datetime" }] },
      { title: "More settings", advanced: true, fields: [{ key: "duration_hours", label: "Study length", unit: "hours", min: 0.1, max: 168 }, { key: "raan_deg", label: "RAAN", unit: "deg", min: -360, max: 360 }, { key: "array_efficiency", label: "Array efficiency", unit: "%", min: 1, max: 50 }, { key: "charge_efficiency", label: "Charge efficiency", unit: "%", min: 10, max: 100 }, { key: "initial_charge_percent", label: "Initial charge", unit: "%", min: 0, max: 100 }, { key: "depth_limit_percent", label: "Deepest discharge", unit: "%", min: 5, max: 100 }] },
    ]}>{(data, values) => <Results data={data} values={values} />}</Lab>;
}

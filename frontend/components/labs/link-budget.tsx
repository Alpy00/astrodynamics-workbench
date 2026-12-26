"use client";

import { useMemo, useState } from "react";
import { ArrowLeft, ArrowRight } from "lucide-react";

import { ChartPanel, Choice, Compare, Lab, plain, Readout, Stats, Takeaway, type Before, type LabResultBase, type LabValues } from "@/components/lab";
import { LandScene, useLand } from "@/components/land-scene";
import { LineChart, steady, useWidth } from "@/components/line-chart";
import { PlaybackBar, usePlayback, type Playback } from "@/components/playback";
import { sampleAt, SpaceScene } from "@/components/space-scene";
import { clock, orbitOf, short, split, StationPicker, stationsOf, Strip, StripDays, isListed, type Span } from "@/components/stations";
import { SATELLITE } from "@/lib/craft-models";
import type { SkyPath } from "@/lib/land-view";

interface Budget {
  range_km: number; elevation_deg: number; transmitter_dbw: number; satellite_antenna_db: number; aiming_loss_db: number; spreading_loss_db: number; air_loss_db: number; rain_loss_db: number; other_losses_db: number;
  dish_gain_db: number; received_dbw: number; noise_dbw_hz: number; data_rate_db: number; required_ebn0_db: number; margin_db: number;
}
interface Pass {
  start_s: number; end_s: number; peak_elevation_deg: number; clear_windows: Span[]; clear_s: number; good_windows: Span[]; good_s: number; bits: number; budget_low: Budget; budget_high: Budget;
  /** Direction of the satellite in finer steps, only where the hills are known. */
  sky: { azimuth_deg: number[]; elevation_deg: number[] } | null;
  samples: { elapsed_s: number[]; position_km: number[][]; range_km: number[]; elevation_deg: number[]; azimuth_deg: number[]; clear: boolean[]; margin_db: number[]; bits: number[] };
}
interface Skyline { angles_deg: number[]; highest_deg: number; highest_azimuth_deg: number; ground_m: number }
interface Coding { name: string; rate_bps: number; seconds: number; bits: number }
interface Result extends LabResultBase {
  stations: { name: string; latitude_deg: number; longitude_deg: number; position_km: number[]; passes: Pass[]; contact_s: number; hidden_s: number; good_s: number; added_bits: number; rain_mm_h: number; skyline: Skyline | null }[];
  contact_windows: Span[]; good_windows: Span[]; contact_s: number; hidden_s: number; good_s: number; total_bits: number; duration_s: number; period_s: number;
  rates: { always_bps: number; highest_bps: number; best_bps: number; best_bits: number; following_bits: number; curve: { rate_bps: number[]; bits: number[] } } | null;
  needs: { missing_db: number; dish_diameter_m: number; transmitter_power_w: number } | null;
  far_places: { name: string; range_km: number; light_time_s: number; rate_bps: number }[];
  codings: { options: Coding[]; best: string | null; best_bits: number; switching_bits: number } | null;
  effects: { ideal_bits: number; steps: { name: "hills" | "aim" | "rain" | "channel"; bits: number }[] } | null;
  radio: { wavelength_m: number; dish_gain_dbi: number; beam_width_deg: number; satellite_beam_deg: number; eirp_dbw: number; asked_bps: number; sent_bps: number; fastest_bps: number | null; bits_per_symbol: number; channel_mhz: number };
}

type View = "space" | "land" | "dish";
const VIEWS = [["space", "From space"], ["land", "The land"], ["dish", "At the dish"]] as const;
const GOOD = "#cfec92", WEAK = "#ffb35c", HIDDEN = "#8391b8";
/** Limits of the inputs on this page. */
const WIDEST_DISH = 500, MOST_POWER = 1e6;
const scaled = (value: number, units: string[]) => {
  let step = 0;
  while (step < units.length - 1 && value >= 999.5) { value /= 1000; step += 1; }
  return `${plain(value, value >= 100 ? 0 : value >= 10 ? 1 : 2)} ${units[step]}`;
};
/** Eight bits are one byte, as in the size of a file. */
const data = (bits: number) => scaled(bits / 8, ["bytes", "kB", "MB", "GB", "TB"]);
const speed = (rate: number) => rate < 0.01 ? "less than 0.01 bit/s" : scaled(rate, ["bit/s", "kbit/s", "Mbit/s", "Gbit/s"]);
const metres = (value: number) => `${plain(value, 2)} m`;
const watts = (value: number) => value < 0.1 ? `${plain(value * 1000, 1)} mW` : `${plain(value, value < 10 ? 2 : 0)} W`;
const wait = (seconds: number) => seconds < 0.1 ? `${plain(seconds * 1000, 1)} ms` : seconds < 60 ? `${plain(seconds, 2)} s` : `${plain(seconds / 60, 1)} min`;
const distance = (km: number) => km >= 1e6 ? `${plain(km / 1e6)} million km` : `${plain(km)} km`;
/** Two leading digits, rounded so that the advice still works after rounding. */
const tidy = (value: number, up: boolean) => { const step = 10 ** (Math.floor(Math.log10(value)) - 1); return Number(((up ? Math.ceil(value / step - 1e-9) : Math.floor(value / step + 1e-9)) * step).toPrecision(2)); };
const small = (value: number) => { const power = Math.floor(Math.log10(value)); return <>{plain(value / 10 ** power, 1)} × 10<sup>{String(power).replace("-", "−")}</sup> W</>; };
const inside = (windows: Span[], time: number) => windows.some(([start, end]) => time >= start - 0.02 && time <= end + 0.02);
const COMPASS = ["north", "northeast", "east", "southeast", "south", "southwest", "west", "northwest"];
const toward = (azimuth: number) => COMPASS[Math.round(azimuth / 45) % 8];
const signed = (value: number) => `${value < 0 ? "−" : "+"}${steady(Math.abs(value), 1)}`;

/** Signal strength as on a phone: five bars, orange while it is too weak for the data. */
function Bars({ margin, wanted }: { margin: number; wanted: number }) {
  const full = margin >= wanted ? Math.min(5, 2 + Math.floor((margin - wanted) / 3)) : margin >= wanted - 3 ? 1 : 0;
  return <div className="signal-bars" data-weak={margin < wanted || undefined} role="img" aria-label={`${full} of 5 bars`}>{[1, 2, 3, 4, 5].map((bar) => <i key={bar} data-on={bar <= full || undefined} style={{ height: `${bar * 20}%` }} />)}</div>;
}

/** The path of the satellite across the sky, with the colour of every piece. */
function skyPath(item: Pass, wanted: number): SkyPath {
  const { samples } = item, { azimuth_deg, elevation_deg } = item.sky ?? samples, count = azimuth_deg.length - 1;
  return { azimuth_deg, elevation_deg, colors: azimuth_deg.slice(1).map((_, index) => {
    const share = (index + 0.5) / count;
    return !inside(item.clear_windows, item.start_s + share * (item.end_s - item.start_s)) ? HIDDEN : samples.margin_db[Math.round(share * (samples.margin_db.length - 1))] >= wanted ? GOOD : WEAK;
  }) };
}

function PassView({ item, station, number, count, step, wanted, rate, lowest, view, setView, hills, countHills }: { item: Pass; station: Result["stations"][number]; number: number; count: number; step: (by: number) => void; wanted: number; rate: number; lowest: number; view: View; setView: (view: View) => void; hills: boolean; countHills: () => void }) {
  const { samples } = item, last = samples.elapsed_s.length - 1, length = item.end_s - item.start_s;
  const play = usePlayback(last + 1, { seconds: 18 });
  const mix = (values: number[]) => { const from = Math.floor(play.frame), next = Math.min(last, from + 1); return values[from] + (play.frame - from) * (values[next] - values[from]); };
  const frameAt = (seconds: number) => (seconds - item.start_s) / length * last;
  const now = item.start_s + play.frame / last * length;
  const margin = mix(samples.margin_db), clear = inside(item.clear_windows, now), good = clear && margin >= wanted, at = sampleAt(samples.position_km, play.frame);
  const state = good ? GOOD : clear ? WEAK : HIDDEN, hides = item.end_s - item.start_s - item.clear_s > 1;
  const scene = useMemo(() => ({
    fit: [...samples.position_km, station.position_km], colors: samples.margin_db.map((value, index) => !samples.clear[index] ? HIDDEN : value >= wanted ? GOOD : WEAK),
    minutes: samples.elapsed_s.map((value) => (value - item.start_s) / 60),
    signal: [{ name: "Signal left over", values: samples.margin_db.map((value, index) => samples.clear[index] ? value : null), slot: 1 as const, area: false }], limits: [{ value: wanted, label: `Enough: ${plain(wanted, 1)} dB` }],
  }), [samples, station, wanted, item]);
  const events = item.good_windows.flatMap(([start, end], index) => [{ frame: frameAt(start), label: index ? "data again" : "data starts" }, { frame: frameAt(end), label: "data stops" }]).filter((event) => event.frame > 0.5 && event.frame < last - 0.5);
  const path = useMemo(() => skyPath(item, wanted), [item, wanted]);
  // The land around an own place comes from the internet, so it waits until the hills are switched on.
  const known = hills || isListed(station.latitude_deg, station.longitude_deg), around = view !== "space";
  const found = useLand(station.latitude_deg, station.longitude_deg, around && known);
  const shown = <><div className="signal-now"><Bars margin={clear ? margin : -99} wanted={wanted} /><strong>{good ? "Receiving" : clear ? "Too weak" : "Behind the hills"}</strong></div><Readout items={[["Downloaded", data(mix(samples.bits))], ["Distance", `${plain(mix(samples.range_km))} km`], ["Above the horizon", `${plain(mix(samples.elevation_deg))}°`]]} /></>;
  const legend = <><span className="key-good">Data gets through</span><span className="key-weak">Too weak</span>{hides ? <span className="key-hidden">Behind the hills</span> : null}</>;
  return <>
    <section className="stage">
      <header><h2>Pass over {short(station.name)}</h2><div className="stage-actions"><Choice label="View" value={view} onChange={setView} options={VIEWS} /><div className="pass-step">
        <button type="button" onClick={() => step(-1)} aria-label="Previous pass" disabled={count < 2}><ArrowLeft size={17} /></button>
        <span>{number + 1} of {count}</span>
        <button type="button" onClick={() => step(1)} aria-label="Next pass" disabled={count < 2}><ArrowRight size={17} /></button>
      </div></div></header>
      {around ? !known ? <div className="stage-message"><p>The land around your own place comes from the internet. It loads as soon as the hills are switched on.</p><button type="button" className="button" onClick={countHills}>Switch on the hills</button></div>
        : found?.error ? <p className="stage-message" role="alert">{found.error}</p>
        : !found?.land ? <p className="stage-message" role="status">Building the land…</p>
        : <LandScene land={found.land} name={short(station.name)} path={path} share={play.frame / last} color={state} skyline={station.skyline?.angles_deg} inside={view === "dish"} legend={legend} overlay={shown}
          note={view === "dish" ? station.skyline ? "The dashed line is the skyline that this calculation uses. It counts hills from 500 m to 90 km away." : "The hills are drawn, but this calculation does not count them." : `A square of ${plain(2 * found.land.half_width_km)} km, true to scale. The path shows where the satellite stands in the sky, not how far away it is.${hills ? "" : " This calculation does not count the hills."}`} />
      : <SpaceScene label="The satellite passing over the ground station" frame={play.frame} tall closeUp centerOnBody={false} azimuth={station.longitude_deg - 24} elevation={Math.max(-60, Math.min(60, station.latitude_deg - (station.latitude_deg >= 0 ? 52 : -52)))}
        fit={scene.fit} body={{ name: "Earth", radius: 6378.137, texture: "earth" }}
        tracks={[{ name: "Data gets through", points: samples.position_km, color: GOOD, colors: scene.colors, width: 3 }, { name: "In view, but too weak", points: samples.position_km.slice(0, 1), color: WEAK }, ...(hides ? [{ name: "Behind the hills", points: samples.position_km.slice(0, 1), color: HIDDEN }] : []), { name: "Radio link", points: [station.position_km, at], color: state, width: good ? 3 : 1.4, dash: good ? undefined : [4, 6], legend: false }]}
        markers={[{ name: short(station.name), at: station.position_km, color: state, shape: "diamond" }]}
        movers={[{ name: "Satellite", points: samples.position_km, color: state, model: SATELLITE, pixels: 72, chase: true }]}
        overlay={shown}
        note="Earth, orbit and distances are to scale; the satellite is drawn far larger than life." />}
      <PlaybackBar play={play} name="pass" label={clock(now)} events={events} />
    </section>
    {station.skyline && item.sky ? <Panorama item={item} path={path} station={station} skyline={station.skyline} play={play} color={state} lowest={lowest} /> : null}
    <ChartPanel title="Signal left over during this pass" note={`Data flows while the line is above ${plain(wanted, 1)} dB. Every 3 dB more means twice the signal, and 10 dB means ten times. ${hides ? "The line stops where a hill is in the way. " : ""}This pass brings ${data(item.bits)} at ${speed(rate)}.`}>
      <LineChart title="Signal left over" x={scene.minutes} series={scene.signal} limits={scene.limits} xLabel="Minutes after rising" unit="dB" digits={1} cursor={scene.minutes[play.index]} />
    </ChartPanel>
  </>;
}

/** The sky all around the dish, unrolled: hills from the height map, and the path of the satellite above them. */
function Panorama({ item, path, station, skyline, play, color, lowest }: { item: Pass; path: SkyPath; station: Result["stations"][number]; skyline: Skyline; play: Playback; color: string; lowest: number }) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const { azimuth_deg, elevation_deg, colors } = path;
  const drawn = useMemo(() => {
    const middle = azimuth_deg[elevation_deg.indexOf(Math.max(...elevation_deg))];
    const top = Math.min(90, Math.max(40, Math.ceil((Math.max(item.peak_elevation_deg, skyline.highest_deg) + 6) / 10) * 10));
    const height = Math.max(200, Math.min(330, width / 360 * top)), base = height - 26;
    const across = (azimuth: number) => ((azimuth - middle + 540) % 360) / 360 * width, up = (angle: number) => base - Math.max(0, angle) / top * base;
    const from = Math.round(middle) - 180;
    const ridge = Array.from({ length: 361 }, (_, index) => { const azimuth = from + index; return `${(index / 360 * width).toFixed(1)} ${up(skyline.angles_deg[((azimuth % 360) + 360) % 360]).toFixed(1)}`; });
    const line = azimuth_deg.slice(1).flatMap((azimuth, index) => {
      const x = [across(azimuth_deg[index]), across(azimuth)];
      if (Math.abs(x[1] - x[0]) > width / 2) return [];
      return [<path key={index} d={`M${x[0]} ${up(elevation_deg[index])}L${x[1]} ${up(elevation_deg[index + 1])}`} stroke={colors[index]} />];
    });
    const letters = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"].map((name, index) => ({ name, x: across(index * 45) })).filter(({ name, x }) => x > 12 && x < width - 12 && (width > 520 || name.length === 1));
    const lines = Array.from({ length: Math.floor(top / 20) }, (_, index) => (index + 1) * 20).filter((angle) => angle < top);
    return { height, base, across, up, line, letters, lines, hills: `M0 ${base}L${ridge.join("L")}L${width} ${base}Z` };
  }, [azimuth_deg, elevation_deg, colors, item, skyline, width]);
  const at = Math.round(play.frame / (item.samples.margin_db.length - 1) * (azimuth_deg.length - 1)), share = (item.end_s - item.start_s - item.clear_s) / (item.end_s - item.start_s);
  return <section className="stage panorama">
    <header><h2>What the dish sees</h2><div className="scene-legend"><span className="key-good">Data gets through</span><span className="key-weak">Too weak</span><span className="key-hidden">Behind the hills</span></div></header>
    <div ref={ref}>{width ? <svg width={width} height={drawn.height} role="img" aria-label={`The hills around ${short(station.name)} and the path of the satellite above them`}>
      <defs><linearGradient id="panorama-sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#0b1120" /><stop offset="1" stopColor="#26365c" /></linearGradient></defs>
      <rect width={width} height={drawn.base} fill="url(#panorama-sky)" />
      {drawn.lines.map((angle) => <g key={angle}><path d={`M0 ${drawn.up(angle)}H${width}`} className="panorama-line" /><text x={8} y={drawn.up(angle) - 5}>{angle}°</text></g>)}
      <path d={drawn.hills} className="panorama-hills" />
      <path d={`M0 ${drawn.up(lowest)}H${width}`} className="panorama-lowest" />
      <text x={width - 8} y={drawn.up(lowest) - 6} textAnchor="end">Lowest angle, {plain(lowest)}°</text>
      <g className="panorama-path">{drawn.line}</g>
      <circle cx={drawn.across(azimuth_deg[at])} cy={drawn.up(elevation_deg[at])} r={7} fill={color} stroke="#0b1120" strokeWidth={2} />
      {drawn.letters.map(({ name, x }) => <text key={name} x={x} y={drawn.height - 7} textAnchor="middle" className="panorama-compass">{name}</text>)}
    </svg> : null}</div>
    <div className="stage-caption"><p>The whole horizon, unrolled. The highest hill stands {plain(skyline.highest_deg)}° high in the {toward(skyline.highest_azimuth_deg)}. {share > 0.995 ? "Hills hide this whole pass." : share > 0.005 ? `Hills hide ${plain(share * 100)}% of this pass.` : "No hill is in the way of this pass."}</p><p>Heights: <a href="https://registry.opendata.aws/terrain-tiles/" target="_blank" rel="noreferrer">Terrain Tiles</a>, from USGS, EU-DEM and others.</p></div>
  </section>;
}

/** What to change so that every second in view carries data, or what could be saved. */
function Advice({ result, values, change }: { result: Result; values: LabValues; change: (next: LabValues) => void }) {
  if (!result.needs || !result.rates) return null;
  const { needs, rates } = result, lacking = needs.missing_db > 0.02, days = result.duration_s / 86400;
  const dish = tidy(needs.dish_diameter_m, true), power = tidy(needs.transmitter_power_w, true), slow = tidy(rates.always_bps, false), best = tidy(rates.best_bps, false);
  const have = { dish: Number(values.dish_diameter_m), power: Number(values.transmitter_power_w), rate: result.radio.sent_bps };
  const full = result.radio.fastest_bps !== null && rates.always_bps > 0.999 * result.radio.fastest_bps, capped = result.radio.fastest_bps !== null && rates.best_bps > 0.999 * result.radio.fastest_bps, huge = dish > WIDEST_DISH, mighty = power > MOST_POWER;
  const spare = !lacking && needs.missing_db > -0.3;
  const card = (title: string, value: string, text: string, next: LabValues, same: boolean) => <div data-ok={!lacking}><small>{title}</small><strong>{value}</strong><p>{text}</p>{same ? null : <button type="button" onClick={() => change(next)}>Try it<ArrowRight size={15} aria-hidden="true" /></button>}</div>;
  return <section className="panel need advice"><h2>{lacking ? "Three ways to use every second in view" : spare ? "This radio is just right for this speed" : "There is signal to spare"}</h2>
    <div className="need-grid">
      {card(huge ? "No dish is wide enough" : dish === have.dish ? "Your dish fits" : lacking ? "A wider dish" : "A smaller dish would do", huge ? `over ${metres(WIDEST_DISH)}` : metres(dish), `You have ${metres(have.dish)}. Twice the width catches four times the signal.`, { dish_diameter_m: dish }, huge || dish === have.dish)}
      {card(mighty ? "No transmitter is strong enough" : power === have.power ? "Your power fits" : lacking ? "A stronger transmitter" : "Less power would do", mighty ? "over 1 MW" : watts(power), `You have ${watts(have.power)}. The satellite must make this power from sunlight.`, { transmitter_power_w: power }, mighty || power === have.power)}
      {full ? card("The channel is full", speed(result.radio.fastest_bps!), "The signal is strong enough for more, but no more bits fit into this channel.", {}, true) : card(slow === have.rate ? "Your speed fits" : lacking ? "A slower speed" : "Or send faster", speed(slow), `You send ${speed(have.rate)}. ${lacking ? "Slower bits last longer, so each one is easier to hear." : "Every bit gets less time, and the spare signal pays for it."}`, { data_rate_mbps: slow / 1e6 }, slow === have.rate)}
    </div>
    <p className="best-speed"><span>{capped ? "The best speed is the most this channel can carry," : "The best single speed is"} <strong>{speed(capped ? rates.best_bps : best)}</strong>. It brings {data(rates.best_bits / days)} a day.</span>{capped || Math.abs(best / have.rate - 1) < 0.02 ? null : <button type="button" onClick={() => change({ data_rate_mbps: best / 1e6 })}>Use this speed<ArrowRight size={15} aria-hidden="true" /></button>}</p>
  </section>;
}

/** Every gain and loss of the signal, at the start and at the highest point of the pass. */
function Ledger({ item, frequency }: { item: Pass; frequency: number }) {
  const used = (key: "aiming_loss_db" | "rain_loss_db") => Math.max(item.budget_low[key], item.budget_high[key]) > 0, rain = used("rain_loss_db");
  const both = (name: string, note: string, pick: (budget: Budget) => number, total = false) => <tr key={name} data-total={total || undefined}><th scope="row">{name}{note ? <small>{note}</small> : null}</th><td>{signed(pick(item.budget_low))}</td><td>{signed(pick(item.budget_high))}</td></tr>;
  return <section className="panel ledger"><h2>Where the signal goes</h2>
    <div className="table-scroll"><table className="transfer-compare"><thead><tr><th>In decibels (dB)</th><th>At its lowest, {plain(item.budget_low.range_km)} km away</th><th>At its highest, {plain(item.budget_high.range_km)} km away</th></tr></thead><tbody>
      {both("Transmitter", "Power, compared with one watt", (b) => b.transmitter_dbw)}
      {both("Satellite antenna", "Aims the power at the station", (b) => b.satellite_antenna_db)}
      {used("aiming_loss_db") ? both("Antenna direction", "The station is beside the middle of the beam", (b) => -b.aiming_loss_db) : null}
      {both("Spreading out", "The signal thins out with distance", (b) => -b.spreading_loss_db)}
      {both("Air", "Longer path near the horizon", (b) => -b.air_loss_db)}
      {rain ? both("Rain", "Drops absorb and scatter the waves", (b) => -b.rain_loss_db) : null}
      {both("Cables and other small losses", "", (b) => -b.other_losses_db)}
      {both("Dish on the ground", "Collects and focuses", (b) => b.dish_gain_db)}
      {both("Arrives at the receiver", "", (b) => b.received_dbw, true)}
      {both(rain ? "Noise of the receiver and the rain" : "Noise of the receiver", "Everything warm makes radio noise", (b) => -b.noise_dbw_hz)}
      {both("Price of the speed", "Faster data leaves less energy for each bit", (b) => -b.data_rate_db)}
      {both("Needed to read a bit", "", (b) => -b.required_ebn0_db)}
      {both("Left over", "The margin", (b) => b.margin_db, true)}
    </tbody></table></div>
    <p className="chart-note">At its highest, {small(10 ** (item.budget_high.received_dbw / 10))} reaches the receiver. {rain ? "The frequency matters in rain: below about 3 GHz drops take almost nothing, and above 10 GHz they take a lot." : `Another frequency than ${plain(frequency, 3)} GHz would not change the margin here: a higher one seems to spread out more, but the same dish then focuses it better by the same amount.`}</p>
  </section>;
}

const EFFECTS = {
  hills: ["Hills", "Time behind the hills is lost"],
  aim: ["Antenna direction", "The satellite does not aim exactly at the station"],
  rain: ["Rain", "Drops take signal away and add noise"],
  channel: ["Narrow channel", "Only so many bits fit into it"],
} as const;

/** From a perfect day to the real one, one effect after the other. */
function Effects({ effects, days }: { effects: NonNullable<Result["effects"]>; days: number }) {
  const { ideal_bits: ideal, steps } = effects, left = ideal ? steps[steps.length - 1].bits / ideal : 0;
  const lost = 100 - left * 100, bar = (bits: number) => `${ideal ? Math.max(0, Math.min(100, bits / ideal * 100)) : 0}%`;
  return <section className="panel effects"><h2>{!ideal ? "Even on a perfect day no data arrives" : lost < 0.5 ? "The real world costs almost nothing here" : `The real world takes ${plain(lost)}% of the data`}</h2>
    <ol>
      <li><strong>Perfect day<small>Flat land, dry sky, perfect aim</small></strong><div><i style={{ width: bar(ideal) }} /></div><b>{data(ideal / days)}</b></li>
      {steps.map(({ name, bits }, index) => {
        const was = index ? steps[index - 1].bits : ideal, change = was ? (bits / was - 1) * 100 : 0;
        return <li key={name}><strong>{EFFECTS[name][0]}<small>{EFFECTS[name][1]}</small></strong><div><i style={{ width: bar(bits) }} /><s style={{ width: bar(Math.max(0, was - bits)) }} /></div><b>{data(bits / days)}<small>{Math.abs(change) < 0.5 ? "no change" : `${change < 0 ? "−" : "+"}${plain(Math.abs(change))}%`}</small></b></li>;
      })}
    </ol>
    <p className="chart-note">Data a day. Each line adds one more effect to all the lines above it.</p>
  </section>;
}

/** The ways to pack bits into the channel, from sturdy to dense. */
function Codings({ codings, values, days, change }: { codings: NonNullable<Result["codings"]>; values: LabValues; days: number; change: (next: LabValues) => void }) {
  const names = ["QPSK 1/4", "QPSK 1/2", "QPSK 3/4", "8PSK 2/3", "16APSK 2/3", "16APSK 5/6", "32APSK 4/5", "32APSK 9/10", codings.best, String(values.coding)];
  const shown = codings.options.filter(({ name }) => names.includes(name)).sort((a, b) => a.rate_bps - b.rate_bps), most = Math.max(...shown.map(({ bits }) => bits), 1);
  const best = codings.options.find(({ name }) => name === codings.best);
  return <section className="panel codings"><h2>{best ? `${best.name} fits this channel best` : "No coding gets through"}</h2>
    <p>A radio wave carries its bits in small steps called symbols, and the width of the channel sets how many symbols fit into a second. Packing more bits into each symbol is faster, but it needs a stronger signal.</p>
    <div className="table-scroll"><table className="transfer-compare"><thead><tr><th>Way to pack the bits</th><th>Speed</th><th>Works for</th><th>Data a day</th></tr></thead><tbody>
      {shown.map((item) => <tr key={item.name} data-best={item === best || undefined}><th scope="row">{item.name}{item.name === values.coding ? <small>Your choice</small> : null}</th><td>{speed(item.rate_bps)}</td><td>{plain(item.seconds / 60 / days, 1)} min a day</td><td><span className="coding-bar"><i style={{ width: `${item.bits / most * 100}%` }} /></span>{data(item.bits / days)}</td></tr>)}
    </tbody></table></div>
    <p className="best-speed"><span>A radio that switches between them all the time could bring <strong>{data(codings.switching_bits / days)}</strong> a day. Modern ones do.</span>{!best || best.name === values.coding && Number(values.data_rate_mbps) * 1e6 >= best.rate_bps * 0.999 ? null : <button type="button" onClick={() => change({ coding: best.name, data_rate_mbps: Number((best.rate_bps * 1.0005 / 1e6).toPrecision(4)) })}>Use {best.name}<ArrowRight size={15} aria-hidden="true" /></button>}</p>
  </section>;
}

function Results({ result, values, change, before, view, setView }: { result: Result; values: LabValues; change: (next: LabValues) => void; before: Before<Result> | null; view: View | null; setView: (view: View) => void }) {
  const passes = useMemo(() => result.stations.flatMap((station) => station.passes.map((item) => ({ station, item }))).sort((a, b) => a.item.start_s - b.item.start_s), [result]);
  const [chosen, setChosen] = useState(() => passes.reduce((best, { item }, index) => item.peak_elevation_deg > passes[best].item.peak_elevation_deg ? index : best, 0));
  const days = result.duration_s / 86400, rate = result.radio.sent_bps, wanted = Number(values.required_margin_db);
  const daily_s = result.contact_s / days, seen = daily_s > 86390 ? "all day" : `for ${plain(daily_s / 60)} minutes a day`;
  const share = result.contact_s ? result.good_s / result.contact_s : 0, daily = result.total_bits / days;
  const curve = useMemo(() => {
    if (!result.rates) return null;
    const { rate_bps, bits } = result.rates.curve, top = rate_bps[rate_bps.length - 1], step = top >= 2e9 ? 3 : top >= 2e6 ? 2 : top >= 2e3 ? 1 : 0;
    const most = Math.max(...bits) / 8 / days, size = most >= 1e9 ? 3 : most >= 1e6 ? 2 : most >= 1e3 ? 1 : 0;
    return { x: rate_bps.map((value) => value / 1000 ** step), series: [{ name: "Data a day", values: bits.map((value) => value / 8 / days / 1000 ** size), area: true }], unit: `${["bytes", "kB", "MB", "GB"][size]} a day`, label: `Speed, ${["bit/s", "kbit/s", "Mbit/s", "Gbit/s"][step]}`, cursor: rate <= top ? rate / 1000 ** step : undefined };
  }, [result, days, rate]);
  const pass = passes[chosen], tilt = Number(values.inclination_deg);
  const seek = (seconds: number, only?: number) => {
    const gap = ({ item }: { item: Pass }) => Math.max(item.start_s - seconds, seconds - item.end_s, 0);
    const pool = passes.map((entry, index) => ({ entry, index })).filter(({ entry }) => only === undefined || entry.station === result.stations[only]);
    if (pool.length) setChosen(pool.reduce((best, next) => gap(next.entry) < gap(best.entry) ? next : best).index);
  };
  const hilly = result.hidden_s > 1 || result.stations.some((station) => station.hidden_s > 1);
  const hidden = result.hidden_s / 60 / days >= 0.5 ? ` Hills hide it for another ${plain(result.hidden_s / 60 / days)} minutes a day.` : "";
  const weaker = pass ? 10 ** ((pass.item.budget_high.margin_db - pass.item.budget_low.margin_db) / 10) : 1;
  const middle = pass ? (pass.item.start_s + pass.item.end_s) / 2 : 0;
  const strip = (good: Span[], all: Span[], label: string, only?: number, hidden?: Span[]) => <Strip total={result.duration_s} windows={good} under={all} hidden={hidden} label={label} time={middle} seek={(seconds) => seek(seconds, only)} />;
  return <>
    {!pass ? <Takeaway tone="warn" title="The satellite never comes into view">An orbit tilted by {plain(tilt, 1)}° only passes between {plain(Math.min(tilt, 180 - tilt), 1)}° north and south. Tilt it more, or move the station closer to the equator.</Takeaway>
      : result.contact_s < 1 ? <Takeaway tone="warn" title="Hills hide every pass">The satellite rises above {plain(Number(values.lowest))}°, but never above the hills. Move the station out of the valley, or choose a higher orbit.</Takeaway>
      : result.good_s < 1 ? <Takeaway tone="warn" title="You can see it, but no data gets through">The satellite is in view {seen}. Its signal is always too weak for {speed(rate)}. Even at the best moment this radio could only manage {speed(result.rates!.highest_bps)}.</Takeaway>
        : share > 0.995 ? <Takeaway tone="good" title={`Every second in view brings data: ${data(daily)} a day`}>The signal is strong enough from the moment the satellite {hilly ? "clears the hills" : "rises"}. It is in view {seen} and sends {speed(rate)} all that time.{hidden}</Takeaway>
          : <Takeaway tone="warn" title={`Seeing it is not enough: ${share < 0.8 ? "only " : ""}${plain(share * 100)}% of the time in view brings data`}>The satellite is in view {seen}, but its signal is strong enough for only {plain(result.good_s / 60 / days)} minutes of it. That still brings {data(daily)} a day. {weaker > 1.5 ? `At its lowest in the pass below, the signal is ${plain(weaker)} times weaker than at its highest.` : ""}{hidden}</Takeaway>}
    {result.radio.asked_bps > rate * 1.001 ? <p className="channel-note"><strong>{speed(result.radio.asked_bps)} does not fit into a channel of {plain(Number(values.bandwidth_mhz), 3)} MHz.</strong> The satellite sends at {speed(rate)}, the most that fits.</p> : null}
    {before ? <Compare changes={before.changes} rows={[
      { label: "Data a day", was: before.result.total_bits / before.result.duration_s * 86400, now: daily, show: data, more: "better" },
      { label: "Time in view that brings data", was: before.result.contact_s ? before.result.good_s / before.result.contact_s * 100 : 0, now: share * 100, show: (value) => `${plain(value)}%`, more: "better" },
    ]} /> : null}
    {pass ? <>
      <PassView key={chosen} item={pass.item} station={pass.station} number={chosen} count={passes.length} step={(by) => setChosen((chosen + by + passes.length) % passes.length)} wanted={wanted} rate={rate} lowest={Number(values.lowest)}
        view={view ?? (values.hills ? "land" : "space")} setView={setView} hills={Boolean(values.hills)} countHills={() => change({ hills: true })} />
      <section className="stage"><header><h2>All passes</h2><div className="scene-legend"><span className="key-good">Data gets through</span><span className="key-weak">In view, but too weak</span>{hilly ? <span className="key-hidden">Behind the hills</span> : null}</div></header>
        <div className="strips">
          <StripDays total={result.duration_s} />
          {result.stations.map((station, index) => <div key={index} className="strip-row"><span className="strip-name">{short(station.name)}</span>
            {strip(station.passes.flatMap((item) => item.good_windows), station.passes.flatMap((item) => item.clear_windows), `Passes over ${station.name}`, index, station.passes.map((item) => [item.start_s, item.end_s]))}<small>{data(station.good_s * rate)}</small></div>)}
          {result.stations.length > 1 ? <div className="strip-row strip-total"><strong>All together</strong>{strip(result.good_windows, result.contact_windows, "All stations together")}<small>{data(result.total_bits)}</small></div> : null}
        </div>
        <div className="stage-caption"><p>Click a pass to watch it above. {result.stations.length > 1 ? "When two stations hear the satellite at once, the data counts only once." : ""}</p></div>
      </section>
      {result.effects ? <Effects effects={result.effects} days={days} /> : null}
      <Advice result={result} values={values} change={change} />
      {result.codings ? <Codings codings={result.codings} values={values} days={days} change={change} /> : null}
      {curve ? <ChartPanel title="Which speed brings the most data?" note={`Slow data gets through on every pass, but wastes the strong moments. Fast data only gets through high in the sky. A radio that keeps changing its speed to match the signal could bring ${data(result.rates!.following_bits / days)} a day.`}>
        <LineChart title="Data a day against speed" x={curve.x} series={curve.series} xLabel={curve.label} unit={curve.unit} zero digits={1} cursor={curve.cursor} />
      </ChartPanel> : null}
      <Ledger item={pass.item} frequency={Number(values.frequency_ghz)} />
    </> : null}
    <section className="panel far"><h2>The same radio, farther away</h2>
      <ul>{result.far_places.map((place) => <li key={place.name}><strong>{place.name}</strong><span>{distance(place.range_km)}</span><span>arrives after {wait(place.light_time_s)}</span><b>{speed(place.rate_bps)}</b></li>)}</ul>
      <p className="chart-note">The highest speed that still works straight overhead{result.stations.some((station) => station.rain_mm_h) ? " under a dry sky" : ""}. Ten times the distance leaves one hundredth of the signal. Voyager 2 sent 160 bit/s from 7.3 billion km in 1996 with a transmitter of only 12 W. Its own dish is 3.7 m wide, and the one in Canberra 70 m.</p></section>
    <Stats items={[
      { label: "Data a day", value: data(daily), note: `${data(result.total_bits)} in ${plain(days, 1)} days` },
      { label: "Time that brings data", value: plain(result.good_s / 60 / days, 1), unit: "min a day", note: `Of ${plain(result.contact_s / 60 / days, 1)} min in view` },
      { label: "Width of the dish’s beam", value: plain(result.radio.beam_width_deg, 1), unit: "°", note: "The dish must follow the satellite at least this well" },
      ...(values.aim === "down" ? [{ label: "Width of the satellite’s beam", value: plain(Math.min(360, result.radio.satellite_beam_deg)), unit: "°", note: "At its edge half of the power is left" }] : []),
      ...(values.limited ? [{ label: "Channel in use", value: plain(result.radio.channel_mhz, 2), unit: "MHz", note: `Of ${plain(Number(values.bandwidth_mhz), 3)} MHz, at ${plain(result.radio.bits_per_symbol, 2)} bits per symbol` }] : []),
      { label: "Wavelength", value: plain(result.radio.wavelength_m * 100, 1), unit: "cm", note: `At ${plain(Number(values.frequency_ghz), 3)} GHz` },
    ]} />
  </>;
}

const RADIO = ["frequency_ghz", "transmitter_power_w", "satellite_antenna_gain_dbi", "dish_diameter_m", "system_noise_k", "zenith_loss_db", "other_losses_db", "required_ebn0_db", "required_margin_db", "aiming_error_deg", "bits_per_symbol", "hills"];
const several = (v: LabValues) => split(v.stations).length > 1, byHand = (v: LabValues) => !v.limited || v.coding === "hand";
const payload = (v: LabValues) => ({
  ...orbitOf(v), ...Object.fromEntries(RADIO.map((key) => [key, v[key]])), dish_efficiency: Number(v.dish_efficiency) / 100, data_rate_bps: Number(v.data_rate_mbps) * 1e6,
  stations: stationsOf(v).map((station, index) => ({ ...station, rain_mm_h: v.rain_where === "first" && index ? 0 : Number(v.rain) })),
  antenna_aim: v.aim, bandwidth_mhz: v.limited ? v.bandwidth_mhz : null, coding: byHand(v) ? null : v.coding,
});
const CODINGS = ["QPSK 1/4", "QPSK 1/3", "QPSK 2/5", "QPSK 1/2", "QPSK 3/5", "QPSK 2/3", "QPSK 3/4", "QPSK 4/5", "QPSK 5/6", "QPSK 8/9", "QPSK 9/10", "8PSK 3/5", "8PSK 2/3", "8PSK 3/4", "8PSK 5/6", "8PSK 8/9", "8PSK 9/10", "16APSK 2/3", "16APSK 3/4", "16APSK 4/5", "16APSK 5/6", "16APSK 8/9", "16APSK 9/10", "32APSK 3/4", "32APSK 4/5", "32APSK 5/6", "32APSK 8/9", "32APSK 9/10"];

export function LinkBudgetLab() {
  // Until the reader chooses, runs with hills open with the land and all others in space.
  const [view, setView] = useState<View | null>(null);
  return <Lab<Result> path="link-budget/analyze" action="Send the data" waiting="Listening to every pass…" payload={payload}
    defaults={{ stations: "Istanbul", lowest: 10, dish_diameter_m: 1.2, transmitter_power_w: 0.5, data_rate_mbps: 5, low: 420, high: 420, inclination_deg: 51.6, hills: false, rain: 0, rain_where: "all", aim: "station", limited: false, bandwidth_mhz: 5, coding: "hand", frequency_ghz: 2.25, satellite_antenna_gain_dbi: 6, dish_efficiency: 55, system_noise_k: 150, zenith_loss_db: 0.1, other_losses_db: 3, required_ebn0_db: 4.5, required_margin_db: 3, aiming_error_deg: 0, bits_per_symbol: 1, days: 3, epoch: "2026-12-26T00:00", raan_deg: 40, argument_deg: 0 }}
    presets={[{ name: "Small dish", values: {} }, { name: "Dish twice as wide", values: { dish_diameter_m: 2.4 } }, { name: "Too fast", values: { data_rate_mbps: 40 } }, { name: "Two stations", values: { stations: "Istanbul|Los Angeles" } }, { name: "From 36,000 km", values: { low: 35786, high: 35786, inclination_deg: 0, raan_deg: 125 } },
      { name: "Between mountains", values: { stations: "Zermatt, Switzerland", dish_diameter_m: 3, hills: true } }, { name: "Rain at 26 GHz", values: { frequency_ghz: 26, dish_diameter_m: 1.8, transmitter_power_w: 2, satellite_antenna_gain_dbi: 20, data_rate_mbps: 50, rain: 8 } }, { name: "All of it", values: { stations: "Chamonix, France", dish_diameter_m: 3, transmitter_power_w: 1, frequency_ghz: 8.2, data_rate_mbps: 8, hills: true, rain: 25, aim: "down", limited: true, coding: "QPSK 1/2" } }]}
    groups={[
      { title: "On the ground", picker: (values, change) => <StationPicker values={values} change={change} />, fields: [{ key: "dish_diameter_m", label: "Dish width", unit: "m", min: 0.05, max: 500 }, { key: "lowest", label: "Lowest angle", unit: "deg", min: 5, max: 89 }] },
      { title: "On the satellite", fields: [{ key: "transmitter_power_w", label: "Radio power", unit: "W", min: 0.000001, max: 1000000 }, { key: "data_rate_mbps", label: "Data speed", unit: "Mbit/s", min: 0.00000001, max: 1000000 }] },
      { title: "The orbit", fields: [{ key: "low", label: "Lowest height", unit: "km", min: 150, max: 100000 }, { key: "high", label: "Highest height", unit: "km", min: 150, max: 100000 }, { key: "inclination_deg", label: "Orbit tilt", unit: "deg", min: 0, max: 180, wide: true }] },
      { title: "The real world", fields: [
        { key: "hills", label: "Hills around the stations", kind: "check", hint: "From a height map of the Earth. Your own coordinates load it from the internet." },
        { key: "limited", label: "Narrow radio channel", kind: "check", hint: "Every radio may only use its own slice of frequencies." },
        { key: "bandwidth_mhz", label: "Channel width", unit: "MHz", min: 0.000001, max: 100000, when: (v) => Boolean(v.limited) },
        { key: "coding", label: "Coding", kind: "select", options: [["hand", "Set by hand"], ...CODINGS.map((name) => [name, name] as [string, string])], when: (v) => Boolean(v.limited) },
        { key: "rain", label: "Rain", kind: "select", wide: true, options: [[0, "Dry sky"], [2, "Light, 2 mm/h"], [8, "Steady, 8 mm/h"], [25, "Heavy, 25 mm/h"], [80, "Cloudburst, 80 mm/h"]] },
        { key: "rain_where", label: "Where it rains", kind: "select", wide: true, options: [["all", "At every station"], ["first", "Only at the first station"]], when: (v) => Number(v.rain) > 0 && several(v) },
        { key: "aim", label: "Antenna aim", kind: "select", wide: true, options: [["station", "At the station"], ["down", "Straight down"]] }] },
      { title: "More settings", advanced: true, fields: [
        { key: "frequency_ghz", label: "Frequency", unit: "GHz", min: 0.1, max: 100 }, { key: "satellite_antenna_gain_dbi", label: "Satellite antenna", unit: "dBi", min: -30, max: 80 },
        { key: "dish_efficiency", label: "Dish efficiency", unit: "%", min: 5, max: 100 }, { key: "system_noise_k", label: "Receiver noise", unit: "K", min: 2, max: 100000 },
        { key: "zenith_loss_db", label: "Air loss", unit: "dB", min: 0, max: 50 }, { key: "other_losses_db", label: "Other losses", unit: "dB", min: 0, max: 60 },
        { key: "required_ebn0_db", label: "Needed Eb/N₀", unit: "dB", min: -1.59, max: 40, when: byHand }, { key: "required_margin_db", label: "Safety margin", unit: "dB", min: 0, max: 40 },
        { key: "bits_per_symbol", label: "Bits per symbol", min: 0.01, max: 12, when: (v) => Boolean(v.limited) && v.coding === "hand" }, { key: "aiming_error_deg", label: "Pointing error", unit: "deg", min: 0, max: 90 },
        { key: "days", label: "Days to follow", unit: "days", min: 0.1, max: 3 }, { key: "epoch", label: "Start", unit: "UTC", kind: "datetime" }, { key: "raan_deg", label: "RAAN", unit: "deg", min: -360, max: 360 }, { key: "argument_deg", label: "Argument of perigee", unit: "deg", min: -360, max: 360 }] },
    ]}>{(result, values, change, before) => <Results result={result} values={values} change={change} before={before} view={view} setView={setView} />}</Lab>;
}

"use client";

import { useMemo, useState } from "react";
import { ArrowLeft, ArrowRight } from "lucide-react";

import { ChartPanel, Compare, Lab, plain, Readout, Stats, Takeaway, type Before, type LabResultBase, type LabValues } from "@/components/lab";
import { LineChart, steady } from "@/components/line-chart";
import { PlaybackBar, usePlayback } from "@/components/playback";
import { sampleAt, SpaceScene } from "@/components/space-scene";
import { clock, orbitOf, short, StationPicker, stationsOf, Strip, StripDays, type Span } from "@/components/stations";
import { SATELLITE } from "@/lib/craft-models";

interface Budget {
  range_km: number; elevation_deg: number; transmitter_dbw: number; satellite_antenna_db: number; spreading_loss_db: number; air_loss_db: number; other_losses_db: number;
  dish_gain_db: number; received_dbw: number; noise_dbw_hz: number; data_rate_db: number; required_ebn0_db: number; margin_db: number;
}
interface Pass {
  start_s: number; end_s: number; peak_elevation_deg: number; good_windows: Span[]; good_s: number; bits: number; budget_low: Budget; budget_high: Budget;
  samples: { elapsed_s: number[]; position_km: number[][]; range_km: number[]; elevation_deg: number[]; margin_db: number[]; bits: number[] };
}
interface Result extends LabResultBase {
  stations: { name: string; latitude_deg: number; longitude_deg: number; position_km: number[]; passes: Pass[]; contact_s: number; good_s: number; added_bits: number }[];
  contact_windows: Span[]; good_windows: Span[]; contact_s: number; good_s: number; total_bits: number; duration_s: number; period_s: number;
  rates: { always_bps: number; highest_bps: number; best_bps: number; best_bits: number; following_bits: number; curve: { rate_bps: number[]; bits: number[] } } | null;
  needs: { missing_db: number; dish_diameter_m: number; transmitter_power_w: number } | null;
  far_places: { name: string; range_km: number; light_time_s: number; rate_bps: number }[];
  radio: { wavelength_m: number; dish_gain_dbi: number; beam_width_deg: number; eirp_dbw: number };
}

const GOOD = "#cfec92", WEAK = "#ffb35c";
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
const signed = (value: number) => `${value < 0 ? "−" : "+"}${steady(Math.abs(value), 1)}`;

/** Signal strength as on a phone: five bars, orange while it is too weak for the data. */
function Bars({ margin, wanted }: { margin: number; wanted: number }) {
  const full = margin >= wanted ? Math.min(5, 2 + Math.floor((margin - wanted) / 3)) : margin >= wanted - 3 ? 1 : 0;
  return <div className="signal-bars" data-weak={margin < wanted || undefined} role="img" aria-label={`${full} of 5 bars`}>{[1, 2, 3, 4, 5].map((bar) => <i key={bar} data-on={bar <= full || undefined} style={{ height: `${bar * 20}%` }} />)}</div>;
}

function PassView({ item, station, number, count, step, wanted, rate }: { item: Pass; station: Result["stations"][number]; number: number; count: number; step: (by: number) => void; wanted: number; rate: number }) {
  const { samples } = item, last = samples.elapsed_s.length - 1, length = item.end_s - item.start_s;
  const play = usePlayback(last + 1, { seconds: 18 });
  const mix = (values: number[]) => { const from = Math.floor(play.frame), next = Math.min(last, from + 1); return values[from] + (play.frame - from) * (values[next] - values[from]); };
  const frameAt = (seconds: number) => (seconds - item.start_s) / length * last;
  const margin = mix(samples.margin_db), good = margin >= wanted, at = sampleAt(samples.position_km, play.frame);
  const scene = useMemo(() => ({
    fit: [...samples.position_km, station.position_km], colors: samples.margin_db.map((value) => value >= wanted ? GOOD : WEAK),
    minutes: samples.elapsed_s.map((value) => (value - item.start_s) / 60),
    signal: [{ name: "Signal left over", values: samples.margin_db, slot: 1 as const, area: false }], limits: [{ value: wanted, label: `Enough: ${plain(wanted, 1)} dB` }],
  }), [samples, station, wanted, item]);
  const events = item.good_windows.flatMap(([start, end], index) => [{ frame: frameAt(start), label: index ? "data again" : "data starts" }, { frame: frameAt(end), label: "data stops" }]).filter((event) => event.frame > 0.5 && event.frame < last - 0.5);
  const now = item.start_s + play.frame / last * length;
  return <>
    <section className="stage">
      <header><h2>Pass over {short(station.name)}</h2><div className="pass-step">
        <button type="button" onClick={() => step(-1)} aria-label="Previous pass" disabled={count < 2}><ArrowLeft size={17} /></button>
        <span>{number + 1} of {count}</span>
        <button type="button" onClick={() => step(1)} aria-label="Next pass" disabled={count < 2}><ArrowRight size={17} /></button>
      </div></header>
      <SpaceScene label="The satellite passing over the ground station" frame={play.frame} tall closeUp centerOnBody={false} azimuth={station.longitude_deg - 24} elevation={Math.max(-60, Math.min(60, station.latitude_deg - (station.latitude_deg >= 0 ? 52 : -52)))}
        fit={scene.fit} body={{ name: "Earth", radius: 6378.137, texture: "earth" }}
        tracks={[{ name: "Data gets through", points: samples.position_km, color: GOOD, colors: scene.colors, width: 3 }, { name: "In view, but too weak", points: samples.position_km.slice(0, 1), color: WEAK }, { name: "Radio link", points: [station.position_km, at], color: good ? GOOD : WEAK, width: good ? 3 : 1.4, dash: good ? undefined : [4, 6], legend: false }]}
        markers={[{ name: short(station.name), at: station.position_km, color: good ? GOOD : WEAK, shape: "diamond" }]}
        movers={[{ name: "Satellite", points: samples.position_km, color: good ? GOOD : WEAK, model: SATELLITE, pixels: 72, chase: true }]}
        overlay={<><div className="signal-now"><Bars margin={margin} wanted={wanted} /><strong>{good ? "Receiving" : "Too weak"}</strong></div><Readout items={[["Downloaded", data(mix(samples.bits))], ["Distance", `${plain(mix(samples.range_km))} km`], ["Above the horizon", `${plain(mix(samples.elevation_deg))}°`]]} /></>}
        note="Earth, orbit and distances are to scale; the satellite is drawn far larger than life." />
      <PlaybackBar play={play} name="pass" label={clock(now)} events={events} />
    </section>
    <ChartPanel title="Signal left over during this pass" note={`Data flows while the line is above ${plain(wanted, 1)} dB. Every 3 dB more means twice the signal, and 10 dB means ten times. This pass brings ${data(item.bits)} at ${speed(rate)}.`}>
      <LineChart title="Signal left over" x={scene.minutes} series={scene.signal} limits={scene.limits} xLabel="Minutes after rising" unit="dB" digits={1} cursor={scene.minutes[play.index]} />
    </ChartPanel>
  </>;
}

/** What to change so that every second in view carries data, or what could be saved. */
function Advice({ result, values, change }: { result: Result; values: LabValues; change: (next: LabValues) => void }) {
  if (!result.needs || !result.rates) return null;
  const { needs, rates } = result, lacking = needs.missing_db > 0.02, days = result.duration_s / 86400;
  const dish = tidy(needs.dish_diameter_m, true), power = tidy(needs.transmitter_power_w, true), slow = tidy(rates.always_bps, false), best = tidy(rates.best_bps, false);
  const have = { dish: Number(values.dish_diameter_m), power: Number(values.transmitter_power_w), rate: Number(values.data_rate_mbps) * 1e6 };
  const spare = !lacking && needs.missing_db > -0.3;
  const card = (title: string, value: string, text: string, next: LabValues, same: boolean) => <div data-ok={!lacking}><small>{title}</small><strong>{value}</strong><p>{text}</p>{same ? null : <button type="button" onClick={() => change(next)}>Try it<ArrowRight size={15} aria-hidden="true" /></button>}</div>;
  return <section className="panel need advice"><h2>{lacking ? "Three ways to use every second in view" : spare ? "This radio is just right for this speed" : "There is signal to spare"}</h2>
    <div className="need-grid">
      {card(dish === have.dish ? "Your dish fits" : lacking ? "A wider dish" : "A smaller dish would do", metres(dish), `You have ${metres(have.dish)}. Twice the width catches four times the signal.`, { dish_diameter_m: dish }, dish === have.dish)}
      {card(power === have.power ? "Your power fits" : lacking ? "A stronger transmitter" : "Less power would do", watts(power), `You have ${watts(have.power)}. The satellite must make this power from sunlight.`, { transmitter_power_w: power }, power === have.power)}
      {card(slow === have.rate ? "Your speed fits" : lacking ? "A slower speed" : "Or send faster", speed(slow), `You send ${speed(have.rate)}. ${lacking ? "Slower bits last longer, so each one is easier to hear." : "Every bit gets less time, and the spare signal pays for it."}`, { data_rate_mbps: slow / 1e6 }, slow === have.rate)}
    </div>
    <p className="best-speed"><span>The best single speed is <strong>{speed(best)}</strong>. It brings {data(rates.best_bits / days)} a day.</span>{Math.abs(best / have.rate - 1) < 0.02 ? null : <button type="button" onClick={() => change({ data_rate_mbps: best / 1e6 })}>Use this speed<ArrowRight size={15} aria-hidden="true" /></button>}</p>
  </section>;
}

/** Every gain and loss of the signal, at the start and at the highest point of the pass. */
function Ledger({ item, frequency }: { item: Pass; frequency: number }) {
  const both = (name: string, note: string, pick: (budget: Budget) => number, total = false) => <tr key={name} data-total={total || undefined}><th scope="row">{name}{note ? <small>{note}</small> : null}</th><td>{signed(pick(item.budget_low))}</td><td>{signed(pick(item.budget_high))}</td></tr>;
  return <section className="panel ledger"><h2>Where the signal goes</h2>
    <div className="table-scroll"><table className="transfer-compare"><thead><tr><th>In decibels (dB)</th><th>At its lowest, {plain(item.budget_low.range_km)} km away</th><th>At its highest, {plain(item.budget_high.range_km)} km away</th></tr></thead><tbody>
      {both("Transmitter", "Power, compared with one watt", (b) => b.transmitter_dbw)}
      {both("Satellite antenna", "Aims the power at the station", (b) => b.satellite_antenna_db)}
      {both("Spreading out", "The signal thins out with distance", (b) => -b.spreading_loss_db)}
      {both("Air", "Longer path near the horizon", (b) => -b.air_loss_db)}
      {both("Cables, pointing and the rest", "", (b) => -b.other_losses_db)}
      {both("Dish on the ground", "Collects and focuses", (b) => b.dish_gain_db)}
      {both("Arrives at the receiver", "", (b) => b.received_dbw, true)}
      {both("Noise of the receiver", "Everything warm makes radio noise", (b) => -b.noise_dbw_hz)}
      {both("Price of the speed", "Faster data leaves less energy for each bit", (b) => -b.data_rate_db)}
      {both("Needed to read a bit", "", (b) => -b.required_ebn0_db)}
      {both("Left over", "The margin", (b) => b.margin_db, true)}
    </tbody></table></div>
    <p className="chart-note">At its highest, {small(10 ** (item.budget_high.received_dbw / 10))} reaches the receiver. Another frequency than {plain(frequency, 3)} GHz would not change the margin here: a higher one seems to spread out more, but the same dish then focuses it better by the same amount.</p>
  </section>;
}

function Results({ result, values, change, before }: { result: Result; values: LabValues; change: (next: LabValues) => void; before: Before<Result> | null }) {
  const passes = useMemo(() => result.stations.flatMap((station) => station.passes.map((item) => ({ station, item }))).sort((a, b) => a.item.start_s - b.item.start_s), [result]);
  const [chosen, setChosen] = useState(() => passes.reduce((best, { item }, index) => item.peak_elevation_deg > passes[best].item.peak_elevation_deg ? index : best, 0));
  const days = result.duration_s / 86400, rate = Number(values.data_rate_mbps) * 1e6, wanted = Number(values.required_margin_db);
  const daily_s = result.contact_s / days, view = daily_s > 86390 ? "all day" : `for ${plain(daily_s / 60)} minutes a day`;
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
  const weaker = pass ? 10 ** ((pass.item.budget_high.margin_db - pass.item.budget_low.margin_db) / 10) : 1;
  const middle = pass ? (pass.item.start_s + pass.item.end_s) / 2 : 0;
  const strip = (good: Span[], all: Span[], label: string, only?: number) => <Strip total={result.duration_s} windows={good} under={all} label={label} time={middle} seek={(seconds) => seek(seconds, only)} />;
  return <>
    {!pass ? <Takeaway tone="warn" title="The satellite never comes into view">An orbit tilted by {plain(tilt, 1)}° only passes between {plain(Math.min(tilt, 180 - tilt), 1)}° north and south. Tilt it more, or move the station closer to the equator.</Takeaway>
      : result.good_s < 1 ? <Takeaway tone="warn" title="You can see it, but no data gets through">The satellite is in view {view}. Its signal is always too weak for {speed(rate)}. Even at the best moment this radio could only manage {speed(result.rates!.highest_bps)}.</Takeaway>
        : share > 0.995 ? <Takeaway tone="good" title={`Every second in view brings data: ${data(daily)} a day`}>The signal is strong enough from the moment the satellite rises. It is in view {view} and sends {speed(rate)} all that time.</Takeaway>
          : <Takeaway tone="warn" title={`Seeing it is not enough: only ${plain(share * 100)}% of the time in view brings data`}>The satellite is in view {view}, but its signal is strong enough for only {plain(result.good_s / 60 / days)} minutes of it. That still brings {data(daily)} a day. {weaker > 1.5 ? `At its lowest in the pass below, the signal is ${plain(weaker)} times weaker than at its highest.` : ""}</Takeaway>}
    {before ? <Compare changes={before.changes} rows={[
      { label: "Data a day", was: before.result.total_bits / before.result.duration_s * 86400, now: daily, show: data, more: "better" },
      { label: "Time in view that brings data", was: before.result.contact_s ? before.result.good_s / before.result.contact_s * 100 : 0, now: share * 100, show: (value) => `${plain(value)}%`, more: "better" },
    ]} /> : null}
    {pass ? <>
      <PassView key={chosen} item={pass.item} station={pass.station} number={chosen} count={passes.length} step={(by) => setChosen((chosen + by + passes.length) % passes.length)} wanted={wanted} rate={rate} />
      <section className="stage"><header><h2>All passes</h2><div className="scene-legend"><span className="key-good">Data gets through</span><span className="key-weak">In view, but too weak</span></div></header>
        <div className="strips">
          <StripDays total={result.duration_s} />
          {result.stations.map((station, index) => <div key={index} className="strip-row"><span className="strip-name">{short(station.name)}</span>
            {strip(station.passes.flatMap((item) => item.good_windows), station.passes.map((item) => [item.start_s, item.end_s]), `Passes over ${station.name}`, index)}<small>{data(station.good_s * rate)}</small></div>)}
          {result.stations.length > 1 ? <div className="strip-row strip-total"><strong>All together</strong>{strip(result.good_windows, result.contact_windows, "All stations together")}<small>{data(result.total_bits)}</small></div> : null}
        </div>
        <div className="stage-caption"><p>Click a pass to watch it above. {result.stations.length > 1 ? "When two stations hear the satellite at once, the data counts only once." : ""}</p></div>
      </section>
      <Advice result={result} values={values} change={change} />
      {curve ? <ChartPanel title="Which speed brings the most data?" note={`Slow data gets through on every pass, but wastes the strong moments. Fast data only gets through high in the sky. A radio that keeps changing its speed to match the signal could bring ${data(result.rates!.following_bits / days)} a day.`}>
        <LineChart title="Data a day against speed" x={curve.x} series={curve.series} xLabel={curve.label} unit={curve.unit} zero digits={1} cursor={curve.cursor} />
      </ChartPanel> : null}
      <Ledger item={pass.item} frequency={Number(values.frequency_ghz)} />
    </> : null}
    <section className="panel far"><h2>The same radio, farther away</h2>
      <ul>{result.far_places.map((place) => <li key={place.name}><strong>{place.name}</strong><span>{distance(place.range_km)}</span><span>arrives after {wait(place.light_time_s)}</span><b>{speed(place.rate_bps)}</b></li>)}</ul>
      <p className="chart-note">The highest speed that still works straight overhead. Ten times the distance leaves one hundredth of the signal. Voyager 2 sent 160 bit/s from 7.3 billion km in 1996 with a transmitter of only 12 W. Its own dish is 3.7 m wide, and the one in Canberra 70 m.</p></section>
    <Stats items={[
      { label: "Data a day", value: data(daily), note: `${data(result.total_bits)} in ${plain(days, 1)} days` },
      { label: "Time that brings data", value: plain(result.good_s / 60 / days, 1), unit: "min a day", note: `Of ${plain(result.contact_s / 60 / days, 1)} min in view` },
      { label: "Width of the dish’s beam", value: plain(result.radio.beam_width_deg, 1), unit: "°", note: "The dish must follow the satellite at least this well" },
      { label: "Wavelength", value: plain(result.radio.wavelength_m * 100, 1), unit: "cm", note: `At ${plain(Number(values.frequency_ghz), 3)} GHz` },
    ]} />
  </>;
}

const RADIO = ["frequency_ghz", "transmitter_power_w", "satellite_antenna_gain_dbi", "dish_diameter_m", "system_noise_k", "zenith_loss_db", "other_losses_db", "required_ebn0_db", "required_margin_db"];
const payload = (v: LabValues) => ({ ...orbitOf(v), stations: stationsOf(v), ...Object.fromEntries(RADIO.map((key) => [key, v[key]])), dish_efficiency: Number(v.dish_efficiency) / 100, data_rate_bps: Number(v.data_rate_mbps) * 1e6 });

export function LinkBudgetLab() {
  return <Lab<Result> path="link-budget/analyze" action="Send the data" waiting="Listening to every pass…" payload={payload}
    defaults={{ stations: "Istanbul", lowest: 10, dish_diameter_m: 1.2, transmitter_power_w: 0.5, data_rate_mbps: 5, low: 420, high: 420, inclination_deg: 51.6, frequency_ghz: 2.25, satellite_antenna_gain_dbi: 6, dish_efficiency: 55, system_noise_k: 150, zenith_loss_db: 0.1, other_losses_db: 3, required_ebn0_db: 4.5, required_margin_db: 3, days: 3, epoch: "2026-12-26T00:00", raan_deg: 40, argument_deg: 0 }}
    presets={[{ name: "Small dish", values: {} }, { name: "Dish twice as wide", values: { dish_diameter_m: 2.4 } }, { name: "Too fast", values: { data_rate_mbps: 40 } }, { name: "Two stations", values: { stations: "Istanbul|Los Angeles" } }, { name: "From 36,000 km", values: { low: 35786, high: 35786, inclination_deg: 0, raan_deg: 125 } }]}
    groups={[
      { title: "On the ground", picker: (values, change) => <StationPicker values={values} change={change} />, fields: [{ key: "dish_diameter_m", label: "Dish width", unit: "m", min: 0.05, max: 500 }, { key: "lowest", label: "Lowest angle", unit: "deg", min: 5, max: 89 }] },
      { title: "On the satellite", fields: [{ key: "transmitter_power_w", label: "Radio power", unit: "W", min: 0.000001, max: 1000000 }, { key: "data_rate_mbps", label: "Data speed", unit: "Mbit/s", min: 0.00000001, max: 1000000 }] },
      { title: "The orbit", fields: [{ key: "low", label: "Lowest height", unit: "km", min: 150, max: 100000 }, { key: "high", label: "Highest height", unit: "km", min: 150, max: 100000 }, { key: "inclination_deg", label: "Orbit tilt", unit: "deg", min: 0, max: 180, wide: true }] },
      { title: "More settings", advanced: true, fields: [
        { key: "frequency_ghz", label: "Frequency", unit: "GHz", min: 0.1, max: 100 }, { key: "satellite_antenna_gain_dbi", label: "Satellite antenna", unit: "dBi", min: -30, max: 80 },
        { key: "dish_efficiency", label: "Dish efficiency", unit: "%", min: 5, max: 100 }, { key: "system_noise_k", label: "Receiver noise", unit: "K", min: 2, max: 100000 },
        { key: "zenith_loss_db", label: "Air loss", unit: "dB", min: 0, max: 50 }, { key: "other_losses_db", label: "Other losses", unit: "dB", min: 0, max: 60 },
        { key: "required_ebn0_db", label: "Needed Eb/N₀", unit: "dB", min: -1.59, max: 40 }, { key: "required_margin_db", label: "Safety margin", unit: "dB", min: 0, max: 40 },
        { key: "days", label: "Days to follow", unit: "days", min: 0.1, max: 3 }, { key: "epoch", label: "Start", unit: "UTC", kind: "datetime" }, { key: "raan_deg", label: "RAAN", unit: "deg", min: -360, max: 360 }, { key: "argument_deg", label: "Argument of perigee", unit: "deg", min: -360, max: 360 }] },
    ]}>{(result, values, change, before) => <Results result={result} values={values} change={change} before={before} />}</Lab>;
}

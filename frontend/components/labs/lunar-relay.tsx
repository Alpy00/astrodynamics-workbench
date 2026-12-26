"use client";

import { useMemo, useState } from "react";

import { useChallengeAsked } from "@/components/challenge";
import { Choice, Compare, Lab, plain, Readout, Stats, Takeaway, type Before, type LabResultBase, type LabValues } from "@/components/lab";
import { placeName, SitePicker } from "@/components/moon-site";
import { PlaybackBar, usePlayback } from "@/components/playback";
import { sampleAt, SpaceScene, type SceneTrack } from "@/components/space-scene";
import { clock, list, short, span, spot, StationPicker, stationsOf, Strip, StripDays, type Span } from "@/components/stations";
import { CHALLENGES } from "@/lib/challenges";
import { SATELLITE } from "@/lib/craft-models";

type Reason = "relay" | "signal" | "moon" | "station";
interface Quality { service_fraction: number; longest_gap_s: number; longest_gap: { start_s: number; end_s: number; open: boolean } | null }
interface Network extends Quality { relays: number[]; windows: Span[]; silence: [number, number, Reason][]; reasons_s: Record<Reason, number>; with_direct: Quality }
interface Station { name: string; position_km: number[]; moon_windows: Span[]; moon_fraction: number; without: { service_fraction: number; longest_gap_s: number } }
export interface RelayResult extends LabResultBase {
  relays: { name: string; team_windows: Span[]; earth_windows: Span[] }[]; stations: Station[]; networks: Network[];
  one_broken: { service_fraction: number; longest_gap_s: number }; moon_up_fraction: number; direct: Quality & { windows: Span[] };
  distances: { team_to_relay_km: Span | null; fastest_bps: Span | null; reach_km: number | null; earth_height_deg: Span; moon_distance_km: Span };
  orbit: { period_s: number; lowest_km: number; highest_km: number };
  track: { elapsed_s: number[]; relays_km: number[][][]; site_km: number[][]; earth_km: number[][]; moon_pole: number[][]; moon_angle_deg: number[]; below_moon_longitude_deg: number[]; below_moon_latitude_deg: number[] };
  rings_km: number[][][][]; moon_radius_km: number; duration_s: number;
}

const CONTACT = "#cfec92", HALF = "#ffb35c", WEEK = 7 * 86400;
const REASONS: Record<Reason, { name: string; now: string; note: string }> = {
  relay: { name: "No relay above the team", now: "no relay stands high enough above the team", note: "All working relays are below the team’s lowest angle" },
  signal: { name: "Relay too far away", now: "the relay is too far away for this radio", note: "A relay is in view, but the signal is too weak for this data speed" },
  moon: { name: "The Moon is in the way", now: "the Moon hides the Earth from the relay", note: "The relay hears the team, but stands behind the Moon" },
  station: { name: "No station is looking", now: "the Moon has set for every station", note: "The relay is ready, but the Moon is too low in the sky of every station" },
};
const ORDER = Object.keys(REASONS) as Reason[];
/** From the contact colour to the dark sky, for the start of the long way to the Earth. */
const FADE = Array.from({ length: 12 }, (_, step) => `rgb(${[[207, 16], [236, 20], [146, 33]].map(([from, to]) => Math.round(from + (to - from) * step / 11)).join(",")})`);
const inside = (windows: Span[], time: number) => windows.some(([start, end]) => start <= time && time <= end);
const share = (value: number) => value >= 0.9995 ? "100%" : value > 0.99 || value < 0.01 && value > 0 ? `${plain(value * 100, 1)}%` : `${plain(value * 100)}%`;
const same = (a: number[], b: number[]) => a.join() === b.join();
const speed = (bps: number) => bps >= 1e6 ? `${plain(bps / 1e6, 1)} Mbit/s` : `${plain(bps / 1e3)} kbit/s`;

/** Two lanes for each relay, and the whole chain coloured by the reason for every silence. */
function Strips({ data, on, toggle, network, time, seek }: { data: RelayResult; on: boolean[]; toggle: (index: number) => void; network: Network; time: number; seek: (seconds: number) => void }) {
  const long = data.duration_s > 9 * 86400;
  const [zoom, setZoom] = useState<"all" | "week">("week");
  const week = Math.min(Math.floor(time / WEEK), Math.ceil(data.duration_s / WEEK) - 1);
  const [from, total] = long && zoom === "week" ? [week * WEEK, Math.min(WEEK, data.duration_s - week * WEEK)] : [0, data.duration_s];
  const place = { total, from, time, seek }, gap = network.longest_gap;
  const seen = ORDER.filter((reason) => network.reasons_s[reason] > 1);
  return <div className="strips relay-strips">
    {long ? <Choice label="Time shown" value={zoom} onChange={setZoom} options={[["all", "Whole time"], ["week", "One week"]]} /> : null}
    <StripDays total={total} from={from} />
    {data.relays.map((relay, index) => {
      const own = data.networks.find((item) => same(item.relays, [index]))!;
      return <div key={index} className="strip-row" data-off={!on[index] || undefined}>
        <label><input type="checkbox" checked={on[index]} onChange={() => toggle(index)} /><span>{relay.name}</span></label>
        <Strip {...place} windows={own.windows} label={`${relay.name}: contact with the team and with the Earth`}>
          {relay.team_windows.map(([start, end]) => <rect key={`t${start}`} x={start} width={end - start} y={0} height={0.42} className="strip-leg" />)}
          {relay.earth_windows.map(([start, end]) => <rect key={`e${start}`} x={start} width={end - start} y={0.58} height={0.42} className="strip-leg" />)}
        </Strip>
        <small>{share(own.service_fraction)}</small>
      </div>;
    })}
    <div className="strip-row strip-total">
      <strong>Whole chain</strong>
      <Strip {...place} windows={network.windows} label="Contact between the team and the Earth, with the reason for every silence">
        {network.silence.map(([start, end, reason]) => <rect key={start} x={start} width={end - start} height={1} className={`why-${reason}`} />)}
      </Strip><small>{share(network.service_fraction)}</small>
    </div>
    <div className="strip-row"><span className="strip-name">Without relays</span><Strip {...place} windows={data.direct.windows} label="Direct view between the team and the stations" /><small>{share(data.direct.service_fraction)}</small></div>
    <ul className="strip-key">
      <li className="key-good">Contact</li><li className="key-legs">Upper half: relay sees the team. Lower half: relay reaches the Earth</li>
      {seen.map((reason) => <li key={reason} className={`why-${reason}`}>{REASONS[reason].name}</li>)}
    </ul>
    {gap && network.windows.length ? <button type="button" className="strip-jump" onClick={() => seek(gap.start_s + Math.min(300, network.longest_gap_s / 2))}>Go to the longest silence: {span(network.longest_gap_s)}, from {clock(gap.start_s)}</button> : null}
  </div>;
}

function Headline({ data, network, broken, place }: { data: RelayResult; network: Network; broken: { service_fraction: number; longest_gap_s: number } | null; place: string }) {
  const count = network.relays.length, service = network.service_fraction;
  const main = ORDER.reduce((best, reason) => network.reasons_s[reason] > network.reasons_s[best] ? reason : best, "relay" as Reason);
  const advice: Record<Reason, string> = {
    relay: "More relays, or an orbit that stays longer above this place, would help.", signal: "Send slower, or bring the relays closer.",
    moon: "Another orbit would keep the relays out of the Moon’s shadow.", station: "More relays cannot change that. A station on another continent can.",
  };
  if (!count) return <Takeaway tone="warn" title="Every relay is switched off">{data.direct.windows.length ? <>The team can now only talk when it sees the Earth itself, {share(data.direct.service_fraction)} of the time.</> : <>From {place} the Earth never rises high enough, so the team is cut off.</>} Tick a relay below the picture.</Takeaway>;
  if (!network.windows.length) return <Takeaway tone="warn" title="No message ever gets through">{REASONS[main].note}. {advice[main]}</Takeaway>;
  const lost = broken ? service - broken.service_fraction : service, days = plain(data.duration_s / 86400, 1);
  const wait = <>In {days} days the longest silence lasts {span(network.longest_gap_s)}.</>;
  const cause = service > 0.9995 ? null : <> Most of the silence has one cause: {REASONS[main].now}. {advice[main]}</>;
  if (!broken) return <Takeaway tone="warn" title={`One relay connects the team ${share(service)} of the time, and it has no backup`}>{wait}{cause}</Takeaway>;
  if (lost < 0.03 && service < 0.8) return <Takeaway tone="warn" title={`The team has contact only ${share(service)} of the time, with or without a broken relay`}>{wait}{cause}</Takeaway>;
  if (lost < 0.03) return <Takeaway tone="good" title={`The team has contact ${share(service)} of the time, even if any one relay breaks`}>
    {wait}{broken.longest_gap_s - network.longest_gap_s > 600 ? <> After the worst breakdown it is {span(broken.longest_gap_s)}.</> : null}{cause}</Takeaway>;
  return <Takeaway tone="warn" title={`The team has contact ${share(service)} of the time, but only ${share(broken.service_fraction)} if one relay breaks`}>
    {wait} After a breakdown it can last {span(broken.longest_gap_s)}.{cause}</Takeaway>;
}

const VIEWS = [["moon", "Around the Moon"], ["earth", "On the Earth"]] as const;
export type RelayView = typeof VIEWS[number][0];

/** The Moon with the relays, or the Earth with the stations, and the strips of time below. */
export function RelayStage({ data, on, toggle, south, view, setView }: { data: RelayResult; on: boolean[]; toggle: (index: number) => void; south: boolean; view: RelayView; setView: (view: RelayView) => void }) {
  const { track, moon_radius_km: radius } = data;
  const active = on.flatMap((yes, index) => yes ? [index] : []);
  const network = data.networks.find((item) => same(item.relays, active))!;

  const last = track.elapsed_s.length - 1, laps = data.duration_s / data.orbit.period_s;
  const play = usePlayback(last + 1, { seconds: Math.max(24, Math.min(160, laps * 2.8)) });
  const time = play.frame / last * data.duration_s, seek = (seconds: number) => play.seek(seconds / data.duration_s * last);
  const from = Math.min(last - 1, Math.floor(play.frame)), part = play.frame - from;
  const mix = (series: number[], turn: number) => { let step = series[from + 1] - series[from]; if (Math.abs(step) > turn / 2) step -= Math.sign(step) * turn; return series[from] + part * step; };

  const angle = mix(track.moon_angle_deg, 360) * Math.PI / 180, [c, s] = [Math.cos(angle), Math.sin(angle)];
  const rotation = track.moon_pole.flatMap(([a, b, z]) => [a * c + b * s, b * c - a * s, z]);
  const site = sampleAt(track.site_km, play.frame), earth = sampleAt(track.earth_km, play.frame), far = Math.hypot(...earth), toward = earth.map((value) => value / far);
  const relays = track.relays_km.map((points) => sampleAt(points, play.frame));
  const hears = data.relays.map((relay, index) => on[index] && inside(relay.team_windows, time));
  const works = data.relays.map((relay, index) => hears[index] && inside(relay.earth_windows, time));
  const passing = active.filter((index) => works[index]);
  const listening = data.stations.map((station) => inside(station.moon_windows, time));
  const reason = network.silence.find(([start, end]) => start <= time && time <= end)?.[2];
  const lastContact = network.windows.filter(([, end]) => end <= time).pop()?.[1] ?? 0;
  const status = passing.length ? `Contact through ${list(passing.map((index) => data.relays[index].name))}` : `Silent for ${span(time - lastContact)}${reason ? `: ${REASONS[reason].now}` : ""}`;

  const rings = data.rings_km[Math.min(data.rings_km.length - 1, Math.floor(time / 86400))];
  const reach = data.orbit.highest_km + radius;
  const links: SceneTrack[] = data.relays.flatMap((_, index) => !hears[index] ? [] : [
    { name: "Team to relay", points: [site, relays[index]], color: works[index] ? CONTACT : HALF, width: 2.6, dash: works[index] ? undefined : [5, 5], legend: false },
    // The Earth is far outside the picture, so this line fades out on its way there.
    ...(works[index] ? [{ name: "Relay to Earth", points: FADE.map((_, step) => relays[index].map((value, axis) => value + toward[axis] * reach * 0.5 * step / (FADE.length - 1))), color: CONTACT, colors: FADE, width: 2.6, legend: false }] : []),
  ]);
  const fit = useMemo(() => data.rings_km[0].flat(), [data]);
  // In axes that turn with the Earth the stations stand still and the camera flies around them, right below the Moon.
  const [longitude, latitude] = [mix(track.below_moon_longitude_deg, 360), mix(track.below_moon_latitude_deg, 1000)];
  const [firstLongitude, firstLatitude] = [track.below_moon_longitude_deg[0], track.below_moon_latitude_deg[0]];
  return <section className="stage">
    <header><h2>{view === "moon" ? "From the team to a relay, and on to the Earth" : "Which stations can see the Moon now?"}</h2><Choice label="View" value={view} onChange={setView} options={VIEWS} /></header>
    {view === "moon" ? <SpaceScene key="moon" label="The Moon with the relays, their orbits and the links to the team and to the Earth" frame={play.frame} tall azimuth={-62} elevation={south ? -14 : 14} fit={fit} centerOnBody={false} zoom={0.84}
      body={{ name: "Moon", radius, texture: "moon", rotation }}
      tracks={[...rings.map((points, index) => ({ name: data.relays[index].name, points, color: on[index] ? "#aebbd8" : "#4a5470", width: 1.6, legend: false })), ...links]}
      arrows={[{ from: toward.map((value) => value * radius * 1.15), to: toward.map((value) => value * (radius * 1.15 + reach * 0.32)), color: "#8fd0ff", label: "To the Earth" }]}
      markers={[{ name: "Team", at: site, color: passing.length ? CONTACT : HALF, shape: "diamond" }]}
      movers={[
        ...data.relays.map((relay, index) => ({ name: relay.name, points: track.relays_km[index], color: !on[index] ? "#5c6786" : works[index] ? CONTACT : hears[index] ? HALF : "#ffffff", model: SATELLITE, pixels: on[index] ? 54 : 30, chase: true })),
        { name: "Earth", points: track.earth_km, color: "#8fd0ff", follow: false, label: false },
      ]}
      overlay={<Readout items={[["Time", clock(time)], ["Relays that work now", `${passing.length} of ${active.length}`]]} />}
      note="Moon and orbits are to scale. The satellites are drawn far larger than life. Moon map: NASA LRO, evenly lit." />
      : <SpaceScene key="earth" label="The Earth as seen from the Moon, with the ground stations" frame={play.frame} tall azimuth={firstLongitude} elevation={firstLatitude} swing={[longitude - firstLongitude, latitude - firstLatitude]} zoom={1.05}
        body={{ name: "Earth", radius: 6378.137, texture: "earth", rotation: [1, 0, 0, 0, 1, 0, 0, 0, 1] }}
        markers={data.stations.map((station, index) => ({ name: short(station.name), at: station.position_km, color: listening[index] ? CONTACT : HALF, shape: "diamond" as const }))}
        overlay={<Readout items={[["Time", clock(time)], ["Stations that see the Moon", `${listening.filter(Boolean).length} of ${data.stations.length}`]]} />}
        note="This is the side of the Earth that faces the Moon. A station can only help while it is on this side and not too close to the edge. Earth map: NASA Blue Marble, evenly lit." />}
    <PlaybackBar play={play} name="relays" label={clock(time)} />
    <p className="contact-now" data-contact={passing.length > 0 || undefined}><i />{active.length ? status : "Every relay is switched off"}</p>
    <Strips data={data} on={on} toggle={toggle} network={network} time={time} seek={seek} />
  </section>;
}

function Results({ data, values, before, view, setView }: { data: RelayResult; values: LabValues; before: Before<RelayResult> | null; view: RelayView; setView: (view: RelayView) => void }) {
  const [on, setOn] = useState(() => data.relays.map(() => true));
  const active = on.flatMap((yes, index) => yes ? [index] : []);
  const find = (chosen: number[]) => data.networks.find((item) => same(item.relays, chosen))!;
  const network = find(active), full = data.networks[data.networks.length - 1];
  const losses = active.map((index) => ({ index, left: find(active.filter((item) => item !== index)) }));
  const broken = losses.length > 1 ? { service_fraction: Math.min(...losses.map((item) => item.left.service_fraction)), longest_gap_s: Math.max(...losses.map((item) => item.left.longest_gap_s)) } : null;

  const lat = Number(values.latitude), lon = Number(values.longitude), name = placeName(lat, lon)?.split(",")[0];
  const place = name ? name.startsWith("South") ? "the south pole ridge" : `the ${name} site` : spot(lat, lon);
  const silent = data.duration_s * (1 - network.service_fraction), most = Math.max(...ORDER.map((key) => network.reasons_s[key]));
  const effect = (left: { service_fraction: number; longest_gap_s: number }) => {
    const drop = network.service_fraction - left.service_fraction;
    return <><span>{drop < 0.005 ? "contact stays the same" : `contact falls to ${share(left.service_fraction)}`}</span><span>{left.service_fraction === 0 ? "the team is cut off" : left.longest_gap_s - network.longest_gap_s < 600 ? "the longest silence stays about the same" : `the longest silence grows to ${span(left.longest_gap_s)}`}</span></>;
  };
  const { distances } = data;
  return <>
    <Headline data={data} network={network} broken={broken} place={place} />
    {before ? <Compare changes={before.changes} rows={[
      { label: "Contact", was: before.result.networks[before.result.networks.length - 1].service_fraction * 100, now: network.service_fraction * 100, show: (value) => `${plain(value, 1)}%`, more: "better" },
      { label: "Longest silence", was: before.result.networks[before.result.networks.length - 1].longest_gap_s, now: network.longest_gap_s, show: span, more: "worse" },
      { label: "Contact after one breakdown", was: before.result.one_broken.service_fraction * 100, now: data.one_broken.service_fraction * 100, show: (value) => `${plain(value, 1)}%`, more: "better" },
    ]} /> : null}
    <RelayStage data={data} on={on} toggle={(index) => setOn(on.map((yes, item) => item === index ? !yes : yes))} south={lat < 0} view={view} setView={setView} />
    {silent > 60 && active.length ? <section className="panel silence-why"><h2>Why is it silent?</h2>
      <ul className="budget">{ORDER.filter((key) => network.reasons_s[key] > 1).sort((a, b) => network.reasons_s[b] - network.reasons_s[a]).map((key) => <li key={key}><span>{REASONS[key].name}<small>{REASONS[key].note}</small></span><i><b style={{ width: `${Math.max(0.6, network.reasons_s[key] / most * 100)}%` }} /></i><strong>{span(network.reasons_s[key])}</strong></li>)}</ul>
      <p className="chart-note">Together {span(silent)} in {plain(data.duration_s / 86400, 1)} days. Each silent moment counts once, for the first thing that stops the message on its way.</p></section> : null}
    {active.length ? <section className="panel station-worth"><h2>What if one breaks?</h2>
      <ul>{losses.map(({ index, left }) => <li key={index}><strong>{data.relays[index].name} breaks</strong>{effect(left)}</li>)}
        {same(network.relays, full.relays) && data.stations.length > 1 ? data.stations.map((station, index) => <li key={station.name + index}><strong>{short(station.name)} closes</strong>{effect(station.without)}</li>) : null}</ul>
      <p className="chart-note">The other relays stay where they are. Real operators would slowly move them to fill the gap.</p></section> : null}
    <Stats items={[
      { label: "Contact", value: share(network.service_fraction), note: `A station sees the Moon ${share(data.moon_up_fraction)} of the time` },
      { label: "Longest silence", value: plain(network.longest_gap_s / 3600, 1), unit: "hours", note: network.longest_gap?.open ? "It touches the edge of the study, so it may last longer" : network.longest_gap ? `From ${clock(network.longest_gap.start_s)}` : "There is always contact" },
      { label: "Without relays", value: share(data.direct.service_fraction), note: `Both ways together: ${share(network.with_direct.service_fraction)}` },
      { label: "Earth in the team’s sky", value: `${plain(distances.earth_height_deg[0], 1)}° to ${plain(distances.earth_height_deg[1], 1)}°`, note: distances.earth_height_deg[1] < 0 ? "It never rises here" : `You need at least ${plain(Number(values.site_low), 1)}°` },
      { label: "One lap", value: plain(data.orbit.period_s / 3600, 1), unit: "hours", note: `From ${plain(data.orbit.lowest_km)} to ${plain(data.orbit.highest_km)} km high` },
      { label: "Team to relay", value: distances.team_to_relay_km ? `${plain(distances.team_to_relay_km[0])} to ${plain(distances.team_to_relay_km[1])}` : "—", unit: distances.team_to_relay_km ? "km" : undefined,
        note: distances.fastest_bps ? <>This radio could send {speed(distances.fastest_bps[0])} when closest and {speed(distances.fastest_bps[1])} when farthest</> : distances.team_to_relay_km ? "While the relay is in view" : "No relay comes into view" },
    ]} />
  </>;
}

const payload = (v: LabValues) => ({
  site_latitude_deg: v.latitude, site_longitude_deg: v.longitude, site_minimum_elevation_deg: v.site_low, relays: v.relays, layout: v.layout, apart_deg: v.apart,
  perilune_altitude_km: Math.min(Number(v.low), Number(v.high)), apolune_altitude_km: Math.max(Number(v.low), Number(v.high)), inclination_deg: v.tilt,
  argument_of_perilune_deg: v.over === "south" ? 90 : v.over === "north" ? 270 : v.argument, node_deg: v.node, first_anomaly_deg: v.anomaly,
  start_utc: `${String(v.start).slice(0, 16)}:00Z`, duration_days: v.days, stations: stationsOf(v),
  radio: v.radio ? { data_rate_bps: Number(v.rate) * 1000, eirp_dbw: v.eirp, receiver_g_t_db_k: v.g_t, required_ebn0_db: v.ebn0, required_margin_db: v.margin } : null,
  challenge: Boolean(v.challenge),
});

export function LunarRelayLab() {
  const [view, setView] = useState<RelayView>("moon"), asked = useChallengeAsked();
  return <Lab<RelayResult> key={String(asked)} path="lunar-relay/analyze" action="Connect the team" waiting="Following the relays…" payload={payload}
    defaults={{ latitude: -89.5, longitude: -137, site_low: 5, relays: 3, layout: "even", apart: 30, low: 879, high: 8729, tilt: 56.2, over: "south", argument: 90, stations: "Istanbul|Los Angeles|Sydney", lowest: 10, radio: false, rate: 300, eirp: 21.5, g_t: -10.1, ebn0: 4.5, margin: 3, days: 28, start: "2027-01-01T00:00", node: 0, anomaly: 0 }}
    presets={[
      { name: "Three relays", values: {} },
      { name: "One relay, like Lunar Pathfinder", values: { relays: 1, low: 673, high: 7332, tilt: 54.9, over: "own", argument: 86.3 } },
      { name: "Only one station on Earth", values: { stations: "Istanbul" } },
      { name: "Low orbit", values: { low: 100, high: 100, tilt: 90, days: 7 } },
      { name: "Far side of the Moon", values: { latitude: -41.64, longitude: -153.99 } },
      { name: "Farthest over the wrong pole", values: { over: "north" } },
      { name: "Too much data", values: { radio: true, rate: 500 } },
    ]}
    challenge={{ text: CHALLENGES.relay, open: asked, hidden: ["The team on the Moon", "The team’s radio"], fixed: ["lowest", "days", "start"],
      start: { relays: 2, low: 2000, high: 2000, tilt: 90, stations: "Istanbul" }, solution: { relays: 3, low: 879, high: 8729, tilt: 56.2, stations: "Istanbul|Bogotá|Sydney" } }}
    groups={[
      { title: "The team on the Moon", picker: (values, change) => <SitePicker values={values} change={change} what="place of the team" />, fields: [{ key: "latitude", label: "Latitude", unit: "° north", min: -90, max: 90 }, { key: "longitude", label: "Longitude", unit: "° east", min: -180, max: 180 }, { key: "site_low", label: "Lowest angle on the Moon", unit: "deg", min: 0, max: 80, wide: true, hint: "Hills hide everything below it" }] },
      { title: "The relays", fields: [
        { key: "relays", label: "Number of relays", kind: "select", options: [1, 2, 3, 4, 5, 6].map((count) => [count, String(count)]) },
        { key: "tilt", label: "Relay orbit tilt", unit: "deg", min: 0, max: 180 },
        { key: "layout", label: "How they fly", kind: "select", wide: true, options: [["even", "Spread over one orbit"], ["behind", "One behind the other"], ["planes", "Each on its own orbit"]], when: (v) => Number(v.relays) > 1 },
        { key: "apart", label: "Distance between relays", unit: "deg", min: 0, max: 360, wide: true, hint: "360° is one full lap", when: (v) => Number(v.relays) > 1 && v.layout === "behind" },
        { key: "low", label: "Lowest height", unit: "km", min: 50, max: 20000 }, { key: "high", label: "Highest height", unit: "km", min: 50, max: 20000 },
        { key: "over", label: "Farthest point is over", kind: "select", wide: true, options: [["south", "The south"], ["north", "The north"], ["own", "My own angle"]] },
        { key: "argument", label: "Argument of perilune", unit: "deg", min: -360, max: 360, wide: true, when: (v) => v.over === "own" }] },
      { title: "Stations on Earth", picker: (values, change) => <StationPicker values={values} change={change} />, fields: [{ key: "lowest", label: "Lowest angle", unit: "deg", min: 0, max: 89, wide: true }] },
      { title: "The team’s radio", fields: [
        { key: "radio", label: "Check the signal too", kind: "check", hint: "Off: being in view is enough" },
        { key: "rate", label: "Data speed", unit: "kbit/s", min: 0.001, max: 1e7, wide: true, when: (v) => Boolean(v.radio) },
        { key: "eirp", label: "Radio power toward the relay", unit: "dBW", min: -30, max: 80, when: (v) => Boolean(v.radio) }, { key: "g_t", label: "Hearing of the relay", unit: "dB/K", min: -60, max: 40, when: (v) => Boolean(v.radio) },
        { key: "ebn0", label: "Needed Eb/N₀", unit: "dB", min: -1.5, max: 40, when: (v) => Boolean(v.radio) }, { key: "margin", label: "Safety margin", unit: "dB", min: 0, max: 40, when: (v) => Boolean(v.radio) }] },
      { title: "More settings", advanced: true, fields: [{ key: "days", label: "Days to follow", unit: "days", min: 0.25, max: 28 }, { key: "start", label: "Start", unit: "UTC", kind: "datetime" }, { key: "node", label: "Direction of the orbit", unit: "deg", min: -360, max: 360 }, { key: "anomaly", label: "Start of relay 1", unit: "deg", min: -360, max: 360 }] },
    ]}>{(data, values, _change, before) => <Results data={data} values={values} before={before} view={view} setView={setView} />}</Lab>;
}

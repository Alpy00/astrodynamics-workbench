"use client";

import { LoaderCircle } from "lucide-react";
import { useEffect, useMemo, useState } from "react";

import { ChartPanel, Choice, Lab, Readout, Stats, Takeaway, type LabResultBase, type LabValues } from "@/components/lab";
import { format, LineChart, steady } from "@/components/line-chart";
import { DepartureScan } from "@/components/labs/departure-scan";
import { PlaybackBar, usePlayback } from "@/components/playback";
import { sampleAt, SpaceScene, type SceneArrow, type SceneMover, type SceneTrack } from "@/components/space-scene";
import { calculate } from "@/lib/api";

type Kind = "direct" | "low-energy";
interface Transfer extends LabResultBase {
  kind: Kind; departure_utc: string; arrival_utc: string; flight_days: number; max_distance_km: number;
  tli: { delta_v_km_s: number; c3_km2_s2: number; parking_speed_km_s: number; perigee_speed_km_s: number; node_deg: number; latitude_argument_deg: number; inclination_deg: number; state_icrs_km_km_s: number[] };
  arrival: { perilune_altitude_km: number; inclination_deg: number; perilune_speed_km_s: number; circular_speed_km_s: number; eccentricity: number; v_infinity_km_s: number | null; captured: boolean };
  loi: { delta_v_km_s: number; propellant_kg: number; mass_after_kg: number };
  perilune_change_km_per_mm_s: number;
  trajectory: { days: number[]; inertial_km: number[][]; rotating_km: number[][]; moon_inertial_km: number[][]; moon_rotating_km: number[][]; sun_direction_inertial: number[] };
  arrival_view: { approach_km: number[][]; orbit_km: number[][]; hours_shown: number };
  solver: { surveyed: number; reached_moon: number; attempts: number; solutions: number; evaluations: number; alternatives: { flight_days: number; loi_delta_v_km_s: number; tli_delta_v_km_s: number }[] };
}
type Search = { state: "loading" } | { state: "done"; result: Transfer } | { state: "error"; message: string };
type View = "inertial" | "rotating" | "arrival";
type Route = "both" | Kind;

const COLORS: Record<Kind, string> = { direct: "#6db7ee", "low-energy": "#cfec92" };
const NAMES: Record<Kind, string> = { direct: "Direct", "low-energy": "Low-energy" };
const MOON_COLOR = "#a9aca6";
const SUN_COLOR = "#ffcf5c";
const MOON_MEAN_DISTANCE_KM = 384_400;
const PATH = "lunar-transfer/design";

const when = (iso: string) => `${new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "UTC" })} UTC`;
const days = (value: number) => `${format(value, value < 10 ? 2 : 1)} days`;
const ms = (kmPerS: number) => `${format(kmPerS * 1000, 0)} m/s`;
const km = (value: number) => `${format(value, value < 10 ? 2 : 0)} km`;
const norm = (v: number[]) => Math.hypot(v[0], v[1], v[2]);
const minus = (a: number[], b: number[]) => a.map((value, axis) => value - b[axis]);
/** Fractional sample index of `transfer` at time `t` (samples are evenly spaced in time). */
const frameAt = (transfer: Transfer, t: number) => Math.min(t / transfer.flight_days, 1) * (transfer.trajectory.days.length - 1);

function useLowEnergy(values: LabValues): Search {
  const [search, setSearch] = useState<Search>({ state: "loading" });
  const body = JSON.stringify(payload(values, "low-energy"));
  useEffect(() => {
    let live = true;
    calculate<Transfer>(PATH, JSON.parse(body)).then(
      (result) => { if (live) setSearch({ state: "done", result }); },
      (reason: Error) => { if (live) setSearch({ state: "error", message: reason.message }); },
    );
    return () => { live = false; };
  }, [body]);
  return search;
}

function Scene({ shown, view }: { shown: Transfer[]; view: Exclude<View, "arrival"> }) {
  // The longest flight sets the clock; shorter flights wait at the Moon once they arrive.
  const lead = shown.reduce((a, b) => (b.flight_days > a.flight_days ? b : a));
  const count = lead.trajectory.days.length;
  const play = usePlayback(count, { seconds: lead.kind === "direct" ? 10 : 18, loop: true });
  const t = play.frame / (count - 1) * lead.flight_days;
  const key = view === "inertial" ? "inertial_km" : "rotating_km";
  const moonKey = view === "inertial" ? "moon_inertial_km" : "moon_rotating_km";
  const scene = useMemo(() => {
    const movers: SceneMover[] = shown.map((transfer) => ({
      name: NAMES[transfer.kind], color: COLORS[transfer.kind], ship: true, label: false,
      points: lead.trajectory.days.map((time) => sampleAt(transfer.trajectory[key], frameAt(transfer, time))),
    }));
    movers.push({ name: "Moon", color: MOON_COLOR, size: 6, points: lead.trajectory[moonKey] });
    const tracks: SceneTrack[] = [{ name: "Moon’s path", points: lead.trajectory[moonKey], color: MOON_COLOR, width: 1, dash: [3, 5] }];
    for (const transfer of shown) tracks.push({ name: `${NAMES[transfer.kind]} transfer`, points: transfer.trajectory[key], color: COLORS[transfer.kind], width: 2.4, trail: transfer === lead });
    const paths = [...shown.flatMap((transfer) => transfer.trajectory[key]), ...lead.trajectory[moonKey]];
    const reach = Math.max(...paths.map(norm));
    const sun = view === "inertial" ? lead.trajectory.sun_direction_inertial : [-1, 0, 0];
    // Just beyond the most sunward point of every path, so the label never covers a body.
    const sunward = Math.max(...paths.map((point) => point[0] * sun[0] + point[1] * sun[1] + point[2] * sun[2]));
    const arrow = { from: sun.map((value) => value * (sunward + reach * 0.08)), to: sun.map((value) => value * (sunward + reach * 0.45)) };
    const arrows: SceneArrow[] = [{ ...arrow, color: SUN_COLOR, label: "To the Sun" }];
    const fit = [...paths, arrow.to];
    return { movers, tracks, fit, arrows, sun };
  }, [shown, lead, key, moonKey, view]);
  const ship = sampleAt(lead.trajectory[key], play.frame);
  const moon = sampleAt(lead.trajectory[moonKey], play.frame);
  const note = view === "inertial"
    ? "Seen from ecliptic north with Earth at the centre. The Sun’s direction is drawn at departure; it turns about 1° a day."
    : "The axes turn once a year so the Sun stays on the left. Here the Sun’s tide is easy to read: it lifts the low-energy path’s perigee from Earth to the Moon’s orbit.";
  return <>
    <SpaceScene key={`${view}-${lead.kind}`} label={view === "inertial" ? "Transfer trajectories in J2000 ecliptic axes" : "Transfer trajectories in Sun–Earth rotating axes"}
      frame={play.frame} tall top azimuth={-90} elevation={90} fit={scene.fit}
      body={{ name: "Earth", radius: 6378.137, texture: "earth", minimum: 5, light: scene.sun }}
      tracks={scene.tracks} movers={scene.movers} arrows={scene.arrows}
      overlay={<Readout items={[["Day", steady(t, 1)], [`${NAMES[lead.kind]} from Earth`, km(norm(ship))], ["From the Moon", km(norm(minus(ship, moon)))]]} />}
      note={note} />
    <PlaybackBar play={play} name="transfer" label={`${days(t)} of ${days(lead.flight_days)}`} />
  </>;
}

function Arrival({ shown }: { shown: Transfer[] }) {
  const tracks: SceneTrack[] = [];
  for (const transfer of shown) {
    tracks.push({ name: `${NAMES[transfer.kind]} approach`, points: transfer.arrival_view.approach_km, color: COLORS[transfer.kind], width: 2.4 });
  }
  const ring = shown[0].arrival_view.orbit_km.map(([x, y]) => [x, y, 0]);
  tracks.push({ name: "Lunar orbit after the burn", points: ring, color: "#e8c27a", width: 1.6, dash: [4, 4] });
  const hours = Math.min(...shown.map((transfer) => transfer.arrival_view.hours_shown));
  return <SpaceScene label="Final approach to the Moon in perilune axes" tall top azimuth={-90} elevation={90}
    body={{ name: "Moon", radius: 1737.4, texture: "moon", minimum: 4, light: [0.3, -0.6, 0.75] }}
    tracks={tracks} fit={[...shown.flatMap((transfer) => transfer.arrival_view.approach_km), ...ring]}
    note={`The last ${format(hours, 1)} hours before the burn, inside 12,000 km of the Moon, seen from above the lunar orbit plane. Each path is rotated so that perilune is on the right and the spacecraft moves upwards there. A slower arrival bends more tightly around the Moon. The craters are not in their real places.`} />;
}

function Comparison({ direct, slow, search }: { direct: Transfer; slow: Transfer | null; search: Search }) {
  const pending = search.state === "loading" ? "Searching…" : "—";
  const rows: [string, (transfer: Transfer) => string][] = [
    ["Leaves the parking orbit", (x) => when(x.departure_utc)],
    ["Reaches perilune", (x) => when(x.arrival_utc)],
    ["Flight time", (x) => days(x.flight_days)],
    ["Farthest from Earth", (x) => km(x.max_distance_km)],
    ["Departure burn (TLI, by the rocket)", (x) => ms(x.tli.delta_v_km_s)],
    ["Departure energy C3", (x) => `${format(x.tli.c3_km2_s2, 3)} km²/s²`],
    ["Speed at perilune", (x) => `${format(x.arrival.perilune_speed_km_s, 3)} km/s`],
    ["Arrives bound to the Moon", (x) => (x.arrival.captured ? "Yes: ballistic capture" : `No: ${format(x.arrival.v_infinity_km_s, 3)} km/s excess`)],
    ["Braking burn (LOI)", (x) => ms(x.loi.delta_v_km_s)],
    ["Fuel for the braking burn", (x) => `${format(x.loi.propellant_kg, 1)} kg`],
    ["Mass in lunar orbit", (x) => `${format(x.loi.mass_after_kg, 1)} kg`],
    ["Perilune shift per 1 mm/s error at departure", (x) => km(x.perilune_change_km_per_mm_s)],
  ];
  return (
    <section className="panel chart-panel">
      <header><h2>Side by side</h2></header>
      <div className="table-scroll"><table className="transfer-compare">
        <thead><tr><th scope="col">Same departure, same lunar orbit</th>{(["direct", "low-energy"] as Kind[]).map((kind) => <th scope="col" key={kind}><i style={{ background: COLORS[kind] }} />{NAMES[kind]}</th>)}</tr></thead>
        <tbody>{rows.map(([label, value]) => <tr key={label}><th scope="row">{label}</th><td>{value(direct)}</td><td>{slow ? value(slow) : pending}</td></tr>)}</tbody>
      </table></div>
      <p className="chart-note">
        Each search flies a grid of trial departures and corrects the most promising with Newton’s method. Direct: {direct.solver.solutions} solutions from {format(direct.solver.surveyed, 0)} trials.
        {slow ? <> Low-energy: {format(slow.solver.surveyed, 0)} trials, of which {slow.solver.reached_moon} reached the Moon and {slow.solver.solutions} were corrected onto your lunar orbit{slow.solver.alternatives.length ? <> (others: {slow.solver.alternatives.map((other) => `${days(other.flight_days)} with a ${ms(other.loi_delta_v_km_s)} LOI`).join("; ")})</> : null}. The cheapest is shown; a finer search may find a cheaper one.</> : null}
      </p>
    </section>
  );
}

function Distance({ transfers }: { transfers: Transfer[] }) {
  const [kind, setKind] = useState<Kind>(transfers[transfers.length - 1].kind);
  const transfer = transfers.find((item) => item.kind === kind) ?? transfers[0];
  const series = useMemo(() => {
    const { inertial_km: path, moon_inertial_km: moon } = transfer.trajectory;
    return [
      // Slots 3 and 4: the route colours already mean "direct" and "low-energy" on this page.
      { name: "From Earth", values: path.map(norm), slot: 3 as const },
      { name: "From the Moon", values: path.map((point, index) => norm(minus(point, moon[index]))), slot: 4 as const },
    ];
  }, [transfer]);
  return (
    <ChartPanel title="Distance from Earth and from the Moon" action={transfers.length > 1 ? <Choice label="Transfer" value={kind} onChange={setKind} options={transfers.map((item) => [item.kind, NAMES[item.kind]] as const)} /> : undefined}
      note={kind === "low-energy"
        ? `The low-energy path climbs to ${km(transfer.max_distance_km)}, about ${format(transfer.max_distance_km / MOON_MEAN_DISTANCE_KM, 1)} times the Moon’s distance, and meets the Moon on the way back.`
        : "The direct path coasts straight out and slows down as it climbs, so most of the flight is spent far from Earth."}>
      <LineChart title="Distance" x={transfer.trajectory.days} series={series} xLabel="Days after departure" unit="km" digits={0} limits={[{ value: MOON_MEAN_DISTANCE_KM, label: "Moon’s mean distance" }]} />
    </ChartPanel>
  );
}

function Results({ direct, values }: { direct: Transfer; values: LabValues }) {
  const search = useLowEnergy(values);
  const slow = search.state === "done" ? search.result : null;
  const [view, setView] = useState<View>("inertial");
  const [route, setRoute] = useState<Route>("both");
  const shown = !slow || route === "direct" ? [direct] : route === "low-energy" ? [slow] : [direct, slow];
  const saving = slow ? direct.loi.delta_v_km_s - slow.loi.delta_v_km_s : 0;
  const propellant = slow ? direct.loi.propellant_kg - slow.loi.propellant_kg : 0;
  const title = slow
    ? saving > 0 ? `The low-energy route saves ${ms(saving)} at the Moon and takes ${format(slow.flight_days / direct.flight_days, 0)} times longer` : "Here the direct route is also the cheaper one"
    : `Direct: ${days(direct.flight_days)} to a ${km(direct.arrival.perilune_altitude_km)} lunar orbit`;
  return <>
    <Takeaway tone={slow && saving > 0 ? "good" : search.state === "error" ? "warn" : "plain"} title={title}>
      {slow
        ? <>Both leave the same parking orbit on {when(direct.departure_utc)}. The low-energy path reaches {format(slow.max_distance_km / 1e6, 2)} million km, where the Sun’s pull raises its closest approach to Earth up to the Moon’s orbit, and arrives after {days(slow.flight_days)} instead of {days(direct.flight_days)}{slow.arrival.captured ? ", already bound to the Moon" : ""}. Its braking burn needs {format(propellant, 1)} kg less propellant. The price is precision: a 1 mm/s error at departure moves its perilune by {km(slow.perilune_change_km_per_mm_s)}, against {km(direct.perilune_change_km_per_mm_s)} on the direct path, so it needs careful correction burns.</>
        : <>A departure burn of {ms(direct.tli.delta_v_km_s)}, then a braking burn of {ms(direct.loi.delta_v_km_s)} at the Moon ({format(direct.loi.propellant_kg, 1)} kg of propellant). {search.state === "loading"
          ? <span className="transfer-searching"><LoaderCircle className="spin" size={15} />Searching for a low-energy transfer that leaves at the same moment. This takes 10 to 20 seconds.</span>
          : search.state === "error" ? <>No low-energy transfer was found: {search.message}</> : null}</>}
    </Takeaway>
    <section className="stage">
      <header><h2>The two routes</h2>
        <div className="stage-controls">
          {slow ? <Choice label="Routes" value={route} onChange={setRoute} options={[["both", "Both"], ["direct", "Direct"], ["low-energy", "Low-energy"]]} /> : null}
          <Choice label="Scene" value={view} onChange={setView} options={[["inertial", "Inertial"], ["rotating", "Sun–Earth frame"], ["arrival", "Arrival"]]} />
        </div>
      </header>
      {view === "arrival" ? <Arrival shown={shown} /> : <Scene key={shown.map((item) => item.kind).join("+")} shown={shown} view={view} />}
    </section>
    <Stats items={[
      { label: "Departure burn (TLI)", value: format(direct.tli.delta_v_km_s * 1000, 0), unit: "m/s", note: slow ? `Low-energy: ${ms(slow.tli.delta_v_km_s)}` : "From the parking orbit" },
      { label: "Braking burn (LOI), direct", value: format(direct.loi.delta_v_km_s * 1000, 0), unit: "m/s", note: `Into a ${km(direct.arrival.perilune_altitude_km)} circular orbit` },
      { label: "Braking burn (LOI), low-energy", value: slow ? format(slow.loi.delta_v_km_s * 1000, 0) : "…", unit: slow ? "m/s" : undefined, note: slow ? `${ms(saving)} less than direct` : search.state === "error" ? "None found" : "Searching" },
      { label: "Flight time", value: slow ? format(slow.flight_days, 0) : format(direct.flight_days, 1), unit: "days", note: slow ? `Low-energy; direct ${days(direct.flight_days)}` : "Direct" },
    ]} />
    <Comparison direct={direct} slow={slow} search={search} />
    <Distance key={slow ? "both" : "direct"} transfers={slow ? [direct, slow] : [direct]} />
    <DepartureScan key={JSON.stringify(payload(values))} body={payload(values)} />
    <details className="panel lab-model">
      <summary>Initial states for re-propagation</summary>
      <p>Earth-centred ICRS axes, km and km/s, at the TLI epoch {direct.departure_utc} (TDB evaluation). Integrate with point-mass Earth, Moon and Sun to reproduce each path. The low-energy state needs every digit.</p>
      <ul>{[direct, ...(slow ? [slow] : [])].map((transfer) => <li key={transfer.kind}><strong>{NAMES[transfer.kind]}:</strong> <code>{transfer.tli.state_icrs_km_km_s.join(", ")}</code></li>)}</ul>
    </details>
  </>;
}

function payload(v: LabValues, kind: Kind = "direct") {
  return {
    departure_utc: `${String(v.departure).slice(0, 16)}:00Z`, kind,
    parking_altitude_km: v.parkingAltitude, parking_inclination_deg: v.parkingInclination,
    lunar_altitude_km: v.lunarAltitude, lunar_inclination_deg: v.lunarInclination,
    direct_days: v.directDays, spacecraft_mass_kg: v.mass, isp_s: v.isp,
  };
}

export function LunarTransferLab() {
  return <Lab<Transfer> path={PATH} action="Design the transfers" waiting="Designing the direct transfer…" payload={(values) => payload(values)}
    defaults={{ departure: "2027-03-08T06:00", parkingAltitude: 200, parkingInclination: 28.5, lunarAltitude: 100, lunarInclination: 90, directDays: 4.5, mass: 1000, isp: 320 }}
    presets={[
      { name: "Polar lunar orbit", values: {} },
      { name: "Launch from Tanegashima", values: { parkingInclination: 30.4 } },
      { name: "Mid-latitude landing site", values: { lunarInclination: 50 } },
      { name: "Fast 3-day direct", values: { directDays: 3 } },
    ]}
    groups={[
      { title: "Departure", fields: [
        { key: "departure", label: "Trans-lunar injection", unit: "UTC", kind: "datetime" },
        { key: "parkingAltitude", label: "Parking-orbit altitude", unit: "km", min: 160, max: 2000 },
        { key: "parkingInclination", label: "Parking-orbit inclination", unit: "deg", min: 2, max: 178, hint: "About 28.5° from Florida and 30.4° from Tanegashima" },
      ] },
      { title: "Lunar orbit", fields: [
        { key: "lunarAltitude", label: "Altitude", unit: "km", min: 20, max: 5000 },
        { key: "lunarInclination", label: "Inclination to the lunar equator", unit: "deg", min: 10, max: 170, hint: "90° passes over both poles. A landing site at latitude φ needs at least φ." },
        { key: "directDays", label: "Direct flight time", unit: "days", min: 2.5, max: 6, wide: true },
      ] },
      { title: "Spacecraft", advanced: true, fields: [
        { key: "mass", label: "Mass after TLI", unit: "kg", min: 10, max: 100000 },
        { key: "isp", label: "LOI engine specific impulse", unit: "s", min: 50, max: 500 },
      ] },
    ]}>{(data, values) => <Results direct={data} values={values} />}</Lab>;
}

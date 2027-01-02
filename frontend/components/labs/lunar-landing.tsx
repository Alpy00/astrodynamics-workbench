"use client";

import { useMemo, useState } from "react";

import { ChartPanel, Choice, Lab, Readout, Stats, Takeaway, type LabResultBase, type LabValues } from "@/components/lab";
import { format, LineChart, steady } from "@/components/line-chart";
import { PlaybackBar, usePlayback } from "@/components/playback";
import { SpaceScene } from "@/components/space-scene";

type Outcome = "landed" | "landed-early" | "propellant" | "impact" | "too-strong";
interface ErrorRow { bias_m: number; touchdown_speed_m_s: number; outcome: Outcome; propellant_left_kg: number; safe: boolean }
interface Result extends LabResultBase {
  doi: { delta_v_m_s: number; coast_min: number };
  pdi: { altitude_km: number; speed_m_s: number; mass_kg: number };
  braking: { delta_v_m_s: number; duration_s: number; downrange_km: number; gate_mass_kg: number; max_throttle: number; gate_error_m: number; gate_speed_error_m_s: number };
  terminal: { delta_v_m_s: number; duration_s: number; touchdown_speed_m_s: number };
  total_delta_v_m_s: number;
  propellant: { doi_kg: number; braking_kg: number; terminal_kg: number; total_kg: number };
  final_mass_kg: number; propellant_margin_kg: number;
  descent: { time_s: number[]; altitude_km: number[]; downrange_km: number[]; horizontal_speed_m_s: number[]; vertical_speed_m_s: number[]; throttle: number[]; pitch_deg: number[]; mass_kg: number[]; position_km: number[][] };
  scene: { orbit_km: number[][]; coast_km: number[][] };
  altitude_error: { chosen: ErrorRow; sweep: ErrorRow[]; safe_speed_m_s: number };
  site: { hours: number[]; sun_elevation_deg: number[]; earth_elevation_deg: number[]; sun_at_landing_deg: number; earth_at_landing_deg: number; hours_to_sunset: number | null; hours_since_sunrise: number | null };
  moon_radius_km: number; landing_utc: string;
}

const OUTCOME: Record<Outcome, string> = {
  landed: "Lands normally",
  "landed-early": "Touches down early",
  propellant: "Runs out of propellant and falls",
  impact: "Hits the surface while braking",
  "too-strong": "Cannot throttle down enough: stops, climbs and falls",
};
const DESCENT = "#cfec92";
const ORBIT = "#6db7ee";
const metres = (value: number) => Math.abs(value) >= 1000 ? `${format(value / 1000, 1)} km` : `${format(value, 0)} m`;
const signed = (value: number) => value === 0 ? "No error" : `${value > 0 ? "+" : "−"}${metres(Math.abs(value))}`;
const duration = (hours: number) => hours >= 48 ? `${format(hours / 24, 1)} days` : `${format(hours, 0)} hours`;

function ErrorStudy({ data }: { data: Result }) {
  const { chosen, sweep, safe_speed_m_s: safe } = data.altitude_error;
  const chart = useMemo(() => {
    const rows = [...sweep].sort((a, b) => a.bias_m - b.bias_m);
    return {
      x: rows.map((row) => row.bias_m / 1000),
      series: [{ name: "Touchdown speed", values: rows.map((row) => Math.max(row.touchdown_speed_m_s, 0.1)), slot: 3 as const }],
      limits: [{ value: safe, label: "Safe limit" }],
      rows,
    };
  }, [sweep, safe]);
  return <section className="panel chart-panel">
    <header><h2>What if the altitude estimate is wrong?</h2></header>
    <p className="chart-note">The guidance flies to where it <em>thinks</em> the surface is. A negative error means the lander thinks it is lower than it really is.</p>
    <LineChart title="Touchdown speed against altitude error" x={chart.x} series={chart.series} xLabel="Altitude estimate error, km (negative: thinks it is lower)" unit="m/s" log limits={chart.limits} cursor={chosen.bias_m / 1000} digits={1} formatX={(value) => format(value, 1)} />
    <div className="table-scroll"><table className="data-table landing-errors">
      <thead><tr><th scope="col">Altitude error</th><th scope="col">What happens</th><th scope="col">Touchdown speed</th><th scope="col">Propellant left</th></tr></thead>
      <tbody>{chart.rows.map((row) => <tr key={row.bias_m} aria-current={row.bias_m === chosen.bias_m ? "true" : undefined} className={row.safe ? undefined : "bad"}>
        <th scope="row">{signed(row.bias_m)}</th><td>{OUTCOME[row.outcome]}</td><td>{format(row.touchdown_speed_m_s, 1)} m/s</td><td>{format(row.propellant_left_kg, 1)} kg</td>
      </tr>)}</tbody>
    </table></div>
    <p className="chart-note">In April 2023, HAKUTO-R Mission 1 judged its altitude to be zero while about 5 km above the surface. It kept descending slowly until its propellant ran out and then fell, the “−5 km” row. A small error in the other direction is just as dangerous: the lander meets the ground before it has stopped.</p>
  </section>;
}

function SiteLight({ data }: { data: Result }) {
  const { site } = data;
  const chart = useMemo(() => ({
    x: site.hours.map((hour) => hour / 24),
    series: [{ name: "Sun", values: site.sun_elevation_deg, slot: 3 as const }, { name: "Earth", values: site.earth_elevation_deg, slot: 2 as const }],
    limits: [{ value: 0, label: "Horizon" }],
  }), [site]);
  const sunUp = site.sun_at_landing_deg > 0;
  return <ChartPanel title="Sun and Earth seen from the landing site"
    note={<>{sunUp ? <>At touchdown the Sun is {format(site.sun_at_landing_deg, 1)}° above the horizon{site.hours_since_sunrise != null ? `, ${duration(site.hours_since_sunrise)} after sunrise` : ""}. {site.hours_to_sunset != null ? <>A solar-powered lander has {duration(site.hours_to_sunset)} of sunlight left.</> : "The Sun does not set within 15 days."}</> : <>The Sun is below the horizon at touchdown, so a solar-powered lander would start in darkness.</>} {site.earth_at_landing_deg > 0 ? <>Earth is {format(site.earth_at_landing_deg, 1)}° high, so direct radio contact is possible.</> : <>Earth is below the horizon: the lander needs a relay satellite to talk to Earth.</>} Earth barely moves in the lunar sky because the Moon keeps one face towards it.</>}>
    <LineChart title="Sun and Earth elevation at the site" x={chart.x} series={chart.series} xLabel="Days from landing" unit="°" cursor={0} limits={chart.limits} digits={1} formatX={(value) => format(value, 0)} />
  </ChartPanel>;
}

function Results({ data }: { data: Result }) {
  const play = usePlayback(data.descent.time_s.length, { seconds: 12 });
  const [view, setView] = useState<"profile" | "orbit">("profile");
  const now = play.index;
  const d = data.descent;
  const charts = useMemo(() => {
    const minutes = d.time_s.map((value) => value / 60);
    return {
      minutes,
      profile: [{ name: "Altitude", values: d.altitude_km, slot: 1 as const, area: true }],
      speed: [{ name: "Horizontal", values: d.horizontal_speed_m_s, slot: 2 as const }, { name: "Vertical", values: d.vertical_speed_m_s, slot: 3 as const }],
      engine: [{ name: "Throttle", values: d.throttle.map((value) => value * 100), slot: 1 as const }, { name: "Tilt from vertical", values: d.pitch_deg.map((value) => Math.abs(value)), slot: 4 as const }],
    };
  }, [d]);
  const chosen = data.altitude_error.chosen;
  const nominal = chosen.bias_m === 0;
  const tone = chosen.safe ? "good" : "warn";
  const title = nominal
    ? `Landed at ${format(data.terminal.touchdown_speed_m_s, 1)} m/s with ${format(data.propellant_margin_kg, 0)} kg of propellant to spare`
    : chosen.safe ? `Still safe with a ${signed(chosen.bias_m)} altitude error` : `A ${signed(chosen.bias_m)} altitude error loses the lander`;
  return <>
    <Takeaway tone={tone} title={title}>
      {nominal ? <>The descent needs {format(data.total_delta_v_m_s, 0)} m/s in total. Most of it, {format(data.braking.delta_v_m_s, 0)} m/s, cancels the {format(data.pdi.speed_m_s, 0)} m/s orbital speed during {format(data.braking.duration_s / 60, 1)} minutes of braking over {format(data.braking.downrange_km, 0)} km. Gravity adds the rest, because the engine also has to hold the lander up.</>
        : <>{OUTCOME[chosen.outcome]} at {format(chosen.touchdown_speed_m_s, 1)} m/s; the legs are rated for {format(data.altitude_error.safe_speed_m_s, 1)} m/s. Without the error it would land at {format(data.terminal.touchdown_speed_m_s, 1)} m/s with {format(data.propellant_margin_kg, 0)} kg to spare.</>}
    </Takeaway>
    <section className="stage">
      <header><h2>Powered descent</h2><Choice label="View" value={view} onChange={setView} options={[["profile", "Descent profile"], ["orbit", "From orbit"]]} /></header>
      {view === "profile"
        ? <div className="stage-chart"><LineChart title="Altitude against distance travelled" x={d.downrange_km} series={charts.profile} xLabel="Distance from powered descent initiation, km" unit="km" zero cursor={d.downrange_km[now]} height={360} digits={2} formatX={(value) => format(value, 0)} /></div>
        : <SpaceScene label="Descent orbit and powered descent seen from above the orbit plane" frame={play.frame} tall elevation={90} azimuth={-90}
            body={{ name: "Moon", radius: data.moon_radius_km, texture: "moon" }}
            tracks={[{ name: "Circular orbit", points: data.scene.orbit_km, color: ORBIT, width: 1.4, dash: [5, 5] }, { name: "Descent orbit", points: data.scene.coast_km, color: "#e8c27a", width: 1.8 }, { name: "Powered descent", points: d.position_km, color: DESCENT, width: 3, trail: true }]}
            markers={[{ name: "DOI", at: data.scene.coast_km[0], color: "#ffb35c", shape: "ring" }, { name: "PDI", at: d.position_km[0], color: "#ffb35c", shape: "ring" }, { name: "Landing site", at: d.position_km[d.position_km.length - 1], color: "#ffffff", shape: "diamond" }]}
            movers={[{ name: "Lander", points: d.position_km, color: DESCENT, ship: true, label: false }]}
            fit={data.scene.orbit_km}
            overlay={<Readout items={[["Time", `${steady(d.time_s[now] / 60, 1)} min`], ["Altitude", `${steady(d.altitude_km[now], 2)} km`], ["Throttle", `${steady(d.throttle[now] * 100, 0)} %`]]} />}
            note="Seen from above the orbit plane. The descent hugs the surface: 15 km is under 1% of the Moon’s radius. The craters are not in their real places." />}
      {view === "profile" ? <div className="stage-readout"><Readout items={[["Time", `${steady(d.time_s[now] / 60, 1)} min`], ["Altitude", `${steady(d.altitude_km[now], 2)} km`], ["Speed", `${steady(Math.hypot(d.horizontal_speed_m_s[now], d.vertical_speed_m_s[now]), 0)} m/s`], ["Throttle", `${steady(d.throttle[now] * 100, 0)} %`], ["Mass", `${steady(d.mass_kg[now], 0)} kg`]]} /></div> : null}
      <PlaybackBar play={play} name="descent" label={`${steady(d.time_s[now] / 60, 1)} of ${steady(data.braking.duration_s / 60, 1)} min of braking`} />
    </section>
    <Stats items={[
      { label: "Descent orbit insertion", value: format(data.doi.delta_v_m_s, 1), unit: "m/s", note: `Then ${format(data.doi.coast_min, 0)} min of coasting` },
      { label: "Braking", value: format(data.braking.delta_v_m_s, 0), unit: "m/s", note: `Peak throttle ${format(data.braking.max_throttle * 100, 0)} %` },
      { label: "Terminal descent", value: format(data.terminal.delta_v_m_s, 0), unit: "m/s", note: `${format(data.terminal.duration_s, 0)} s straight down` },
      { label: "Propellant used", value: format(data.propellant.total_kg, 0), unit: "kg", note: `${format(data.propellant_margin_kg, 0)} kg left` },
    ]} />
    <div className="chart-pair">
      <ChartPanel title="Speed"><LineChart title="Horizontal and vertical speed" x={charts.minutes} series={charts.speed} xLabel="Minutes after powered descent initiation" unit="m/s" zero cursor={charts.minutes[now]} digits={0} /></ChartPanel>
      <ChartPanel title="Engine" note="The engine starts at full throttle and tilts back towards the vertical as the horizontal speed disappears.">
        <LineChart title="Throttle and tilt" x={charts.minutes} series={charts.engine} xLabel="Minutes after powered descent initiation" unit="% · °" zero cursor={charts.minutes[now]} digits={0} />
      </ChartPanel>
    </div>
    <ErrorStudy data={data} />
    <SiteLight data={data} />
  </>;
}

const payload = (v: LabValues) => ({
  landing_utc: `${v.landing}:00Z`, site_latitude_deg: v.lat, site_longitude_deg: v.lon,
  orbit_altitude_km: v.orbit, perilune_altitude_km: v.perilune, gate_altitude_m: v.gate, touchdown_speed_m_s: v.touchdown,
  initial_mass_kg: v.mass, dry_mass_kg: v.dry, max_thrust_n: v.thrust, min_throttle: Number(v.throttle) / 100, isp_s: v.isp,
  altitude_bias_m: v.bias, safe_speed_m_s: v.safe,
});

export function LunarLandingLab() {
  return <Lab<Result> path="lunar-landing/plan" action="Fly the descent" waiting="Searching for the descent…" payload={payload}
    defaults={{ landing: "2027-04-14T12:00", lat: 0.674, lon: 23.473, orbit: 100, perilune: 15, gate: 100, touchdown: 1.5, mass: 1000, dry: 450, thrust: 3000, throttle: 10, isp: 320, bias: 0, safe: 3 }}
    presets={[
      { name: "Apollo 11 site", values: {} },
      { name: "Altitude 5 km too low", values: { bias: -5000 } },
      { name: "Altitude 300 m too high", values: { bias: 300 } },
      { name: "Near the south pole", values: { lat: -89.5, lon: 0 } },
      { name: "Weaker engine", values: { thrust: 2000 } },
    ]}
    groups={[
      { title: "Landing site", fields: [{ key: "landing", label: "Touchdown", unit: "UTC", kind: "datetime" }, { key: "lat", label: "Latitude", unit: "deg", min: -90, max: 90, hint: "North positive" }, { key: "lon", label: "Longitude", unit: "deg", min: -180, max: 360, hint: "East positive" }] },
      { title: "Descent", fields: [{ key: "orbit", label: "Starting orbit altitude", unit: "km", min: 20, max: 500 }, { key: "perilune", label: "Powered descent starts at", unit: "km", min: 5, max: 400, hint: "Apollo used 15 km" }, { key: "bias", label: "Altitude estimate error", unit: "m", min: -6000, max: 2000, hint: "Negative: the lander thinks it is lower than it is", wide: true }] },
      { title: "Lander", fields: [{ key: "mass", label: "Mass at descent orbit insertion", unit: "kg", min: 50, max: 50000 }, { key: "dry", label: "Dry mass with payload", unit: "kg", min: 1, max: 50000 }, { key: "thrust", label: "Maximum thrust", unit: "N", min: 100, max: 200000 }, { key: "isp", label: "Specific impulse", unit: "s", min: 150, max: 460 }] },
      { title: "Final approach", advanced: true, fields: [{ key: "gate", label: "Terminal gate altitude", unit: "m", min: 10, max: 2000 }, { key: "touchdown", label: "Touchdown speed", unit: "m/s", min: 0.3, max: 5 }, { key: "throttle", label: "Minimum throttle", unit: "%", min: 0, max: 90 }, { key: "safe", label: "Safe touchdown speed", unit: "m/s", min: 0.5, max: 10 }] },
    ]}>{(data) => <Results data={data} />}</Lab>;
}

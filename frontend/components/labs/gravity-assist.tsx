"use client";

import { useMemo, useState } from "react";

import { Choice, ChartPanel, day, Lab, Readout, Stats, Takeaway, type LabResultBase } from "@/components/lab";
import { format, LineChart, steady } from "@/components/line-chart";
import { PlaybackBar, usePlayback } from "@/components/playback";
import { SpaceScene } from "@/components/space-scene";

interface Option { departure_date: string; flyby_date: string; arrival_date: string; leg_1_days: number; leg_2_days: number; c3_km2_s2: number; flyby_altitude_km: number; flyby_turn_deg: number; flyby_delta_v_km_s: number; flyby_v_inf_in_km_s: number; arrival_v_inf_km_s: number; injection_delta_v_km_s: number; capture_delta_v_km_s: number; total_delta_v_km_s: number }
interface Direct { departure_date: string; arrival_date: string; tof_days: number; total_delta_v_km_s: number }
interface Result extends LabResultBase {
  best: Option; by_departure: Option[]; direct: Direct | null; direct_same_day: Direct | null; direct_by_departure: Direct[]; evaluated_count: number; rejected_count: number;
  epochs_utc: string[]; elapsed_days: number[]; flyby_index: number; spacecraft_km: number[][]; speed_km_s: number[]; sun_distance_km: number[];
  planets_km: Record<"earth" | "venus" | "mars", number[][]>; heliocentric_speed_before_km_s: number; heliocentric_speed_after_km_s: number; heliocentric_speed_gain_km_s: number;
  flyby_path_km: number[][]; venus_radius_km: number;
}
const AU = 149597870.7;

function Results({ data }: { data: Result }) {
  const { best } = data;
  const [view, setView] = useState<"journey" | "flyby">("journey");
  const play = usePlayback(data.elapsed_days.length, { seconds: 16 });
  const pass = useMemo(() => data.flyby_path_km.map(([x, y]) => [x, y, 0]), [data]);
  const passPlay = usePlayback(pass.length, { seconds: 7, loop: true });
  const tracks = useMemo(() => [
    { name: "Earth", points: data.planets_km.earth, color: "#6db7ee", width: 1.5 },
    { name: "Venus", points: data.planets_km.venus, color: "#e8c27a", width: 1.5 },
    { name: "Mars", points: data.planets_km.mars, color: "#f0805a", width: 1.5 },
    { name: "Spacecraft", points: data.spacecraft_km, color: "#cfec92", width: 2.6, trail: true },
  ], [data]);
  const origin = Date.parse(data.direct_by_departure[0]?.departure_date ?? best.departure_date);
  const offset = (iso: string) => (Date.parse(iso) - origin) / 86400000;
  const chart = useMemo(() => {
    const venus = new Map(data.by_departure.map((option) => [option.departure_date, option.total_delta_v_km_s]));
    const start = Date.parse(data.direct_by_departure[0]?.departure_date ?? "");
    return { x: data.direct_by_departure.map((option) => (Date.parse(option.departure_date) - start) / 86400000),
      series: [{ name: "Via Venus", values: data.direct_by_departure.map((option) => venus.get(option.departure_date) ?? null) }, { name: "Direct to Mars", values: data.direct_by_departure.map((option) => option.total_delta_v_km_s) }] };
  }, [data]);
  const { direct, direct_same_day: sameDay, heliocentric_speed_gain_km_s: gain } = data;
  const extra = direct ? best.total_delta_v_km_s - direct.total_delta_v_km_s : -1;
  const months = direct ? Math.round((Date.parse(direct.departure_date) - Date.parse(best.departure_date)) / 86400000 / 30.4) : 0;
  const push = <>Passing Venus {gain >= 0 ? "adds" : "removes"} {format(Math.abs(gain), 1)} km/s {gain >= 0 ? "to" : "from"} the ship’s speed around the Sun, almost without the engine.</>;
  const now = play.index;
  return <>
    {direct && extra > 0
      ? <Takeaway title={`Venus opens an extra launch date, but costs ${format(extra, 1)} km/s more`}>
        By way of Venus the engines must supply {format(best.total_delta_v_km_s, 2)} km/s, leaving on {day(best.departure_date)}. The best direct flight needs only {format(direct.total_delta_v_km_s, 2)} km/s, but it leaves {months ? <>{Math.abs(months)} {Math.abs(months) === 1 ? "month" : "months"} {months > 0 ? "later" : "earlier"}, </> : null}on {day(direct.departure_date)}. {push}
      </Takeaway>
      : <Takeaway tone="good" title={direct ? `Venus beats every direct flight in this window by ${format(-extra, 1)} km/s` : "Only the route through Venus works in this window"}>
        The engines must supply {format(best.total_delta_v_km_s, 2)} km/s, leaving on {day(best.departure_date)}. {push}
      </Takeaway>}
    <section className="stage">
      <header><h2>{view === "journey" ? "Earth to Venus to Mars" : "Inside the Venus flyby"}</h2><Choice label="Scene" value={view} onChange={setView} options={[["journey", "Journey"], ["flyby", "Flyby close-up"]]} /></header>
      {view === "journey" ? <>
        <SpaceScene label="Heliocentric Earth, Venus and Mars transfer" frame={play.frame} tall top tracks={tracks}
          body={{ name: "Sun", radius: 695700, minimum: 13, texture: "sun", glow: "#ffcc66" }}
          movers={[{ name: "Earth", points: data.planets_km.earth, color: "#6db7ee" }, { name: "Venus", points: data.planets_km.venus, color: "#e8c27a" }, { name: "Mars", points: data.planets_km.mars, color: "#f0805a", size: 7 }, { name: "Spacecraft", points: data.spacecraft_km, color: "#cfec92", ship: true }]}
          markers={[{ name: "Flyby", at: data.spacecraft_km[data.flyby_index], color: "#ffffff", shape: "ring" }]}
          overlay={<Readout items={[["Date", day(data.epochs_utc[now])], ["Phase", now < data.flyby_index ? "Earth to Venus" : "Venus to Mars"], ["Speed", `${steady(data.speed_km_s[now], 2)} km/s`], ["From the Sun", `${steady(data.sun_distance_km[now] / AU, 2)} au`]]} />}
          note="Sun and planets are enlarged. Distances between them are to scale." />
        <PlaybackBar play={play} name="journey" label={`Day ${steady(data.elapsed_days[now], 0)} of ${best.leg_1_days + best.leg_2_days}`} events={[{ frame: data.flyby_index, label: "Venus flyby" }]} />
      </> : <>
        <SpaceScene label="Venus flyby hyperbola" frame={passPlay.frame} tall top azimuth={-90} tracks={[{ name: "Flyby path", points: pass, color: "#cfec92", width: 3, trail: true }]}
          body={{ name: "Venus", radius: data.venus_radius_km, texture: "venus" }} centerOnBody={false}
          movers={[{ name: "Spacecraft", points: pass, color: "#cfec92", ship: true }]}
          overlay={<Readout items={[["Speed relative to Venus, far away", `${steady(best.flyby_v_inf_in_km_s, 2)} km/s`], ["Speed around the Sun, before", `${steady(data.heliocentric_speed_before_km_s, 2)} km/s`], ["Speed around the Sun, after", `${steady(data.heliocentric_speed_after_km_s, 2)} km/s`]]} />}
          note="Drawn to scale in the flyby plane. Motion follows equal angles, not equal times." />
        <PlaybackBar play={passPlay} name="flyby" label={passPlay.frame < passPlay.last / 2 ? "Approaching" : "Departing"} />
      </>}
    </section>
    <Stats items={[
      { label: "Total Δv", value: format(best.total_delta_v_km_s, 2), unit: "km/s", note: `${format(best.injection_delta_v_km_s, 2)} at Earth, ${format(best.flyby_delta_v_km_s, 2)} at Venus, ${format(best.capture_delta_v_km_s, 2)} at Mars` },
      { label: "Flight time", value: best.leg_1_days + best.leg_2_days, unit: "days", note: `Mars on ${day(best.arrival_date)}` },
      { label: "Venus flyby", value: format(best.flyby_altitude_km, 0), unit: "km altitude", note: `${day(best.flyby_date)}, turns ${format(best.flyby_turn_deg, 1)}°` },
      { label: "Gift from Venus", value: `${gain >= 0 ? "+" : "−"}${format(Math.abs(gain), 1)}`, unit: "km/s", note: `Around the Sun: ${format(data.heliocentric_speed_before_km_s, 1)} before, ${format(data.heliocentric_speed_after_km_s, 1)} after` },
      { label: "Launch C₃", value: format(best.c3_km2_s2, 1), unit: "km²/s²" },
      ...(sameDay ? [{ label: "Direct, same day", value: format(sameDay.total_delta_v_km_s, 1), unit: "km/s", note: `${sameDay.tof_days} days.${sameDay.total_delta_v_km_s > 1.3 * best.total_delta_v_km_s ? " Mars is badly placed that day." : ""}` }] : []),
    ]} />
    <ChartPanel title="Which route is cheaper on each launch date?" note={`The two routes suit different dates, so compare their lowest points. Values above 20 km/s are cut off. Gaps mean no flyby stayed above the altitude limit. ${data.evaluated_count.toLocaleString("en-US")} flyby combinations checked, ${data.rejected_count.toLocaleString("en-US")} rejected.`}>
      <LineChart title="Total delta-v by departure date" x={chart.x} series={chart.series} xLabel="Departure date" unit="km/s" zero yMax={20} digits={2} cursor={offset(best.departure_date)}
        formatX={(value) => new Date(origin + value * 86400000).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "2-digit", timeZone: "UTC" })} />
    </ChartPanel>
  </>;
}

export function GravityAssistLab() {
  return <Lab<Result> path="missions/earth-venus-mars/search" action="Find the best route" waiting="Searching routes…"
    defaults={{ departure_start_date: "2029-07-01", departure_end_date: "2030-12-31", leg_1_min_days: 80, leg_1_max_days: 240, leg_2_min_days: 120, leg_2_max_days: 400, step_days: 10, minimum_altitude_km: 300 }}
    presets={[{ name: "2030 launch", values: {} }, { name: "2028 launch", values: { departure_start_date: "2028-01-01", departure_end_date: "2029-03-31" } }, { name: "2034 launch", values: { departure_start_date: "2034-01-01", departure_end_date: "2035-06-30" } }]}
    groups={[
      { title: "Launch window", fields: [{ key: "departure_start_date", label: "From", kind: "date" }, { key: "departure_end_date", label: "Until", kind: "date" }] },
      { title: "Flyby", fields: [{ key: "minimum_altitude_km", label: "Lowest pass over Venus", unit: "km", min: 100, max: 50000, wide: true }] },
      { title: "Search limits", advanced: true, fields: [{ key: "leg_1_min_days", label: "Earth–Venus min", unit: "days", min: 40, max: 700 }, { key: "leg_1_max_days", label: "Earth–Venus max", unit: "days", min: 40, max: 700 }, { key: "leg_2_min_days", label: "Venus–Mars min", unit: "days", min: 40, max: 700 }, { key: "leg_2_max_days", label: "Venus–Mars max", unit: "days", min: 40, max: 700 }, { key: "step_days", label: "Search step", unit: "days", min: 2, max: 30, wide: true, hint: "The best result is refined to a single day." }] },
    ]}>{(data) => <Results data={data} />}</Lab>;
}

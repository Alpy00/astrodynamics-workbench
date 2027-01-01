"use client";

import { useMemo, useState } from "react";

import { ChartPanel, Choice, day, Lab, Readout, Stats, Takeaway, type LabResultBase } from "@/components/lab";
import { BPlane } from "@/components/labs/b-plane";
import { format, LineChart, steady } from "@/components/line-chart";
import { PlaybackBar, usePlayback } from "@/components/playback";
import { SpaceScene } from "@/components/space-scene";

interface Result extends LabResultBase {
  arrival_date: string; v_infinity_km_s: number; asymptote_declination_deg: number; b_magnitude_km: number; b_dot_t_km: number; b_dot_r_km: number; impact_b_km: number; altitude_change_per_b_km: number; mars_radius_km: number;
  approach_km: number[][]; approach_hours: number[]; approach_altitude_km: number[]; approach_speed_km_s: number[]; capture_orbit_km: number[][]; final_orbit_km: number[][]; aerobraking_orbits_km: number[][][]; aerobraking_orbit_pass: number[];
  periapsis_speed_km_s: number; propulsive_delta_v_km_s: number; aerobraking_delta_v_km_s: number; budget_km_s: Record<"capture" | "walk_in" | "walk_out" | "circularize", number>;
  aerobraking: { pass_count: number; duration_days: number; day: number[]; apoapsis_altitude_km: number[]; period_h: number[]; drag_delta_v_m_s: number[]; heat_flux_w_m2: number[]; total_drag_delta_v_km_s: number };
}
const mix = (share: number) => `hsl(${28 - 10 * share} ${70 + 20 * share}% ${44 + 22 * share}%)`;

function Results({ data }: { data: Result }) {
  const aero = data.aerobraking;
  const [view, setView] = useState<"approach" | "aerobraking">("approach");
  const approach = usePlayback(data.approach_km.length, { seconds: 9 });
  const campaign = usePlayback(data.aerobraking_orbits_km.length, { seconds: 14 });
  const near = useMemo(() => data.approach_km.filter((_, index) => data.approach_altitude_km[index] < 9 * data.mars_radius_km), [data]);
  const shown = Math.floor(campaign.frame);
  const pass = data.aerobraking_orbit_pass[shown];
  const tracks = useMemo(() => [
    { name: "Capture orbit", points: data.capture_orbit_km, color: "#8fa0a8", width: 1.6, dash: [6, 6] },
    ...data.aerobraking_orbits_km.slice(0, shown + 1).map((points, index) => ({ name: "Earlier passes", points, color: mix(index / data.aerobraking_orbits_km.length), width: 1, legend: index === 0 })),
    { name: "Current orbit", points: data.aerobraking_orbits_km[shown], color: "#ffb35c", width: 3.2 },
    { name: "Final orbit", points: data.final_orbit_km, color: "#cfec92", width: 2.4 },
  ], [data, shown]);
  const saved = data.propulsive_delta_v_km_s - data.aerobraking_delta_v_km_s;
  const charts = useMemo(() => ({ apoapsis: [{ name: "Highest point", values: aero.apoapsis_altitude_km, slot: 3 as const }], heat: [{ name: "Peak heat flux", values: aero.heat_flux_w_m2, slot: 3 as const, area: true }] }), [aero]);
  const now = approach.index;
  return <>
    <Takeaway tone={saved > 0 ? "good" : "warn"} title={saved > 0 ? `Aerobraking saves ${format(saved, 2)} km/s and takes ${format(aero.duration_days, 0)} days` : "Aerobraking does not pay off with these inputs"}>
      Braking with the engine alone takes {format(data.propulsive_delta_v_km_s, 2)} km/s. Capturing into a long orbit and grazing the atmosphere {aero.pass_count.toLocaleString("en-US")} times takes {format(data.aerobraking_delta_v_km_s, 2)} km/s. The air takes away {format(aero.total_drag_delta_v_km_s, 2)} km/s, a little at a time.
    </Takeaway>
    <section className="stage">
      <header><h2>{view === "approach" ? "Hyperbolic approach" : "Orbit shrinking pass by pass"}</h2><Choice label="Scene" value={view} onChange={setView} options={[["approach", "Approach"], ["aerobraking", "Aerobraking"]]} /></header>
      {view === "approach" ? <>
        <SpaceScene label="Hyperbolic Mars approach" frame={approach.frame} tall elevation={18} fit={near} centerOnBody={false}
          tracks={[{ name: "Approach", points: data.approach_km, color: "#cfec92", width: 3, trail: true }, { name: "Target orbit", points: data.final_orbit_km, color: "#6db7ee", width: 2 }, { name: "Capture orbit", points: data.capture_orbit_km, color: "#8fa0a8", width: 1.4, dash: [6, 6] }]}
          body={{ name: "Mars", radius: data.mars_radius_km, texture: "mars" }}
          movers={[{ name: "Spacecraft", points: data.approach_km, color: "#cfec92", ship: true }]}
          overlay={<Readout items={[["Time to closest approach", `${steady(-data.approach_hours[now], 2)} h`], ["Altitude", `${steady(data.approach_altitude_km[now], 0)} km`], ["Speed", `${steady(data.approach_speed_km_s[now], 2)} km/s`]]} />}
          note="Mars and the orbits are to scale. Surface detail is illustrative." />
        <PlaybackBar play={approach} name="approach" label={`${steady(-data.approach_hours[now], 2)} h to go`} />
      </> : <>
        <SpaceScene label="Aerobraking orbits around Mars" tall elevation={18} tracks={tracks} fit={data.capture_orbit_km} centerOnBody={false} body={{ name: "Mars", radius: data.mars_radius_km, texture: "mars" }}
          overlay={<Readout items={[["Pass", `${pass} of ${aero.pass_count}`], ["Day", steady(aero.day[pass - 1], 0)], ["Highest point", `${steady(aero.apoapsis_altitude_km[pass - 1], 0)} km`], ["Orbit period", `${steady(aero.period_h[pass - 1], 1)} h`]]} />}
          note={`${data.aerobraking_orbits_km.length} of ${aero.pass_count} orbits drawn, to scale.`} />
        <PlaybackBar play={campaign} name="aerobraking" label={`Pass ${pass} of ${aero.pass_count}`} />
      </>}
    </section>
    <Stats items={[
      { label: "Engine only", value: format(data.propulsive_delta_v_km_s, 2), unit: "km/s" },
      { label: "With aerobraking", value: format(data.aerobraking_delta_v_km_s, 2), unit: "km/s", note: `${format(data.budget_km_s.capture, 2)} capture burn, ${format(data.aerobraking_delta_v_km_s - data.budget_km_s.capture, 2)} for the rest` },
      { label: "Arrival speed", value: format(data.v_infinity_km_s, 2), unit: "km/s", note: `${format(data.periapsis_speed_km_s, 2)} km/s at closest approach` },
      { label: "Peak heat flux", value: format(Math.max(...aero.heat_flux_w_m2) / 1000, 2), unit: "kW/m²" },
    ]} />
    <div className="chart-pair">
      <ChartPanel title="Where to aim" note={<>Aim {format(data.b_magnitude_km, 0)} km from Mars’s centre. Anything inside {format(data.impact_b_km, 0)} km hits the planet because gravity bends the path inward. Missing by 1 km here moves the closest approach by {format(data.altitude_change_per_b_km, 2)} km.</>}>
        <BPlane label="Mars B-plane target" impact={data.impact_b_km} aim={[data.b_dot_t_km, data.b_dot_r_km]} ring={data.b_magnitude_km} extent={data.b_magnitude_km * 1.35} />
      </ChartPanel>
      <div className="chart-stack">
        <ChartPanel title="Highest point of the orbit"><LineChart title="Apoapsis altitude" x={aero.day} series={charts.apoapsis} xLabel="Aerobraking day" unit="km" zero digits={0} height={215} cursor={view === "aerobraking" ? aero.day[pass - 1] : undefined} /></ChartPanel>
        <ChartPanel title="Peak heating on each pass"><LineChart title="Peak heat flux" x={aero.day} series={charts.heat} xLabel="Aerobraking day" unit="W/m²" zero digits={0} height={215} cursor={view === "aerobraking" ? aero.day[pass - 1] : undefined} /></ChartPanel>
      </div>
    </div>
    <p className="chart-note">Arrival on {day(data.arrival_date)}. B·T = {format(data.b_dot_t_km, 1)} km, B·R = {format(data.b_dot_r_km, 1)} km. The approach crosses Mars’s equator at {format(Math.abs(data.asymptote_declination_deg), 1)}°, which is also the lowest inclination you can reach without a plane change.</p>
  </>;
}

export function MarsArrivalLab() {
  return <Lab<Result> path="missions/mars-arrival/plan" action="Plan the arrival" waiting="Planning arrival…"
    defaults={{ departure_date: "2033-05-06", tof_days: 271, target_altitude_km: 400, inclination_deg: 93, southern_aim: false, capture_apoapsis_altitude_km: 45000, drag_altitude_km: 110, drag_area_mass_m2_kg: 0.065, density_at_110_kg_m3: 3e-8, scale_height_km: 8 }}
    presets={[{ name: "Polar mapper", values: {} }, { name: "Near-equatorial", values: { inclination_deg: 15 } }, { name: "Deeper passes", values: { drag_altitude_km: 102 } }]}
    groups={[
      { title: "Transfer", fields: [{ key: "departure_date", label: "Departure", kind: "date" }, { key: "tof_days", label: "Flight time", unit: "days", min: 30, max: 1500, wide: true }] },
      { title: "Final orbit", fields: [{ key: "target_altitude_km", label: "Altitude", unit: "km", min: 200, max: 10000 }, { key: "inclination_deg", label: "Inclination", unit: "deg", min: 0, max: 180 }, { key: "southern_aim", label: "Pass over the south first", kind: "check" }] },
      { title: "Aerobraking", fields: [{ key: "capture_apoapsis_altitude_km", label: "First orbit, highest point", unit: "km", min: 1000, max: 200000, wide: true }, { key: "drag_altitude_km", label: "Lowest point during aerobraking", unit: "km", min: 90, max: 150, wide: true, hint: "Lower is faster and hotter." }] },
      { title: "Atmosphere and drag area", advanced: true, fields: [{ key: "drag_area_mass_m2_kg", label: "Cd × area / mass", unit: "m²/kg", min: 0.0001, max: 1, wide: true }, { key: "density_at_110_kg_m3", label: "Density at 110 km", unit: "kg/m³", min: 1e-11, max: 1e-5, wide: true }, { key: "scale_height_km", label: "Scale height", unit: "km", min: 4, max: 20, wide: true }] },
    ]}>{(data) => <Results data={data} />}</Lab>;
}

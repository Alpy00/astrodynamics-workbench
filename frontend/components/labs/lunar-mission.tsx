"use client";

import { memo, useMemo, useState } from "react";

import { ChartPanel, Lab, Stats, Takeaway, type LabResultBase, type LabValues } from "@/components/lab";
import { DataTable, format, LineChart, useWidth } from "@/components/line-chart";

interface Phase { key: string; name: string; stage: string; delta_v_m_s: number; mass_before_kg: number; mass_after_kg: number; propellant_kg: number }
interface Stage { name: string; legs: string[]; dry_kg: number; tank_kg: number; propellant_kg: number; wet_kg: number; delta_v_m_s: number }
interface Result extends LabResultBase {
  transfer: { departure_utc: string; arrival_utc: string; flight_days: number; tli_delta_v_m_s: number; c3_km2_s2: number; lunar_inclination_deg: number };
  landing: { landing_utc: string; sun_elevation_deg: number; earth_elevation_deg: number; doi_m_s: number; descent_m_s: number; braking_s: number; max_thrust_n: number };
  phases: Phase[]; stages: Stage[];
  totals: { delta_v_after_tli_m_s: number; margin_m_s: number; mass_at_tli_kg: number; landed_mass_kg: number; propellant_kg: number; payload_fraction: number; launcher_capacity_kg: number; fits: boolean; max_payload_kg: number | null };
  mass_breakdown: { name: string; kg: number }[];
  sensitivity: { payload_kg: number[]; mass_vs_payload_kg: (number | null)[]; margin_percent: number[]; mass_vs_margin_kg: (number | null)[] };
  iterations: number[];
}

const when = (iso: string) => new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "UTC" });
/** Category colours for the mass bar: payload, structure, then one per burn. */
const TONES: Record<string, string> = {
  Payload: "var(--s1)", "Lander dry": "var(--line-strong)", "Lander tanks": "var(--line)", "Carrier dry": "var(--faint)", "Carrier tanks": "var(--line)",
  "Trajectory corrections": "var(--s4)", "Lunar orbit insertion": "var(--s2)", "Descent orbit insertion": "var(--s4)", "Powered descent": "var(--s3)",
  "Hover and site selection": "var(--s4)", "Margin propellant": "var(--warn)",
};

/** One horizontal bar split by mass, labelled where a segment is wide enough. */
const MassBar = memo(function MassBar({ parts, total }: { parts: { name: string; kg: number }[]; total: number }) {
  const [box, width] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const shown = parts.filter((part) => part.kg > 0.05);
  let x = 0;
  return <div className="mass-bar-wrap">
    <div ref={box} className="mass-bar" role="img" aria-label={`Mass at TLI ${format(total, 0)} kg: ${shown.map((p) => `${p.name} ${format(p.kg, 0)} kg`).join(", ")}`}>
      {width > 0 ? shown.map((part, index) => {
        const w = part.kg / total * width;
        const left = x;
        x += w;
        return <div key={part.name} className={`mass-seg${hover === index ? " active" : ""}`} style={{ left, width: Math.max(w - 2, 1), background: TONES[part.name] ?? "var(--s2)" }}
          onPointerEnter={() => setHover(index)} onPointerLeave={() => setHover(null)}>
          {w > 74 ? <span>{format(part.kg, 0)} kg</span> : null}
        </div>;
      }) : null}
    </div>
    <ul className="mass-legend">{shown.map((part, index) => <li key={part.name} className={hover === index ? "active" : undefined} onPointerEnter={() => setHover(index)} onPointerLeave={() => setHover(null)}>
      <i style={{ background: TONES[part.name] ?? "var(--s2)" }} />{part.name}<strong>{format(part.kg, 1)} kg</strong><small>{format(part.kg / total * 100, 1)} %</small></li>)}</ul>
  </div>;
});

/** Δv by phase as a waterfall of horizontal bars. */
const Waterfall = memo(function Waterfall({ phases, tli, margin }: { phases: Phase[]; tli: number; margin: number }) {
  const rows = [{ name: "Trans-lunar injection", dv: tli, note: "Launcher" }, ...phases.map((p) => ({ name: p.name, dv: p.delta_v_m_s, note: p.stage })), { name: "Margin", dv: margin, note: "Kept in the tanks" }];
  const total = rows.reduce((sum, row) => sum + row.dv, 0);
  let start = 0;
  return <div className="waterfall">
    {rows.map((row) => {
      const left = start / total * 100;
      start += row.dv;
      return <div key={row.name} className="wf-row">
        <span className="wf-name">{row.name}<small>{row.note}</small></span>
        <span className="wf-track"><span className={`wf-bar${row.name === "Margin" ? " margin" : row.note === "Launcher" ? " launcher" : ""}`} style={{ left: `${left}%`, width: `${Math.max(row.dv / total * 100, 0.4)}%` }} /></span>
        <strong>{format(row.dv, 0)} m/s</strong>
      </div>;
    })}
    <div className="wf-row wf-total"><span className="wf-name">From the parking orbit to touchdown</span><span /><strong>{format(total, 0)} m/s</strong></div>
  </div>;
});

function Results({ data, values }: { data: Result; values: LabValues }) {
  const t = data.totals;
  const payloadSeries = useMemo(() => [{ name: "Mass at TLI", values: data.sensitivity.mass_vs_payload_kg, slot: 1 as const }], [data]);
  const marginSeries = useMemo(() => [{ name: "Mass at TLI", values: data.sensitivity.mass_vs_margin_kg, slot: 2 as const }], [data]);
  const capacity = useMemo(() => [{ value: t.launcher_capacity_kg, label: "Launcher capacity" }], [t.launcher_capacity_kg]);
  const dark = data.landing.sun_elevation_deg < 0;
  const hidden = data.landing.earth_elevation_deg < 0;
  return <>
    <Takeaway tone={t.fits && !dark ? "good" : "warn"} title={t.fits ? `${format(Number(values.payload), 0)} kg on the Moon needs ${format(t.mass_at_tli_kg, 0)} kg on the way to it` : `Too heavy: ${format(t.mass_at_tli_kg, 0)} kg against ${format(t.launcher_capacity_kg, 0)} kg of launch capacity`}>
      After the launcher’s {format(data.transfer.tli_delta_v_m_s, 0)} m/s TLI, the spacecraft itself must supply {format(t.delta_v_after_tli_m_s, 0)} m/s plus a {format(t.margin_m_s, 0)} m/s margin. Only {format(t.payload_fraction * 100, 1)} % of the injected mass is payload{t.max_payload_kg != null ? <>; this launcher could deliver up to {format(t.max_payload_kg, 0)} kg to the surface</> : null}.
      {dark ? <> The Sun is {format(-data.landing.sun_elevation_deg, 1)}° below the horizon at the site at touchdown: choose another landing date.</> : null}
      {hidden ? <> Earth is below the horizon, so there is no direct radio link at touchdown.</> : null}
    </Takeaway>
    <Stats items={[
      { label: "Mass at TLI", value: format(t.mass_at_tli_kg, 0), unit: "kg", note: `Capacity ${format(t.launcher_capacity_kg, 0)} kg` },
      { label: "Propellant", value: format(t.propellant_kg, 0), unit: "kg", note: `${format(t.propellant_kg / t.mass_at_tli_kg * 100, 0)} % of the injected mass` },
      { label: "Landed mass", value: format(t.landed_mass_kg, 0), unit: "kg", note: `Touchdown ${when(data.landing.landing_utc)} UTC` },
      { label: "Δv after TLI", value: format(t.delta_v_after_tli_m_s + t.margin_m_s, 0), unit: "m/s", note: `Including ${format(t.margin_m_s, 0)} m/s margin` },
    ]} />
    <ChartPanel title="Where the mass goes" note="Everything the launcher injects, from payload to the last kilogram of margin. Hover a segment or a legend row.">
      <MassBar parts={data.mass_breakdown} total={t.mass_at_tli_kg} />
    </ChartPanel>
    <ChartPanel title="Δv budget" note={`TLI and LOI come from the direct transfer solved with Sun and Moon gravity (${format(data.transfer.flight_days, 1)} days, lunar orbit inclined ${format(data.transfer.lunar_inclination_deg, 0)}°). DOI and descent come from the guided landing for this lander mass and a ${format(data.landing.max_thrust_n, 0)} N engine.`}>
      <Waterfall phases={data.phases} tli={data.transfer.tli_delta_v_m_s} margin={t.margin_m_s} />
    </ChartPanel>
    <div className="chart-pair">
      <ChartPanel title="Payload against launch mass" note="For a fixed Δv budget every kilogram of payload costs the same extra launch mass, so the line is straight.">
        <LineChart title="Mass at TLI against payload" x={data.sensitivity.payload_kg} series={payloadSeries} xLabel="Payload on the surface (kg)" unit="kg" limits={capacity} cursor={Number(values.payload)} digits={0} formatX={(v) => format(v, 0)} />
      </ChartPanel>
      <ChartPanel title="The price of margin" note="Margin grows the propellant, the propellant grows the tanks, and the tanks need more propellant: the rocket equation compounds.">
        <LineChart title="Mass at TLI against Δv margin" x={data.sensitivity.margin_percent} series={marginSeries} xLabel="Δv margin (%)" unit="kg" limits={capacity} cursor={Number(values.margin)} digits={0} formatX={(v) => format(v, 0)} />
      </ChartPanel>
    </div>
    <ChartPanel title="Burn by burn">
      <DataTable head={["Burn", "Stage", "Δv (m/s)", "Mass before (kg)", "Mass after (kg)", "Propellant (kg)"]}
        rows={data.phases.map((p) => [p.name, p.stage, format(p.delta_v_m_s, 1), format(p.mass_before_kg, 1), format(p.mass_after_kg, 1), format(p.propellant_kg, 1)])} />
    </ChartPanel>
  </>;
}

const payload = (v: LabValues) => ({
  departure_utc: `${v.departure}:00Z`, parking_altitude_km: v.parkingAltitude, parking_inclination_deg: v.parkingInclination,
  lunar_altitude_km: v.lunarAltitude, direct_days: v.directDays, loiter_days: v.loiter, site_latitude_deg: v.lat, site_longitude_deg: v.lon,
  payload_kg: v.payload, architecture: v.architecture, lander_dry_kg: v.landerDry, carrier_dry_kg: v.carrierDry, tank_fraction: v.tank,
  isp_s: v.isp, thrust_to_weight: v.tw, tcm_m_s: v.tcm, hover_s: v.hover, margin_percent: v.margin, launcher_capacity_kg: v.capacity,
});

export function LunarMissionLab() {
  return <Lab<Result> path="lunar-mission/plan" action="Build the budget" waiting="Solving the transfer and the landing…" payload={payload}
    defaults={{ departure: "2027-03-08T06:00", parkingAltitude: 200, parkingInclination: 28.5, lunarAltitude: 100, directDays: 4.5, loiter: 2, lat: 0.674, lon: 23.473, payload: 100, architecture: "single", landerDry: 300, carrierDry: 150, tank: 0.1, isp: 320, tw: 1.8, tcm: 30, hover: 30, margin: 5, capacity: 2500 }}
    presets={[
      { name: "Small lander, Apollo 11 site", values: {} },
      { name: "South-pole site", values: { lat: -85.5, lon: 31 } },
      { name: "Carrier stage + lander", values: { architecture: "two-stage", payload: 300, landerDry: 250 } },
      { name: "Storable propellant, Isp 300 s", values: { isp: 300 } },
      { name: "Heavy cargo", values: { payload: 1000, landerDry: 900, capacity: 8000 } },
    ]}
    groups={[
      { title: "Mission", fields: [{ key: "departure", label: "Trans-lunar injection", unit: "UTC", kind: "datetime" }, { key: "payload", label: "Payload to the surface", unit: "kg", min: 0, max: 20000 }, { key: "lat", label: "Site latitude", unit: "deg", min: -90, max: 90 }, { key: "lon", label: "Site longitude", unit: "deg", min: -180, max: 360 }, { key: "capacity", label: "Launcher capacity to TLI", unit: "kg", min: 100, max: 100000, hint: "Your input; check the launcher’s user guide", wide: true }] },
      { title: "Spacecraft", fields: [{ key: "architecture", label: "Stages", kind: "select", options: [["single", "One stage lands"], ["two-stage", "Carrier + lander"]], wide: true }, { key: "landerDry", label: "Lander dry mass", unit: "kg", min: 20, max: 20000 }, { key: "carrierDry", label: "Carrier dry mass", unit: "kg", min: 10, max: 20000 }, { key: "tank", label: "Tank fraction", min: 0, max: 0.5, hint: "Tank mass per kg of propellant" }, { key: "isp", label: "Specific impulse", unit: "s", min: 150, max: 460 }, { key: "tw", label: "Thrust-to-weight on the Moon", min: 1.3, max: 6, wide: true }] },
      { title: "Allowances", fields: [{ key: "tcm", label: "Correction burns", unit: "m/s", min: 0, max: 300 }, { key: "hover", label: "Hover time", unit: "s", min: 0, max: 300 }, { key: "margin", label: "Δv margin", unit: "%", min: 0, max: 50 }] },
      { title: "Orbits", advanced: true, fields: [{ key: "parkingAltitude", label: "Parking altitude", unit: "km", min: 160, max: 2000 }, { key: "parkingInclination", label: "Parking inclination", unit: "deg", min: 2, max: 178 }, { key: "lunarAltitude", label: "Lunar orbit altitude", unit: "km", min: 20, max: 500 }, { key: "directDays", label: "Flight time", unit: "days", min: 2.5, max: 6 }, { key: "loiter", label: "Time in lunar orbit", unit: "days", min: 0, max: 30, wide: true }] },
    ]}>{(data, values) => <Results data={data} values={values} />}</Lab>;
}

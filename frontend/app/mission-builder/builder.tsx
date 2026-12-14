"use client";

import { ArrowRight, ChevronDown, CircleCheck, CircleAlert, RotateCcw, LoaderCircle } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { type FormEvent, useEffect, useState } from "react";
import { type MissionDesign, type MissionPlan, planMission } from "@/lib/api";
import { MissionTimeline, displayDate } from "./timeline";
import { CruisePanel } from "./cruise";
import styles from "./mission.module.css";

const onTime = "2033-04-26";
const rehearsal: MissionDesign = {
  departure_date: "2033-05-06",
  arrival_start_date: "2034-01-26",
  arrival_end_date: "2034-02-05",
  selected_arrival_date: "2034-02-01",
  parking_altitude_km: 300,
  c3_limit_km2_s2: 8,
  dry_mass_kg: 600,
  propellant_kg: 1200,
  specific_impulse_s: 335,
  capture_altitude_km: 300,
};

export function MissionBuilder() {
  const params = useSearchParams();
  const departure = params.get("departure");
  const arrival = params.get("arrival");
  const imported = departure && arrival ? {
    ...rehearsal,
    departure_date: departure,
    arrival_start_date: arrival,
    arrival_end_date: arrival,
    selected_arrival_date: arrival,
  } : null;
  return <Workspace key={params.toString()} initial={imported ?? rehearsal} />;
}

function Workspace({ initial }: { initial: MissionDesign }) {
  const [design, setDesign] = useState(initial);
  const [revision, setRevision] = useState(0);
  const [dirty, setDirty] = useState(false);
  const [compare, setCompare] = useState(false);
  const [result, setResult] = useState<{ request: MissionDesign; plan?: MissionPlan; error?: string }>();
  const pending = design !== result?.request;
  const plan = result?.plan;
  const isScenario = (design.departure_date === rehearsal.departure_date || design.departure_date === onTime) &&
    design.arrival_start_date === rehearsal.arrival_start_date &&
    design.arrival_end_date === rehearsal.arrival_end_date;

  useEffect(() => {
    let current = true;
    planMission(design).then(
      (data) => { if (current) setResult({ request: design, plan: data }); },
      (error: Error) => { if (current) setResult({ request: design, error: error.message }); },
    );
    return () => { current = false; };
  }, [design]);

  function apply(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const first = String(data.get("arrival_start_date"));
    const last = String(data.get("arrival_end_date"));
    const active = plan?.selected.candidate.arrival_date ?? design.selected_arrival_date;
    setDesign({
      departure_date: String(data.get("departure_date")),
      arrival_start_date: first,
      arrival_end_date: last,
      selected_arrival_date: active && active >= first && active <= last ? active : first,
      parking_altitude_km: Number(data.get("parking_altitude_km")),
      c3_limit_km2_s2: Number(data.get("c3_limit_km2_s2")),
      dry_mass_kg: Number(data.get("dry_mass_kg")),
      propellant_kg: Number(data.get("propellant_kg")),
      specific_impulse_s: Number(data.get("specific_impulse_s")),
      capture_altitude_km: data.has("capture_altitude_km") ? Number(data.get("capture_altitude_km")) : null,
    });
    setDirty(false);
    if (window.matchMedia("(max-width: 880px)").matches) {
      document.getElementById("flight-results")?.scrollIntoView();
    }
  }

  function load(next: MissionDesign) {
    setDesign(next);
    setRevision(revision + 1);
    setDirty(false);
  }

  return (
    <div className={styles.workspace}>
      <header className={styles.heading}>
        <div>
          <div className={styles.overline}>Earth <ArrowRight size={14} /> Mars &nbsp; / &nbsp; {isScenario ? "2033 rehearsal" : "Custom mission"}</div>
          <h1>Mission Builder</h1>
        </div>
        <div className={styles.controls}>
          <a href="#flight-inputs" className={styles.reset}>Edit plan</a>
          <button className={styles.reset} onClick={() => load({ ...rehearsal })}><RotateCcw size={15} /> {isScenario ? "Reset" : "Load"} Mars 2033</button>
        </div>
      </header>
      <div className={styles.columns}>
        <aside id="flight-inputs" className={styles.card}>
          <div className={styles.brief}>
            <h2>{isScenario ? "Mars 2033" : "Flight plan"}</h2>
            <p>{isScenario
              ? "Launch slips ten days, from 26 April to 6 May. Can you keep the 26 January arrival? Compare both launches, then pick a new arrival."
              : "Compare arrival days for one departure. Set the launcher limit for the mass you plan to send."}</p>
            {isScenario && (
              <div className={styles.launch}>
                {[onTime, rehearsal.departure_date].map((date, i) => (
                  <button key={date} disabled={pending || dirty} aria-pressed={design.departure_date === date}
                    onClick={() => load({ ...design, departure_date: date, selected_arrival_date: rehearsal.arrival_start_date })}>
                    {i ? "6 May · +10 days" : "26 Apr · On time"}
                  </button>
                ))}
              </div>
            )}
          </div>
          <DesignForm key={revision} initial={design} onEdit={() => setDirty(true)} submit={apply} pending={pending} />
        </aside>
        <div className={styles.results} id="flight-results" aria-busy={pending}>
          {dirty && <p role="status" className={styles.warning}>Inputs changed. Apply the new plan to update the results.</p>}
          {pending && <div className={styles.pending} role="status"><LoaderCircle className="spin" size={18} /> Computing transfer and budgets…</div>}
          {!pending && result?.error && <p className={styles.warning} role="alert">{result.error}</p>}
          {plan && result && (
            <>
              <div>
                <div className={styles.mode} role="group" aria-label="Flight model">
                  <button aria-pressed={!compare} onClick={() => setCompare(false)}>Mission Timeline</button>
                  <button data-compare="" aria-pressed={compare} onClick={() => setCompare(true)}>N-body comparison</button>
                </div>
                {compare
                  ? <CruisePanel track={plan.trajectory} />
                  : <MissionTimeline key={revision + JSON.stringify(result.request)} plan={plan} design={result.request} />}
              </div>
              <Arrivals plan={plan} disabled={dirty || pending}
                select={(day) => setDesign({ ...design, selected_arrival_date: day })} />
              <Budgets plan={plan} design={result.request} />
              <ModelNotes plan={plan} />
            </>
          )}
        </div>
      </div>
    </div>
  );
}

type FormProps = {
  initial: MissionDesign;
  onEdit: () => void;
  submit: (event: FormEvent<HTMLFormElement>) => void;
  pending: boolean;
};

function DesignForm({ initial, onEdit, submit, pending }: FormProps) {
  const [capture, setCapture] = useState(initial.capture_altitude_km !== null);
  function field(label: string, name: keyof MissionDesign, unit: string, min: number, max: number) {
    return <label>{label} <span>{unit}</span>
      <input name={name} required type="number" step="any" min={min} max={max} defaultValue={initial[name] ?? 300} />
    </label>;
  }
  function dateField(label: string, name: "departure_date" | "arrival_start_date" | "arrival_end_date") {
    return <label>{label}<input name={name} type="date" required min="1972-01-01" max="2099-12-31" defaultValue={initial[name]} /></label>;
  }
  return (
    <form className={styles.form} onChange={onEdit} onSubmit={submit}>
      <fieldset>
        <legend>01 &nbsp; Flight dates · UTC</legend>
        {dateField("Earth departure", "departure_date")}
        <div className={styles.pair}>{dateField("Earliest arrival", "arrival_start_date")}{dateField("Latest arrival", "arrival_end_date")}</div>
        <small>Up to 31 dates, 30–1,500 days after launch.</small>
        <div className={styles.pair}>
          {field("Parking orbit", "parking_altitude_km", "km", 150, 100000)}
          {field("C₃ limit", "c3_limit_km2_s2", "km²/s²", 0, 100000)}
        </div>
      </fieldset>
      <fieldset>
        <legend>02 &nbsp; Spacecraft</legend>
        <div className={styles.pair}>
          {field("Dry mass", "dry_mass_kg", "kg", 0.01, 1e8)}
          {field("Propellant", "propellant_kg", "kg", 0, 1e8)}
        </div>
        {field("Specific impulse", "specific_impulse_s", "s", 1, 10000)}
      </fieldset>
      <fieldset>
        <legend>03 &nbsp; Mars arrival</legend>
        <div className={styles.pair}>
          <label>Objective
            <select value={capture ? "capture" : "flyby"} onChange={event => setCapture(event.target.value === "capture")}>
              <option value="capture">Circular orbit</option>
              <option value="flyby">Flyby</option>
            </select>
          </label>
          {capture && field("Altitude", "capture_altitude_km", "km", 150, 100000)}
        </div>
      </fieldset>
      <button className="button" type="submit" disabled={pending}>{pending ? "Computing…" : "Apply flight plan"} <ArrowRight size={16} /></button>
    </form>
  );
}

function Arrivals({ plan, disabled, select }: { plan: MissionPlan; disabled: boolean; select: (day: string) => void }) {
  const matches = plan.options.filter(option => option.fits_budgets);
  return (
    <section className={styles.card}>
      <header className={styles.row}>
        <h2>Arrival window · Two-body</h2>
        <span>{matches.length} of {plan.options.length} within limits</span>
      </header>
      <div className={styles.days}>
        {plan.options.map(option => {
          const day = option.candidate.arrival_date;
          return (
            <button key={day} aria-pressed={day === plan.selected.candidate.arrival_date}
              onClick={() => select(day)} disabled={disabled} data-fit={option.fits_budgets}
              title={day + " · C₃ " + option.candidate.c3_km2_s2.toFixed(4) + " km²/s²"}>
              {option.fits_budgets ? <CircleCheck size={15} aria-label="Within limits"/> : <CircleAlert size={15} aria-label="Over limit"/>}
              {displayDate(day, false)}
            </button>
          );
        })}
      </div>
      {plan.failed_arrivals.length > 0 && <p role="alert">Unavailable arrivals skipped. Check the displayed date. {plan.failed_arrivals.join(", ")}</p>}
      <details className={styles.details}>
        <summary>Compare all arrivals <ChevronDown size={15}/></summary>
        <div className={styles.scroll}>
          <table>
            <thead><tr><th>Arrival UTC</th><th>C₃ (km²/s²)</th><th>Mars v∞ (km/s)</th><th>Capture Δv (km/s)</th><th>Limits</th></tr></thead>
            <tbody>{plan.options.map(({candidate, capture_delta_v_km_s, fits_budgets}) => (
              <tr key={candidate.arrival_date} data-fit={fits_budgets}>
                <td><button disabled={disabled} onClick={() => select(candidate.arrival_date)}>{candidate.arrival_date}</button></td>
                <td>{candidate.c3_km2_s2.toFixed(5)}</td><td>{candidate.arrival_v_inf_km_s.toFixed(5)}</td>
                <td>{capture_delta_v_km_s.toFixed(5)}</td><td>{fits_budgets ? "Pass" : "Over"}</td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      </details>
    </section>
  );
}

function signed(value: number) {
  const magnitude = Math.abs(value);
  const digits = magnitude > 0 && magnitude < 0.0001 ? magnitude.toExponential(2) : magnitude.toFixed(4);
  return (value < 0 ? "−" : "+") + digits;
}

function Budgets({ plan, design }: { plan: MissionPlan; design: MissionDesign }) {
  const { selected: burn, trajectory } = plan;
  return (
    <div className={styles.budgets}>
      <section className={styles.card} data-fit={burn.c3_margin_km2_s2 >= 0}>
        <h2>Launcher · Earth</h2>
        <strong data-c3={trajectory.c3_km2_s2}>C₃ &nbsp;{trajectory.c3_km2_s2.toFixed(4)} <small>km²/s²</small></strong>
        <p>Limit {design.c3_limit_km2_s2} · Margin {signed(burn.c3_margin_km2_s2)} km²/s²</p>
        <p>From {design.parking_altitude_km} km circular orbit, the launch stage supplies {burn.injection_delta_v_km_s.toFixed(4)} km/s for Earth departure (v∞ {trajectory.departure_v_inf_km_s.toFixed(4)} km/s).</p>
      </section>
      <section className={styles.card} data-fit={burn.delta_v_margin_km_s >= 0}>
        <h2>Spacecraft · Mars</h2>
        <strong>Δv &nbsp;{burn.capture_delta_v_km_s.toFixed(4)} <small>km/s</small></strong>
        <p>Available {plan.available_delta_v_km_s.toFixed(4)} · Margin {signed(burn.delta_v_margin_km_s)} km/s</p>
        <p>Mars v∞ {trajectory.arrival_v_inf_km_s.toFixed(4)} km/s. {design.capture_altitude_km === null
          ? "The flyby uses no propellant."
          : <>Capture at {design.capture_altitude_km} km requires {burn.propellant_required_kg.toFixed(2)} kg at the incoming mass. On board {design.propellant_kg} kg.</>}</p>
      </section>
    </div>
  );
}

function ModelNotes({ plan }: { plan: MissionPlan }) {
  return (
    <details className={styles.card}>
      <summary>Physics, assumptions and numerical checks <ChevronDown size={16}/></summary>
      <p>UTC midnight inputs are evaluated in TDB with the installed leap-second table. Elapsed days use 86,400 TDB seconds. The Sun-centred axes are parallel to ICRS. Planet tracks use Astropy’s approximate built-in ephemeris.</p>
      <p>A prograde, zero-revolution, low-path Lambert solution sets departure velocity. Solar gravity alone drives the coast. Numerical separation from the target at arrival is {plan.trajectory.endpoint_error_km.toPrecision(3)} km. This measures solver agreement, not physical targeting accuracy.</p>
      <p>C₃ = |v departure − v Earth|². For each circular orbit, Δv = √(v∞² + 2μ/r) − √(μ/r). Both burns are instantaneous, tangential and freely aligned. Altitudes use Earth’s equatorial and Mars’s mean radius.</p>
      <p>The launcher limit is a user assumption for the injected mass. The spacecraft spends propellant only on capture. Available Δv = g₀ Isp ln(m wet / m dry), with g₀ = 0.00980665 km/s². Both limits use unrounded values.</p>
      <p>Educational estimates omit launch ascent, sphere-of-influence timing, other gravitational forces, corrections, reserves and landing. An over-limit path shows the required transfer even when the vehicle cannot perform it.</p>
    </details>
  );
}

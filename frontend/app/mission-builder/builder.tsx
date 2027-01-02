"use client";

import { ArrowRight, ChevronDown, CircleCheck, CircleAlert, RotateCcw, LoaderCircle } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { type FormEvent, useEffect, useState } from "react";
import { ChallengeOffer, ChallengePanel, leaveChallenge, ONE_WAY } from "@/components/challenge";
import { plain } from "@/components/lab";
import { type MissionDesign, type MissionPlan, planMission } from "@/lib/api";
import { CHALLENGES } from "@/lib/challenges";
import { readMission } from "@/lib/mission-file";
import { KINDS } from "@/lib/mission-kinds";
import { CruisePanel } from "./cruise";
import { Designer } from "./designer";
import { useShowView } from "./open-view";
import { MissionTimeline, displayDate } from "./timeline";
import { useWork } from "./use-work";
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

// The rules in backend/src/astrodynamics/challenges.py keep the launch, the rocket, the engine and the orbit at Mars.
const late: MissionDesign = {
  ...rehearsal, challenge: true, departure_date: "2033-05-26", c3_limit_km2_s2: 12,
  arrival_start_date: "2034-01-16", arrival_end_date: "2034-01-30", selected_arrival_date: "2034-01-26",
};
const rescue: MissionDesign = { ...late, arrival_start_date: "2034-01-26", arrival_end_date: "2034-02-10", selected_arrival_date: "2034-02-02", dry_mass_kg: 685, propellant_kg: 1115 };

/** What the reader changed between two tries, in words. */
function changesBetween(before: MissionDesign, now: MissionDesign): string[] {
  const rows: [string, string, string][] = [
    ["Arrival", displayDate(before.selected_arrival_date ?? before.arrival_start_date, false), displayDate(now.selected_arrival_date ?? now.arrival_start_date, false)],
    ["Spacecraft", plain(before.dry_mass_kg, 1), `${plain(now.dry_mass_kg, 1)} kg`], ["Fuel", plain(before.propellant_kg, 1), `${plain(now.propellant_kg, 1)} kg`],
  ];
  return rows.filter(([, from, to]) => from !== to.replace(" kg", "")).map(([name, from, to]) => `${name} ${from} → ${to}`);
}

const TABS = [["watch", KINDS.watch.title, KINDS.watch.short], ["contact", KINDS.contact.title, KINDS.contact.short], ["mars", "Fly to Mars", "A spacecraft leaves in 2033"]] as const;
type Tab = typeof TABS[number][0];

export function MissionBuilder() {
  const params = useSearchParams(), address = params.toString();
  // A new address opens a new mission. `own` is an address that this page wrote itself, for what is already open.
  const [visit, setVisit] = useState<{ address: string; number: number; own?: string }>({ address, number: 0 });
  if (address !== visit.address) setVisit({ address, number: address === visit.own ? visit.number : visit.number + 1 });
  return <Missions key={visit.number} params={params} leave={() => {
    const own = leaveChallenge({ mission: "mars" });
    if (own !== null) setVisit({ ...visit, own });
  }} />;
}

function Missions({ params, leave }: { params: URLSearchParams; leave: () => void }) {
  const departure = params.get("departure");
  const arrival = params.get("arrival");
  const imported = departure && arrival ? {
    ...rehearsal,
    departure_date: departure,
    arrival_start_date: arrival,
    arrival_end_date: arrival,
    selected_arrival_date: arrival,
  } : null;
  const wanted = TABS.find(([key]) => key === params.get("mission"))?.[0];
  const [tab, setTab] = useState<Tab>(imported || params.has("challenge") ? "mars" : wanted ?? "watch");
  // The flight to Mars starts with the first look at it. From then on it waits in the background, with everything typed into it.
  const [flown, setFlown] = useState(tab === "mars");
  if (tab === "mars" && !flown) setFlown(true);
  useShowView(tab === "mars" ? null : tab);
  // Both missions stay on the workbench while another one is on the screen.
  const benches = { watch: useWork("watch"), contact: useWork("contact") };
  const [fileError, setFileError] = useState<string | null>(null);

  async function openFile(file: File) {
    setFileError(null);
    try {
      if (file.size > 1e6) throw new Error("This file is too large for a mission.");
      const opened = readMission(await file.text());
      setTab(opened.mission.kind);
      benches[opened.mission.kind].open(opened);
    } catch (reason) {
      setFileError(reason instanceof Error ? reason.message : "This file could not be read.");
    }
  }
  return <>
    <div className="mission-tabs" role="group" aria-label="Mission">{TABS.map(([key, title, short]) => (
      <button type="button" key={key} data-mission={key} aria-pressed={tab === key} onClick={() => { setTab(key); setFileError(null); }}><strong>{title}</strong><span>{short}</span></button>
    ))}</div>
    {flown ? <div hidden={tab !== "mars"}><Workspace open={tab === "mars"} initial={params.has("challenge") ? late : imported ?? rehearsal} leave={leave} /></div> : null}
    {tab === "mars" ? null : <Designer key={tab} bench={benches[tab]} openFile={(file) => void openFile(file)} fileError={fileError} />}
  </>;
}

function Workspace({ initial, open, leave }: { initial: MissionDesign; open: boolean; leave: () => void }) {
  const [design, setDesign] = useState(initial);
  const [revision, setRevision] = useState(0);
  const [dirty, setDirty] = useState(false);
  const [compare, setCompare] = useState(false);
  const [helped, setHelped] = useState(false);
  const [result, setResult] = useState<{ request: MissionDesign; plan?: MissionPlan; error?: string; tries: number; last?: { request: MissionDesign; plan: MissionPlan } }>();
  const pending = design !== result?.request;
  const plan = result?.plan;
  const challenge = Boolean(design.challenge);
  useShowView(!open ? null : challenge ? "challenge" : "mars");
  const isScenario = !challenge && (design.departure_date === rehearsal.departure_date || design.departure_date === onTime) &&
    design.arrival_start_date === rehearsal.arrival_start_date &&
    design.arrival_end_date === rehearsal.arrival_end_date;

  useEffect(() => {
    let current = true;
    planMission(design).then(
      (data) => { if (current) setResult((old) => {
        const same = Boolean(old?.request.challenge) === Boolean(design.challenge);
        return { request: design, plan: data, tries: same ? (old?.tries ?? 0) + 1 : 1, last: !same || !old ? undefined : old.plan ? { request: old.request, plan: old.plan } : old.last };
      }); },
      (error: Error) => { if (current) setResult((old) => ({ request: design, error: error.message, tries: old?.tries ?? 0, last: old?.plan ? { request: old.request, plan: old.plan } : old?.last })); },
    );
    return () => { current = false; };
  }, [design]);

  function apply(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const first = String(data.get("arrival_start_date"));
    const last = String(data.get("arrival_end_date"));
    // A challenge hides the inputs that its rules keep.
    const number = (name: "parking_altitude_km" | "c3_limit_km2_s2" | "specific_impulse_s") => data.has(name) ? Number(data.get(name)) : design[name];
    const active = plan?.selected.candidate.arrival_date ?? design.selected_arrival_date;
    setDesign({
      ...(challenge ? { challenge } : {}),
      departure_date: String(data.get("departure_date") ?? design.departure_date),
      arrival_start_date: first,
      arrival_end_date: last,
      selected_arrival_date: active && active >= first && active <= last ? active : first,
      parking_altitude_km: number("parking_altitude_km"),
      c3_limit_km2_s2: number("c3_limit_km2_s2"),
      dry_mass_kg: Number(data.get("dry_mass_kg")),
      propellant_kg: Number(data.get("propellant_kg")),
      specific_impulse_s: number("specific_impulse_s"),
      capture_altitude_km: challenge ? design.capture_altitude_km : data.has("capture_altitude_km") ? Number(data.get("capture_altitude_km")) : null,
    });
    setDirty(false);
    setHelped(false);
    if (window.matchMedia("(max-width: 880px)").matches) {
      document.getElementById("flight-results")?.scrollIntoView();
    }
  }

  function load(next: MissionDesign, shown = false) {
    if (challenge && !next.challenge) leave();
    setDesign(next);
    setHelped(shown);
    setRevision(revision + 1);
    setDirty(false);
  }

  return (
    <div className={styles.workspace}>
      <header className={styles.heading}>
        <div className={styles.overline}>Earth <ArrowRight size={14} /> Mars &nbsp; / &nbsp; {challenge ? "Challenge" : isScenario ? "2033 rehearsal" : "Custom mission"}</div>
        <div className={styles.controls}>
          <a href="#flight-inputs" className={styles.reset}>Edit plan</a>
          <button className={styles.reset} onClick={() => load({ ...rehearsal })}><RotateCcw size={15} /> {isScenario ? "Reset" : "Load"} Mars 2033</button>
        </div>
      </header>
      <div className={styles.columns}>
        <aside id="flight-inputs" className={styles.card}>
          <div className={styles.brief}>
            <h2>{challenge ? "Your new plan" : isScenario ? "Mars 2033" : "Flight plan"}</h2>
            <p>{isScenario
              ? "Launch slips ten days, from 26 April to 6 May. Can you keep the 26 January arrival? Compare both launches, then pick a new arrival."
              : challenge ? "The launch day, the rocket, the engine and the orbit at Mars are fixed. Everything below is yours to change."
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
          {challenge ? null : <ChallengeOffer text={CHALLENGES.mars} busy={pending} onStart={() => load(late)} />}
          <DesignForm key={revision} challenge={challenge} initial={design} onEdit={() => setDirty(true)} submit={apply} pending={pending} />
        </aside>
        <div className={styles.results} id="flight-results" aria-busy={pending}>
          {dirty && <p role="status" className={styles.warning}>Inputs changed. Apply the new plan to update the results.</p>}
          {pending && <div className={styles.pending} role="status"><LoaderCircle className="spin" size={18} /> Computing transfer and budgets…</div>}
          {!pending && result?.error && <p className={styles.warning} role="alert">{result.error}</p>}
          {plan && result && (
            <>
              {challenge && plan.challenge ? <ChallengePanel text={CHALLENGES.mars} judgement={plan.challenge} before={result.last?.plan.challenge} tries={result.tries} helped={helped && ONE_WAY} busy={pending}
                changes={result.last ? changesBetween(result.last.request, result.request) : []} onSolution={() => load(rescue, true)} onLeave={() => load({ ...rehearsal })} /> : null}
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
                select={(day) => { setHelped(false); setDesign({ ...design, selected_arrival_date: day }); }} />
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
  challenge: boolean;
  initial: MissionDesign;
  onEdit: () => void;
  submit: (event: FormEvent<HTMLFormElement>) => void;
  pending: boolean;
};

function DesignForm({ challenge, initial, onEdit, submit, pending }: FormProps) {
  const [capture, setCapture] = useState(initial.capture_altitude_km !== null);
  function field(label: string, name: Exclude<keyof MissionDesign, "challenge">, unit: string, min: number, max: number) {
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
        {challenge ? null : dateField("Earth departure", "departure_date")}
        <div className={styles.pair}>{dateField("Earliest arrival", "arrival_start_date")}{dateField("Latest arrival", "arrival_end_date")}</div>
        <small>Up to 31 dates, 30–1,500 days after launch.</small>
        {challenge ? null : <div className={styles.pair}>
          {field("Parking orbit", "parking_altitude_km", "km", 150, 100000)}
          {field("C₃ limit", "c3_limit_km2_s2", "km²/s²", 0, 100000)}
        </div>}
      </fieldset>
      <fieldset>
        <legend>02 &nbsp; Spacecraft</legend>
        <div className={styles.pair}>
          {field("Dry mass", "dry_mass_kg", "kg", 0.01, 1e8)}
          {field("Propellant", "propellant_kg", "kg", 0, 1e8)}
        </div>
        {challenge ? null : field("Specific impulse", "specific_impulse_s", "s", 1, 10000)}
      </fieldset>
      {challenge ? null : <fieldset>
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
      </fieldset>}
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
      <details>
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

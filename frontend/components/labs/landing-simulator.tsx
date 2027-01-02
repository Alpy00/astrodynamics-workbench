"use client";

import { Check, Pause, Play, RotateCcw, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { ChallengeOffer, ChallengePanel, leaveChallenge, useChallengeAsked } from "@/components/challenge";
import { Choice, plain } from "@/components/lab";
import { LineChart, useWidth } from "@/components/line-chart";
import { calculate } from "@/lib/api";
import { CHALLENGES, type Judgement } from "@/lib/challenges";
import { groundAt, paintLanding, wantedView, type FlightState, type Ground, type View } from "@/lib/lander-view";

interface CheckRow { label: string; value: number; limit: number; unit: string; passed: boolean; advice: string }
interface Verdict { outcome: "landed" | "damaged" | "crashed"; checks: CheckRow[]; distance_from_site_m: number; on_site: boolean; fuel_left_kg: number; elapsed_s: number }
type Status = "flying" | "landed" | "damaged" | "crashed" | "away";
interface Setup {
  state: FlightState; lander: { fuel_kg: number; dry_mass_kg: number; max_thrust_n: number; min_throttle: number };
  ground: Ground; limits: { vertical_m_s: number; horizontal_m_s: number; tilt_deg: number };
  example: { fuel_used_kg: number; path: { downrange_m: number[]; height_m: number[] } }; frame: string; notices: string[];
}
interface Step { state: FlightState; status: Status; verdict: Verdict | null; track: (FlightState & { throttle: number })[]; fuel_kg: number;
  challenge?: { contact: boolean; earth_above_horizon_deg: number; silence_s: number; helped_s: number; judgement: Judgement | null } }
type Side = "near" | "far";
/** The part of “Land near Shackleton” that is decided before the flight. */
interface Approach { start_utc: string; side: Side }
interface Month { utc: string[]; touchdown_deg: number[]; start_deg: Record<Side, number[]>; clearance_deg: number; start_distance_km: number; start_height_km: number; frame: string; notices: string[] }
type Scenario = "final" | "approach" | "orbit";
type Craft = "robotic" | "crewed";

const SCENARIOS: Record<Scenario, { name: string; text: string }> = {
  final: { name: "Last minute", text: "350 m above the ground, drifting toward the pad. The best place to start." },
  approach: { name: "Approach", text: "2.3 km up and moving at 150 m/s. You must brake and find the pad." },
  orbit: { name: "From orbit", text: "15 km up at 1,690 m/s. About nine minutes of flying, or less with fast time." },
};
const CRAFT: Record<Craft, string> = { robotic: "Robot lander", crewed: "Crew lander" };
const SPEEDS = [1, 5, 20];
/** Below this height above the ground, time runs at normal speed. */
const CALM_HEIGHT_M = 400;
/** In the challenge the reader takes over at 500 m, so the page slows down earlier and says so. */
const HAND_OVER = { calm: 1000, call: 800, hands: 500 };
const SIDES: Record<Side, string> = { near: "Near side", far: "Far side" };
const dayText = (utc: string) => new Date(utc).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
const KEYS: Record<string, string> = { ArrowUp: "more", w: "more", ArrowDown: "less", s: "less", ArrowLeft: "left", a: "left", ArrowRight: "right", d: "right", x: "cut" };

interface Panel { state: FlightState; above: number; throttle: number; fuel: number }

/** Interpolates between the computed 0.1 s samples. */
function flightAt(track: Step["track"], clock: number): Step["track"][number] {
  let index = track.length - 1;
  while (index > 0 && track[index].elapsed_s > clock) index -= 1;
  const a = track[index], b = track[Math.min(track.length - 1, index + 1)];
  const share = b.elapsed_s > a.elapsed_s ? Math.min(1, (clock - a.elapsed_s) / (b.elapsed_s - a.elapsed_s)) : 0;
  const mix = (key: keyof FlightState) => a[key] + share * (b[key] - a[key]);
  return { downrange_m: mix("downrange_m"), height_m: mix("height_m"), horizontal_m_s: mix("horizontal_m_s"), vertical_m_s: mix("vertical_m_s"), tilt_deg: mix("tilt_deg"), mass_kg: mix("mass_kg"), elapsed_s: mix("elapsed_s"), throttle: a.throttle };
}

function verdictText(status: Status, verdict: Verdict | null): [string, string] {
  if (status === "away") return ["You left the Moon behind", "The lander climbed out of the area. Use less engine and let gravity bring you down."];
  if (status === "crashed") return ["The lander is lost", "Look at the red lines below. They show what was too much."];
  if (status === "damaged") return ["Down, but damaged", "Something was over its limit, but not by much. The lines below show what."];
  return verdict?.on_site ? ["You landed on the pad", "Soft, upright and in the right place."] : ["A safe landing in the wrong place", `The pad is ${plain(verdict?.distance_from_site_m)} m away.`];
}

/** Acts for as long as it is pressed, with a finger, a mouse or the Enter key. */
function HoldButton({ label, onHold, children }: { label: string; onHold: (down: boolean) => void; children: string }) {
  return <button type="button" aria-label={label} onContextMenu={(event) => event.preventDefault()}
    onPointerDown={(event) => { event.currentTarget.setPointerCapture(event.pointerId); onHold(true); }} onPointerUp={() => onHold(false)} onPointerCancel={() => onHold(false)}
    onKeyDown={(event) => { if (event.key === "Enter") onHold(true); }} onKeyUp={(event) => { if (event.key === "Enter") onHold(false); }} onBlur={() => onHold(false)}>{children}</button>;
}

function Flight({ setup, scenario, craft, approach, inView = true, onJudged }: { setup: Setup; scenario: Scenario; craft: Craft; approach?: Approach; /** Whether the Earth is above the horizon at the start. */ inView?: boolean; onJudged?: (judgement: Judgement) => void }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [box, width] = useWidth<HTMLDivElement>();
  const height = Math.round(Math.max(330, Math.min(560, width * 0.52)));
  const first = useMemo<Panel>(() => ({ state: setup.state, above: setup.state.height_m - groundAt(setup.ground, setup.state.downrange_m), throttle: 0, fuel: setup.lander.fuel_kg }), [setup]);
  const [panel, setPanel] = useState(first);
  const [mode, setMode] = useState<"ready" | "flying" | "paused" | "done">("ready");
  const [ending, setEnding] = useState<{ status: Status; verdict: Verdict | null; judgement?: Judgement | null } | null>(null);
  const [earth, setEarth] = useState<Step["challenge"] | null>(null);
  const [throttle, setThrottle] = useState(0);
  const [auto, setAuto] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [trail, setTrail] = useState<[number, number][]>([]);
  const [error, setError] = useState<string | null>(null);
  // Time (s) an answer takes. It is short on this computer and longer from a server far away.
  const lead = useRef(0);
  const controls = useRef({ throttle: 0, left: false, right: false, more: false, less: false, auto: false, speed: 1 });
  const sim = useRef<{ track: Step["track"]; clock: number; end: Step | null; busy: boolean; view: View | null; run: number; silence_s: number; helped_s: number; hidden: boolean; told: boolean; marks: [number, number, number][] }>({ track: [{ ...setup.state, throttle: 0 }], clock: 0, end: null, busy: false, view: null, run: 0, silence_s: 0, helped_s: 0, hidden: !inView, told: false, marks: [[0, 0, 0]] });

  const throttleTo = useCallback((value: number) => {
    // The engine burns steadily only above its lowest setting.
    const next = value < 0.04 ? 0 : Math.min(1, Math.max(setup.lander.min_throttle, value));
    controls.current.throttle = next;
    setThrottle(next);
  }, [setup]);
  const takeOver = useCallback(() => { if (controls.current.auto) { controls.current.auto = false; setAuto(false); } }, []);

  const reset = useCallback(() => {
    sim.current = { track: [{ ...setup.state, throttle: 0 }], clock: 0, end: null, busy: false, view: null, run: sim.current.run + 1, silence_s: 0, helped_s: 0, hidden: !inView, told: false, marks: [[0, 0, 0]] };
    Object.assign(controls.current, { throttle: 0, left: false, right: false, more: false, less: false, auto: false });
    setPanel(first); setThrottle(0); setAuto(false); setEnding(null); setEarth(null); setTrail([]); setError(null); setMode("ready");
  }, [first, setup, inView]);
  function start(withAutopilot: boolean) {
    if (mode === "done") reset();
    controls.current.auto = withAutopilot;
    setAuto(withAutopilot);
    setMode("flying");
  }

  // Keyboard: held keys act for as long as they are down.
  useEffect(() => {
    if (mode !== "flying" && mode !== "paused") return;
    const press = (event: KeyboardEvent, down: boolean) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      if (event.key === " " && down && !event.repeat && !(event.target instanceof HTMLButtonElement)) { event.preventDefault(); setMode((now) => now === "flying" ? "paused" : "flying"); return; }
      const name = KEYS[event.key.length === 1 ? event.key.toLowerCase() : event.key];
      if (!name) return;
      event.preventDefault();
      if (down) takeOver();
      if (name === "cut") { if (down) throttleTo(0); return; }
      controls.current[name as "left" | "right" | "more" | "less"] = down;
    };
    const down = (event: KeyboardEvent) => press(event, true), up = (event: KeyboardEvent) => press(event, false);
    const release = () => Object.assign(controls.current, { left: false, right: false, more: false, less: false });
    window.addEventListener("keydown", down); window.addEventListener("keyup", up); window.addEventListener("blur", release);
    return () => { window.removeEventListener("keydown", down); window.removeEventListener("keyup", up); window.removeEventListener("blur", release); release(); };
  }, [mode, takeOver, throttleTo]);

  useEffect(() => {
    const element = canvas.current;
    const ctx = element?.getContext("2d");
    if (!element || !ctx || !width) return;
    const ratio = Math.min(2, window.devicePixelRatio || 1);
    element.width = width * ratio; element.height = height * ratio;
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    const accent = getComputedStyle(element).getPropertyValue("--pad").trim() || "#ffd166";
    let request = 0, previous = performance.now(), shown = 0;

    const ask = (seconds: number) => {
      const { track, run, silence_s, helped_s } = sim.current;
      const from: FlightState & { throttle?: number } = { ...track[track.length - 1] };
      delete from.throttle;
      const hold = controls.current;
      sim.current.busy = true;
      const asked = performance.now();
      const order = { state: from, vehicle: craft, throttle: hold.throttle, turn: Number(hold.right) - Number(hold.left), seconds, autopilot: hold.auto };
      (approach ? calculate<Step>("landing-simulator/shackleton/step", { ...order, ...approach, silence_s, helped_s }) : calculate<Step>("landing-simulator/step", order)).then((step) => {
        // Follow the slowest recent answer at once, and faster ones gradually.
        const lag = Math.min(1, (performance.now() - asked) / 1000);
        lead.current = Math.max(lag, lead.current * 0.95 + lag * 0.05);
        if (run !== sim.current.run) return;
        // Keep a short tail so that drawing can look a little way back.
        sim.current.track = [...track.slice(-40), ...step.track.slice(1)];
        if (step.challenge) { sim.current.silence_s = step.challenge.silence_s; sim.current.helped_s = step.challenge.helped_s; sim.current.hidden = !step.challenge.contact; setEarth(step.challenge); }
        sim.current.marks = [...sim.current.marks.slice(-3), [step.track[step.track.length - 1].elapsed_s, sim.current.silence_s, sim.current.helped_s]];
        if (step.status !== "flying") sim.current.end = step;
        sim.current.busy = false;
      }, (reason: Error) => {
        if (run !== sim.current.run) return;
        sim.current.busy = false;
        setError(reason.message);
        setMode("paused");
      });
    };
    // What was worked out ahead for a faster clock would answer the controls seconds late, so it is thrown away.
    const forget = () => {
      const { current } = sim;
      const next = current.track.findIndex((item) => item.elapsed_s >= current.clock);
      if (next < 1 || next === current.track.length - 1 && !current.busy) return;
      const time = current.track[next].elapsed_s, after = current.marks.findIndex(([at]) => at >= time);
      if (after > 0) {
        const [[start, silence, helped], [end, silenceLater, helpedLater]] = [current.marks[after - 1], current.marks[after]];
        const share = end > start ? (time - start) / (end - start) : 1;
        current.silence_s = silence + (silenceLater - silence) * share;
        current.helped_s = helped + (helpedLater - helped) * share;
        current.marks = [...current.marks.slice(0, after), [time, current.silence_s, current.helped_s]];
      }
      current.track = current.track.slice(0, next + 1);
      current.end = null;
      current.busy = false;
      current.run += 1;
    };
    let earlier = 0;
    const loop = (now: number) => {
      const elapsed = Math.min(100, Math.max(0, now - previous)) / 1000;
      previous = now;
      const { current } = sim;
      const hold = controls.current;
      const here = flightAt(current.track, current.clock);
      const above = here.height_m - groundAt(setup.ground, here.downrange_m);
      const pace = above < (approach ? HAND_OVER.calm : CALM_HEIGHT_M) ? 1 : hold.speed;
      if (mode === "flying" && pace < earlier) forget();
      earlier = pace;
      const last = current.track[current.track.length - 1];
      if (mode === "flying") {
        if (hold.more !== hold.less) throttleTo(hold.throttle + (hold.more ? 1 : -1) * elapsed * 0.75 + (hold.more && hold.throttle === 0 ? 0.04 : 0));
        current.clock = Math.min(last.elapsed_s, current.clock + elapsed * pace);
        if (!current.end && !current.busy && last.elapsed_s - current.clock < Math.max(0.14, lead.current * 1.3) * pace) ask(Math.min(10, Math.max(0.15, lead.current * 1.3) * pace));
        if (current.end && !current.told && current.clock >= last.elapsed_s - 1e-6) { current.told = true; const judgement = current.end.challenge?.judgement; setEnding({ status: current.end.status, verdict: current.end.verdict, judgement }); setMode("done"); if (judgement) onJudged?.(judgement); }
      }
      const wanted = wantedView(here, setup.ground, width, height);
      const ease = current.view ? 1 - Math.exp(-elapsed * 2.6) : 1;
      current.view = current.view ? { metres: current.view.metres + (wanted.metres - current.view.metres) * ease, x: current.view.x + (wanted.x - current.view.x) * Math.max(ease, Math.min(1, elapsed * pace)) } : wanted;
      const over = mode === "done" || current.end !== null && current.clock >= last.elapsed_s - 1e-6;
      paintLanding(ctx, width, height, here, over ? 0 : here.throttle, setup.ground, current.view, { crewed: craft === "crewed", accent, broken: over && current.end?.status === "crashed", time: now, earth: !current.hidden });
      if (now - shown > 80) {
        shown = now;
        setPanel({ state: here, above: Math.max(0, above), throttle: here.throttle, fuel: Math.max(0, here.mass_kg - setup.lander.dry_mass_kg) });
        if (mode === "flying") setTrail((old) => {
          const end = old[old.length - 1];
          return end && Math.hypot(end[0] - here.downrange_m, end[1] - here.height_m) < setup.state.height_m / 160 ? old : [...old, [here.downrange_m, here.height_m]];
        });
        if (hold.auto && mode === "flying") { hold.throttle = here.throttle; setThrottle(here.throttle); }
        if (pace !== hold.speed && mode === "flying") { hold.speed = 1; setSpeed(1); }
      }
      request = requestAnimationFrame(loop);
    };
    request = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(request);
  }, [width, height, mode, setup, craft, throttleTo, approach, onJudged]);

  const { limits, example } = setup;
  const { state, above } = panel;
  const chart = useMemo(() => {
    const from = setup.state.downrange_m, top = setup.state.height_m * 1.08;
    const point = (x: number, y: number) => `${(12 + (x - from) / (-from * 1.08) * 236).toFixed(1)} ${(88 - y / top * 78).toFixed(1)}`;
    return { point, plan: `M${example.path.downrange_m.map((x, index) => point(x, example.path.height_m[index])).join("L")}` };
  }, [setup, example]);
  const press = (name: "left" | "right", down: boolean) => { if (down) takeOver(); controls.current[name] = down; };
  const words = !ending ? null : ending.judgement?.passed ? ["You landed near Shackleton", "Safe, close enough, by hand, and the Earth saw all of it."] : verdictText(ending.status, ending.verdict);
  const call = approach && auto && mode === "flying" && above < HAND_OVER.call;
  const meters: [string, string, string, boolean | null][] = [
    ["Height", `${plain(above, above < 20 ? 1 : 0)}`, "m", null],
    [state.vertical_m_s > 0.05 ? "Climbing" : "Falling", plain(Math.abs(state.vertical_m_s), 1), "m/s", -state.vertical_m_s <= limits.vertical_m_s],
    ["Sideways", plain(Math.abs(state.horizontal_m_s), 1), `m/s ${Math.abs(state.horizontal_m_s) < 0.05 ? "" : state.horizontal_m_s > 0 ? "→" : "←"}`, Math.abs(state.horizontal_m_s) <= limits.horizontal_m_s],
    ["Tilt", plain(state.tilt_deg), "°", Math.abs(state.tilt_deg) <= limits.tilt_deg],
    ...(approach ? [["Earth", earth?.contact ?? inView ? "In view" : "Hidden", earth && earth.silence_s > 0 ? `${plain(earth.silence_s)} s lost` : "", earth?.contact ?? inView] as [string, string, string, boolean | null]] : []),
    ["To the pad", plain(Math.abs(state.downrange_m) / (Math.abs(state.downrange_m) > 9999 ? 1000 : 1)), `${Math.abs(state.downrange_m) > 9999 ? "km" : "m"} ${Math.abs(state.downrange_m) < 1 ? "" : state.downrange_m < 0 ? "→" : "←"}`, null],
  ];
  return (
    <div className="sim">
      <section className="stage">
        <div className="sim-view" ref={box} style={{ height }}>
          <canvas ref={canvas} style={{ width, height }} role="img" aria-label={`Lander ${plain(above)} metres above the ground`} />
          <dl className="sim-meters" data-all={approach ? "" : undefined}>{meters.map(([name, value, unit, good]) => <div key={name} data-good={good ?? undefined}><dt>{name}</dt><dd>{value} <small>{unit}</small></dd></div>)}</dl>
          {call ? <p className="sim-call" role="alert">{above > HAND_OVER.hands ? "Take over now. Any engine or tilt control ends the autopilot." : "The autopilot is flying the part that you should fly."}</p> : null}
          {mode === "ready" ? <div className="sim-card"><h2>{approach ? "Ready above the Moon" : SCENARIOS[scenario].name}</h2><p>{approach ? "Let the autopilot brake first, with fast time if you like. The page slows down 1,000 m above the ground, and you take over before 500 m." : SCENARIOS[scenario].text}</p>
            <div>{approach ? <><button type="button" className="button" onClick={() => start(true)}>Start with the autopilot</button><button type="button" className="button secondary" onClick={() => start(false)}>Fly all of it yourself</button></>
              : <><button type="button" className="button" onClick={() => start(false)}>Fly it yourself</button><button type="button" className="button secondary" onClick={() => start(true)}>Watch the autopilot</button></>}</div>
            <p className="sim-keys"><kbd>↑</kbd> <kbd>↓</kbd> engine <kbd>←</kbd> <kbd>→</kbd> tilt <kbd>X</kbd> engine off <kbd>Space</kbd> pause</p></div> : null}
          {mode === "done" && words ? <div className="sim-card" role="status" data-outcome={ending!.status}><h2>{words[0]}</h2><p>{words[1]}</p>
            {ending!.judgement && !ending!.judgement.passed ? <p>{ending!.judgement.conditions.filter((item) => item.passed).length} of {ending!.judgement.conditions.length} conditions of the challenge are met. The list above the flight shows them all.</p> : null}
            {ending!.verdict ? <ul>{ending!.verdict.checks.filter((row) => !approach || !row.passed).map((row) => <li key={row.label} data-passed={row.passed}>{row.passed ? <Check size={17} aria-label="Good" /> : <X size={17} aria-label="Too much" />}<span>{row.label}<strong>{plain(row.value, 1)} {row.unit}</strong><small>limit {plain(row.limit, 1)} {row.unit}{row.passed ? "" : `. ${row.advice}`}</small></span></li>)}</ul> : null}
            {ending!.verdict ? <p>Fuel left: {plain(ending!.verdict.fuel_left_kg)} kg. The autopilot has {plain(setup.lander.fuel_kg - example.fuel_used_kg)} kg left on this flight.</p> : null}
            <div><button type="button" className="button" onClick={() => start(Boolean(approach))}>Fly again</button>{approach ? null : <button type="button" className="button secondary" onClick={() => start(true)}>Watch the autopilot</button>}</div></div> : null}
        </div>
        <div className="sim-controls">
          <div className="sim-buttons">
            <button type="button" className="scene-button" disabled={mode === "ready" || mode === "done"} onClick={() => setMode(mode === "flying" ? "paused" : "flying")} aria-label={mode === "flying" ? "Pause" : "Continue"}>{mode === "flying" ? <Pause size={18} /> : <Play size={18} />}</button>
            <button type="button" className="scene-button" onClick={reset} aria-label="Start again"><RotateCcw size={17} /></button>
            <Choice label="Time" value={String(speed)} options={SPEEDS.map((value) => [String(value), `${value}×`] as const)} onChange={(value) => { controls.current.speed = Number(value); setSpeed(Number(value)); }} />
          </div>
          <label className="sim-throttle"><span>Engine <output>{plain(throttle * 100)}%</output></span>
            <input type="range" min={0} max={1} step={0.01} value={throttle} onChange={(event) => { takeOver(); throttleTo(Number(event.target.value)); }} /></label>
          <div className="sim-buttons sim-hold">
            <HoldButton label="Tilt left" onHold={(down) => press("left", down)}>◀ Tilt</HoldButton><HoldButton label="Tilt right" onHold={(down) => press("right", down)}>Tilt ▶</HoldButton>
            <button type="button" onClick={() => { takeOver(); throttleTo(0); }}>Engine off</button>
            <button type="button" aria-pressed={auto} disabled={mode === "done"} onClick={() => { controls.current.auto = !auto; setAuto(!auto); }}>Autopilot</button>
          </div>
        </div>
        {error ? <p className="sim-error" role="alert">{error}</p> : null}
      </section>
      <div className="sim-side">
        <section className="stage sim-profile"><header><h2>Path from the side</h2></header>
          <svg viewBox="0 0 260 100" role="img" aria-label="Your path compared with the autopilot">
            <path d="M8 88H252" className="sim-ground" /><path d={chart.plan} className="sim-plan" />
            {trail.length > 1 ? <path d={`M${trail.map(([x, y]) => chart.point(x, y)).join("L")}`} className="sim-trail" /> : null}
            {(() => { const [cx, cy] = chart.point(state.downrange_m, state.height_m).split(" "); return <circle cx={cx} cy={cy} r={3.4} className="sim-now" />; })()}
          </svg>
          <div className="stage-caption"><div className="scene-legend"><span><i style={{ borderTopColor: "#cfec92" }} />This flight</span><span><i style={{ borderTopColor: "#6db7ee" }} />Autopilot’s plan</span></div></div></section>
        <section className="stage sim-fuel"><header><h2>Fuel</h2><strong>{plain(panel.fuel)} kg</strong></header>
          <div role="meter" aria-label="Fuel" aria-valuemin={0} aria-valuemax={setup.lander.fuel_kg} aria-valuenow={Math.round(panel.fuel)}><i style={{ width: `${panel.fuel / setup.lander.fuel_kg * 100}%` }} data-low={panel.fuel < setup.lander.fuel_kg * 0.2 || undefined} /></div>
          <p>The autopilot uses {plain(example.fuel_used_kg)} of {plain(setup.lander.fuel_kg)} kg.</p></section>
        <section className="sim-tips"><h2>How to get down</h2><ul><li>Lean against your sideways motion. To stop moving right, tilt left and push.</li><li>Fall slower as you get lower: about 10 m/s at 100 m, 3 m/s at 30 m, then 1 or 2.</li><li>Be upright before you touch the ground.</li></ul></section>
      </div>
    </div>
  );
}

const FIRST_TRY = { index: 32, side: "far" as Side }, GOOD_TRY = { index: 128, side: "near" as Side };

/** “Land near Shackleton”: choose the day and the side, then fly. Counts the tries and compares the last two. */
function Shackleton({ onLeave }: { onLeave: () => void }) {
  const [month, setMonth] = useState<Month | null>(null), [setups, setSetups] = useState<Partial<Record<Craft, Setup>>>({}), [error, setError] = useState<string | null>(null);
  const [plan, setPlan] = useState({ ...FIRST_TRY, craft: "robotic" as Craft });
  const [log, setLog] = useState<{ tries: number; judgement: Judgement; plan: typeof plan; last?: { judgement: Judgement; plan: typeof plan } } | null>(null);
  const [hinted, setHinted] = useState(false);
  const setup = setups[plan.craft];
  useEffect(() => {
    let active = true;
    calculate<Month>("landing-simulator/shackleton", {}).then((answer) => { if (active) setMonth(answer); }, (reason: Error) => { if (active) setError(reason.message); });
    return () => { active = false; };
  }, []);
  useEffect(() => {
    if (setup) return;
    let active = true;
    calculate<Setup>("landing-simulator/prepare", { scenario: "orbit", vehicle: plan.craft }).then(
      (answer) => { if (active) setSetups((old) => ({ ...old, [plan.craft]: answer })); }, (reason: Error) => { if (active) setError(reason.message); });
    return () => { active = false; };
  }, [plan.craft, setup]);
  const start_utc = month?.utc[plan.index];
  const approach = useMemo(() => start_utc ? { start_utc, side: plan.side } : undefined, [start_utc, plan.side]);
  const judged = useCallback((judgement: Judgement) => setLog((old) => ({ tries: (old?.tries ?? 0) + 1, judgement, plan, last: old ?? undefined })), [plan]);
  const days = useMemo(() => month?.utc.map((_, index) => index * 28 / (month.utc.length - 1)) ?? [], [month]);
  const series = useMemo(() => month ? [{ name: "At the start, 15 km up", values: month.start_deg[plan.side], slot: 2 as const }, { name: "At the landing site", values: month.touchdown_deg, slot: 3 as const }] : [], [month, plan.side]);
  const limits = useMemo(() => month ? [{ value: month.clearance_deg, label: `Needed: ${month.clearance_deg}°` }] : [], [month]);
  const nameDay = useCallback((day: number) => month ? new Date(Date.parse(month.utc[0]) + day * 864e5).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" }) : "", [month]);
  const changes = !log?.last || !month ? [] : ([
    ["Day", dayText(month.utc[log.last.plan.index]), dayText(month.utc[log.plan.index])], ["Side", SIDES[log.last.plan.side], SIDES[log.plan.side]], ["Lander", CRAFT[log.last.plan.craft], CRAFT[log.plan.craft]],
  ] as const).filter(([, from, to]) => from !== to).map(([name, from, to]) => `${name} ${from} → ${to}`);
  if (error) return <div className="error-banner lab-error" role="alert">{error}</div>;
  if (!month || !start_utc) return <div className="panel lab-loading" role="status"><div className="orbit-loader"><i /><i /></div><h2>Looking for the Earth</h2></div>;
  return <div className="simulator">
    <ChallengePanel text={CHALLENGES.shackleton} judgement={log?.judgement ?? null} before={log?.last?.judgement} changes={changes} tries={log?.tries ?? 0}
      helped={hinted && "Solved, with a hint for the day and the side"} solution="Show a good day and side" onSolution={() => { setHinted(true); setPlan({ ...plan, ...GOOD_TRY }); }} onLeave={onLeave} />
    <section className="panel shackleton-plan">
      <div>
        <h2>Plan the descent</h2>
        <label><span>Landing day <output>{dayText(start_utc)}, {start_utc.slice(11, 16)} UTC</output></span>
          <input type="range" min={0} max={month.utc.length - 1} step={1} value={plan.index} aria-valuetext={`${dayText(start_utc)}, ${start_utc.slice(11, 16)} UTC`} onChange={(event) => setPlan({ ...plan, index: Number(event.target.value) })} /></label>
        <div className="shackleton-choice"><span>Come in over the</span><Choice label="Come in over the" value={plan.side} options={(Object.keys(SIDES) as Side[]).map((item) => [item, SIDES[item]] as const)} onChange={(side) => setPlan({ ...plan, side })} /></div>
        <div className="shackleton-choice"><span>Lander</span><Choice label="Lander" value={plan.craft} options={(Object.keys(CRAFT) as Craft[]).map((item) => [item, CRAFT[item]] as const)} onChange={(craft) => setPlan({ ...plan, craft })} /></div>
        <p>A new plan starts a new flight.</p>
      </div>
      <div><h3>How high does the Earth stand above the horizon?</h3>
        <LineChart title="Height of the Earth above the horizon" x={days} series={series} xLabel="Day" unit="°" cursor={days[plan.index]} limits={limits} zero height={230} formatX={nameDay} digits={1} /></div>
    </section>
    {setup ? <Flight key={`${plan.craft}-${plan.index}-${plan.side}`} setup={setup} scenario="orbit" craft={plan.craft} approach={approach} inView={month.start_deg[plan.side][plan.index] >= month.clearance_deg} onJudged={judged} /> : <div className="panel lab-loading" role="status"><div className="orbit-loader"><i /><i /></div><h2>Preparing the lander</h2></div>}
    {setup ? <details className="panel lab-model"><summary>Model limits and reference frame</summary><p>{month.frame} {setup.frame}</p><ul>{[...month.notices, ...setup.notices].map((notice) => <li key={notice}>{notice}</li>)}</ul></details> : null}
  </div>;
}

export function LandingSimulator() {
  const asked = useChallengeAsked();
  return <FreeOrChallenge key={String(asked)} asked={asked} />;
}

function FreeOrChallenge({ asked }: { asked: boolean }) {
  const [challenge, setChallenge] = useState(asked);
  return challenge ? <Shackleton onLeave={() => { leaveChallenge(); setChallenge(false); }} /> : <><FreeFlight /><ChallengeOffer text={CHALLENGES.shackleton} onStart={() => setChallenge(true)} /></>;
}

function FreeFlight() {
  const [scenario, setScenario] = useState<Scenario>("final");
  const [craft, setCraft] = useState<Craft>("robotic");
  const [done, setDone] = useState<{ key: string; setup?: Setup; error?: string } | null>(null);
  const key = `${scenario}-${craft}`;
  useEffect(() => {
    let active = true;
    calculate<Setup>("landing-simulator/prepare", { scenario, vehicle: craft }).then(
      (setup) => { if (active) setDone({ key: `${scenario}-${craft}`, setup }); },
      (reason: Error) => { if (active) setDone({ key: `${scenario}-${craft}`, error: reason.message }); },
    );
    return () => { active = false; };
  }, [scenario, craft]);
  const ready = done?.key === key ? done : null;
  return (
    <div className="simulator">
      <div className="sim-setup">
        <Choice label="Starting point" value={scenario} options={(Object.keys(SCENARIOS) as Scenario[]).map((item) => [item, SCENARIOS[item].name] as const)} onChange={setScenario} />
        <Choice label="Lander" value={craft} options={(Object.keys(CRAFT) as Craft[]).map((item) => [item, CRAFT[item]] as const)} onChange={setCraft} />
      </div>
      {ready?.error ? <div className="error-banner lab-error" role="alert">{ready.error}</div> : null}
      {ready?.setup ? <><Flight key={key} setup={ready.setup} scenario={scenario} craft={craft} />
        <details className="panel lab-model"><summary>Model limits and reference frame</summary><p>{ready.setup.frame}</p><ul>{ready.setup.notices.map((notice) => <li key={notice}>{notice}</li>)}</ul></details></>
        : ready ? null : <div className="panel lab-loading" role="status"><div className="orbit-loader"><i /><i /></div><h2>Preparing the lander</h2></div>}
    </div>
  );
}

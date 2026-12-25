"use client";

import { Check, Pause, Play, RotateCcw, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { Choice, plain } from "@/components/lab";
import { useWidth } from "@/components/line-chart";
import { calculate } from "@/lib/api";
import { groundAt, paintLanding, wantedView, type FlightState, type Ground, type View } from "@/lib/lander-view";

interface CheckRow { label: string; value: number; limit: number; unit: string; passed: boolean; advice: string }
interface Verdict { outcome: "landed" | "damaged" | "crashed"; checks: CheckRow[]; distance_from_site_m: number; on_site: boolean; fuel_left_kg: number; elapsed_s: number }
type Status = "flying" | "landed" | "damaged" | "crashed" | "away";
interface Setup {
  state: FlightState; lander: { fuel_kg: number; dry_mass_kg: number; max_thrust_n: number; min_throttle: number };
  ground: Ground; limits: { vertical_m_s: number; horizontal_m_s: number; tilt_deg: number };
  example: { fuel_used_kg: number; path: { downrange_m: number[]; height_m: number[] } }; frame: string; notices: string[];
}
interface Step { state: FlightState; status: Status; verdict: Verdict | null; track: (FlightState & { throttle: number })[]; fuel_kg: number }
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

function Flight({ setup, scenario, craft }: { setup: Setup; scenario: Scenario; craft: Craft }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [box, width] = useWidth<HTMLDivElement>();
  const height = Math.round(Math.max(330, Math.min(560, width * 0.52)));
  const first = useMemo<Panel>(() => ({ state: setup.state, above: setup.state.height_m - groundAt(setup.ground, setup.state.downrange_m), throttle: 0, fuel: setup.lander.fuel_kg }), [setup]);
  const [panel, setPanel] = useState(first);
  const [mode, setMode] = useState<"ready" | "flying" | "paused" | "done">("ready");
  const [ending, setEnding] = useState<{ status: Status; verdict: Verdict | null } | null>(null);
  const [throttle, setThrottle] = useState(0);
  const [auto, setAuto] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [trail, setTrail] = useState<[number, number][]>([]);
  const [error, setError] = useState<string | null>(null);
  const controls = useRef({ throttle: 0, left: false, right: false, more: false, less: false, auto: false, speed: 1 });
  const sim = useRef<{ track: Step["track"]; clock: number; end: Step | null; busy: boolean; view: View | null; run: number }>({ track: [{ ...setup.state, throttle: 0 }], clock: 0, end: null, busy: false, view: null, run: 0 });

  const throttleTo = useCallback((value: number) => {
    // The engine burns steadily only above its lowest setting.
    const next = value < 0.04 ? 0 : Math.min(1, Math.max(setup.lander.min_throttle, value));
    controls.current.throttle = next;
    setThrottle(next);
  }, [setup]);
  const takeOver = useCallback(() => { if (controls.current.auto) { controls.current.auto = false; setAuto(false); } }, []);

  const reset = useCallback(() => {
    sim.current = { track: [{ ...setup.state, throttle: 0 }], clock: 0, end: null, busy: false, view: null, run: sim.current.run + 1 };
    Object.assign(controls.current, { throttle: 0, left: false, right: false, more: false, less: false, auto: false });
    setPanel(first); setThrottle(0); setAuto(false); setEnding(null); setTrail([]); setError(null); setMode("ready");
  }, [first, setup]);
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
      const { track, run } = sim.current;
      const from: FlightState & { throttle?: number } = { ...track[track.length - 1] };
      delete from.throttle;
      const hold = controls.current;
      sim.current.busy = true;
      calculate<Step>("landing-simulator/step", { state: from, vehicle: craft, throttle: hold.throttle, turn: Number(hold.right) - Number(hold.left), seconds, autopilot: hold.auto }).then((step) => {
        if (run !== sim.current.run) return;
        // Keep a short tail so that drawing can look a little way back.
        sim.current.track = [...track.slice(-40), ...step.track.slice(1)];
        if (step.status !== "flying") sim.current.end = step;
        sim.current.busy = false;
      }, (reason: Error) => {
        if (run !== sim.current.run) return;
        sim.current.busy = false;
        setError(reason.message);
        setMode("paused");
      });
    };
    const loop = (now: number) => {
      const elapsed = Math.min(100, Math.max(0, now - previous)) / 1000;
      previous = now;
      const { current } = sim;
      const hold = controls.current;
      const last = current.track[current.track.length - 1];
      const here = flightAt(current.track, current.clock);
      const above = here.height_m - groundAt(setup.ground, here.downrange_m);
      const pace = above < CALM_HEIGHT_M ? 1 : hold.speed;
      if (mode === "flying") {
        if (hold.more !== hold.less) throttleTo(hold.throttle + (hold.more ? 1 : -1) * elapsed * 0.75 + (hold.more && hold.throttle === 0 ? 0.04 : 0));
        current.clock = Math.min(last.elapsed_s, current.clock + elapsed * pace);
        if (!current.end && !current.busy && last.elapsed_s - current.clock < 0.14 * pace) ask(0.15 * pace);
        if (current.end && current.clock >= last.elapsed_s - 1e-6) { setEnding({ status: current.end.status, verdict: current.end.verdict }); setMode("done"); }
      }
      const wanted = wantedView(here, setup.ground, width, height);
      const ease = current.view ? 1 - Math.exp(-elapsed * 2.6) : 1;
      current.view = current.view ? { metres: current.view.metres + (wanted.metres - current.view.metres) * ease, x: current.view.x + (wanted.x - current.view.x) * Math.max(ease, Math.min(1, elapsed * pace)) } : wanted;
      const over = mode === "done" || current.end !== null && current.clock >= last.elapsed_s - 1e-6;
      paintLanding(ctx, width, height, here, over ? 0 : here.throttle, setup.ground, current.view, { crewed: craft === "crewed", accent, broken: over && current.end?.status === "crashed", time: now });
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
  }, [width, height, mode, setup, craft, throttleTo]);

  const { limits, example } = setup;
  const { state, above } = panel;
  const chart = useMemo(() => {
    const from = setup.state.downrange_m, top = setup.state.height_m * 1.08;
    const point = (x: number, y: number) => `${(12 + (x - from) / (-from * 1.08) * 236).toFixed(1)} ${(88 - y / top * 78).toFixed(1)}`;
    return { point, plan: `M${example.path.downrange_m.map((x, index) => point(x, example.path.height_m[index])).join("L")}` };
  }, [setup, example]);
  const press = (name: "left" | "right", down: boolean) => { if (down) takeOver(); controls.current[name] = down; };
  const words = ending ? verdictText(ending.status, ending.verdict) : null;
  const meters: [string, string, string, boolean | null][] = [
    ["Height", `${plain(above, above < 20 ? 1 : 0)}`, "m", null],
    [state.vertical_m_s > 0.05 ? "Climbing" : "Falling", plain(Math.abs(state.vertical_m_s), 1), "m/s", -state.vertical_m_s <= limits.vertical_m_s],
    ["Sideways", plain(Math.abs(state.horizontal_m_s), 1), `m/s ${Math.abs(state.horizontal_m_s) < 0.05 ? "" : state.horizontal_m_s > 0 ? "→" : "←"}`, Math.abs(state.horizontal_m_s) <= limits.horizontal_m_s],
    ["Tilt", plain(state.tilt_deg), "°", Math.abs(state.tilt_deg) <= limits.tilt_deg],
    ["To the pad", plain(Math.abs(state.downrange_m) / (Math.abs(state.downrange_m) > 9999 ? 1000 : 1)), `${Math.abs(state.downrange_m) > 9999 ? "km" : "m"} ${Math.abs(state.downrange_m) < 1 ? "" : state.downrange_m < 0 ? "→" : "←"}`, null],
  ];
  return (
    <div className="sim">
      <section className="stage">
        <div className="sim-view" ref={box} style={{ height }}>
          <canvas ref={canvas} style={{ width, height }} role="img" aria-label={`Lander ${plain(above)} metres above the ground`} />
          <dl className="sim-meters">{meters.map(([name, value, unit, good]) => <div key={name} data-good={good ?? undefined}><dt>{name}</dt><dd>{value} <small>{unit}</small></dd></div>)}</dl>
          {mode === "ready" ? <div className="sim-card"><h2>{SCENARIOS[scenario].name}</h2><p>{SCENARIOS[scenario].text}</p>
            <div><button type="button" className="button" onClick={() => start(false)}>Fly it yourself</button><button type="button" className="button secondary" onClick={() => start(true)}>Watch the autopilot</button></div>
            <p className="sim-keys"><kbd>↑</kbd> <kbd>↓</kbd> engine <kbd>←</kbd> <kbd>→</kbd> tilt <kbd>X</kbd> engine off <kbd>Space</kbd> pause</p></div> : null}
          {mode === "done" && words ? <div className="sim-card" role="status" data-outcome={ending!.status}><h2>{words[0]}</h2><p>{words[1]}</p>
            {ending!.verdict ? <ul>{ending!.verdict.checks.map((row) => <li key={row.label} data-passed={row.passed}>{row.passed ? <Check size={17} aria-label="Good" /> : <X size={17} aria-label="Too much" />}<span>{row.label}<strong>{plain(row.value, 1)} {row.unit}</strong><small>limit {plain(row.limit, 1)} {row.unit}{row.passed ? "" : `. ${row.advice}`}</small></span></li>)}</ul> : null}
            {ending!.verdict ? <p>Fuel left: {plain(ending!.verdict.fuel_left_kg)} kg. The autopilot has {plain(setup.lander.fuel_kg - example.fuel_used_kg)} kg left on this flight.</p> : null}
            <div><button type="button" className="button" onClick={() => start(false)}>Fly again</button><button type="button" className="button secondary" onClick={() => start(true)}>Watch the autopilot</button></div></div> : null}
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

export function LandingSimulator() {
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

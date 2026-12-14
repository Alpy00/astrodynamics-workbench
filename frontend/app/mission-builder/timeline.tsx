import { useEffect, useRef, useState } from "react";
import { CircleAlert, CircleCheck, Pause, Play, RotateCcw } from "lucide-react";
import type { MissionDesign, MissionPlan } from "@/lib/api";
import styles from "./mission.module.css";

export function displayDate(day: string, year = true) {
  return new Date(day.slice(0, 10) + "T12:00:00Z").toLocaleDateString("en-GB", {
    day: "numeric", month: "short", year: year ? "numeric" : undefined, timeZone: "UTC",
  });
}

type Point = [number, number];

// Orthographic display only. Input positions remain in Sun-centred ICRS-parallel axes.
function drawScene(ctx: CanvasRenderingContext2D, width: number, height: number, plan: MissionPlan, frame: number, xy: boolean) {
  const { trajectory, reference_path_km } = plan;
  const project = ([x, y, z]: number[]): Point => xy
    ? [x, -y]
    : [0.703 * x + 0.653 * y + 0.283 * z, -(0.221 * x - 0.577 * y + 0.786 * z)];
  const ship = trajectory.spacecraft.positions_km.map(project);
  const earth = trajectory.earth.positions_km.map(project);
  const mars = trajectory.mars.positions_km.map(project);
  const reference = reference_path_km?.map(project) ?? [];
  const points: Point[] = [[0, 0], ...ship, ...earth, ...mars, ...reference];
  const xs = points.map(p => p[0]);
  const ys = points.map(p => p[1]);
  const [left, right, top, bottom] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const scale = Math.min((width - (width < 520 ? 58 : 124)) / (right - left), (height - 68) / (bottom - top));
  const screen = ([x, y]: Point): Point => [
    width / 2 + (x - (left + right) / 2) * scale,
    height / 2 + (y - (top + bottom) / 2) * scale,
  ];
  ctx.clearRect(0, 0, width, height);
  function path(track: Point[], color: string, stroke = 1, dash: number[] = []) {
    ctx.beginPath();
    ctx.setLineDash(dash);
    track.forEach((p, index) => {
      const [x, y] = screen(p);
      if (index === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.strokeStyle = color;
    ctx.lineWidth = stroke;
    ctx.stroke();
    ctx.setLineDash([]);
  }
  function circle(x: number, y: number, radius: number, color: string | CanvasGradient, ring = false) {
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, 2 * Math.PI);
    if (ring) {
      ctx.lineWidth = 1.3;
      ctx.strokeStyle = color;
      ctx.stroke();
    } else {
      ctx.fillStyle = color;
      ctx.fill();
    }
  }
  function body(point: Point, radius: number, color: string, label: string) {
    const [x, y] = screen(point);
    const light = ctx.createRadialGradient(x - radius * 0.3, y - radius * 0.4, 0, x, y, radius);
    light.addColorStop(0, "#fffbea");
    light.addColorStop(0.45, color);
    light.addColorStop(1, label === "Sun" ? "#ffaf46" : "#18252c");
    ctx.shadowColor = color;
    ctx.shadowBlur = radius * 1.5;
    circle(x, y, radius, light);
    ctx.shadowBlur = 0;
    ctx.textAlign = "center";
    ctx.font = "500 12px Helvetica Neue, Arial, sans-serif";
    ctx.fillStyle = color;
    ctx.fillText(label, x, y + radius + 18);
  }

  path(earth, "#76bbef80", 1.2);
  path(mars, "#ed987985", 1.2);
  if (reference.length) path(reference, "#d5c6aa90", 1.35, [5, 5]);
  path(ship, "#cdec9280", 1.8);
  ctx.shadowColor = "#cede8a99";
  ctx.shadowBlur = 7;
  path(ship.slice(0, frame + 1), "#d6fb92", 2.6);
  ctx.shadowBlur = 0;
  const [sx, sy] = screen([0, 0]);
  const glow = ctx.createRadialGradient(sx, sy, 0, sx, sy, 84);
  glow.addColorStop(0, "#fbb35340");
  glow.addColorStop(1, "#fbb35300");
  circle(sx, sy, 84, glow);
  body([0, 0], 10, "#ffd180", "Sun");
  for (const end of [ship[0], ship[ship.length - 1]]) circle(...screen(end), 4, "#cdec92", true);
  body(earth[frame], 8, "#92cfff", "Earth");
  body(mars[frame], 7, "#ff9f78", "Mars");
  const [x, y] = screen(ship[frame]);
  circle(x, y, 12, "#d5fa97", true);
  if (frame > 0 && frame < ship.length - 1) {
    circle(x, y, 5, "#d5fa97");
    circle(x, y, 2, "#132116");
  }
}

function OrbitScene({ plan, frame, xy }: { plan: MissionPlan; frame: number; xy: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const el = canvas.current;
    const ctx = el?.getContext("2d");
    if (!el || !ctx) return;
    const paint = () => {
      const { width, height } = el.getBoundingClientRect();
      if (!width || !height) return;
      const ratio = window.devicePixelRatio || 1;
      el.width = Math.round(width * ratio);
      el.height = Math.round(height * ratio);
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      drawScene(ctx, width, height, plan, frame, xy);
    };
    paint();
    const observer = new ResizeObserver(paint);
    observer.observe(el);
    return () => observer.disconnect();
  }, [plan, frame, xy]);
  return <canvas className={styles.scene} ref={canvas} role="img" aria-label="Sun-centred transfer, Earth and Mars at the selected time" />;
}

export function MissionTimeline({ plan, design }: { plan: MissionPlan; design: MissionDesign }) {
  const [frame, setFrame] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [xy, setXY] = useState(false);
  const { trajectory: track, selected } = plan;
  const last = track.epochs_utc.length - 1;
  const stamp = track.epochs_utc[frame];
  const arrival = design.capture_altitude_km === null ? "Mars flyby" : "Mars capture";
  const phases = [
    { name: "Earth injection", index: 0, detail: displayDate(track.departure_date) },
    { name: "Cruise", index: Math.floor(last / 2), detail: "Halfway in time" },
    { name: arrival, index: last, detail: displayDate(track.arrival_date) },
  ];
  const phase = frame === 0 ? 0 : frame === last ? 2 : 1;
  useEffect(() => {
    if (!playing) return;
    const timer = window.setTimeout(() => {
      setFrame(frame + 1);
      if (frame + 1 >= last) setPlaying(false);
    }, 85);
    return () => window.clearTimeout(timer);
  }, [playing, frame, last]);

  function seek(index: number) {
    setPlaying(false);
    setFrame(index);
  }
  function toggle() {
    if (frame === last) setFrame(0);
    setPlaying(!playing);
  }

  return (
    <section className={styles.timeline} data-arrival={track.arrival_date} data-fit={selected.fits_budgets}>
      <header className={styles.row}>
        <h2>Mission Timeline</h2>
        <span className={styles.verdict} role="status">{selected.fits_budgets
          ? <><CircleCheck size={16}/> Within both limits</>
          : <><CircleAlert size={16}/> {selected.c3_margin_km2_s2 < 0
            ? selected.delta_v_margin_km_s < 0 ? "C₃ and Δv over limit" : "C₃ over limit"
            : "Capture Δv over limit"}</>}</span>
      </header>
      <div className={styles.space}>
        <div className={styles.telemetry}>
          <div><small>{phases[phase].name} · UTC</small><time dateTime={stamp}>{displayDate(stamp)} · {stamp.slice(11, 19)}</time></div>
          <div><small>Elapsed</small>{track.elapsed_days[frame].toFixed(2)} d</div>
          <div><small>Heliocentric speed</small>{track.spacecraft_speed_km_s[frame].toFixed(3)} km/s</div>
          <div><small>Launch C₃</small>{track.c3_km2_s2.toFixed(4)} km²/s²</div>
        </div>
        <OrbitScene frame={frame} plan={plan} xy={xy} />
        <div className={styles.key}>
          <span>Transfer</span>
          {plan.reference_path_km && <span>To {displayDate(design.arrival_start_date, false)}</span>}
          <button onClick={() => setXY(!xy)} aria-label="Toggle projection" aria-pressed={xy}>
            {xy ? "ICRS X–Y" : "Oblique"} ↗
          </button>
        </div>
      </div>
      <div className={styles.transport}>
        <button aria-label={playing ? "Pause timeline" : "Play timeline"} onClick={toggle}>
          {playing ? <Pause size={15} fill="currentColor"/> : <Play size={15} fill="currentColor"/>}
        </button>
        <button aria-label="Restart timeline" onClick={() => seek(0)}><RotateCcw size={16}/></button>
        <input type="range" min={0} max={last} value={frame} aria-label="Mission time" aria-valuetext={stamp}
          onChange={event => seek(Number(event.target.value))} />
        <span>{track.tof_days} days</span>
      </div>
      <div className={styles.phases}>
        {phases.map(({ name, index, detail }, i) => (
          <button key={index} onClick={() => seek(index)} data-phase={i} aria-current={phase === i ? "step" : undefined}>
            <span>{name}</span><small>{detail}</small>
          </button>
        ))}
      </div>
    </section>
  );
}

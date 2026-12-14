import { useEffect, useState } from "react";
import { LoaderCircle, Pause, Play, RotateCcw } from "lucide-react";
import { compareCruise, type CruiseComparison, type TrajectoryData } from "@/lib/api";
import { displayDate } from "./timeline";
import styles from "./mission.module.css";

function km(value: number) {
  return value.toLocaleString("en-US", { maximumFractionDigits: value < 10 ? 3 : 0 }) + " km";
}

export function CruisePanel({ track }: { track: TrajectoryData }) {
  const [buffer, setBuffer] = useState(5);
  const [attempt, setAttempt] = useState(0);
  return (
    <section className={styles.timeline}>
      <header className={styles.row}>
        <div>
          <h2>Gravity during cruise</h2>
          <span>{displayDate(track.departure_date)} → {displayDate(track.arrival_date)}</span>
        </div>
        <label className={styles.cutoff}>Exclude at each end
          <select value={buffer} onChange={e => setBuffer(Number(e.target.value))}>
            <option value={5}>5 days</option><option value={10}>10 days</option>
          </select>
        </label>
      </header>
      <Comparison key={[track.departure_date, track.arrival_date, buffer, attempt].join("/")} departure={track.departure_date} tof={track.tof_days}
        buffer={buffer} retry={() => setAttempt(attempt + 1)} />
    </section>
  );
}

function Comparison({ departure, tof, buffer, retry }: { departure: string; tof: number; buffer: number; retry: () => void }) {
  const [data, setData] = useState<CruiseComparison>();
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    compareCruise(departure, tof, buffer).then(
      response => { if (active) setData(response); },
      (reason: Error) => { if (active) setError(reason.message); },
    );
    return () => { active = false; };
  }, [departure, tof, buffer]);
  if (error) return <div role="alert" className={styles.warning}>{error} <button className={styles.reset} onClick={retry}>Retry</button></div>;
  if (!data) return <div role="status" className={styles.pending}><LoaderCircle className="spin" size={17}/> Integrating the coast and matching the exit position…</div>;
  return <CruiseResults data={data} />;
}

const lime = "#cdec92";
const amber = "#ffa579";
const cyan = "#7ddde6";

function Chart({ data, index, orbit, velocity }: {
  data: CruiseComparison; index: number; orbit: boolean; velocity: boolean;
}) {
  const { baseline, uncorrected, corrected } = data;
  const metric = velocity ? "velocity_gap_km_s" : "position_gap_km";
  const series = [
    { arc: baseline, color: lime },
    { arc: uncorrected, color: amber },
    ...(corrected ? [{ arc: corrected, color: cyan }] : []),
  ];
  const maximum = Math.max(...series.flatMap(({ arc }) => arc[metric]), Number.EPSILON);
  const points = series.flatMap(({ arc }) => arc.positions_km);
  const xs = [0, ...points.map(p => p[0])];
  const ys = [0, ...points.map(p => p[1])];
  const x0 = Math.min(...xs), x1 = Math.max(...xs);
  const y0 = Math.min(...ys), y1 = Math.max(...ys);
  const scale = Math.min(700 / (x1 - x0), 230 / (y1 - y0));
  const project = ([x, y]: number[]) => [380 + (x - (x0 + x1) / 2) * scale, 135 - (y - (y0 + y1) / 2) * scale];
  const [sunX, sunY] = project([0, 0]);
  const xAt = (i: number) => 12 + i * 736 / (data.epochs_utc.length - 1);
  return (
    <div>
      <div className={styles.axis}>
        <span>{orbit ? "Sun-centred · ICRS X–Y · 3D separation below" : velocity ? "Velocity vector difference" : "Separation from two-body path"}</span>
        {!orbit && <span>{velocity ? maximum.toFixed(4) + " km/s" : km(maximum)}</span>}
      </div>
      <svg viewBox="0 0 760 270" className={styles.plot} role="img" aria-label={orbit ? "Projected cruise paths" : "Model differences over time"}>
        {!orbit && <>
          {[0,1,2,3,4].map(i => <line key={i} x1="12" x2="748" y1={16 + 59*i} y2={16 + 59*i} stroke="#35413e" strokeDasharray="4 5" />)}
          <line x1={xAt(index)} x2={xAt(index)} y1="8" y2="260" stroke="#829387" />
        </>}
        {orbit && <circle cx={sunX} cy={sunY} r="7" fill="#ffcf76" />}
        {series.map(({ arc, color }, s) => {
          const path = orbit ? arc.positions_km.map(project) : arc[metric].map((v, i) => [xAt(i), 252 - 236 * v / maximum]);
          const [x, y] = path[index];
          return (
            <g key={color}>
              <polyline points={path.map(p => p.join(",")).join(" ")} fill="none" stroke={color}
                strokeWidth={s === 0 && orbit ? 4 : 2.4} strokeDasharray={s === 2 ? "6 4" : undefined} />
              <circle cx={x} cy={y} r={orbit ? 9 - s * 2 : 5} stroke={color} strokeWidth="2.5" fill="#0d1715"/>
            </g>
          );
        })}
      </svg>
      <div className={styles.axis}>
        <span>{displayDate(data.epochs_utc[0])}</span>
        <span>{displayDate(data.epochs_utc[data.epochs_utc.length - 1])}</span>
      </div>
    </div>
  );
}

function CruiseResults({ data }: { data: CruiseComparison }) {
  const { baseline, uncorrected, corrected, epochs_utc: dates } = data;
  const last = dates.length - 1;
  const [index, setIndex] = useState(last);
  const [playing, setPlaying] = useState(false);
  const [view, setView] = useState("Position");
  useEffect(() => {
    if (!playing) return;
    const timer = window.setTimeout(() => {
      setIndex(index + 1);
      if (index + 1 >= last) setPlaying(false);
    }, 90);
    return () => window.clearTimeout(timer);
  }, [playing, index, last]);
  function seek(i: number) {
    setPlaying(false);
    setIndex(i);
  }
  const stamp = dates[index];
  const finalGap = uncorrected.position_gap_km[last];
  return (
    <div data-cruise-gap={finalGap} data-buffer={data.buffer_days}>
      <div className={styles.space}>
        <div className={styles.chartHead}>
          <div>{displayDate(stamp)} · {stamp.slice(11,19)} UTC</div>
          <div>{["Position", "Velocity", "Orbits"].map(name =>
            <button key={name} aria-pressed={name === view} onClick={() => setView(name)}>{name}</button>)}</div>
        </div>
        <Chart data={data} index={index} orbit={view === "Orbits"} velocity={view === "Velocity"} />
        <div className={styles.readings}>
          {[
            { arc: baseline, name: "Two-body", color: lime },
            { arc: uncorrected, name: "N-body", color: amber },
            ...(corrected ? [{ arc: corrected, name: "Retargeted", color: cyan }] : []),
          ].map(({ arc, name, color }) => (
            <div key={name} style={{color}}>{name}
              <strong>{view === "Velocity" ? arc.velocity_gap_km_s[index].toFixed(5) + " km/s"
                : arc.position_gap_km[index] > 0 && arc.position_gap_km[index] < 0.001 ? "< 0.001 km" : km(arc.position_gap_km[index])}</strong>
              <small>Speed {arc.speed_km_s[index].toFixed(4)} km/s</small>
            </div>
          ))}
        </div>
      </div>
      <div className={styles.transport}>
        <button aria-label={playing ? "Pause cruise" : "Play cruise"} onClick={() => {
          if (index === last) setIndex(0);
          setPlaying(!playing);
        }}>{playing ? <Pause size={15}/> : <Play size={15}/>}</button>
        <button aria-label="Restart cruise" onClick={() => seek(0)}><RotateCcw size={16}/></button>
        <input aria-label="Cruise time" type="range" value={index} min={0} max={last}
          aria-valuetext={stamp} onChange={e => seek(Number(e.target.value))} />
        <span>Day {data.elapsed_days[index].toFixed(2)}</span>
      </div>
      <div className={styles.findings}>
        <h2>At cruise exit · {displayDate(dates[last])}</h2>
        <p>Starting from the same position and velocity, the paths separate by <b>{km(finalGap)}</b> at this checkpoint.
          {data.without_earth_gap_km !== null && <> Removing only Earth’s gravity leaves <b>{km(data.without_earth_gap_km)}</b> of separation.</>}</p>
        <p>{corrected && data.entry_delta_v_km_s !== null && data.exit_delta_v_km_s !== null
          ? <>To rejoin the reference path, the model changes velocity by <b>{data.entry_delta_v_km_s.toFixed(5)} km/s</b> at entry and <b>{data.exit_delta_v_km_s.toFixed(5)} km/s</b> at exit. The chart ends just before the second impulse.</>
          : "No correction converged within 0.1 km. The uncorrected comparison remains available."}</p>
        <p>This is a cruise sensitivity test. It does not predict a Mars miss distance. Launch and capture budgets below still use the two-body model.</p>
        <details>
          <summary>Gravity sources and assumptions</summary>
          <p>Gravity sources include {data.bodies.map(name => name[0].toUpperCase() + name.slice(1)).join(", ")}. Astropy supplies the moving bodies at intervals of up to six hours. DOP853 includes the acceleration of the Sun. The spacecraft has negligible mass.</p>
          <p>The Lambert endpoints are planet centres. Excluding {data.buffer_days} TDB days at each end keeps gravity finite. Changing this interval changes the shared starting state and the exit epoch. UTC labels are rounded to seconds. Distances are 3D even in the X–Y projection.</p>
          <p>Velocity differences are magnitudes of vector differences. Retargeting uses an ideal entry impulse to match the reference exit position, then matches velocity. These impulses are outside the propellant budget.</p>
        </details>
      </div>
    </div>
  );
}

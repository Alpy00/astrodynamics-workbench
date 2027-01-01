"use client";

import { useEffect, useMemo, useRef, useState } from "react";

import { ExpandButton } from "@/components/expand-button";
import { OrbitFigure } from "@/components/figure";
import { ChartPanel, Choice, plain, Readout, Stats, type LabResultBase, type Stat } from "@/components/lab";
import { LineChart } from "@/components/line-chart";
import { PlaybackBar, usePlayback } from "@/components/playback";
import { EARTH_AT_MINUS_X, sampleAt, SpaceScene, type SceneMarker, type SceneMover } from "@/components/space-scene";
import { SurfaceMap } from "@/components/surface-map";
import { calculate } from "@/lib/api";
import { FIGURES } from "@/lib/figures";
import { ORBITS, SHELVES, type OrbitCard } from "@/lib/orbits";

interface Secular { days: number[]; node_deg: number[]; sun_deg: number[]; argument_deg: number[] }
interface Tide { days: number[]; eccentricity: number[]; argument_deg: number[]; lowest_altitude_km: number[]; impact_day: number | null }
interface Result extends LabResultBase {
  orbit: string; centre: "earth" | "moon"; days: number[]; inertial: number[][]; rotating: number[][];
  other_body: { name: string; inertial: number[][]; rotating: number[] } | null;
  /** Direction of the Moon's near side in the fixed view, for every sample. */
  moon_turn_deg: number[] | null;
  ground: { latitude_deg: number[]; longitude_deg: number[] } | null;
  facts: Record<"lowest_altitude_km" | "highest_altitude_km" | "slowest_km_s" | "fastest_km_s", number> & Record<"period_days" | "closest_to_moon_km" | "inclination_deg" | "eccentricity" | "node_drift_deg_day" | "perigee_drift_deg_day" | "error_growth", number | null>;
  drift: Secular | (Tide & { ordinary: Tide }) | null;
  model: string; reference_inclination_deg: number | null;
}

const CRAFT = "#cfec92";
const BODIES = {
  earth: { name: "Earth", radius: 6378.137, texture: "earth" as const, minimum: 4 },
  moon: { name: "Moon", radius: 1737.4, texture: "moon" as const, minimum: 4 },
};
function duration(days: number): string {
  if (days < 0.15) return `${plain(days * 1440, 0)} min`;
  return days < 2 ? `${plain(days * 24, 1)} h` : `${plain(days, 1)} days`;
}
const km = (value: number) => `${plain(value, 0)} km`;

function OrbitView({ data, card }: { data: Result; card: OrbitCard }) {
  const [view, setView] = useState(card.view);
  const play = usePlayback(data.days.length, { seconds: 16, loop: true });
  const index = play.index;
  // Only orbits around one world have a tilt. The others belong to the Earth and the Moon together.
  const three = data.facts.inclination_deg === null;
  const moonCentred = data.centre === "moon";
  const points = data[view];
  const scene = useMemo(() => {
    const other = data.other_body;
    const movers: SceneMover[] = [{ name: "Spacecraft", points, color: CRAFT, ship: true, label: false }];
    const markers: SceneMarker[] = [];
    const tracks = [{ name: card.name, points, color: CRAFT, width: 2.6, trail: true }];
    let fit = points;
    if (other && !(moonCentred && ["near-rectilinear", "l2-halo"].includes(data.orbit) && view === "rotating") && !(moonCentred && !three)) {
      const color = other.name === "Moon" ? "#c9cdd8" : "#6db7ee";
      if (view === "rotating") {
        movers.push({ name: other.name, points: [other.rotating], color, size: 7 });
        fit = [...points, other.rotating];
      } else if (data.orbit !== "near-rectilinear" && data.orbit !== "l2-halo") {
        movers.push({ name: other.name, points: other.inertial, color, size: 7 });
        fit = [...points, ...other.inertial];
      }
    }
    return { movers, markers, tracks, fit };
  }, [data, view, points, card.name, moonCentred, three]);
  const now = sampleAt(points, play.frame);
  const height = Math.hypot(...now) - BODIES[data.centre].radius;
  const turning = three || (data.other_body && !moonCentred) ? "Turning with the Moon" : moonCentred ? "Turning with the Earth–Moon line" : "From the turning ground";
  const { facts } = data, lasts = data.days.at(-1)!;
  // The Earth's turning is drawn for short flights only. During a month it would flicker.
  const angle = (view === "rotating" ? 0 : data.moon_turn_deg ? data.moon_turn_deg[index] : lasts < 1.1 ? 360.9856 * data.days[index] : 0) * Math.PI / 180;
  const rotation = moonCentred && view === "rotating" ? EARTH_AT_MINUS_X : [Math.cos(angle), -Math.sin(angle), 0, Math.sin(angle), Math.cos(angle), 0, 0, 0, 1];
  const stats: Stat[] = [
    facts.period_days === null ? { label: "One lap", value: "—", note: `It never closes exactly. Shown: ${duration(lasts)}` } : { label: "One lap", value: duration(facts.period_days) },
    { label: "Lowest height", value: plain(facts.lowest_altitude_km, 0), unit: "km", note: `${three ? "Fastest on the way" : "Fastest there"}: ${plain(facts.fastest_km_s, 2)} km/s` },
    { label: "Highest height", value: plain(facts.highest_altitude_km, 0), unit: "km", note: `${three ? "Slowest on the way" : "Slowest there"}: ${plain(facts.slowest_km_s, 2)} km/s` },
    facts.error_growth !== null
      ? { label: "Error growth per lap", value: plain(facts.error_growth, facts.error_growth < 10 ? 1 : 0), unit: "×", note: facts.error_growth < 1.5 ? "Small mistakes stay small." : "A small mistake is this many times larger one lap later." }
      : three ? { label: "Closest to the Moon", value: plain(facts.closest_to_moon_km ?? 0, 0), unit: "km", note: "Height above its ground" }
      : { label: "Inclination", value: plain(facts.inclination_deg ?? 0, 1), unit: "°", note: moonCentred || data.orbit === "lunar-resonant" ? "The tilt against the Moon’s orbit" : "The tilt against the equator" },
  ];
  return <>
    <section className="stage">
      <header><h2>{view === "inertial" ? "Seen from space, without turning" : turning}</h2>
        <Choice label="Point of view" value={view} options={[["inertial", "Fixed view"], ["rotating", "Turning view"]] as const} onChange={setView} /></header>
      <SpaceScene key={`${data.orbit}-${view}`} label={`${card.name} orbit`} frame={play.frame} tall tracks={scene.tracks} movers={scene.movers} markers={scene.markers} fit={scene.fit}
        body={{ ...BODIES[data.centre], rotation }} centerOnBody={!three && data.orbit !== "transfer"}
        azimuth={data.orbit === "near-rectilinear" ? -90 : undefined} elevation={["figure-eight", "distant-retrograde", "triangular", "lunar-resonant"].includes(data.orbit) ? 78 : data.orbit === "near-rectilinear" ? 6 : undefined}
        overlay={<Readout items={[["Height", km(height)], ["Time", duration(data.days[index])]]} />}
        note="Sizes and distances share one scale." />
      <PlaybackBar play={play} name="orbit" label={`${duration(data.days[index])} of ${duration(data.days.at(-1)!)}`} />
    </section>
    <Stats items={stats} />
    {data.ground ? <section className="stage"><header><h2>{moonCentred ? "The same flight, drawn on the Moon below" : "The same flight, drawn on the ground below"}</h2><ExpandButton /></header>
      <SurfaceMap body={data.centre} longitude={data.ground.longitude_deg} latitude={data.ground.latitude_deg} frame={play.frame} label={`Ground track of the ${card.name} orbit on the ${moonCentred ? "Moon" : "Earth"}`} />
      <div className="stage-caption"><p>{moonCentred ? "The side that faces the Earth is in the middle. The Moon turns slowly, so each lap lands close to the one before it. Map: NASA, LRO camera." : "The Earth turns under the orbit, and that shapes the line on the map. Map: NASA Blue Marble."}</p></div>
    </section> : null}
  </>;
}

function Experiment({ data, card, tilt, onTilt }: { data: Result; card: OrbitCard; tilt: number; onTilt: (value: number) => void }) {
  const drift = data.drift;
  if (!drift) return null;
  if ("ordinary" in drift) return (
    <ChartPanel title="Why this one is called frozen" note={`Both orbits start with the same size, shape and tilt. Only the direction of the low point differs. The other one hits the Moon after about ${plain(drift.ordinary.impact_day ?? 0, 0)} days.`}>
      <LineChart title="Lowest height above the Moon" x={drift.days} xLabel="Days" unit="km" zero
        series={[{ name: "Frozen orbit", values: drift.lowest_altitude_km }, { name: "Twin, turned by 45°", values: drift.days.map((day) => { const at = drift.ordinary.days.indexOf(day); return at < 0 ? null : drift.ordinary.lowest_altitude_km[at]; }), slot: 3 }]} />
    </ChartPanel>
  );
  const sun = data.orbit === "sun-synchronous";
  const node = sun || data.orbit === "station" || data.orbit === "quasi-zenith";
  const change = (values: number[]) => values.at(-1)! - values[0];
  const moved = change(node ? drift.node_deg : drift.argument_deg);
  const best = data.reference_inclination_deg ?? 0;
  return (
    <ChartPanel title="Change the tilt and wait a year"
      note={sun ? `After a year the orbit has turned by ${plain(moved, 0)}° and the Sun's direction by ${plain(change(drift.sun_deg), 0)}°.` : node ? `After a year the orbit has swung around by ${plain(moved, 0)}°.` : `After a year the highest point has moved ${plain(Math.abs(moved), 0)}° along the orbit.`}>
      <div className="tilt">
        <label htmlFor="tilt">Tilt of the orbit <output>{plain(tilt, 1)}°</output></label>
        <input id="tilt" type="range" min={card.adjust!.min} max={card.adjust!.max} step={0.1} value={tilt} onChange={(event) => onTilt(Number(event.target.value))} />
        <p>{card.adjust!.text}</p>
        <button type="button" className="button secondary" disabled={Math.abs(tilt - best) < 0.06} onClick={() => onTilt(best)}>Back to {plain(best, 1)}°</button>
      </div>
      <LineChart title="Slow change over a year" x={drift.days} xLabel="Days" unit="degrees"
        series={sun ? [{ name: "Direction the orbit faces", values: drift.node_deg }, { name: "Direction of the Sun", values: drift.sun_deg, slot: 2 }]
          : node ? [{ name: "Direction the orbit faces", values: drift.node_deg }] : [{ name: "Place of the low point along the orbit", values: drift.argument_deg }]} />
    </ChartPanel>
  );
}

export function OrbitGallery() {
  const [key, setKey] = useState("molniya");
  const [tilt, setTilt] = useState<number | null>(null);
  const [data, setData] = useState<Result | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const run = useRef(0);
  const stage = useRef<HTMLDivElement>(null);
  const card = ORBITS.find((orbit) => orbit.key === key)!;

  useEffect(() => {
    const id = ++run.current;
    const timer = window.setTimeout(() => {
      calculate<Result>("orbit-gallery/explore", { orbit: key, inclination_deg: tilt }).then(
        (result) => { if (id === run.current) { setData(result); setError(null); } },
        (reason: Error) => { if (id === run.current) setError(reason.message); },
      );
    }, tilt === null ? 0 : 160);
    return () => window.clearTimeout(timer);
  }, [key, tilt, attempt]);

  function pick(next: string) {
    setKey(next);
    setTilt(null);
    if (window.matchMedia("(max-width: 900px)").matches) stage.current?.scrollIntoView({ block: "start" });
  }
  const ready = data?.orbit === key;
  return (
    <div className="gallery">
      <div className="gallery-shelves">{SHELVES.map((shelf) => (
        <section key={shelf.name}><h2>{shelf.name}</h2><div>{shelf.orbits.map((orbit) => (
          <button type="button" key={orbit.key} aria-pressed={orbit.key === key} onClick={() => pick(orbit.key)}><OrbitFigure figure={FIGURES.orbits[orbit.key]} /><span>{orbit.name}</span></button>
        ))}</div></section>
      ))}</div>
      <div className="gallery-result" ref={stage} aria-busy={!ready}>
        <section className="story"><h2>{card.name}<small>{card.nickname}</small></h2>
          <dl><div><dt>Why it is useful</dt><dd>{card.why}</dd></div><div><dt>Who uses it</dt><dd>{card.used}</dd></div><div><dt>What to look for</dt><dd>{card.look}</dd></div></dl></section>
        {error ? <div className="error-banner lab-error" role="alert"><span>{error}</span> <button type="button" className="button secondary" onClick={() => { setError(null); setAttempt(attempt + 1); }}>Try again</button></div> : null}
        {ready ? <><OrbitView key={key} data={data} card={card} />
          <Experiment data={data} card={card} tilt={tilt ?? data.reference_inclination_deg ?? 0} onTilt={setTilt} />
          <details className="panel lab-model"><summary>Model limits and reference frame</summary><p>{data.frame}</p><ul>{data.notices.map((notice) => <li key={notice}>{notice}</li>)}</ul></details></>
          : error ? null : <div className="panel lab-loading" role="status"><div className="orbit-loader"><i /><i /></div><h2>Calculating the orbit</h2></div>}
      </div>
    </div>
  );
}

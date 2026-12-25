import { useMemo } from "react";
import { CircleAlert, CircleCheck } from "lucide-react";
import { Readout } from "@/components/lab";
import { PlaybackBar, usePlayback } from "@/components/playback";
import { SpaceScene } from "@/components/space-scene";
import type { MissionDesign, MissionPlan } from "@/lib/api";
import styles from "./mission.module.css";

export function displayDate(day: string, year = true) {
  return new Date(day.slice(0, 10) + "T12:00:00Z").toLocaleDateString("en-GB", {
    day: "numeric", month: "short", year: year ? "numeric" : undefined, timeZone: "UTC",
  });
}

export function MissionTimeline({ plan, design }: { plan: MissionPlan; design: MissionDesign }) {
  const { trajectory: track, selected } = plan;
  const last = track.epochs_utc.length - 1;
  const play = usePlayback(last + 1, { seconds: 22 });
  const frame = Math.min(last, Math.floor(play.frame));
  const stamp = track.epochs_utc[frame];
  const arrival = design.capture_altitude_km === null ? "Mars flyby" : "Mars capture";
  const phases = [
    { name: "Earth injection", index: 0, detail: displayDate(track.departure_date) },
    { name: "Cruise", index: Math.floor(last / 2), detail: "Halfway in time" },
    { name: arrival, index: last, detail: displayDate(track.arrival_date) },
  ];
  const phase = frame === 0 ? 0 : frame === last ? 2 : 1;
  const scene = useMemo(() => ({
    tracks: [
      { name: "Earth’s path", points: track.earth.positions_km, color: "#76bbef", width: 1.4 },
      { name: "Mars’s path", points: track.mars.positions_km, color: "#ed9879", width: 1.4 },
      ...(plan.reference_path_km ? [{ name: `Arriving ${displayDate(design.arrival_start_date, false)}`, points: plan.reference_path_km, color: "#d5c6aa", width: 1.3, dash: [5, 5] }] : []),
      { name: "Transfer", points: track.spacecraft.positions_km, color: "#cdec92", width: 2.4, trail: true },
    ],
    movers: [
      { name: "Earth", points: track.earth.positions_km, color: "#92cfff", size: 7 },
      { name: "Mars", points: track.mars.positions_km, color: "#ff9f78", size: 6 },
      { name: "Spacecraft", points: track.spacecraft.positions_km, color: "#d6fb92", ship: true },
    ],
    markers: [track.spacecraft.positions_km[0], track.spacecraft.positions_km[last]].map((at, index) => ({ name: index ? "Arrival" : "Departure", at, color: "#cdec92", shape: "ring" as const, label: false })),
  }), [track, plan.reference_path_km, design.arrival_start_date, last]);

  return (
    <section className="stage" data-arrival={track.arrival_date} data-fit={selected.fits_budgets}>
      <header>
        <h2>Mission Timeline</h2>
        <span className={styles.verdict} data-fit={selected.fits_budgets} role="status">{selected.fits_budgets
          ? <><CircleCheck size={16}/> Within both limits</>
          : <><CircleAlert size={16}/> {selected.c3_margin_km2_s2 < 0
            ? selected.delta_v_margin_km_s < 0 ? "C₃ and Δv over limit" : "C₃ over limit"
            : "Capture Δv over limit"}</>}</span>
      </header>
      <SpaceScene label="Sun-centred transfer from the Earth to Mars" frame={play.frame} tall elevation={48} azimuth={-70}
        body={{ name: "Sun", radius: 695700, texture: "sun", glow: "#ffc861", minimum: 9 }} centerOnBody
        tracks={scene.tracks} movers={scene.movers} markers={scene.markers}
        overlay={<Readout items={[
          [`${phases[phase].name} · UTC`, <time key="t" dateTime={stamp}>{displayDate(stamp)} · {stamp.slice(11, 16)}</time>],
          ["Time since launch", `${track.elapsed_days[frame].toFixed(0)} days`],
          ["Speed around the Sun", `${track.spacecraft_speed_km_s[frame].toFixed(2)} km/s`],
          ["Launch energy C₃", `${track.c3_km2_s2.toFixed(2)} km²/s²`],
        ]} />}
        note="The Sun and the planets are drawn larger than life until you zoom in on them." />
      <PlaybackBar play={play} name="timeline" label={`Day ${track.elapsed_days[frame].toFixed(0)} of ${track.tof_days}`} />
      <div className={styles.phases}>
        {phases.map(({ name, index, detail }, i) => (
          <button key={index} onClick={() => play.seek(index)} data-phase={i} aria-current={phase === i ? "step" : undefined}>
            <span>{name}</span><small>{detail}</small>
          </button>
        ))}
      </div>
    </section>
  );
}

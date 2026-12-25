"use client";

import { ChevronsLeft, ChevronsRight, Pause, Play, Repeat, RotateCcw } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";

const SPEEDS = [0.1, 0.25, 0.5, 1, 2, 4, 8];

export interface Playback {
  /** Fractional sample index: the scene interpolates between API samples. */
  frame: number;
  index: number;
  last: number;
  playing: boolean;
  speed: number;
  loop: boolean;
  toggle: () => void;
  seek: (frame: number) => void;
  setSpeed: (speed: number) => void;
  setLoop: (loop: boolean) => void;
}

const NO_HOLDS: number[] = [];

/** `holds` are frames where playback pauses briefly, for example at a burn. Pass a stable array. */
export function usePlayback(count: number, { seconds = 12, loop: repeats = false, start = 0, auto = true, holds = NO_HOLDS } = {}): Playback {
  const last = Math.max(0, count - 1);
  const [frame, setFrame] = useState(start);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [loop, setLoop] = useState(repeats);
  const position = useRef(start);

  useEffect(() => {
    if (!auto || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const timer = window.setTimeout(() => setPlaying(true), 500);
    return () => window.clearTimeout(timer);
  }, [auto]);

  useEffect(() => {
    if (!playing || last === 0) return;
    let request = 0;
    let previous = performance.now();
    let resume = holds.includes(position.current) ? previous + 1500 / speed : 0;
    const tick = (now: number) => {
      if (now < resume) {
        previous = now;
        request = requestAnimationFrame(tick);
        return;
      }
      // The first frame can be stamped before this effect ran. Cap the step so a background tab resumes where it paused.
      const next = position.current + Math.max(0, Math.min(now - previous, 100)) / 1000 / seconds * last * speed;
      previous = now;
      const hold = holds.find((frame) => frame > position.current && frame <= next && frame < last);
      if (hold !== undefined) {
        resume = now + 1500 / speed;
        position.current = hold;
        setFrame(hold);
        request = requestAnimationFrame(tick);
        return;
      }
      if (next >= last && !loop) {
        position.current = last;
        setFrame(last);
        setPlaying(false);
        return;
      }
      position.current = next >= last ? next - last : next;
      setFrame(position.current);
      request = requestAnimationFrame(tick);
    };
    request = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(request);
  }, [playing, last, loop, seconds, speed, holds]);

  const seek = useCallback((next: number) => {
    position.current = next;
    setPlaying(false);
    setFrame(next);
  }, []);
  const toggle = useCallback(() => {
    if (!playing && position.current >= last) {
      position.current = 0;
      setFrame(0);
    }
    setPlaying(!playing);
  }, [last, playing]);
  return { frame, index: Math.round(frame), last, playing, speed, loop, toggle, seek, setSpeed, setLoop };
}

export function PlaybackBar({ play, label, name = "animation", events = [] }: {
  play: Playback; label: string; name?: string; events?: { frame: number; label: string }[];
}) {
  const bar = useRef<HTMLDivElement>(null);
  const { toggle, speed } = play;
  useEffect(() => {
    // The space bar works while the view has the focus, as in a video player.
    const stage = bar.current?.closest<HTMLElement>(".stage");
    const key = (event: KeyboardEvent) => {
      if (event.key !== " " || !(event.target instanceof HTMLCanvasElement)) return;
      event.preventDefault();
      toggle();
    };
    stage?.addEventListener("keydown", key);
    return () => stage?.removeEventListener("keydown", key);
  }, [toggle]);
  const step = SPEEDS.indexOf(speed);
  return (
    <div className="playback" ref={bar}>
      <button type="button" className="play-button" onClick={play.toggle} aria-label={`${play.playing ? "Pause" : "Play"} ${name}`}>
        {play.playing ? <Pause size={18} fill="currentColor" /> : <Play size={18} fill="currentColor" />}
      </button>
      <button type="button" className="scene-button" onClick={() => play.seek(0)} aria-label={`Restart ${name}`} title="Back to start"><RotateCcw size={15} /></button>
      <div className="playback-track">
        <input type="range" min={0} max={play.last} step="any" value={play.frame} aria-label={`${name} time`} aria-valuetext={label}
          onKeyDown={(event) => {
            const step = event.key === "ArrowRight" || event.key === "ArrowUp" ? 1 : event.key === "ArrowLeft" || event.key === "ArrowDown" ? -1 : 0;
            if (!step) return;
            event.preventDefault();
            play.seek(Math.max(0, Math.min(play.last, Math.round(play.frame) + step * Math.max(1, Math.round(play.last / 100)))));
          }}
          onChange={(event) => play.seek(Number(event.target.value))} />
        {events.map((event) => (
          <button type="button" key={`${event.frame}-${event.label}`} className="playback-event" title={event.label} aria-label={`Go to ${event.label}`}
            style={{ left: `calc(8px + (100% - 16px) * ${event.frame / Math.max(1, play.last)})` }} onClick={() => play.seek(event.frame)} />
        ))}
      </div>
      <output className="playback-label">{label}</output>
      <div className="playback-speed" role="group" aria-label="Playback speed">
        <button type="button" onClick={() => play.setSpeed(SPEEDS[step - 1])} disabled={step <= 0} aria-label="Slower" title="Slower"><ChevronsLeft size={17} /></button>
        <select value={speed} onChange={(event) => play.setSpeed(Number(event.target.value))} aria-label="Speed" title="Playback speed">
          {SPEEDS.map((value) => <option key={value} value={value}>{value}×</option>)}
        </select>
        <button type="button" onClick={() => play.setSpeed(SPEEDS[step + 1])} disabled={step >= SPEEDS.length - 1} aria-label="Faster" title="Faster"><ChevronsRight size={17} /></button>
      </div>
      <button type="button" className="scene-button playback-loop" onClick={() => play.setLoop(!play.loop)} aria-pressed={play.loop} aria-label="Repeat" title="Repeat"><Repeat size={15} /></button>
    </div>
  );
}

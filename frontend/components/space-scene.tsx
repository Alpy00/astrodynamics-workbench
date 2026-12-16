"use client";

import { Box, Minus, Plus, ScanLine } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";

import type { BodyTextureKind } from "@/lib/body-presets";
import { paintSphere, prepareEarth, type Camera } from "@/lib/sphere";

type Vec = number[];
export interface SceneTrack {
  name: string; points: Vec[]; color: string; width?: number; dash?: number[];
  /** Dim the whole path and brighten the part already flown. */
  trail?: boolean;
  /** Optional color per sample, for example sunlight or throttle. */
  colors?: string[];
  legend?: boolean;
}
export interface SceneMover { name: string; points: Vec[]; color: string; size?: number; ship?: boolean; label?: boolean }
export interface SceneMarker { name: string; at: Vec; color: string; shape?: "dot" | "ring" | "diamond" | "flash"; label?: boolean }
export interface SceneArrow { from: Vec; to: Vec; color: string; label?: string }
export interface SceneBody {
  name: string; radius: number; texture: BodyTextureKind; light?: Vec; glow?: string;
  /** Smallest drawn radius in pixels. Used when true scale would be invisible. */
  minimum?: number; rings?: boolean;
}
export interface SpaceSceneProps {
  label: string; frame?: number; tracks?: SceneTrack[]; movers?: SceneMover[]; markers?: SceneMarker[]; arrows?: SceneArrow[];
  body?: SceneBody; fit?: Vec[]; centerOnBody?: boolean; azimuth?: number; elevation?: number; tall?: boolean;
  overlay?: ReactNode; note?: ReactNode; top?: boolean; unit?: "km" | "m";
}

const STARS = Array.from({ length: 230 }, (_, index) => {
  const z = 1 - 2 * (index + 0.5) / 230;
  const angle = index * Math.PI * (3 - Math.sqrt(5)) + (index * 37 % 17) / 6;
  const ring = Math.sqrt(1 - z * z);
  return [ring * Math.cos(angle), ring * Math.sin(angle), z, index % 23 === 0 ? 1.7 : index % 5 === 0 ? 1.15 : 0.75];
});
const AU = 149597870.7;

function cameraFor(azimuth: number, elevation: number): Camera {
  const [a, e] = [azimuth, elevation].map((value) => value * Math.PI / 180);
  return {
    right: [-Math.sin(a), Math.cos(a), 0],
    up: [-Math.sin(e) * Math.cos(a), -Math.sin(e) * Math.sin(a), Math.cos(e)],
    toward: [Math.cos(e) * Math.cos(a), Math.cos(e) * Math.sin(a), Math.sin(e)],
  };
}
const dot = (a: Vec, b: Vec) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/** Interpolate between neighbouring API samples for smooth motion. */
export function sampleAt(points: Vec[], frame: number): Vec {
  const index = Math.max(0, Math.min(points.length - 1, Math.floor(frame)));
  const next = points[Math.min(points.length - 1, index + 1)];
  const mix = Math.max(0, frame - index);
  return points[index].map((value, axis) => value + (next[axis] - value) * mix);
}

function scaleLabel(distance: number, unit: "km" | "m"): string {
  if (distance >= AU * 0.09) return `${Number((distance / AU).toPrecision(2))} au`;
  if (unit === "m" && distance < 1) return `${Math.round(distance * 1000)} m`;
  return `${distance.toLocaleString("en-US")} km`;
}

interface Painter { scene: SpaceSceneProps; azimuth: number; elevation: number; zoom: number }
interface SphereCache { key: string; canvas: HTMLCanvasElement }

function paint(ctx: CanvasRenderingContext2D, width: number, height: number, ratio: number, { scene, azimuth, elevation, zoom }: Painter, bounds: { center: Vec; radius: number }, sphere: SphereCache) {
  const { tracks = [], movers = [], markers = [], arrows = [], body, frame = 0, unit = "km" } = scene;
  const camera = cameraFor(azimuth, elevation);
  const scale = Math.min(width * 0.62, height) / 2 * 0.88 / bounds.radius * zoom;
  const project = (point: Vec): [number, number, number] => {
    const p = [point[0] - bounds.center[0], point[1] - bounds.center[1], point[2] - bounds.center[2]];
    return [width / 2 + dot(p, camera.right) * scale, height / 2 - dot(p, camera.up) * scale, dot(point, camera.toward)];
  };
  ctx.clearRect(0, 0, width, height);
  for (const [x, y, z, size] of STARS) {
    const star = [x, y, z];
    if (dot(star, camera.toward) > 0) continue;
    ctx.globalAlpha = size > 1.5 ? 0.85 : size > 1 ? 0.5 : 0.3;
    ctx.fillStyle = "#dcebf5";
    ctx.beginPath();
    ctx.arc(width / 2 + dot(star, camera.right) * width * 0.6, height / 2 - dot(star, camera.up) * width * 0.6, size, 0, 7);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  const projected = tracks.map((track) => track.points.map(project));
  function stroke(points: [number, number, number][], color: string, size: number, opacity: number, front: boolean | null, dash: number[] = []) {
    ctx.beginPath();
    let open = false;
    for (let index = 1; index < points.length; index += 1) {
      const [a, b] = [points[index - 1], points[index]];
      if (front !== null && (a[2] + b[2] >= 0) !== front) { open = false; continue; }
      if (!open) ctx.moveTo(a[0], a[1]);
      ctx.lineTo(b[0], b[1]);
      open = true;
    }
    ctx.setLineDash(dash);
    ctx.strokeStyle = color;
    ctx.globalAlpha = opacity;
    ctx.lineWidth = size;
    ctx.stroke();
    ctx.globalAlpha = 1;
    ctx.setLineDash([]);
  }
  function drawTracks(front: boolean | null) {
    tracks.forEach((track, number) => {
      const points = projected[number];
      const size = track.width ?? 2;
      if (track.colors) {
        let begin = 0;
        for (let index = 1; index <= points.length; index += 1) {
          if (index < points.length && track.colors[index] === track.colors[begin]) continue;
          stroke(points.slice(Math.max(0, begin - 1), index), track.colors[begin], size, track.trail ? 0.5 : 0.95, front);
          begin = index;
        }
      } else {
        stroke(points, track.color, size, track.trail ? 0.36 : track.dash ? 0.75 : 0.9, front, track.dash);
      }
      if (track.trail && frame > 0) {
        const flown = points.slice(0, Math.floor(frame) + 1);
        flown.push(project(sampleAt(track.points, frame)));
        stroke(flown, track.color, size + 6, 0.13, front);
        if (!track.colors) stroke(flown, track.color, size + 0.9, 1, front);
        else {
          let begin = 0;
          for (let index = 1; index <= flown.length; index += 1) {
            if (index < flown.length && track.colors[index] === track.colors[begin]) continue;
            stroke(flown.slice(Math.max(0, begin - 1), index), track.colors[begin], size + 1.4, 1, front);
            begin = index;
          }
        }
      }
    });
  }

  const occupied: number[][] = [];
  function label(text: string, x: number, y: number, gap: number, color: string) {
    ctx.font = "600 12.5px 'Helvetica Neue', Arial, sans-serif";
    const size = ctx.measureText(text).width;
    const places = [[x + gap, y + 4], [x - gap - size, y + 4], [x - size / 2, y - gap - 4], [x - size / 2, y + gap + 13], [x + gap, y - gap - 6], [x + gap, y + gap + 14]];
    const free = places.find(([left, base]) => left > 4 && left + size < width - 4 && base > 14 && base < height - 6
      && !occupied.some(([l, t, r, b]) => left < r && left + size > l && base - 12 < b && base + 4 > t)) ?? null;
    if (!free) return;
    occupied.push([free[0] - 4, free[1] - 13, free[0] + size + 4, free[1] + 5]);
    ctx.lineWidth = 4;
    ctx.strokeStyle = "#080d0bdd";
    ctx.strokeText(text, free[0], free[1]);
    ctx.fillStyle = color;
    ctx.fillText(text, free[0], free[1]);
  }

  const split = body ? true : null;
  if (body) drawTracks(false);
  else drawTracks(null);
  let bodyPixels = 0;
  if (body) {
    const [x, y] = project([0, 0, 0]);
    bodyPixels = Math.max(body.minimum ?? 3, body.radius * scale);
    if (body.glow) {
      const glow = ctx.createRadialGradient(x, y, bodyPixels * 0.6, x, y, bodyPixels * 6);
      glow.addColorStop(0, `${body.glow}88`);
      glow.addColorStop(0.3, `${body.glow}2b`);
      glow.addColorStop(1, `${body.glow}00`);
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(x, y, bodyPixels * 6, 0, 7);
      ctx.fill();
      const face = ctx.createRadialGradient(x, y, 0, x, y, bodyPixels);
      face.addColorStop(0, "#fffbe8");
      face.addColorStop(0.65, body.glow);
      face.addColorStop(1, "#f59c38");
      ctx.fillStyle = face;
      ctx.beginPath();
      ctx.arc(x, y, bodyPixels, 0, 7);
      ctx.fill();
    } else if (bodyPixels < 1400) {
      const light = body.light ?? [
        -0.55 * camera.right[0] + 0.5 * camera.up[0] + 0.67 * camera.toward[0],
        -0.55 * camera.right[1] + 0.5 * camera.up[1] + 0.67 * camera.toward[1],
        -0.55 * camera.right[2] + 0.5 * camera.up[2] + 0.67 * camera.toward[2],
      ];
      const size = Math.max(8, Math.min(560, Math.round(bodyPixels * 2 * Math.min(ratio, 1.5) / 4) * 4));
      const key = [body.texture, size, azimuth.toFixed(1), elevation.toFixed(1), ...light.map((value) => value.toFixed(2)), sphere.canvas.dataset.map ?? ""].join("|");
      if (sphere.key !== key) {
        paintSphere(sphere.canvas, body.texture, camera, light, size);
        sphere.key = key;
      }
      const haze = ctx.createRadialGradient(x, y, bodyPixels * 0.96, x, y, bodyPixels * 1.14);
      haze.addColorStop(0, "#9cd1f03d");
      haze.addColorStop(1, "#9cd1f000");
      ctx.fillStyle = haze;
      ctx.beginPath();
      ctx.arc(x, y, bodyPixels * 1.14, 0, 7);
      ctx.fill();
      ctx.imageSmoothingQuality = "high";
      const ring = (front: boolean) => {
        for (let step = 0; step < 14; step += 1) {
          const radius = body.radius * (1.25 + 1.05 * step / 13);
          const points = Array.from({ length: 91 }, (_, index) => project([radius * Math.cos(index * Math.PI / 45), radius * Math.sin(index * Math.PI / 45), 0]));
          stroke(points, ["#aa9777", "#e3d3ad", "#7b6b57", "#d8c9a7"][step % 4], Math.max(1, bodyPixels * 0.07), 0.6, front);
        }
      };
      if (body.rings) ring(false);
      ctx.drawImage(sphere.canvas, x - bodyPixels, y - bodyPixels, bodyPixels * 2, bodyPixels * 2);
      if (body.rings) ring(true);
    }
  }
  if (split) drawTracks(true);

  for (const arrow of arrows) {
    const [x0, y0] = project(arrow.from);
    const [x1, y1] = project(arrow.to);
    const size = Math.hypot(x1 - x0, y1 - y0);
    if (size < 6) continue;
    const [ux, uy] = [(x1 - x0) / size, (y1 - y0) / size];
    ctx.strokeStyle = ctx.fillStyle = arrow.color;
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x1 - ux * 8, y1 - uy * 8);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x1 - ux * 11 - uy * 5, y1 - uy * 11 + ux * 5);
    ctx.lineTo(x1 - ux * 11 + uy * 5, y1 - uy * 11 - ux * 5);
    ctx.fill();
    if (arrow.label) label(arrow.label, x1, y1, 10, arrow.color);
  }
  const hidden = (point: Vec, x: number, y: number, depth: number) => {
    if (!body || depth >= 0) return false;
    const [cx, cy] = project([0, 0, 0]);
    return Math.hypot(x - cx, y - cy) < bodyPixels && dot(point, point) > 0;
  };
  // Moving objects claim label space first.
  const placed = movers.map((mover) => {
    const at = sampleAt(mover.points, frame);
    const [x, y, depth] = project(at);
    return { mover, x, y, behind: hidden(at, x, y, depth) };
  });
  for (const marker of markers) {
    const [x, y, depth] = project(marker.at);
    ctx.globalAlpha = hidden(marker.at, x, y, depth) ? 0.2 : 1;
    ctx.strokeStyle = ctx.fillStyle = marker.color;
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    if (marker.shape === "diamond") {
      ctx.moveTo(x, y - 7); ctx.lineTo(x + 7, y); ctx.lineTo(x, y + 7); ctx.lineTo(x - 7, y); ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = "#080d0b";
      ctx.stroke();
    } else if (marker.shape === "flash") {
      const flash = ctx.createRadialGradient(x, y, 2, x, y, 38);
      flash.addColorStop(0, "#fff1cfee"); flash.addColorStop(0.25, "#ff9a4daa"); flash.addColorStop(1, "#ff6a2a00");
      ctx.fillStyle = flash;
      ctx.arc(x, y, 38, 0, 7);
      ctx.fill();
    } else {
      ctx.arc(x, y, marker.shape === "ring" ? 7 : 4.5, 0, 7);
      if (marker.shape === "ring") ctx.stroke();
      else ctx.fill();
    }
    ctx.globalAlpha = 1;
  }
  for (const { mover, x, y, behind } of placed) {
    const size = mover.size ?? (mover.ship ? 6 : 8);
    ctx.globalAlpha = behind ? 0.25 : 1;
    if (mover.ship) {
      ctx.fillStyle = `${mover.color}33`;
      ctx.beginPath(); ctx.arc(x, y, size + 9, 0, 7); ctx.fill();
      ctx.fillStyle = "#ffffff";
      ctx.strokeStyle = mover.color;
      ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(x, y, size, 0, 7); ctx.fill(); ctx.stroke();
    } else {
      const face = ctx.createRadialGradient(x - size * 0.35, y - size * 0.4, 0, x, y, size);
      face.addColorStop(0, "#ffffff"); face.addColorStop(0.4, mover.color); face.addColorStop(1, "#20303a");
      ctx.fillStyle = `${mover.color}2b`;
      ctx.beginPath(); ctx.arc(x, y, size * 2, 0, 7); ctx.fill();
      ctx.fillStyle = face;
      ctx.beginPath(); ctx.arc(x, y, size, 0, 7); ctx.fill();
    }
    ctx.globalAlpha = 1;
    occupied.push([x - size, y - size, x + size, y + size]);
  }
  for (const { mover, x, y, behind } of placed) if (mover.label !== false && !behind) label(mover.name, x, y, (mover.size ?? 7) + 9, mover.color);
  if (body && bodyPixels < 42) { const [x, y] = project([0, 0, 0]); label(body.name, x, y, bodyPixels + 7, body.glow ?? "#dce8e4"); }
  for (const marker of markers) if (marker.label !== false) { const [x, y, depth] = project(marker.at); if (!hidden(marker.at, x, y, depth)) label(marker.name, x, y, 12, marker.color); }

  const raw = 92 / scale;
  const power = 10 ** Math.floor(Math.log10(raw >= AU * 0.09 ? raw / AU : raw));
  const lead = (raw >= AU * 0.09 ? raw / AU : raw) / power;
  const length = (lead >= 5 ? 5 : lead >= 2 ? 2 : 1) * power * (raw >= AU * 0.09 ? AU : 1);
  ctx.strokeStyle = "#b6c6bb";
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(18, height - 24); ctx.lineTo(18, height - 18); ctx.lineTo(18 + length * scale, height - 18); ctx.lineTo(18 + length * scale, height - 24);
  ctx.stroke();
  ctx.fillStyle = "#b6c6bb";
  ctx.font = "12px 'Helvetica Neue', Arial, sans-serif";
  ctx.fillText(scaleLabel(length, unit), 18, height - 30);
}

/** Interactive orthographic view of API positions. It formats geometry; it never propagates it. */
export function SpaceScene(props: SpaceSceneProps) {
  const { label, tracks = [], body, fit, centerOnBody = Boolean(body), tall, overlay, note, top } = props;
  const home = useMemo(() => ({ azimuth: props.azimuth ?? -58, elevation: top ? 90 : props.elevation ?? 32, zoom: 1 }), [props.azimuth, props.elevation, top]);
  const [view, setView] = useState(home);
  const canvas = useRef<HTMLCanvasElement>(null);
  const sphere = useRef<SphereCache | null>(null);
  const drag = useRef<[number, number] | null>(null);
  const [, setSize] = useState("");
  const [mapReady, setMapReady] = useState(false);
  const source = fit ?? tracks;
  const bounds = useMemo(() => {
    const points = (source as (Vec | SceneTrack)[]).flatMap((item) => Array.isArray(item) ? [item] : item.points);
    if (body) points.push([body.radius, 0, 0], [-body.radius, 0, 0]);
    if (!points.length) return { center: [0, 0, 0], radius: 1 };
    const low = [0, 1, 2].map((axis) => points.reduce((best, p) => Math.min(best, p[axis]), Infinity));
    const high = [0, 1, 2].map((axis) => points.reduce((best, p) => Math.max(best, p[axis]), -Infinity));
    // A central body stays in view but the frame centres on the whole figure.
    const center = centerOnBody ? [0, 0, 0] : low.map((value, axis) => (value + high[axis]) / 2);
    const radius = points.reduce((best, p) => Math.max(best, Math.hypot(p[0] - center[0], p[1] - center[1], p[2] - center[2])), 0);
    return { center, radius: radius || 1 };
  }, [source, body, centerOnBody]);

  useEffect(() => {
    if (body?.texture !== "earth") return;
    let active = true;
    prepareEarth().then(() => { if (active) setMapReady(true); });
    return () => { active = false; };
  }, [body?.texture]);
  useEffect(() => {
    const element = canvas.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => setSize(`${entry.contentRect.width}x${entry.contentRect.height}`));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    const element = canvas.current;
    const ctx = element?.getContext("2d");
    // Read the size directly so the first paint does not wait for the observer.
    if (!element || !ctx || !element.clientWidth) return;
    const { clientWidth: width, clientHeight: height } = element;
    const ratio = window.devicePixelRatio || 1;
    const [w, h] = [Math.round(width * ratio), Math.round(height * ratio)];
    if (element.width !== w || element.height !== h) { element.width = w; element.height = h; }
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    sphere.current ??= { key: "", canvas: document.createElement("canvas") };
    sphere.current.canvas.dataset.map = String(mapReady);
    paint(ctx, width, height, ratio, { scene: props, ...view }, bounds, sphere.current);
  });

  function turn(azimuth: number, elevation: number) {
    setView((current) => ({ ...current, azimuth: current.azimuth + azimuth, elevation: Math.max(-90, Math.min(90, current.elevation + elevation)) }));
  }
  function magnify(factor: number) {
    setView((current) => ({ ...current, zoom: Math.max(0.4, Math.min(40, current.zoom * factor)) }));
  }
  function move(event: PointerEvent<HTMLCanvasElement>) {
    if (!drag.current) return;
    turn(-(event.clientX - drag.current[0]) * 0.4, (event.clientY - drag.current[1]) * 0.4);
    drag.current = [event.clientX, event.clientY];
  }
  function keys(event: KeyboardEvent) {
    const actions: Record<string, () => void> = {
      ArrowLeft: () => turn(-6, 0), ArrowRight: () => turn(6, 0), ArrowUp: () => turn(0, 6), ArrowDown: () => turn(0, -6),
      "+": () => magnify(1.25), "=": () => magnify(1.25), "-": () => magnify(0.8), "0": () => setView(home),
    };
    if (!actions[event.key] || event.ctrlKey || event.metaKey) return;
    event.preventDefault();
    actions[event.key]();
  }
  const legend = tracks.filter((track, index) => track.legend !== false && tracks.findIndex((other) => other.name === track.name) === index);
  return (
    <figure className="space-scene">
      <div className={`space-view${tall ? " tall" : ""}`}>
        <canvas ref={canvas} tabIndex={0} role="img" aria-label={`${label}. Use the arrow keys to rotate, plus and minus to zoom, 0 to reset.`}
          onPointerDown={(event) => { drag.current = [event.clientX, event.clientY]; event.currentTarget.setPointerCapture(event.pointerId); }}
          onPointerMove={move} onPointerUp={() => { drag.current = null; }} onPointerCancel={() => { drag.current = null; }}
          onKeyDown={keys} onDoubleClick={() => setView(home)} />
        {overlay ? <div className="space-overlay">{overlay}</div> : null}
        <div className="space-tools">
          <button type="button" className="scene-button" onClick={() => magnify(1.35)} aria-label="Zoom in" title="Zoom in"><Plus size={16} /></button>
          <button type="button" className="scene-button" onClick={() => magnify(1 / 1.35)} aria-label="Zoom out" title="Zoom out"><Minus size={16} /></button>
          <button type="button" className="scene-button" onClick={() => setView({ azimuth: -90, elevation: 90, zoom: 1 })} aria-label="View from above" title="View from above"><ScanLine size={16} /></button>
          <button type="button" className="scene-button" onClick={() => setView({ ...home, elevation: top ? 32 : home.elevation })} aria-label="3D view" title="3D view"><Box size={16} /></button>
        </div>
      </div>
      <figcaption>
        <div className="scene-legend">{legend.map((track) => <span key={track.name}><i style={{ borderTopColor: track.color, borderTopStyle: track.dash ? "dashed" : "solid" }} />{track.name}</span>)}</div>
        <p>{note ? <>{note} </> : null}Drag to rotate.</p>
      </figcaption>
    </figure>
  );
}

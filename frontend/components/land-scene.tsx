"use client";

import { Crosshair, Minus, Plus, RotateCcw } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";

import { ExpandButton } from "@/components/expand-button";
import { calculate } from "@/lib/api";
import { drawLand, modelLand, skyward, SKY, type Land, type LandCamera, type Rod, type SkyPath } from "@/lib/land-view";
import { attachView } from "@/lib/view-input";

type Vec = number[];
interface View { azimuth: number; elevation: number; zoom: number }

const loaded = new Map<string, Promise<Land>>();
/** Heights around a place. A listed town comes with the program, any other place from the internet. */
export function useLand(latitude: number, longitude: number, allowed: boolean) {
  const key = `${latitude},${longitude}`;
  const [found, setFound] = useState<{ key: string; land?: Land; error?: string }>();
  useEffect(() => {
    if (!allowed) return;
    let current = true;
    const request = loaded.get(key) ?? calculate<Land>("terrain/land", { latitude_deg: latitude, longitude_deg: longitude });
    loaded.set(key, request);
    request.then((land) => { if (current) setFound({ key, land }); }, (reason) => {
      loaded.delete(key);
      if (current) setFound({ key, error: reason instanceof Error ? reason.message : "The land could not be loaded." });
    });
    return () => { current = false; };
  }, [key, latitude, longitude, allowed]);
  return found?.key === key ? found : undefined;
}

const COMPASS = [["N", 0], ["E", 90], ["S", 180], ["W", 270]] as const;
/** The eye stands as high as the antenna in the calculation, which also leaves out the nearest 500 m. */
const EYE_KM = 0.01;

/**
 * The land around a station, true to scale, with the path of the satellite across the sky above it.
 * `inside` puts the camera at the dish. Directions and heights come from the API.
 */
export function LandScene({ land, name, path, share, color, skyline, inside, legend, overlay, note }: {
  land: Land; name: string; path: SkyPath; /** How much of the pass is over, 0 to 1. */ share: number; color: string;
  /** Angle of the hills for every degree of azimuth, as the calculation uses it. */ skyline?: number[]; inside: boolean; legend: ReactNode; overlay?: ReactNode; note: ReactNode;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const model = useMemo(() => modelLand(land), [land]);
  const dome = land.half_width_km * SKY;
  const scene = useMemo(() => {
    const directions = path.azimuth_deg.map((azimuth, index) => skyward(azimuth, path.elevation_deg[index]));
    const top = path.elevation_deg.indexOf(Math.max(...path.elevation_deg)), radius = land.half_width_km * (inside ? 0.0045 : 0.0058);
    const arc: Rod[] = directions.slice(1).map((to, index) => ({ from: directions[index].map((value) => value * dome), to: to.map((value) => value * dome), color: path.colors[index], radius }));
    return { directions, arc, top: path.azimuth_deg[top], height: path.elevation_deg[top] };
  }, [path, dome, land, inside]);
  const at = share * (scene.directions.length - 1), index = Math.min(scene.directions.length - 2, Math.floor(at));
  const now = scene.directions[index].map((value, axis) => value + (at - index) * (scene.directions[index + 1][axis] - value));
  const home = useMemo<View>(() => ({ azimuth: scene.top + (inside ? 0 : 24), elevation: inside ? 20 : 30, zoom: 1 }), [inside, scene]);
  const [held, setView] = useState(home);
  /** At the dish the camera turns with the satellite until the reader looks somewhere else. */
  const [tracking, setTracking] = useState(true);
  const height = Math.asin(Math.max(-1, Math.min(1, now[2] / Math.hypot(...now)))) * 180 / Math.PI;
  const view = inside && tracking ? { azimuth: Math.atan2(now[0], now[1]) * 180 / Math.PI, elevation: Math.max(4, height * 0.9 - 4), zoom: held.zoom } : held;
  const [last, setLast] = useState(home);
  const [flat, setFlat] = useState(false);
  // A new pass, or stepping to the dish and back, starts from the best direction again.
  if (last !== home) { setLast(home); setView(home); setTracking(true); }
  const aim = (change: (view: View) => Partial<View>) => {
    const next = { ...view, ...change(view) };
    if (next.azimuth !== view.azimuth || next.elevation !== view.elevation) setTracking(false);
    setView({ azimuth: next.azimuth, elevation: Math.max(inside ? -30 : 4, Math.min(90, next.elevation)), zoom: Math.max(inside ? 0.6 : 0.5, Math.min(inside ? 12 : 9, next.zoom)) });
  };
  const reset = () => { setView(home); setTracking(true); };
  const latest = useRef({ aim, inside, view });
  const draw = useRef<() => void>(() => undefined);

  useEffect(() => {
    latest.current = { aim, inside, view };
    draw.current = () => {
      const element = canvas.current, ctx = element?.getContext("2d");
      if (!element || !ctx || !model || !element.clientWidth) return;
      const { clientWidth: width, clientHeight: height } = element, ratio = Math.min(2, window.devicePixelRatio || 1);
      const [w, h] = [Math.round(width * ratio), Math.round(height * ratio)];
      if (element.width !== w || element.height !== h) { element.width = w; element.height = h; }
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      ctx.clearRect(0, 0, width, height);
      const ahead = skyward(view.azimuth, inside ? view.elevation : -view.elevation), toward = ahead.map((value) => -value);
      const right = [Math.cos(view.azimuth * Math.PI / 180), -Math.sin(view.azimuth * Math.PI / 180), 0];
      const up = [right[1] * ahead[2], -right[0] * ahead[2], right[0] * ahead[1] - right[1] * ahead[0]];
      const half = land.half_width_km, header = element.closest(".stage")?.querySelector<HTMLElement>(":scope > header"), over = header && getComputedStyle(header).position === "absolute" ? 40 : 0;
      const focal = inside ? 0.72 * Math.max(width, height * 0.9) * view.zoom : 2 * height;
      // The whole block and the sky above it fit into the opening view.
      const away = focal / Math.min((height - over) / (half * 2.12), width / (half * 3.05)) / (inside ? 1 : view.zoom);
      const centre: [number, number] = [width / 2, over + (height - over) * (inside ? 0.5 : 0.56)];
      const eye = inside ? [0, 0, EYE_KM] : toward.map((value, axis) => value * away + (axis === 2 ? half * 0.16 : 0));
      const camera: LandCamera = { eye, right, up, toward, focal, centre, width, height, ratio, haze: inside };
      const place = (point: Vec) => {
        const p = point.map((value, axis) => value - eye[axis]), depth = -(p[0] * toward[0] + p[1] * toward[1] + p[2] * toward[2]), size = focal / Math.max(depth, 1e-3);
        return { x: centre[0] + (p[0] * right[0] + p[1] * right[1] + p[2] * right[2]) * size, y: centre[1] - (p[0] * up[0] + p[1] * up[1] + p[2] * up[2]) * size, seen: depth > 0.01 };
      };
      if (inside) {
        // The air grows brighter toward the level horizon.
        const degree = focal * Math.PI / 180, level = centre[1] + Math.tan(view.elevation * Math.PI / 180) * focal, sky = ctx.createLinearGradient(0, level - 62 * degree, 0, level);
        sky.addColorStop(0, "#0b1120"); sky.addColorStop(0.55, "#1d2c50"); sky.addColorStop(1, "#5c739e");
        ctx.fillStyle = sky; ctx.fillRect(0, 0, width, height);
        ctx.fillStyle = "#29331f"; ctx.fillRect(0, Math.max(0, level), width, height);
      }
      const target = now.map((value) => value * dome), thin = half * 0.0032;
      const items: Rod[] = [...scene.arc, ...(inside ? [] : [{ from: [0, 0, 0], to: target, color, radius: thin }])];
      setFlat(!drawLand(ctx, model, camera, items));
      const write = (text: string, x: number, y: number, style: string, align: CanvasTextAlign = "center", size = 13) => {
        ctx.font = `600 ${size}px 'Archivo Variable', 'Helvetica Neue', Arial, sans-serif`;
        ctx.textAlign = align; ctx.lineWidth = 4; ctx.lineJoin = "round"; ctx.strokeStyle = "#0a0d15cc"; ctx.fillStyle = style;
        ctx.strokeText(text, x, y); ctx.fillText(text, x, y);
      };
      if (inside && skyline) {
        ctx.beginPath();
        let open = false;
        for (let degree = 0; degree <= 720; degree += 1) {
          const azimuth = degree / 2, from = Math.floor(azimuth) % 360, mix = azimuth - Math.floor(azimuth), angle = skyline[from] * (1 - mix) + skyline[(from + 1) % 360] * mix;
          const { x, y, seen } = place(skyward(azimuth, Math.max(angle, 0)).map((value, axis) => value * 100 + eye[axis]));
          const near = seen && Math.abs(x - width / 2) < width;
          if (near && open) ctx.lineTo(x, y); else if (near) ctx.moveTo(x, y);
          open = near;
        }
        ctx.lineWidth = 1.4; ctx.setLineDash([5, 5]); ctx.strokeStyle = "#ffffffb3"; ctx.stroke(); ctx.setLineDash([]);
      }
      for (const [letter, azimuth] of COMPASS) {
        const spot = place(inside ? skyward(azimuth, 0).map((value, axis) => value * 100 + eye[axis]) : skyward(azimuth, 0).map((value, axis) => axis === 2 ? (model.low - model.ground) / 1000 : value * half * 1.09));
        if (spot.seen && spot.x > 0 && spot.x < width) write(letter, spot.x, inside ? Math.min(height - 66, spot.y + 26) : spot.y + 5, "#e6eaf6", "center", 15);
      }
      if (!inside) {
        const { x, y } = place([0, 0, 0]);
        ctx.fillStyle = color; ctx.strokeStyle = "#0a0d15"; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(x, y - 8); ctx.lineTo(x + 8, y); ctx.lineTo(x, y + 8); ctx.lineTo(x - 8, y); ctx.closePath(); ctx.fill(); ctx.stroke();
        write(name, x + 14, y + 17, "#ffffff", "left");
      }
      const craft = place(target);
      if (craft.seen) {
        ctx.fillStyle = `${color}3d`; ctx.beginPath(); ctx.arc(craft.x, craft.y, 14, 0, 7); ctx.fill();
        ctx.fillStyle = "#ffffff"; ctx.strokeStyle = color; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(craft.x, craft.y, 5.5, 0, 7); ctx.fill(); ctx.stroke();
        write("Satellite", craft.x, craft.y - 18, color);
      }
    };
    draw.current();
  });

  useEffect(() => {
    const element = canvas.current;
    if (!element) return;
    const detach = attachView(element, {
      turn: (dx, dy) => {
        const { aim, inside, view } = latest.current;
        // At the dish the hand drags the sky, from above it turns the model.
        const hold = inside ? 180 / Math.PI / (0.72 * element.clientWidth * view.zoom) : 0.35;
        aim((before) => ({ azimuth: before.azimuth - dx * hold * (inside ? 1 : -1), elevation: before.elevation + dy * hold }));
      },
      zoom: (factor) => latest.current.aim((before) => ({ zoom: before.zoom * factor })),
    });
    const observer = new ResizeObserver(() => draw.current());
    observer.observe(element);
    return () => { detach(); observer.disconnect(); };
  }, []);

  function keys(event: KeyboardEvent) {
    const moves: Record<string, (view: View) => Partial<View>> = {
      ArrowLeft: (v) => ({ azimuth: v.azimuth - 8 }), ArrowRight: (v) => ({ azimuth: v.azimuth + 8 }), ArrowUp: (v) => ({ elevation: v.elevation + 6 }), ArrowDown: (v) => ({ elevation: v.elevation - 6 }),
      "+": (v) => ({ zoom: v.zoom * 1.3 }), "=": (v) => ({ zoom: v.zoom * 1.3 }), "-": (v) => ({ zoom: v.zoom / 1.3 }), 
    };
    if (event.key === "0") { reset(); return; }
    if (!moves[event.key] || event.ctrlKey || event.metaKey) return;
    event.preventDefault();
    aim(moves[event.key]);
  }

  if (!model) return <p className="stage-message">The height map shows only sea around {name}, so there is no land to draw.</p>;
  return <figure className="space-scene">
    <div className="space-view tall">
      <canvas ref={canvas} tabIndex={0} role="img" onKeyDown={keys} onDoubleClick={reset}
        aria-label={`${inside ? "The sky and the hills seen from the dish" : "The land"} at ${name}, with the path of the satellite. Use the arrow keys to turn, plus and minus to zoom, 0 to reset.`} />
      {flat ? <p className="stage-message">This picture needs WebGL, which is switched off in this browser.</p> : null}
      {overlay ? <div className="space-overlay">{overlay}</div> : null}
      <div className="space-tools">
        {inside ? <button type="button" className="space-board" aria-pressed={tracking} onClick={() => { if (tracking) setView(view); setTracking(!tracking); }}><Crosshair size={16} aria-hidden="true" />Follow the satellite</button> : null}
        <div className="tool-set" role="group" aria-label="Zoom">
          <button type="button" onClick={() => aim((v) => ({ zoom: v.zoom / 1.4 }))} aria-label="Zoom out" title="Zoom out"><Minus size={16} /></button>
          <button type="button" onClick={() => aim((v) => ({ zoom: v.zoom * 1.4 }))} aria-label="Zoom in" title="Zoom in"><Plus size={16} /></button>
          <button type="button" onClick={reset} aria-label="Reset view" title="Reset view"><RotateCcw size={15} /></button>
        </div>
        <ExpandButton />
      </div>
    </div>
    <figcaption>
      <div className="scene-legend">{legend}</div>
      <p>{note}</p>
      <p>Lowest ground {Math.round(model.low).toLocaleString("en-US")} m, highest {Math.round(model.high).toLocaleString("en-US")} m. A line every {model.contour} m of height.</p>
      <p className="view-hint"><span>{inside ? "Drag to look around, scroll to magnify." : "Drag to turn, scroll to zoom."}</span><span>{inside ? "Drag to look around, pinch to magnify." : "Drag to turn, pinch to zoom."}</span></p>
    </figcaption>
  </figure>;
}

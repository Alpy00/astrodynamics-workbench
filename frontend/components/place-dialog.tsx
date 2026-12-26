"use client";

import { Minus, Plus, X } from "lucide-react";
import { useCallback, useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { createPortal } from "react-dom";

import { CITIES, MOUNTAIN_PLACES, REMOTE_PLACES } from "@/lib/cities";
import { drawGlobe, onSurfaceReady } from "@/lib/globe-view";
import { readPlace, type Spot } from "@/lib/places";
import { attachView } from "@/lib/view-input";

/** The camera hangs over a place, `height` globe radii above the ground, with north at the top. */
interface Hover extends Spot { height: number }
const RAD = Math.PI / 180, HIGHEST = 2.2, LOWEST = 0.05;
const onSphere = ({ latitude, longitude }: Spot) => [Math.cos(latitude * RAD) * Math.cos(longitude * RAD), Math.cos(latitude * RAD) * Math.sin(longitude * RAD), Math.sin(latitude * RAD)];
const wrap = (longitude: number) => ((longitude + 540) % 360 + 360) % 360 - 180;
const dot = (a: number[], b: number[]) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

function lens(hover: Hover, width: number, height: number) {
  const toward = onSphere(hover), [sin, cos] = [Math.sin(hover.longitude * RAD), Math.cos(hover.longitude * RAD)], s = Math.sin(hover.latitude * RAD);
  const right = [-sin, cos, 0], up = [-s * cos, -s * sin, Math.cos(hover.latitude * RAD)], eye = toward.map((value) => value * (1 + hover.height)), focal = 1.34 * Math.min(width, height);
  return {
    toward, right, up, eye, focal, centre: [width / 2, height / 2] as [number, number],
    place: (spot: Spot) => {
      const p = onSphere(spot), depth = 1 + hover.height - dot(p, toward), size = focal / depth;
      return { x: width / 2 + dot(p, right) * size, y: height / 2 - dot(p, up) * size, seen: dot(p, eye) > 1 };
    },
    /** The place under a point of the picture. */
    find: (x: number, y: number): Spot | null => {
      const ray = [0, 1, 2].map((axis) => right[axis] * (x - width / 2) / focal - up[axis] * (y - height / 2) / focal - toward[axis]), size = Math.hypot(...ray), way = ray.map((value) => value / size);
      const along = -dot(eye, way), gap = along * along - (dot(eye, eye) - 1);
      if (gap < 0) return null;
      const p = eye.map((value, axis) => value + way[axis] * (along - Math.sqrt(gap)));
      return { latitude: Math.asin(Math.max(-1, Math.min(1, p[2]))) / RAD, longitude: Math.atan2(p[1], p[0]) / RAD };
    },
  };
}

function Globe({ chosen, choose, target }: { chosen: Spot | null; choose: (spot: Spot) => void; /** A new object moves the camera there. */ target: Spot }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const hover = useRef<Hover>({ ...target, height: 1.1 });
  const latest = useRef({ chosen, choose });
  const draw = useCallback(() => {
    const element = canvas.current, ctx = element?.getContext("2d");
    if (!element || !ctx || !element.clientWidth) return;
    const { clientWidth: width, clientHeight: height } = element, ratio = Math.min(2, window.devicePixelRatio || 1);
    const [w, h] = [Math.round(width * ratio), Math.round(height * ratio)];
    if (element.width !== w || element.height !== h) { element.width = w; element.height = h; }
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.clearRect(0, 0, width, height);
    const { toward, right, up, eye, focal, centre, place } = lens(hover.current, width, height);
    const light = [0, 1, 2].map((axis) => -0.55 * right[axis] + 0.5 * up[axis] + 0.67 * toward[axis]);
    // Shaded but not raised, so a click finds exactly the place under the pointer.
    drawGlobe(ctx, { kind: "earth", eye, right, up, toward, focal, centre, width, height, ratio, light, ambient: 0.24, relief: 0 });
    ctx.font = "600 12.5px 'Archivo Variable', 'Helvetica Neue', Arial, sans-serif";
    ctx.lineJoin = "round";
    const spot = latest.current.chosen, pin = spot ? place(spot) : null;
    const towns = [...MOUNTAIN_PLACES, ...REMOTE_PLACES, ...CITIES].map((town) => ({ name: town.name.split(",")[0], ...place(town) })).filter(({ x, y, seen }) => seen && x > 0 && y > 0 && x < width && y < height);
    // Names keep clear of every dot, of the chosen place and of each other.
    const taken = towns.map(({ x, y }) => [x - 3, y - 3, x + 3, y + 3]);
    if (pin?.seen) taken.push([pin.x - 14, pin.y - 14, pin.x + 14, pin.y + 14]);
    ctx.fillStyle = "#ffffffd9";
    for (const { x, y } of towns) { ctx.beginPath(); ctx.arc(x, y, 2.4, 0, 7); ctx.fill(); }
    for (const { name, x, y } of hover.current.height > 1.4 ? [] : towns) {
      const box = [x + 5, y - 9, x + 11 + ctx.measureText(name).width, y + 8];
      if (box[2] > width || taken.some(([l, t, r, b]) => box[0] < r && box[2] > l && box[1] < b && box[3] > t)) continue;
      taken.push(box);
      ctx.lineWidth = 3.5; ctx.strokeStyle = "#0a0d15c0"; ctx.strokeText(name, x + 7, y + 4); ctx.fillStyle = "#e6eaf6"; ctx.fillText(name, x + 7, y + 4);
    }
    if (pin?.seen) {
      ctx.strokeStyle = "#0a0d15"; ctx.lineWidth = 5; ctx.beginPath(); ctx.arc(pin.x, pin.y, 10, 0, 7); ctx.stroke();
      ctx.strokeStyle = "#cfec92"; ctx.lineWidth = 2.6; ctx.beginPath(); ctx.arc(pin.x, pin.y, 10, 0, 7); ctx.stroke();
      ctx.fillStyle = "#cfec92"; ctx.beginPath(); ctx.arc(pin.x, pin.y, 3, 0, 7); ctx.fill();
    }
  }, []);
  const move = useCallback((change: Partial<Hover>) => {
    const next = { ...hover.current, ...change };
    hover.current = { latitude: Math.max(-88, Math.min(88, next.latitude)), longitude: wrap(next.longitude), height: Math.max(LOWEST, Math.min(HIGHEST, next.height)) };
    draw();
  }, [draw]);
  const zoom = useCallback((factor: number, x?: number, y?: number) => {
    const element = canvas.current;
    if (!element) return;
    const { clientWidth: width, clientHeight: height } = element;
    const before = x === undefined || y === undefined ? null : lens(hover.current, width, height).find(x, y);
    move({ height: hover.current.height / factor });
    const after = before && lens(hover.current, width, height).find(x!, y!);
    // Keep the place under the pointer where it is.
    if (before && after) move({ latitude: hover.current.latitude + before.latitude - after.latitude, longitude: hover.current.longitude + wrap(before.longitude - after.longitude) });
  }, [move]);
  const drag = useCallback((dx: number, dy: number) => {
    const { latitude, longitude, height } = hover.current, element = canvas.current;
    if (!element) return;
    const degrees = height / (1.34 * Math.min(element.clientWidth, element.clientHeight)) / RAD;
    move({ latitude: latitude + dy * degrees, longitude: longitude - dx * degrees / Math.max(0.2, Math.cos(latitude * RAD)) });
  }, [move]);
  useEffect(() => { latest.current = { chosen, choose }; draw(); }, [chosen, choose, draw]);
  useEffect(() => { move({ latitude: target.latitude, longitude: target.longitude }); }, [target, move]);
  useEffect(() => {
    const element = canvas.current;
    if (!element) return;
    const detach = attachView(element, {
      turn: drag, move: drag, zoom,
      press: (x, y) => {
        const found = lens(hover.current, element.clientWidth, element.clientHeight).find(x, y);
        if (found) latest.current.choose({ latitude: Number(found.latitude.toFixed(hover.current.height > 0.5 ? 1 : 2)), longitude: Number(found.longitude.toFixed(hover.current.height > 0.5 ? 1 : 2)) });
      },
    });
    const wheel = (event: Event) => event.preventDefault();
    element.addEventListener("wheel", wheel, { passive: false });
    const observer = new ResizeObserver(draw);
    observer.observe(element);
    const forget = onSurfaceReady(draw);
    return () => { detach(); element.removeEventListener("wheel", wheel); observer.disconnect(); forget(); };
  }, [draw, drag, zoom]);
  const keys = (event: KeyboardEvent) => {
    const actions: Record<string, () => void> = { ArrowLeft: () => drag(40, 0), ArrowRight: () => drag(-40, 0), ArrowUp: () => drag(0, 40), ArrowDown: () => drag(0, -40), "+": () => zoom(1.3), "=": () => zoom(1.3), "-": () => zoom(1 / 1.3),
      Enter: () => { const { latitude, longitude } = hover.current; choose({ latitude: Number(latitude.toFixed(2)), longitude: Number(longitude.toFixed(2)) }); } };
    if (!actions[event.key]) return;
    event.preventDefault(); event.stopPropagation();
    actions[event.key]();
  };
  return <div className="place-globe" data-expanded>
    <canvas ref={canvas} tabIndex={0} role="img" onKeyDown={keys} aria-label="Globe with the mountains of the Earth. Click a place to choose it. With the keyboard, turn it with the arrow keys, zoom with plus and minus, and press Enter to choose the middle." />
    <div className="tool-set" role="group" aria-label="Zoom">
      <button type="button" onClick={() => zoom(1 / 1.6)} aria-label="Zoom out" title="Zoom out"><Minus size={16} /></button>
      <button type="button" onClick={() => zoom(1.6)} aria-label="Zoom in" title="Zoom in"><Plus size={16} /></button>
    </div>
  </div>;
}

const written = ({ latitude, longitude }: Spot) => `${latitude}, ${longitude}`;

/** Choose any place on Earth: click the globe, or paste coordinates from a map app. */
export function PlaceDialog({ start, name: first, fresh, save, close }: { start: Spot; name: string; /** Nothing is chosen yet. */ fresh: boolean; save: (spot: Spot, name: string) => void; close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [text, setText] = useState(fresh ? "" : written(start));
  const [name, setName] = useState(first);
  const [target, setTarget] = useState<Spot>(start);
  const [asked, setAsked] = useState(false);
  const id = useId();
  const found = readPlace(text), chosen = typeof found === "string" ? null : found;
  useEffect(() => { const element = dialog.current; element?.showModal(); return () => element?.close(); }, []);
  const choose = useCallback((spot: Spot) => { setText(written(spot)); setAsked(false); }, []);
  const type = (next: string) => {
    setText(next); setAsked(false);
    const spot = readPlace(next);
    if (typeof spot !== "string") setTarget(spot);
  };
  const done = () => { if (chosen) save(chosen, name); else setAsked(true); };
  const enter = (event: KeyboardEvent) => { if (event.key === "Enter") { event.preventDefault(); done(); } };
  return createPortal(<dialog ref={dialog} className="place-dialog" data-group="earth" aria-labelledby={`${id}-title`} onCancel={(event) => { event.preventDefault(); close(); }} onClick={(event) => { if (event.target === dialog.current) close(); }}>
    <div className="place-body">
      <Globe chosen={chosen} choose={choose} target={target} />
      <div className="place-form">
        <header><h2 id={`${id}-title`}>Your own place</h2><button type="button" className="place-close" onClick={close} aria-label="Close" title="Close"><X size={18} /></button></header>
        <p>Click the globe. Zoom in first to hit a place exactly.</p>
        <label htmlFor={`${id}-spot`}>Or paste coordinates</label>
        <input id={`${id}-spot`} value={text} onChange={(event) => type(event.target.value)} onKeyDown={enter} placeholder="41.0082, 28.9784" autoComplete="off" spellCheck={false} aria-describedby={`${id}-help`} aria-invalid={(Boolean(text.trim()) || asked) && !chosen} />
        <small id={`${id}-help`} data-wrong={((Boolean(text.trim()) || asked) && !chosen) || undefined} role="status">{chosen ? `${Math.abs(chosen.latitude)}° ${chosen.latitude < 0 ? "south" : "north"}, ${Math.abs(chosen.longitude)}° ${chosen.longitude < 0 ? "west" : "east"}` : text.trim() || asked ? found as string : "Latitude first, as map apps copy them."}</small>
        <label htmlFor={`${id}-name`}>Name <em>optional</em></label>
        <input id={`${id}-name`} value={name} onChange={(event) => setName(event.target.value)} onKeyDown={enter} maxLength={30} placeholder="My roof" autoComplete="off" />
        <div className="place-actions"><button type="button" className="button" onClick={done}>Use this place</button><button type="button" className="place-cancel" onClick={close}>Cancel</button></div>
      </div>
    </div>
  </dialog>, document.body);
}

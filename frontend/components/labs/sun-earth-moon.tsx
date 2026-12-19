"use client";

import { AlertCircle, ChevronDown, ChevronsLeft, ChevronsRight, ChevronLeft, ChevronRight, LoaderCircle, Minus, Pause, Play, Plus, Radio, ScanLine } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent, type PointerEvent } from "react";

import { Choice, Stats } from "@/components/lab";
import { calculate } from "@/lib/api";
import { cross, dot, loadSurface, mapImage, nightMask, norm, paintGlobe, unit, type Vec, type View as Basis } from "@/lib/globe";

// Display only: every position, orientation and lighting value comes from the API. Between two
// API samples the page blends values linearly so the motion is smooth.

interface Spot { lat_deg: number[]; lon_deg: number[] }
interface Orientation { pole_matrix: number[][]; rotation_angle_rad: number[] }
interface Result {
  start_utc: string; times_utc: string[]; elapsed_s: number[];
  geocentric_km: { moon: Vec[]; sun: Vec[] }; heliocentric_km: { earth: Vec[]; moon: Vec[] };
  earth_orientation: Orientation; moon_orientation: Orientation;
  earth_sun_km: number[]; earth_moon_km: number[]; illuminated_fraction: number[]; elongation_deg: number[]; phase_name: string[];
  subsolar_earth: Spot; sublunar_earth: Spot; moon_libration: Spot;
  phases: { name: string; time_utc: string }[];
  moon_track: { offset_s: number[]; km: Vec[] }; earth_track: { offset_s: number[]; km: Vec[] };
  radii_km: { earth: number; moon: number; sun: number }; au_km: number; frame: string; notices: string[];
}
interface Loaded { result: Result; startMs: number; span: number }
interface Snap {
  ms: number; moon: Vec; sun: Vec; earthHelio: Vec; earthMatrix: number[]; moonMatrix: number[];
  earthSun: number; earthMoon: number; illuminated: number; phase: string;
  subsolar: number[]; sublunar: number[]; libration: number[];
}
type ViewName = "earth" | "system" | "sun" | "moon" | "map";
interface Camera { azimuth: number; elevation: number; zoom: number }

const DAY = 86_400_000;
const MIN_MS = Date.UTC(1972, 0, 2);
const MAX_MS = Date.UTC(2099, 11, 30);
const SPEEDS = [["1", "Real time"], ["60", "1 min/s"], ["3600", "1 hour/s"], ["86400", "1 day/s"]] as const;
const VIEWS = [["earth", "Earth"], ["system", "Earth and Moon"], ["sun", "Around the Sun"], ["moon", "Moon from Earth"], ["map", "Day and night"]] as const;
const DEFAULT_CAMERA: Record<ViewName, Camera> = {
  earth: { azimuth: 50, elevation: 12, zoom: 1 },
  system: { azimuth: 0, elevation: 32, zoom: 1 },
  sun: { azimuth: -90, elevation: 52, zoom: 1 },
  moon: { azimuth: 0, elevation: 0, zoom: 1 },
  map: { azimuth: 0, elevation: 0, zoom: 1 },
};
const ENLARGE = { system: 10, moonDistance: 40 };
const COLORS = { moon: "#c9c6bd", track: "#9fb7c9", sun: "#ffd27a", earth: "#7fb6e6", label: "#dce8e4" };
const STARS = Array.from({ length: 420 }, (_, index) => {
  const z = 1 - 2 * (index + 0.5) / 420;
  const angle = index * Math.PI * (3 - Math.sqrt(5));
  const ring = Math.sqrt(1 - z * z);
  return [ring * Math.cos(angle), ring * Math.sin(angle), z, index % 29 === 0 ? 1.6 : index % 7 === 0 ? 1.1 : 0.7];
});

const iso = (ms: number) => new Date(ms).toISOString();
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const lerpVec = (a: Vec, b: Vec, t: number) => a.map((value, axis) => lerp(value, b[axis], t));
/** Blend direction and length separately so a fast-moving Moon stays on its orbit. */
function blendPosition(a: Vec, b: Vec, t: number): Vec {
  const direction = unit(lerpVec(unit(a), unit(b), t));
  const length = lerp(norm(a), norm(b), t);
  return direction.map((value) => value * length);
}
function blendAngle(a: number, b: number, t: number) {
  const step = ((b - a + 540) % 360) - 180;
  return ((a + step * t + 540) % 360) - 180;
}
/** The API's body-fixed → ecliptic matrix: pole_matrix · Rz(rotation_angle). */
function compose(pole: number[], angle: number): number[] {
  const [c, s] = [Math.cos(angle), Math.sin(angle)];
  const out: number[] = [];
  for (let row = 0; row < 3; row += 1) {
    const [a, b, z] = [pole[row * 3], pole[row * 3 + 1], pole[row * 3 + 2]];
    out.push(a * c + b * s, -a * s + b * c, z);
  }
  return out;
}
const column = (matrix: number[], index: number): Vec => [matrix[index], matrix[3 + index], matrix[6 + index]];
const toBody = (matrix: number[], vector: Vec): Vec => [0, 1, 2].map((index) => dot(column(matrix, index), vector));

function snapshot({ result, startMs }: Loaded, ms: number): Snap {
  const count = result.elapsed_s.length;
  const step = result.elapsed_s[1];
  const at = Math.max(0, Math.min(count - 1, (ms - startMs) / 1000 / step));
  const i = Math.min(count - 2, Math.floor(at));
  const t = at - i;
  const pair = <T,>(values: T[]) => [values[i], values[i + 1]] as const;
  const matrix = (orientation: Orientation) => compose(
    lerpVec(orientation.pole_matrix[i], orientation.pole_matrix[i + 1], t),
    lerp(orientation.rotation_angle_rad[i], orientation.rotation_angle_rad[i + 1], t),
  );
  const spot = (value: Spot) => [lerp(value.lat_deg[i], value.lat_deg[i + 1], t), blendAngle(value.lon_deg[i], value.lon_deg[i + 1], t)];
  const scalar = (values: number[]) => lerp(values[i], values[i + 1], t);
  return {
    ms: startMs + at * step * 1000,
    moon: blendPosition(...pair(result.geocentric_km.moon), t),
    sun: blendPosition(...pair(result.geocentric_km.sun), t),
    earthHelio: blendPosition(...pair(result.heliocentric_km.earth), t),
    earthMatrix: matrix(result.earth_orientation),
    moonMatrix: matrix(result.moon_orientation),
    earthSun: scalar(result.earth_sun_km), earthMoon: scalar(result.earth_moon_km), illuminated: scalar(result.illuminated_fraction),
    phase: result.phase_name[t < 0.5 ? i : i + 1],
    subsolar: spot(result.subsolar_earth), sublunar: spot(result.sublunar_earth), libration: spot(result.moon_libration),
  };
}

function basis(azimuth: number, elevation: number): Basis {
  const [a, e] = [azimuth, elevation].map((value) => value * Math.PI / 180);
  return {
    right: [-Math.sin(a), Math.cos(a), 0],
    up: [-Math.sin(e) * Math.cos(a), -Math.sin(e) * Math.sin(a), Math.cos(e)],
    toward: [Math.cos(e) * Math.cos(a), Math.cos(e) * Math.sin(a), Math.sin(e)],
  };
}
const longitude = (vector: Vec) => Math.atan2(vector[1], vector[0]) * 180 / Math.PI;

function spanFor(speed: number) {
  return Math.min(150 * DAY, Math.max(2 * DAY, speed * 150_000));
}

async function fetchWindow(ms: number, speed: number, forward: boolean): Promise<Loaded> {
  const span = spanFor(speed);
  let start = ms - (forward ? 0.1 : 0.5) * span;
  start = Math.floor(Math.max(MIN_MS, Math.min(MAX_MS - span, start)) / 60_000) * 60_000;
  const samples = Math.min(401, Math.max(97, Math.ceil(span / (0.4 * DAY)) + 1));
  const result = await calculate<Result>("sun-earth-moon/analyze", { start_utc: iso(start), end_utc: iso(start + span), samples });
  return { result, startMs: Date.parse(result.start_utc.endsWith("Z") ? result.start_utc : `${result.start_utc}Z`), span };
}

// ---------------------------------------------------------------- drawing

interface Frame { ctx: CanvasRenderingContext2D; width: number; height: number; ratio: number }

function label(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, color = COLORS.label, align: CanvasTextAlign = "left") {
  ctx.font = "600 12.5px 'Helvetica Neue', Arial, sans-serif";
  ctx.textAlign = align;
  ctx.lineWidth = 4;
  ctx.strokeStyle = "#060a09dd";
  ctx.strokeText(text, x, y);
  ctx.fillStyle = color;
  ctx.fillText(text, x, y);
  ctx.textAlign = "left";
}

function stars({ ctx, width, height }: Frame, view: Basis) {
  ctx.fillStyle = "#dcebf5";
  for (const [x, y, z, size] of STARS) {
    const star = [x, y, z];
    if (dot(star, view.toward) > 0) continue;
    ctx.globalAlpha = size > 1.5 ? 0.8 : size > 1 ? 0.5 : 0.28;
    ctx.beginPath();
    ctx.arc(width / 2 + dot(star, view.right) * width * 0.65, height / 2 - dot(star, view.up) * width * 0.65, size, 0, 7);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

function globe(frame: Frame, key: string, surface: "earth" | "moon", x: number, y: number, radius: number, view: Basis, matrix: number[], sun: Vec) {
  const pixels = Math.min(900, radius * 2 * frame.ratio);
  if (radius < 2.5) {
    frame.ctx.fillStyle = surface === "earth" ? COLORS.earth : COLORS.moon;
    frame.ctx.beginPath();
    frame.ctx.arc(x, y, Math.max(1.4, radius), 0, 7);
    frame.ctx.fill();
    return;
  }
  const image = paintGlobe(key, surface, pixels, view, matrix, sun);
  if (image) frame.ctx.drawImage(image, x - radius, y - radius, radius * 2, radius * 2);
}

function atmosphere({ ctx }: Frame, x: number, y: number, radius: number) {
  const glow = ctx.createRadialGradient(x, y, radius * 0.98, x, y, radius * 1.09);
  glow.addColorStop(0, "#6fb3ff55");
  glow.addColorStop(1, "#6fb3ff00");
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(x, y, radius * 1.09, 0, 7);
  ctx.fill();
}

function pointer({ ctx, width, height }: Frame, direction: Vec, view: Basis, distance: number, text: string, color: string) {
  const [dx, dy] = [dot(direction, view.right), -dot(direction, view.up)];
  const length = Math.hypot(dx, dy);
  const [cx, cy] = [width / 2, height / 2];
  if (length < 0.08) {
    label(ctx, `${text} ${dot(direction, view.toward) > 0 ? "behind you" : "straight behind"}`, cx, height - 18, color, "center");
    return;
  }
  const [ux, uy] = [dx / length, dy / length];
  const [x, y] = [cx + ux * distance, cy + uy * distance];
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(x + ux * 26, y + uy * 26);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(x + ux * 33, y + uy * 33);
  ctx.lineTo(x + ux * 24 - uy * 5, y + uy * 24 + ux * 5);
  ctx.lineTo(x + ux * 24 + uy * 5, y + uy * 24 - ux * 5);
  ctx.closePath();
  ctx.fill();
  // Keep the whole label inside the canvas.
  ctx.font = "600 12.5px 'Helvetica Neue', Arial, sans-serif";
  const size = ctx.measureText(text).width;
  const align: CanvasTextAlign = ux > 0.35 ? "left" : ux < -0.35 ? "right" : "center";
  const start = align === "left" ? 0 : align === "right" ? size : size / 2;
  const lx = Math.max(8 + start, Math.min(width - 8 - size + start, x + ux * 44));
  label(ctx, text, lx, Math.max(16, Math.min(height - 8, y + uy * 44 + 4)), color, align);
}

function drawEarth(frame: Frame, snap: Snap, camera: Camera) {
  const { ctx, width, height } = frame;
  const sun = unit(snap.sun);
  const view = basis(longitude(sun) - 90 + camera.azimuth, camera.elevation);
  stars(frame, view);
  const radius = Math.min(width, height) * 0.31 * camera.zoom;
  const [cx, cy] = [width / 2, height / 2];
  atmosphere(frame, cx, cy, radius);
  // Spin axis stubs beyond the poles, hidden where Earth covers them.
  const north = column(snap.earthMatrix, 2);
  for (const sign of [1, -1]) {
    ctx.strokeStyle = sign > 0 ? "#e9f0f3" : "#8b979c";
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    let open = false;
    for (let k = 1; k <= 1.32; k += 0.02) {
      const p = north.map((value) => value * k * sign);
      const [x, y] = [dot(p, view.right), dot(p, view.up)];
      const hidden = Math.hypot(x, y) < 1 && dot(p, view.toward) < 0;
      if (hidden) { open = false; continue; }
      if (open) ctx.lineTo(cx + x * radius, cy - y * radius);
      else ctx.moveTo(cx + x * radius, cy - y * radius);
      open = true;
    }
    ctx.stroke();
  }
  globe(frame, "earth-near", "earth", cx, cy, radius, view, snap.earthMatrix, sun);
  for (const sign of [1, -1]) {
    const p = north.map((value) => value * 1.32 * sign);
    if (Math.hypot(dot(p, view.right), dot(p, view.up)) < 1 && dot(p, view.toward) < 0) continue;
    label(ctx, sign > 0 ? "N" : "S", cx + dot(p, view.right) * radius + 6, cy - dot(p, view.up) * radius + 4, "#e9f0f3");
  }
  pointer(frame, sun, view, radius + 18, "Sun", COLORS.sun);
  pointer(frame, unit(snap.moon), view, radius + 18, "Moon", COLORS.moon);
}

function trackPoints(track: { offset_s: number[]; km: Vec[] }, startMs: number, ms: number, before: number, after: number) {
  const past: Vec[] = [], future: Vec[] = [];
  track.offset_s.forEach((offset, index) => {
    const at = startMs + offset * 1000;
    if (at >= ms - before && at <= ms) past.push(track.km[index]);
    if (at >= ms && at <= ms + after) future.push(track.km[index]);
  });
  return { past, future };
}

function polyline(ctx: CanvasRenderingContext2D, points: number[][], color: string, width: number, alpha: number, dash: number[] = []) {
  if (points.length < 2) return;
  ctx.beginPath();
  points.forEach(([x, y], index) => (index ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
  ctx.setLineDash(dash);
  ctx.strokeStyle = color;
  ctx.globalAlpha = alpha;
  ctx.lineWidth = width;
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.globalAlpha = 1;
}

function drawSystem(frame: Frame, snap: Snap, loaded: Loaded, camera: Camera, trueScale: boolean) {
  const { ctx, width, height } = frame;
  const sun = unit(snap.sun);
  const view = basis(longitude(sun) - 90 + camera.azimuth, camera.elevation);
  stars(frame, view);
  const scale = Math.min(width, height) * 0.45 / 420_000 * camera.zoom;
  const [cx, cy] = [width / 2, height / 2];
  const project = (p: Vec) => [cx + dot(p, view.right) * scale, cy - dot(p, view.up) * scale];
  const { result, startMs } = loaded;
  const { past, future } = trackPoints(result.moon_track, startMs, snap.ms, 14 * DAY, 14 * DAY);
  polyline(ctx, [...past, snap.moon].map(project), COLORS.track, 1.6, 0.7);
  polyline(ctx, [snap.moon, ...future].map(project), COLORS.track, 1.4, 0.55, [5, 6]);
  // Direction to the Sun, which lies about 390 times farther than the Moon.
  const tip = project(sun.map((value) => value * 470_000));
  polyline(ctx, [project([0, 0, 0]), tip], COLORS.sun, 1.4, 0.75, [2, 6]);
  label(ctx, "To the Sun", tip[0] + 8, tip[1] + 4, COLORS.sun);
  const grow = trueScale ? 1 : ENLARGE.system;
  const earthRadius = result.radii_km.earth * scale * grow, moonRadius = result.radii_km.moon * scale * grow;
  const moonAt = project(snap.moon);
  const moonInFront = dot(snap.moon, view.toward) > 0;
  const drawMoon = () => globe(frame, "moon-far", "moon", moonAt[0], moonAt[1], moonRadius, view, snap.moonMatrix, unit(snap.sun.map((value, axis) => value - snap.moon[axis])));
  if (!moonInFront) drawMoon();
  if (earthRadius > 4) atmosphere(frame, cx, cy, earthRadius);
  globe(frame, "earth-far", "earth", cx, cy, earthRadius, view, snap.earthMatrix, sun);
  if (moonInFront) drawMoon();
  label(ctx, "Earth", cx + Math.max(earthRadius, 3) + 8, cy + 4);
  label(ctx, `Moon · ${Math.round(snap.earthMoon).toLocaleString("en-US")} km`, moonAt[0] + Math.max(moonRadius, 3) + 8, moonAt[1] + 4, COLORS.moon);
}

function drawSun(frame: Frame, snap: Snap, loaded: Loaded, camera: Camera, trueScale: boolean) {
  const { ctx, width, height } = frame;
  const view = basis(camera.azimuth, camera.elevation);
  stars(frame, view);
  const { result, startMs } = loaded;
  const au = result.au_km;
  const scale = Math.min(width, height) * 0.43 / (1.04 * au) * camera.zoom;
  const [cx, cy] = [width / 2, height / 2];
  const project = (p: Vec) => [cx + dot(p, view.right) * scale, cy - dot(p, view.up) * scale];
  const { past, future } = trackPoints(result.earth_track, startMs, snap.ms, 183 * DAY, 183 * DAY);
  polyline(ctx, [...past, snap.earthHelio].map(project), COLORS.earth, 1.6, 0.65);
  polyline(ctx, [snap.earthHelio, ...future].map(project), COLORS.earth, 1.4, 0.45, [5, 6]);
  // Where Earth sits at the equinoxes and solstices: Sun longitude 0, 90, 180, 270 degrees.
  const orbit = [...past, ...future];
  const earthAt = project(snap.earthHelio);
  for (const [angle, name] of [[180, "March equinox"], [270, "June solstice"], [0, "September equinox"], [90, "December solstice"]] as const) {
    let best = orbit[0], gap = 400;
    for (const point of orbit) {
      const difference = Math.abs(((longitude(point) - angle + 540) % 360) - 180);
      if (difference < gap) { gap = difference; best = point; }
    }
    if (!best || gap > 2) continue;
    const [x, y] = project(best);
    ctx.fillStyle = "#8fa0a6";
    ctx.beginPath();
    ctx.arc(x, y, 3, 0, 7);
    ctx.fill();
    // Leave the label off when Earth is next to it; Earth's own label says enough.
    if (Math.hypot(x - earthAt[0], y - earthAt[1]) > 70) label(ctx, name, x + (x >= cx ? 8 : -8), y + (y >= cy ? 16 : -8), "#a9b6b4", x >= cx ? "left" : "right");
  }
  const sunRadius = trueScale ? Math.max(1.5, result.radii_km.sun * scale) : 12;
  const glow = ctx.createRadialGradient(cx, cy, 0, cx, cy, sunRadius * 3.2);
  glow.addColorStop(0, "#fff3c8");
  glow.addColorStop(0.3, "#ffd27a");
  glow.addColorStop(0.32, "#ffb34766");
  glow.addColorStop(1, "#ffb34700");
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(cx, cy, sunRadius * 3.2, 0, 7);
  ctx.fill();
  label(ctx, "Sun", cx + sunRadius + 8, cy - sunRadius - 4, COLORS.sun);
  const earthRadius = trueScale ? result.radii_km.earth * scale : 9;
  const toSun = unit(snap.sun);
  const moonOffset = snap.moon.map((value) => value * (trueScale ? 1 : ENLARGE.moonDistance));
  const moonAt = project(snap.earthHelio.map((value, axis) => value + moonOffset[axis]));
  const moonFront = dot(moonOffset, view.toward) > 0;
  const moon = () => globe(frame, "moon-sun", "moon", moonAt[0], moonAt[1], trueScale ? result.radii_km.moon * scale : 3.5, view, snap.moonMatrix, toSun);
  if (!moonFront) moon();
  globe(frame, "earth-sun", "earth", earthAt[0], earthAt[1], earthRadius, view, snap.earthMatrix, toSun);
  if (moonFront) moon();
  const outward = earthAt[1] >= cy ? 1 : -1;
  label(ctx, `Earth · ${(snap.earthSun / au).toFixed(4)} au`, earthAt[0], earthAt[1] + outward * 24 + 4, COLORS.earth, "center");
}

function drawMoon(frame: Frame, snap: Snap, camera: Camera) {
  const { ctx, width, height } = frame;
  const toward = unit(snap.moon.map((value) => -value));
  const north = column(snap.earthMatrix, 2);
  const up = unit(north.map((value, axis) => value - toward[axis] * dot(north, toward)));
  const view: Basis = { right: cross(up, toward), up, toward };
  stars(frame, view);
  const radius = Math.min(width, height) * 0.36 * camera.zoom;
  const [cx, cy] = [width / 2, height / 2];
  const light = unit(snap.sun.map((value, axis) => value - snap.moon[axis]));
  globe(frame, "moon-near", "moon", cx, cy, radius, view, snap.moonMatrix, light);
  // The Moon's mean centre (0°, 0°). Its offset from the disc centre is the libration.
  const centre = column(snap.moonMatrix, 0);
  if (dot(centre, toward) > 0) {
    const [x, y] = [cx + dot(centre, view.right) * radius, cy - dot(centre, view.up) * radius];
    ctx.strokeStyle = "#ff9f6b";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(x - 7, y); ctx.lineTo(x + 7, y); ctx.moveTo(x, y - 7); ctx.lineTo(x, y + 7);
    ctx.stroke();
    label(ctx, "Mean centre", x + 10, y - 8, "#ffb58f");
  }
  label(ctx, "N", cx, cy - radius - 12, "#e9f0f3", "center");
  label(ctx, "E", cx - radius - 14, cy + 4, "#e9f0f3", "center");
  label(ctx, "W", cx + radius + 14, cy + 4, "#e9f0f3", "center");
}

function drawMap(frame: Frame, snap: Snap) {
  const { ctx, width, height } = frame;
  const image = mapImage("earth");
  const mapHeight = Math.min(height, width / 2);
  const mapWidth = mapHeight * 2;
  const [left, top] = [(width - mapWidth) / 2, (height - mapHeight) / 2];
  if (image) {
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(image, left, top, mapWidth, mapHeight);
  } else {
    ctx.fillStyle = "#1d4f7d";
    ctx.fillRect(left, top, mapWidth, mapHeight);
  }
  const mask = nightMask("night", toBody(snap.earthMatrix, unit(snap.sun)));
  if (mask) ctx.drawImage(mask, left, top, mapWidth, mapHeight);
  const at = ([lat, lon]: number[]) => [left + (lon + 180) / 360 * mapWidth, top + (90 - lat) / 180 * mapHeight];
  ctx.strokeStyle = "#ffffff22";
  ctx.lineWidth = 1;
  for (let lon = -150; lon <= 150; lon += 30) { const [x] = at([0, lon]); ctx.beginPath(); ctx.moveTo(x, top); ctx.lineTo(x, top + mapHeight); ctx.stroke(); }
  for (let lat = -60; lat <= 60; lat += 30) { const [, y] = at([lat, 0]); ctx.beginPath(); ctx.moveTo(left, y); ctx.lineTo(left + mapWidth, y); ctx.stroke(); }
  const [sx, sy] = at(snap.subsolar);
  ctx.fillStyle = COLORS.sun;
  ctx.strokeStyle = COLORS.sun;
  ctx.lineWidth = 2;
  ctx.beginPath(); ctx.arc(sx, sy, 6, 0, 7); ctx.fill();
  for (let ray = 0; ray < 8; ray += 1) {
    const angle = ray * Math.PI / 4;
    ctx.beginPath(); ctx.moveTo(sx + Math.cos(angle) * 9, sy + Math.sin(angle) * 9); ctx.lineTo(sx + Math.cos(angle) * 13, sy + Math.sin(angle) * 13); ctx.stroke();
  }
  label(ctx, "Sun overhead", sx + 16, sy + 4, COLORS.sun, sx > left + mapWidth - 120 ? "right" : "left");
  const [mx, my] = at(snap.sublunar);
  ctx.fillStyle = COLORS.moon;
  ctx.beginPath(); ctx.arc(mx, my, 5.5, 0, 7); ctx.fill();
  ctx.strokeStyle = "#060a09";
  ctx.stroke();
  // During an eclipse both points coincide; drop the Moon's label below the Sun's.
  const shift = Math.hypot(mx - sx, my - sy) < 26 ? 20 : 0;
  label(ctx, "Moon overhead", mx + (shift ? 16 : 12), my + 4 + shift, COLORS.moon, mx > left + mapWidth - 120 ? "right" : "left");
}

// ---------------------------------------------------------------- formatting

const fmt = (value: number, digits = 0) => value.toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits });
const place = ([lat, lon]: number[]) => `${fmt(Math.abs(lat), 1)}° ${lat >= 0 ? "N" : "S"}, ${fmt(Math.abs(lon), 1)}° ${lon >= 0 ? "E" : "W"}`;
const localTime = (ms: number, withSeconds = true) => new Date(ms).toLocaleString("en-GB", { weekday: "short", day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", second: withSeconds ? "2-digit" : undefined });
const utcTime = (ms: number) => `${new Date(ms).toISOString().slice(0, 19).replace("T", " ")} UTC`;
function inputValue(ms: number) {
  const date = new Date(ms);
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}
function until(ms: number, from: number) {
  const days = (ms - from) / DAY;
  if (days < 1 / 24) return `in ${fmt(Math.max(1, days * 1440))} min`;
  if (days < 1) return `in ${fmt(days * 24)} h`;
  return `in ${fmt(days, 1)} days`;
}

// ---------------------------------------------------------------- component

export function SunEarthMoonLab() {
  const [view, setView] = useState<ViewName>("earth");
  const [speed, setSpeed] = useState(1);
  const [playing, setPlaying] = useState(true);
  const [live, setLive] = useState(true);
  const [trueScale, setTrueScale] = useState(false);
  const [shown, setShown] = useState<{ snap: Snap; loaded: Loaded } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [dateInput, setDateInput] = useState("");
  const [zone, setZone] = useState("");
  const canvas = useRef<HTMLCanvasElement>(null);
  const state = useRef({
    ms: 0, speed: 1, playing: true, live: true, view: "earth" as ViewName, trueScale: false,
    loaded: null as Loaded | null, fetching: false, failedAt: 0, dirty: true,
    cameras: structuredClone(DEFAULT_CAMERA), drag: null as null | { x: number; y: number; azimuth: number; elevation: number },
  });

  useEffect(() => {
    const s = state.current;
    s.ms = Date.now();
    let frameId = 0, last = performance.now(), lastShown = 0, alive = true;
    void Promise.allSettled([loadSurface("earth"), loadSurface("moon")]).then(() => { s.dirty = true; });

    function ensure() {
      const { loaded } = s;
      const forward = s.playing && !s.live ? s.speed > 0 : s.live;
      const inside = loaded && s.ms >= loaded.startMs + 0.02 * loaded.span && s.ms <= loaded.startMs + 0.8 * loaded.span;
      const coarse = loaded && loaded.span > 4 * spanFor(s.speed);
      if ((inside && !coarse) || s.fetching || performance.now() - s.failedAt < 4000) return;
      s.fetching = true;
      setLoading(true);
      fetchWindow(s.ms, s.speed, forward).then((next) => {
        if (!alive) return;
        s.loaded = next;
        s.dirty = true;
        setError(null);
      }, (reason: Error) => {
        if (!alive) return;
        s.failedAt = performance.now();
        setError(reason.message);
      }).finally(() => {
        s.fetching = false;
        if (alive) setLoading(false);
      });
    }

    function tick(now: number) {
      if (!alive) return;
      const elapsed = Math.min(1, (now - last) / 1000);
      last = now;
      if (s.live) { s.ms = Date.now(); s.dirty = true; }
      else if (s.playing) { s.ms = Math.max(MIN_MS, Math.min(MAX_MS, s.ms + elapsed * 1000 * s.speed)); s.dirty = true; }
      ensure();
      const element = canvas.current;
      if (element && s.loaded && s.dirty) {
        s.dirty = false;
        const box = element.getBoundingClientRect();
        const ratio = Math.min(window.devicePixelRatio || 1, 1.6);
        const [width, height] = [Math.max(1, box.width), Math.max(1, box.height)];
        if (element.width !== Math.round(width * ratio)) element.width = Math.round(width * ratio);
        if (element.height !== Math.round(height * ratio)) element.height = Math.round(height * ratio);
        const ctx = element.getContext("2d");
        if (ctx) {
          ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
          ctx.clearRect(0, 0, width, height);
          const frame = { ctx, width, height, ratio };
          const snap = snapshot(s.loaded, s.ms);
          const camera = s.cameras[s.view];
          if (s.view === "earth") drawEarth(frame, snap, camera);
          else if (s.view === "system") drawSystem(frame, snap, s.loaded, camera, s.trueScale);
          else if (s.view === "sun") drawSun(frame, snap, s.loaded, camera, s.trueScale);
          else if (s.view === "moon") drawMoon(frame, snap, camera);
          else drawMap(frame, snap);
          if (now - lastShown > 200) { lastShown = now; setShown({ snap, loaded: s.loaded }); }
        }
      }
      frameId = requestAnimationFrame(tick);
    }
    frameId = requestAnimationFrame(tick);
    const resize = new ResizeObserver(() => { s.dirty = true; });
    if (canvas.current) resize.observe(canvas.current);
    queueMicrotask(() => { if (alive) { setDateInput(inputValue(s.ms)); setZone(Intl.DateTimeFormat().resolvedOptions().timeZone); } });
    return () => { alive = false; cancelAnimationFrame(frameId); resize.disconnect(); };
  }, []);

  function update(changes: Partial<{ speed: number; playing: boolean; live: boolean; ms: number }>) {
    const s = state.current;
    Object.assign(s, changes);
    if (changes.live) s.ms = Date.now();
    s.dirty = true;
    if (changes.speed !== undefined) setSpeed(changes.speed);
    if (changes.playing !== undefined) setPlaying(changes.playing);
    if (changes.live !== undefined) setLive(changes.live);
  }
  const goLive = () => update({ live: true, playing: true, speed: 1 });
  const togglePlay = () => update(playing ? { playing: false, live: false } : { playing: true });
  const jump = (offset: number) => update({ live: false, ms: Math.max(MIN_MS, Math.min(MAX_MS, state.current.ms + offset)) });
  function chooseSpeed(value: string) {
    const next = Number(value);
    update(next === 1 && live ? { speed: 1 } : { speed: next, live: false, playing: true });
  }
  function goTo(event: FormEvent) {
    event.preventDefault();
    const target = new Date(dateInput).getTime();
    if (Number.isFinite(target)) update({ live: false, playing: false, ms: Math.max(MIN_MS, Math.min(MAX_MS, target)) });
  }
  function chooseView(next: ViewName) {
    state.current.view = next;
    state.current.dirty = true;
    setView(next);
  }
  function camera(changes: Partial<Camera> | null) {
    const s = state.current;
    s.cameras[s.view] = changes ? { ...s.cameras[s.view], ...changes } : { ...DEFAULT_CAMERA[s.view] };
    s.dirty = true;
  }
  const zoom = (factor: number) => camera({ zoom: Math.max(0.4, Math.min(view === "sun" ? 40 : 6, state.current.cameras[view].zoom * factor)) });
  function down(event: PointerEvent<HTMLCanvasElement>) {
    if (view === "map" || view === "moon") return;
    const current = state.current.cameras[view];
    state.current.drag = { x: event.clientX, y: event.clientY, azimuth: current.azimuth, elevation: current.elevation };
    event.currentTarget.setPointerCapture(event.pointerId);
  }
  function move(event: PointerEvent<HTMLCanvasElement>) {
    const drag = state.current.drag;
    if (!drag) return;
    camera({ azimuth: drag.azimuth - (event.clientX - drag.x) * 0.35, elevation: Math.max(-89, Math.min(89, drag.elevation + (event.clientY - drag.y) * 0.35)) });
  }

  const snap = shown?.snap;
  const result = shown?.loaded.result;
  const upcoming = snap && result ? result.phases.filter((phase) => Date.parse(phase.time_utc) > snap.ms).slice(0, 4) : [];
  const lastNew = snap && result ? result.phases.filter((phase) => phase.name === "New moon" && Date.parse(phase.time_utc) <= snap.ms).at(-1) : undefined;
  const notes: Record<ViewName, string> = {
    earth: "Earth lit by the Sun at this instant. Ecliptic north is up, so the 23.4° tilt of the spin axis shows. The camera follows the Sun; drag to turn it.",
    system: `The Moon’s path for 14 days before (solid) and after (dashed) this instant around Earth. ${trueScale ? "Bodies are to scale." : `Bodies are drawn ${ENLARGE.system}× larger.`} Ecliptic north is up and the Sun is to the right.`,
    sun: `Earth’s orbit for half a year either side, seen from above the ecliptic with the March-equinox direction to the right. ${trueScale ? "Everything is to scale." : `The Sun and Earth are enlarged and the Moon is drawn ${ENLARGE.moonDistance}× farther out.`}`,
    moon: "The Moon as seen from Earth’s centre, with north up and east to the left as in the sky. The cross marks the Moon’s mean centre: its drift from the middle of the disc is libration.",
    map: "Night shading with a twilight band, and the points where the Sun and the Moon are directly overhead.",
  };

  return (
    <div className="sky-lab">
      <section className="panel sky-clock" aria-live="off">
        <div className="sky-time">
          <span className={`sky-badge${live ? " live" : ""}`}>{live ? <><Radio size={14} />Live</> : playing ? `Time-lapse ${SPEEDS.find(([key]) => Number(key) === speed)?.[1] ?? ""}` : "Paused"}</span>
          <strong suppressHydrationWarning>{snap ? localTime(snap.ms) : "Loading…"}</strong>
          <small suppressHydrationWarning>{snap ? `${utcTime(snap.ms)} · ${zone} time` : " "}</small>
        </div>
        <div className="sky-controls">
          <div className="sky-buttons" role="group" aria-label="Move in time">
            <button type="button" className="scene-button" onClick={() => jump(-DAY)} title="Back one day" aria-label="Back one day"><ChevronsLeft size={17} /></button>
            <button type="button" className="scene-button" onClick={() => jump(-3_600_000)} title="Back one hour" aria-label="Back one hour"><ChevronLeft size={17} /></button>
            <button type="button" className="play-button" onClick={togglePlay} aria-label={playing ? "Pause" : "Play"}>{playing ? <Pause size={19} /> : <Play size={19} />}</button>
            <button type="button" className="scene-button" onClick={() => jump(3_600_000)} title="Forward one hour" aria-label="Forward one hour"><ChevronRight size={17} /></button>
            <button type="button" className="scene-button" onClick={() => jump(DAY)} title="Forward one day" aria-label="Forward one day"><ChevronsRight size={17} /></button>
            <button type="button" className="button sky-now" onClick={goLive} disabled={live}>Now</button>
          </div>
          <Choice label="Playback speed" value={String(speed)} options={SPEEDS} onChange={chooseSpeed} />
          <form className="sky-date" onSubmit={goTo}>
            <label><span>Go to a date</span><input type="datetime-local" min="1972-01-02T00:00" max="2099-12-29T23:59" required value={dateInput} onChange={(event) => setDateInput(event.target.value)} /></label>
            <button type="submit" className="button">Show</button>
          </form>
        </div>
      </section>

      {error ? <div className="error-banner lab-error" role="alert"><AlertCircle size={18} /><span>{error}</span></div> : null}

      <section className="stage">
        <header>
          <h2>{VIEWS.find(([key]) => key === view)?.[1]}</h2>
          <Choice label="View" value={view} options={VIEWS} onChange={chooseView} />
        </header>
        <div className={`space-view tall${view === "map" ? " sky-map" : ""}`}>
          <canvas ref={canvas} role="img" aria-label={snap ? `${VIEWS.find(([key]) => key === view)?.[1]}. Moon ${snap.phase.toLowerCase()}, ${fmt(snap.illuminated * 100)}% lit.` : "Loading the Sun, Earth and Moon"}
            onPointerDown={down} onPointerMove={move} onPointerUp={() => { state.current.drag = null; }} onPointerCancel={() => { state.current.drag = null; }}
            onWheel={(event) => { if (view !== "map") zoom(event.deltaY < 0 ? 1.1 : 1 / 1.1); }} style={{ cursor: view === "map" || view === "moon" ? "default" : undefined }} />
          {!snap ? <div className="sky-wait" role="status"><LoaderCircle className="spin" size={20} />Computing positions…</div> : null}
          {loading && snap ? <div className="sky-fetch" role="status"><LoaderCircle className="spin" size={14} />Updating</div> : null}
          {view !== "map" ? <div className="space-tools">
            {view === "system" || view === "sun" ? <label className="sky-scale"><input type="checkbox" checked={trueScale} onChange={(event) => { setTrueScale(event.target.checked); state.current.trueScale = event.target.checked; state.current.dirty = true; }} />True scale</label> : null}
            <button type="button" className="scene-button" onClick={() => zoom(1 / 1.25)} aria-label="Zoom out"><Minus size={16} /></button>
            <button type="button" className="scene-button" onClick={() => zoom(1.25)} aria-label="Zoom in"><Plus size={16} /></button>
            <button type="button" className="scene-button" onClick={() => camera(null)} aria-label="Reset view" title="Reset view"><ScanLine size={16} /></button>
          </div> : null}
        </div>
        <div className="stage-caption"><p>{notes[view]}</p></div>
      </section>

      {snap && result ? <>
        <Stats items={[
          { label: "Moon phase", value: snap.phase, note: lastNew ? `Moon age ${fmt((snap.ms - Date.parse(lastNew.time_utc)) / DAY, 1)} days` : undefined },
          { label: "Moon lit", value: fmt(snap.illuminated * 100, 1), unit: "%" },
          { label: "Earth–Moon distance", value: fmt(snap.earthMoon), unit: "km", note: `Light takes ${fmt(snap.earthMoon / 299_792.458, 2)} s` },
          { label: "Earth–Sun distance", value: fmt(snap.earthSun / 1e6, 3), unit: "million km", note: `${fmt(snap.earthSun / result.au_km, 4)} au · light ${fmt(snap.earthSun / 299_792.458 / 60, 2)} min` },
        ]} />
        <div className="sky-details">
          <section className="panel">
            <h2>Overhead points</h2>
            <dl className="sky-list">
              <div><dt>Sun directly overhead</dt><dd>{place(snap.subsolar)}</dd></div>
              <div><dt>Moon directly overhead</dt><dd>{place(snap.sublunar)}</dd></div>
              <div><dt>Moon libration (centre of the visible face)</dt><dd>{place(snap.libration)}</dd></div>
            </dl>
          </section>
          <section className="panel">
            <h2>Next lunar phases</h2>
            <ol className="sky-list">
              {upcoming.map((phase) => {
                const at = Date.parse(phase.time_utc);
                return <li key={phase.time_utc}><span>{phase.name}</span><strong suppressHydrationWarning>{localTime(at, false)}</strong><small>{until(at, snap.ms)}</small></li>;
              })}
            </ol>
          </section>
        </div>
        <details className="panel lab-model"><summary>Model limits and reference frame<ChevronDown size={16} /></summary><p>{result.frame}</p><ul>{result.notices.map((notice) => <li key={notice}>{notice}</li>)}</ul></details>
      </> : null}
    </div>
  );
}

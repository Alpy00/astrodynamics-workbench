"use client";

import { Crosshair, Eye, Minus, Plus, RotateCcw } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";

import { ExpandButton } from "@/components/expand-button";
import { getBodyPreset, type BodyTextureKind } from "@/lib/body-presets";
import type { CraftModel } from "@/lib/craft-models";
import { drawGlobe, onSurfaceReady } from "@/lib/globe-view";
import { attachView } from "@/lib/view-input";

type Vec = number[];
export interface SceneTrack {
  name: string; points: Vec[]; color: string; width?: number; dash?: number[];
  /** Dim the whole path and brighten the part already flown. */
  trail?: boolean;
  /** Optional color per sample, for example sunlight or throttle. */
  colors?: string[];
  legend?: boolean;
}
export interface SceneMover {
  name: string; points: Vec[]; color: string; size?: number; ship?: boolean; label?: boolean;
  /** Planets and the Moon become globes by name once they are large enough on screen. Other bodies need these two. */
  radius?: number; texture?: BodyTextureKind;
  /** Offer a camera that flies behind this mover with the horizon level. */
  chase?: boolean;
  /** Leave this mover out of the list of things to follow. */
  follow?: boolean;
  /** Every craft with a path offers a camera on board. Switch it off where the picture is not to scale. */
  onboard?: boolean;
  /**
   * A solid model instead of a dot, at true size but never smaller than `pixels` across.
   * `pose` gives its forward, left and up directions. Without it the craft flies nose first.
   */
  model?: CraftModel; pixels?: number; pose?: Vec[];
  /** A faint dot marks a mover behind a globe. Switch it off for large groups. */
  ghost?: boolean;
  /** Draw nothing, for example when the camera sits inside this craft. */
  hidden?: boolean;
}
export interface SceneMarker { name: string; at: Vec; color: string; shape?: "dot" | "ring" | "diamond" | "flash"; label?: boolean }
export interface SceneArrow { from: Vec; to: Vec; color: string; label?: string }
export interface SceneBody {
  name: string; radius: number; texture: BodyTextureKind; light?: Vec; glow?: string;
  /** Smallest drawn radius in pixels. Used when true scale would be invisible. */
  minimum?: number; rings?: boolean;
  /** Body-fixed to scene rotation, row-major, for the frame on screen. */
  rotation?: number[];
}
export interface SpaceSceneProps {
  label: string; frame?: number; tracks?: SceneTrack[]; movers?: SceneMover[]; markers?: SceneMarker[]; arrows?: SceneArrow[];
  body?: SceneBody; fit?: Vec[]; centerOnBody?: boolean;
  /** Frame only the `fit` points, even when the body then fills the background. */
  closeUp?: boolean; azimuth?: number; elevation?: number; tall?: boolean;
  /** Extra azimuth and elevation (deg) that may change with every frame, for example to keep a
   *  ship on the near side of its planet. The user's own turning adds to it. */
  swing?: [number, number];
  overlay?: ReactNode; note?: ReactNode; top?: boolean; unit?: "km" | "m";
  /** Mover to follow when the view opens. Add "/chase" to fly behind it, "/onboard" to sit in it. */
  follow?: string; zoom?: number;
  /** Called when the reader steps on board or leaves again. */
  onBoard?: (aboard: boolean) => void;
  /** Focal length in picture heights. 2 looks calm and shows 28 deg; 0.7 shows 71 deg. */
  lens?: number;
  /** Hide the scale bar where the picture has no true lengths. */
  scaleBar?: boolean;
}

const AU = 149597870.7;
/** How much higher than life the mountains of the Earth may be drawn. */
const PEAKS = [[1, "True to scale"], [12, "Up to 12 times higher"], [30, "Up to 30 times higher"]] as const;
const STARS = Array.from({ length: 2600 }, (_, index) => {
  const noise = (salt: number) => { const x = Math.sin(index * 127.1 + salt * 311.7) * 43758.5453; return x - Math.floor(x); };
  const z = 2 * noise(1) - 1, angle = noise(2) * 2 * Math.PI, ring = Math.sqrt(1 - z * z), size = noise(3);
  return [ring * Math.cos(angle), ring * Math.sin(angle), z, size > 0.97 ? 1.9 : size > 0.8 ? 1.3 : 0.9, size > 0.97 ? 0.95 : 0.2 + 0.45 * noise(4)];
});

const dot = (a: Vec, b: Vec) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const plus = (a: Vec, b: Vec, scale = 1) => [a[0] + b[0] * scale, a[1] + b[1] * scale, a[2] + b[2] * scale];
const cross = (a: Vec, b: Vec) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a: Vec) => { const size = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / size, a[1] / size, a[2] / size]; };

/** Interpolate between neighbouring API samples for smooth motion. */
export function sampleAt(points: Vec[], frame: number): Vec {
  const index = Math.max(0, Math.min(points.length - 1, Math.floor(frame)));
  const next = points[Math.min(points.length - 1, index + 1)];
  const mix = Math.max(0, frame - index);
  return points[index].map((value, axis) => value + (next[axis] - value) * mix);
}

function scaleLabel(distance: number, unitName: "km" | "m"): string {
  if (distance >= AU * 0.09) return `${Number((distance / AU).toPrecision(2))} au`;
  if (unitName === "m" && distance < 1) return `${Math.round(distance * 1000)} m`;
  if (distance < 1) return `${Number((distance * 1000).toPrecision(2))} m`;
  return `${distance.toLocaleString("en-US")} km`;
}

interface View { azimuth: number; elevation: number; zoom: number; shift: Vec }
interface Lens { eye: Vec; target: Vec; right: Vec; up: Vec; toward: Vec; focal: number; scale: number; centre: [number, number]; seat?: Seat; craft?: SceneMover }
interface Frame { width: number; height: number; ratio: number; inset: number }
interface Bounds { center: Vec; radius: number; scale: (frame: Frame) => number }
interface Hit { name: string; x: number; y: number; size: number }
const EAST = [1, 0, 0], NORTH = [0, 0, 1];

/** Camera axes from two angles, measured from `ahead` about `pole`. */
function axes(azimuth: number, elevation: number, ahead: Vec = EAST, pole: Vec = NORTH) {
  const [a, e] = [azimuth, elevation].map((value) => value * Math.PI / 180);
  const side = cross(pole, ahead);
  const mix = (x: number, y: number, z: number) => [0, 1, 2].map((axis) => ahead[axis] * x + side[axis] * y + pole[axis] * z);
  return {
    right: mix(-Math.sin(a), Math.cos(a), 0),
    up: mix(-Math.sin(e) * Math.cos(a), -Math.sin(e) * Math.sin(a), Math.cos(e)),
    toward: mix(Math.cos(e) * Math.cos(a), Math.cos(e) * Math.sin(a), Math.sin(e)),
  };
}

/** Forward, left and up directions of a craft that flies nose first with its top away from the body. */
function flightPose(points: Vec[], now: number): Vec[] {
  const at = sampleAt(points, now), last = points.length - 1;
  const up = Math.hypot(...at) > 0 ? unit(at) : NORTH;
  const step = plus(sampleAt(points, Math.min(last, now + 1.5)), sampleAt(points, Math.max(0, now - 1.5)), -1);
  const flat = plus(step, up, -dot(step, up));
  const ahead = Math.hypot(...flat) > 1e-9 ? unit(flat) : unit(cross(Math.abs(up[2]) > 0.95 ? EAST : NORTH, up));
  return [ahead, cross(up, ahead), up];
}

const chased = (focus: string) => focus.endsWith("/chase");
const boarded = (focus: string) => focus.endsWith("/onboard");
const subject = (focus: string) => focus.replace(/\/(chase|onboard)$/, "");
const AHEAD = "@ahead", BACK = "@back";
const LOOK: View = { azimuth: 180, elevation: 0, zoom: 1, shift: [0, 0, 0] };

/** Movers that carry a camera: any craft that travels along a path. */
const riders = (scene: SpaceSceneProps) => (scene.movers ?? []).filter((mover) => mover.onboard !== false && (mover.ship || mover.model) && mover.points.length > 2);

/** Every body with a real size: the central one first, then planets and moons that move. */
function spheres(scene: SpaceSceneProps, now: number): { name: string; at: Vec; radius: number }[] {
  return [
    ...(scene.body ? [{ name: scene.body.name, at: [0, 0, 0], radius: scene.body.radius }] : []),
    ...(scene.movers ?? []).flatMap((mover) => {
      const radius = mover.texture && mover.radius ? mover.radius : getBodyPreset(mover.name)?.meanRadiusKm;
      return radius ? [{ name: mover.name, at: sampleAt(mover.points, now), radius }] : [];
    }),
  ];
}

/** A smooth curve through the samples, so a camera on board does not turn in little jerks. */
function glide(points: Vec[], frame: number): Vec {
  const last = points.length - 1, index = Math.max(0, Math.min(last - 1, Math.floor(frame))), t = Math.max(0, Math.min(1, frame - index));
  const [a, b, c, d] = [points[Math.max(0, index - 1)], points[index], points[index + 1], points[Math.min(last, index + 2)]];
  return b.map((_, axis) => b[axis] + 0.5 * t * (c[axis] - a[axis] + t * (2 * a[axis] - 5 * b[axis] + 4 * c[axis] - d[axis] + t * (3 * (b[axis] - c[axis]) + d[axis] - a[axis]))));
}

interface Seat { eye: Vec; up: Vec; near: number; clear: number; ahead: Vec; front: Vec; pole: Vec; tilt: number; dip: number; away: number | null;
  /** Set where a planet-to-planet path runs through the centre of a body. */
  within?: string }

/** Where the camera on board sits, and the direction it faces before the user turns their head. */
function seat(scene: SpaceSceneProps, craft: SceneMover, gaze: string): Seat {
  const now = scene.frame ?? 0, { points } = craft, last = points.length - 1;
  const at = glide(points, now), around = spheres(scene, now);
  // Up points away from whatever looks largest, and to the north of the scene far from everything.
  // Weighting by size keeps the change gradual.
  let up = [0, 0, 0.0036], gap = Infinity, nearest = around[0], largest = 0;
  for (const item of around) {
    const from = plus(at, item.at, -1), range = Math.hypot(...from), size = item.radius / Math.max(range, item.radius * 0.5);
    if (range > 0 && !(scene.body?.glow && item === around[0])) up = plus(up, unit(from), size * size);
    if (range - item.radius < gap) { gap = range - item.radius; nearest = item; }
    largest = Math.max(largest, range > 0 ? item.radius / range : 1);
  }
  up = unit(up);
  const middle = Math.max(0, Math.min(last - 1, Math.floor(now)));
  const step = plus(glide(points, Math.min(last, now + 0.5)), glide(points, Math.max(0, now - 0.5)), -1);
  const still = Math.hypot(...step) === 0;
  const ahead = still ? flightPose(points, now)[0] : unit(step);
  const flat = plus(ahead, up, -dot(ahead, up));
  const level = Math.hypot(...flat) > 0.02 ? unit(flat) : unit(cross(Math.abs(up[2]) > 0.95 ? EAST : NORTH, up));
  // Sit a little above the drawn path, so the way ahead is a line to follow and not a point.
  const bend = Math.hypot(...plus(glide(points, middle + 0.5), sampleAt(points, middle + 0.5), -1));
  const radius = nearest?.radius ?? 1;
  const inside = gap < -0.02 * radius;
  const within = inside ? nearest.name : undefined;
  const lift = !Number.isFinite(gap) ? 1 : inside ? 3 * radius : Math.max(gap * 0.02, radius * 0.0006, Math.min(bend * 2.5, gap * 0.5));
  const eye = plus(at, up, lift);
  // Lines start a little way off, so the craft's own path does not cut the picture in two.
  const clear = Math.max(lift * 0.4, Number.isFinite(gap) ? Math.abs(gap) * 0.4 : 0);
  const dip = Math.acos(Math.min(1, largest)) * 180 / Math.PI;
  const target = around.find((item) => item.name === gaze);
  if (target) {
    const line = plus(target.at, eye, -1), front = unit(line);
    // Looking straight down, the way ahead is at the top of the picture.
    const pole = Math.abs(dot(front, up)) > 0.9 ? level : up;
    return { eye, up, near: lift * 0.4, clear, within, ahead, front, pole: unit(plus(pole, front, -dot(pole, front))), tilt: 0, dip, away: Math.max(0, Math.hypot(...plus(target.at, at, -1)) - target.radius) };
  }
  // Close to a body the horizon stays near the middle of the picture. Far out the view is level.
  const share = Math.max(0, Math.min(1, (72 - dip) / 22));
  return { eye, up, near: lift * 0.4, clear, within, ahead, front: gaze === BACK ? level.map((value) => -value) : level, pole: up, tilt: share * share * (3 - 2 * share) * dip * 0.85, dip, away: null };
}
function focusPoint(scene: SpaceSceneProps, focus: string, bounds: Bounds): Vec {
  if (focus === "@body") return [0, 0, 0];
  const mover = scene.movers?.find((item) => item.name === subject(focus));
  return mover ? sampleAt(mover.points, scene.frame ?? 0) : bounds.center;
}

function lensFor(scene: SpaceSceneProps, view: View, focus: string, bounds: Bounds, frame: Frame, gaze = AHEAD): Lens {
  const craft = boarded(focus) ? scene.movers?.find((item) => item.name === subject(focus)) : undefined;
  if (craft) {
    const place = seat(scene, craft, gaze);
    const turned = axes(view.azimuth, Math.max(-90, Math.min(90, place.tilt + view.elevation)), place.front, place.pole);
    const focal = 0.72 * Math.max(frame.width, frame.height * 0.9) * view.zoom;
    return { eye: place.eye, target: place.eye, ...turned, focal, scale: focal / (place.near * 50), centre: [frame.width / 2, frame.inset + (frame.height - frame.inset) / 2], seat: place, craft };
  }
  const point = focusPoint(scene, focus, bounds);
  let turned = axes(view.azimuth, view.elevation);
  if (chased(focus)) {
    // Local axes of the followed craft: up is away from the body, ahead is the direction of travel.
    const points = scene.movers?.find((item) => `${item.name}/chase` === focus)?.points ?? [point];
    const [ahead, , pole] = flightPose(points, scene.frame ?? 0);
    turned = axes(view.azimuth, view.elevation, ahead, pole);
  }
  const target = plus(point, view.shift);
  const scale = bounds.scale(frame) * view.zoom;
  const focal = (scene.lens ?? 2) * frame.height;
  let distance = focal / scale;
  const { body } = scene;
  let eye = plus(target, turned.toward, distance);
  if (body && !body.glow) {
    // Never put the camera inside the body: back out along the line of sight until it is outside.
    const limit = body.radius * 1.004;
    const along = dot(target, turned.toward), gap = along * along - (dot(target, target) - limit * limit);
    if (Math.hypot(...eye) < limit && gap > 0) distance = Math.max(distance, -along + Math.sqrt(gap));
    eye = plus(target, turned.toward, distance);
  }
  return { eye, target, ...turned, focal: distance * scale, scale, centre: [frame.width / 2, frame.inset + (frame.height - frame.inset) / 2] };
}

interface Globe { at: Vec; radius: number; pixels: number; x: number; y: number; depth: number }

function paint(ctx: CanvasRenderingContext2D, frame: Frame, scene: SpaceSceneProps, lens: Lens, peaks: number): Hit[] {
  const { width, height, ratio } = frame;
  const { tracks = [], movers = [], markers = [], arrows = [], body, frame: now = 0, unit: unitName = "km" } = scene;
  const { eye, right, up, toward, focal, scale, centre } = lens;
  const near = focal / scale * 0.02;
  const clear = lens.seat?.clear ?? near;
  const place = (point: Vec): [number, number, number] => {
    const p = [point[0] - eye[0], point[1] - eye[1], point[2] - eye[2]];
    const depth = -dot(p, toward);
    const size = focal / Math.max(depth, near);
    return [centre[0] + dot(p, right) * size, centre[1] - dot(p, up) * size, depth];
  };
  ctx.clearRect(0, 0, width, height);
  // Stars sit at infinity, so they only answer to the direction of view.
  ctx.fillStyle = "#dcebf5";
  for (const [x, y, z, size, bright] of STARS) {
    const depth = -(x * toward[0] + y * toward[1] + z * toward[2]);
    if (depth < 0.55) continue;
    const reach = (lens.seat ? focal : 1.15 * Math.max(width, height)) / depth;
    const [sx, sy] = [centre[0] + (x * right[0] + y * right[1] + z * right[2]) * reach, centre[1] - (x * up[0] + y * up[1] + z * up[2]) * reach];
    if (sx < 0 || sy < 0 || sx > width || sy > height) continue;
    ctx.globalAlpha = bright;
    ctx.fillRect(sx, sy, size, size);
  }
  ctx.globalAlpha = 1;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  const globes: Globe[] = [];
  function globe(at: Vec, trueRadius: number, minimum: number): Globe {
    const [x, y, depth] = place(at);
    const size = focal / Math.max(depth, near);
    const radius = Math.max(trueRadius, minimum / size);
    const item = { at, radius, pixels: radius * size, x, y, depth };
    if (depth > -trueRadius) globes.push(item);
    return item;
  }
  /** True when a globe stands between the camera and the point. */
  function hidden(point: Vec, slack = 0.997, except?: Globe | null): boolean {
    const d = plus(point, eye, -1);
    const a = dot(d, d);
    return globes.some((item) => {
      if (item === except) return false;
      const { at, radius } = item;
      const limit = radius * slack;
      const e = plus(eye, at, -1), b = dot(e, d), gap = b * b - a * (dot(e, e) - limit * limit);
      if (gap <= 0) return false;
      const t = (-b - Math.sqrt(gap)) / a;
      return t > 0 && t < 1 - 1e-9;
    });
  }

  const placed = movers.filter((mover) => !mover.hidden && mover !== lens.craft).map((mover) => {
    const at = sampleAt(mover.points, now);
    const known = getBodyPreset(mover.name);
    const real = mover.texture && mover.radius ? { radius: mover.radius, texture: mover.texture } : known ? { radius: known.meanRadiusKm, texture: known.texture } : null;
    return { mover, at, texture: real?.texture, ball: real ? globe(at, real.radius, mover.size ?? 5) : null };
  });
  const central = body ? globe([0, 0, 0], body.radius, body.minimum ?? 3) : null;
  const light = body?.light ? unit(body.light) : lens.seat ? unit(plus(lens.seat.up, lens.seat.ahead, 0.7)) : unit([0, 1, 2].map((axis) => -0.55 * right[axis] + 0.5 * up[axis] + 0.67 * toward[axis]));
  function ring(front: boolean) {
    if (!body?.rings || !central) return;
    for (let step = 0; step < 14; step += 1) {
      const radius = body.radius * (1.25 + 1.05 * step / 13);
      const color = ["#aa9777", "#e3d3ad", "#7b6b57", "#d8c9a7"][step % 4];
      const loop = Array.from({ length: 121 }, (_, index) => [radius * Math.cos(index * Math.PI / 60), radius * Math.sin(index * Math.PI / 60), 0]);
      stroke(loop, color, Math.max(1, central.pixels * 0.07), 0.6, [], front ? "visible" : "covered");
    }
  }
  function ball(item: Globe, texture: BodyTextureKind, rotation?: number[]) {
    // A central star lights its planets from where it stands.
    const lit = body?.glow ? unit(item.at.map((value) => -value)) : light;
    // Close to the ground the mountains sink to their true height, so the camera always stays far above them.
    const above = Math.hypot(...plus(eye, item.at, -1)) / item.radius - 1;
    drawGlobe(ctx, { relief: Math.min(peaks, Math.max(1, above * 72)),
      kind: texture, eye: [0, 1, 2].map((axis) => (eye[axis] - item.at[axis]) / item.radius), right, up, toward, focal, centre,
      width, height, ratio, rotation, light: lit, ambient: body?.light || body?.glow ? lens.seat ? 0.16 : 0.07 : 0.2,
    });
  }

  /** Draw a line in space, cut exactly where a globe covers it. */
  function stroke(points: Vec[], color: string, size: number, opacity: number, dash: number[] = [], show: "visible" | "covered" = "visible") {
    const want = show === "covered";
    ctx.beginPath();
    let open = false;
    let before = points[0], beforeSeen = globes.length ? hidden(before) === want : !want, beforeAt = place(before);
    for (let index = 1; index < points.length; index += 1) {
      const next = points[index];
      const seen = globes.length ? hidden(next) === want : !want;
      const at = place(next);
      let [from, to] = [beforeAt, at];
      let drawn = beforeSeen || seen;
      if (drawn && beforeSeen !== seen) {
        let [a, b] = [before, next];
        for (let step = 0; step < 7; step += 1) {
          const middle = plus(a, plus(b, a, -1), 0.5);
          if ((hidden(middle) === want) === beforeSeen) a = middle; else b = middle;
        }
        if (beforeSeen) to = place(a); else from = place(b);
      }
      if (from[2] < clear || to[2] < clear) {
        if (from[2] < clear && to[2] < clear) drawn = false;
        else {
          const [a, b] = [before, next];
          const cut = plus(a, plus(b, a, -1), (clear * 1.01 - from[2]) / (to[2] - from[2]));
          if (from[2] < clear) { from = place(cut); open = false; } else to = place(cut);
        }
      }
      if (drawn) {
        if (!open || !beforeSeen) ctx.moveTo(from[0], from[1]);
        ctx.lineTo(to[0], to[1]);
      }
      open = drawn && seen && at[2] >= clear;
      before = next; beforeSeen = seen; beforeAt = at;
    }
    ctx.setLineDash(dash);
    ctx.strokeStyle = color;
    ctx.globalAlpha = opacity;
    ctx.lineWidth = size;
    ctx.stroke();
    ctx.globalAlpha = 1;
    ctx.setLineDash([]);
  }
  function painted(points: Vec[], colors: string[], size: number, opacity: number) {
    let begin = 0;
    for (let index = 1; index <= points.length; index += 1) {
      if (index < points.length && colors[index] === colors[begin]) continue;
      const piece = points.slice(Math.max(0, begin - 1), index);
      if (piece.length > 1) stroke(piece, colors[begin], size, opacity);
      begin = index;
    }
  }

  const occupied: number[][] = [];
  function label(text: string, x: number, y: number, gap: number, color: string) {
    ctx.font = "600 13px 'Archivo Variable', 'Helvetica Neue', Arial, sans-serif";
    const size = ctx.measureText(text).width;
    const places = [[x + gap, y + 4], [x - gap - size, y + 4], [x - size / 2, y - gap - 4], [x - size / 2, y + gap + 13], [x + gap, y - gap - 6], [x + gap, y + gap + 14]];
    const free = places.find(([left, base]) => left > 4 && left + size < width - 4 && base > 14 && base < height - 6
      && !occupied.some(([l, t, r, b]) => left < r && left + size > l && base - 12 < b && base + 4 > t)) ?? null;
    if (!free) return;
    occupied.push([free[0] - 4, free[1] - 13, free[0] + size + 4, free[1] + 5]);
    ctx.lineWidth = 4;
    ctx.strokeStyle = "#0a0d15dd";
    ctx.strokeText(text, free[0], free[1]);
    ctx.fillStyle = color;
    ctx.fillText(text, free[0], free[1]);
  }

  ring(false);
  // Below a few pixels a photograph is only a dark speck, so a plain bright dot stands in.
  const drawings: { depth: number; draw: () => void }[] = placed.flatMap(({ texture, ball: item }) => item && texture && item.pixels >= 9
    ? [{ depth: Math.hypot(...plus(eye, item.at, -1)), draw: () => ball(item, texture) }] : []);
  if (body && central && !(body.glow && central.depth < near)) drawings.push({
    depth: Math.hypot(...eye),
    draw: () => {
      if (!body.glow) { ball(central, body.texture, body.rotation); return; }
      const { x, y, pixels } = central;
      for (const [reach, stops] of [[6, [[0, `${body.glow}88`], [0.3, `${body.glow}2b`], [1, `${body.glow}00`]]], [1, [[0, "#fffbe8"], [0.65, body.glow], [1, "#f59c38"]]]] as const) {
        const glow = ctx.createRadialGradient(x, y, reach === 6 ? pixels * 0.6 : 0, x, y, pixels * reach);
        for (const [stop, color] of stops) glow.addColorStop(stop, color);
        ctx.fillStyle = glow;
        ctx.beginPath(); ctx.arc(x, y, pixels * reach, 0, 7); ctx.fill();
      }
    },
  });
  for (const item of drawings.sort((a, b) => b.depth - a.depth)) item.draw();
  ring(true);

  for (const track of tracks) {
    if (track.points.length < 2) continue;
    const size = track.width ?? 2;
    if (track.colors) painted(track.points, track.colors, size, track.trail ? 0.5 : 0.95);
    else stroke(track.points, track.color, size, track.trail ? 0.36 : track.dash ? 0.75 : 0.9, track.dash);
    if (track.trail && now > 0) {
      const flown = [...track.points.slice(0, Math.floor(now) + 1), sampleAt(track.points, now)];
      stroke(flown, track.color, size + 6, 0.13);
      if (track.colors) painted(flown, track.colors, size + 1.4, 1);
      else stroke(flown, track.color, size + 0.9, 1);
    }
  }

  for (const arrow of lens.seat ? [] : arrows) {
    const [x0, y0, z0] = place(arrow.from);
    const [x1, y1, z1] = place(arrow.to);
    const size = Math.hypot(x1 - x0, y1 - y0);
    if (size < 6 || z0 < near || z1 < near) continue;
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
  const marks = markers.map((marker) => ({ marker, at: place(marker.at), covered: hidden(marker.at) })).filter(({ at }) => at[2] > near);
  for (const { marker, at: [x, y], covered } of marks) {
    ctx.globalAlpha = covered ? 0.2 : 1;
    ctx.strokeStyle = ctx.fillStyle = marker.color;
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    if (marker.shape === "diamond") {
      ctx.moveTo(x, y - 7); ctx.lineTo(x + 7, y); ctx.lineTo(x, y + 7); ctx.lineTo(x - 7, y); ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = "#0a0d15";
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
  // Solid craft: every face of every model, painted from far to near.
  const solids: { depth: number; path: [number, number, number][]; color: string }[] = [];
  const drawn = new Map<SceneMover, number>();
  for (const { mover, at } of placed) {
    if (!mover.model || hidden(at)) continue;
    const [, , depth] = place(at);
    const pixel = focal / Math.max(depth, near);
    // Models are in metres and the scene is in kilometres.
    const metre = Math.max(0.001, (mover.pixels ?? 0) / 2 / mover.model.size / pixel);
    if (mover.model.size * metre * pixel < 5) continue;
    drawn.set(mover, Math.min(height, mover.model.size * metre * pixel * 0.6));
    const [ahead, left, high] = mover.pose ?? flightPose(mover.points, now);
    for (const face of mover.model.faces) {
      const points = face.points.map(([x, y, z]) => [0, 1, 2].map((axis) => at[axis] + (ahead[axis] * x + left[axis] * y + high[axis] * z) * metre));
      const path = points.map(place);
      if (path.some(([, , away]) => away < near * 0.2)) continue;
      const normal = unit(cross(plus(points[1], points[0], -1), plus(points[2], points[1], -1)));
      // Thin panels are lit from both sides, so only the size of the angle counts.
      const bright = 0.42 + 0.58 * Math.abs(dot(normal, light));
      const mix = [1, 3, 5].map((start) => Math.min(255, Math.round(parseInt(face.color.slice(start, start + 2), 16) * bright * 1.08)));
      solids.push({ depth: path.reduce((sum, item) => sum + item[2], 0) / path.length, path, color: `rgb(${mix.join(",")})` });
    }
  }
  for (const { path, color } of solids.sort((a, b) => b.depth - a.depth)) {
    ctx.beginPath();
    for (const [x, y] of path) ctx.lineTo(x, y);
    ctx.closePath();
    ctx.fillStyle = ctx.strokeStyle = color;
    ctx.lineWidth = 0.6;
    ctx.fill(); ctx.stroke();
  }
  const hits: Hit[] = [];
  // Moving objects claim label space first.
  const shown = placed.map(({ mover, at, ball: item }) => {
    const [x, y, depth] = place(at);
    const size = drawn.get(mover) ?? item?.pixels ?? mover.size ?? (mover.ship ? 6 : 8);
    return { mover, x, y, size, globe: drawn.has(mover) || Boolean(item && item.pixels >= 9), behind: item ? hidden(at, 0.997, item) : hidden(at), out: depth < near };
  }).filter(({ out }) => !out);
  for (const { mover, x, y, size, globe: solid, behind } of shown) {
    if (mover.follow !== false) hits.push({ name: mover.name, x, y, size });
    if (behind && mover.ghost === false) continue;
    occupied.push([x - size, y - size, x + size, y + size]);
    if (solid) continue;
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
      face.addColorStop(0, "#ffffff"); face.addColorStop(0.4, mover.color); face.addColorStop(1, "#222a40");
      ctx.fillStyle = `${mover.color}2b`;
      ctx.beginPath(); ctx.arc(x, y, size * 2, 0, 7); ctx.fill();
      ctx.fillStyle = face;
      ctx.beginPath(); ctx.arc(x, y, size, 0, 7); ctx.fill();
    }
    ctx.globalAlpha = 1;
  }
  for (const { mover, x, y, size, behind } of shown) if (mover.label !== false && !behind && size < height) label(mover.name, x, y, size + 9, mover.color);
  if (body && central) {
    if (central.pixels < 42 && central.depth > near) label(body.name, central.x, central.y, central.pixels + 7, body.glow ?? "#dfe5f5");
    if (central.depth > near) hits.push({ name: "@body", x: central.x, y: central.y, size: central.pixels });
  }
  for (const { marker, at: [x, y], covered } of marks) if (marker.label !== false && !covered) label(marker.name, x, y, 12, marker.color);

  if (lens.seat) {
    // A ring marks where the craft is heading, as on a pilot's display.
    const { ahead, away, within } = lens.seat, depth = -dot(ahead, toward);
    const [x, y] = [centre[0] + dot(ahead, right) * focal / depth, centre[1] - dot(ahead, up) * focal / depth];
    if (depth > 0.05 && x > 0 && y > 0 && x < width && y < height) {
      ctx.strokeStyle = "#cfec92";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(x, y, 8, 0, 7);
      ctx.moveTo(x - 18, y); ctx.lineTo(x - 8, y); ctx.moveTo(x + 8, y); ctx.lineTo(x + 18, y); ctx.moveTo(x, y - 16); ctx.lineTo(x, y - 8);
      ctx.stroke();
      label("Direction of flight", x, y, 22, "#cfec92");
    }
    const wide = 2 * Math.atan(width / 2 / focal) * 180 / Math.PI;
    ctx.fillStyle = "#d5dbeb";
    ctx.font = "12.5px 'Archivo Variable', 'Helvetica Neue', Arial, sans-serif";
    const caption = within ? `The journey is calculated from centre to centre, so the camera waits beside ${within}.` : `${away === null ? "" : `${scaleLabel(away >= AU * 0.09 ? away : Number(away.toPrecision(3)), "km")} away. `}The view is ${wide >= 10 ? Math.round(wide) : Number(wide.toPrecision(2))}° wide.`;
    ctx.lineWidth = 4;
    ctx.strokeStyle = "#0a0d15cc";
    ctx.strokeText(caption, 18, height - 20);
    ctx.fillText(caption, 18, height - 20);
    return hits;
  }
  if (scene.scaleBar === false) return hits;
  // Scale bar for the distance of the point the camera looks at.
  const raw = 96 / scale;
  const wide = raw >= AU * 0.09;
  const power = 10 ** Math.floor(Math.log10(wide ? raw / AU : raw));
  const lead = (wide ? raw / AU : raw) / power;
  const length = (lead >= 5 ? 5 : lead >= 2 ? 2 : 1) * power * (wide ? AU : 1);
  ctx.strokeStyle = ctx.fillStyle = "#aeb6cd";
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(18, height - 24); ctx.lineTo(18, height - 18); ctx.lineTo(18 + length * scale, height - 18); ctx.lineTo(18 + length * scale, height - 24);
  ctx.stroke();
  ctx.font = "12.5px 'Archivo Variable', 'Helvetica Neue', Arial, sans-serif";
  ctx.fillText(scaleLabel(length, unitName), 18, height - 30);
  return hits;
}

const ANGLES = [["3D", 32], ["Top", 90], ["Side", 0]] as const;

/** View from behind a craft, close enough that the ground fills the lower part of the picture. */
function behind(scene: SpaceSceneProps, focus: string, edge: Bounds): View {
  const ground = scene.body?.radius ?? 0;
  const height = Math.max(Math.hypot(...focusPoint(scene, focus, edge)) - ground, (ground || edge.radius) * 0.02);
  return { azimuth: 200, elevation: 14, zoom: Math.max(1, edge.radius / (height * 3.2)), shift: [0, 0, 0] };
}

/** Interactive view of API positions with a perspective camera. It formats geometry; it never propagates it. */
export function SpaceScene(props: SpaceSceneProps) {
  const { label, tracks = [], movers = [], body, fit, centerOnBody = Boolean(body), closeUp, tall, overlay, note, top } = props;
  const { azimuth = -58, elevation = top ? 90 : 32, zoom: openingZoom = 1 } = props;
  const home = useMemo<View>(() => ({ azimuth, elevation, zoom: openingZoom, shift: [0, 0, 0] }), [azimuth, elevation, openingZoom]);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [focus, setFocus] = useState(props.follow ?? "");
  const [gaze, setGaze] = useState(AHEAD);
  const [angle, setAngle] = useState<number | null>(elevation);
  // Top and Side are fixed directions, so the automatic turning stops there.
  const [fixed, setFixed] = useState(false);
  const swing = fixed || focus ? undefined : props.swing;
  const source = fit ?? tracks;
  const bounds = useMemo<Bounds>(() => {
    const points = (source as (Vec | SceneTrack)[]).flatMap((item) => Array.isArray(item) ? [item] : item.points);
    if (body && !closeUp) for (const axis of [0, 1, 2]) for (const side of [body.radius, -body.radius]) points.push([0, 1, 2].map((other) => (other === axis ? side : 0)));
    if (!points.length) return { center: [0, 0, 0], radius: 1, scale: ({ height }) => height / 2 };
    const low = [0, 1, 2].map((axis) => points.reduce((best, p) => Math.min(best, p[axis]), Infinity));
    const high = [0, 1, 2].map((axis) => points.reduce((best, p) => Math.max(best, p[axis]), -Infinity));
    // A central body stays in view but the frame centres on the whole figure.
    const center = centerOnBody ? [0, 0, 0] : low.map((value, axis) => (value + high[axis]) / 2);
    const { right, up } = axes(azimuth, elevation);
    let [radius, across, along] = [0, 0, 0];
    for (const p of points) {
      const q = plus(p, center, -1);
      radius = Math.max(radius, Math.hypot(q[0], q[1], q[2]));
      across = Math.max(across, Math.abs(dot(q, right)));
      along = Math.max(along, Math.abs(dot(q, up)));
    }
    radius ||= 1;
    // Fill the opening view, but leave room for the figure to turn.
    return {
      center, radius,
      scale: ({ width, height, inset }) => {
        const [w, h] = [width * (width > 760 && overlay ? 0.36 : 0.44), (height - inset) * 0.43];
        return Math.min(w / Math.max(across, radius * 0.05), h / Math.max(along, radius * 0.05), 1.55 * Math.min(w, h) / radius);
      },
    };
  }, [source, closeUp, body, centerOnBody, azimuth, elevation, overlay]);

  const [peaks, setPeaks] = useState<number>(12);
  const latest = useRef({ props, bounds, focus, swing, gaze, peaks });
  const camera = useRef<{ now: View; goal: View; request: number; time: number; hits: Hit[]; draw: () => void } | null>(null);

  useEffect(() => {
    const element = canvas.current;
    const ctx = element?.getContext("2d");
    if (!element || !ctx) return;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const box = (): Frame => {
      const header = element.closest(".stage")?.querySelector<HTMLElement>(":scope > header");
      const over = header && getComputedStyle(header).position === "absolute" ? header.offsetHeight * 0.7 : 0;
      return { width: element.clientWidth, height: element.clientHeight, ratio: Math.min(2, window.devicePixelRatio || 1), inset: over };
    };
    let size = box();
    const { props: opening, bounds: around, focus: first } = latest.current;
    const start = chased(first) ? behind(opening, first, around) : boarded(first) ? LOOK : home;
    const state = camera.current ?? { now: start, goal: start, request: 0, time: 0, hits: [], draw: () => undefined };
    camera.current = state;
    const swung = (view: View): View => {
      const [turn, lift] = latest.current.swing ?? [0, 0];
      return { ...view, azimuth: view.azimuth + turn, elevation: Math.max(-90, Math.min(90, view.elevation + lift)) };
    };
    state.draw = () => {
      if (!size.width) return;
      const { props: scene, bounds: edge, focus: target } = latest.current;
      const [w, h] = [Math.round(size.width * size.ratio), Math.round(size.height * size.ratio)];
      if (element.width !== w || element.height !== h) { element.width = w; element.height = h; }
      ctx.setTransform(size.ratio, 0, 0, size.ratio, 0, 0);
      state.hits = paint(ctx, size, scene, lensFor(scene, swung(state.now), target, edge, size, latest.current.gaze), latest.current.peaks);
    };
    function step(time: number) {
      const pull = still ? 1 : 1 - Math.exp(-Math.min(60, time - state.time) / 70);
      state.time = time;
      const { now, goal } = state;
      const ease = (a: number, b: number) => a + (b - a) * pull;
      const zoom = Math.exp(ease(Math.log(now.zoom), Math.log(goal.zoom)));
      const reach = latest.current.bounds.radius / zoom;
      const settled = Math.abs(goal.azimuth - now.azimuth) + Math.abs(goal.elevation - now.elevation) < 0.02
        && Math.abs(goal.zoom / zoom - 1) < 0.0005 && Math.hypot(...plus(goal.shift, now.shift, -1)) < reach * 0.0005;
      state.now = settled ? goal : {
        azimuth: ease(now.azimuth, goal.azimuth), elevation: ease(now.elevation, goal.elevation), zoom,
        shift: now.shift.map((value, axis) => ease(value, goal.shift[axis])),
      };
      state.request = settled ? 0 : requestAnimationFrame(step);
      state.draw();
    }
    const aim = (change: (goal: View) => Partial<View>) => {
      const next = { ...state.goal, ...change(state.goal) };
      state.goal = { ...next, elevation: Math.max(-90, Math.min(90, next.elevation)), zoom: Math.max(0.3, Math.min(40000, next.zoom)) };
      // Take the short way round when a preset follows several full turns.
      state.now = { ...state.now, azimuth: state.now.azimuth + 360 * Math.round((state.goal.azimuth - state.now.azimuth) / 360) };
      if (!state.request) { state.time = performance.now(); state.request = requestAnimationFrame(step); }
    };
    const lens = () => lensFor(latest.current.props, swung(state.goal), latest.current.focus, latest.current.bounds, size, latest.current.gaze);
    const aboard = () => boarded(latest.current.focus);
    const detach = attachView(element, {
      turn: (dx, dy) => {
        // On board the hand drags the sky, so the point under the cursor stays under it.
        if (aboard()) { const hold = 180 / Math.PI / lens().focal; aim((goal) => ({ azimuth: goal.azimuth + dx * hold, elevation: goal.elevation - dy * hold })); return; }
        setAngle(null); aim((goal) => ({ azimuth: goal.azimuth - dx * 0.35, elevation: goal.elevation + dy * 0.35 }));
      },
      move: (dx, dy) => { if (aboard()) return; const { right, up, scale } = lens(); aim((goal) => ({ shift: plus(plus(goal.shift, right, -dx / scale), up, dy / scale) })); },
      zoom: (factor, x, y) => {
        if (aboard()) { aim((goal) => ({ zoom: Math.max(0.5, Math.min(2000, goal.zoom * factor)) })); return; }
        const { right, up, scale, centre } = lens();
        aim((goal) => {
          const zoom = Math.max(0.3, Math.min(40000, goal.zoom * factor));
          // Zooming out past the opening view brings the figure back to the middle.
          if (zoom <= 1 && factor < 1) return { zoom, shift: goal.shift.map((value) => value * 0.7) };
          if (latest.current.focus) return { zoom };
          const change = (1 - goal.zoom / zoom) / scale;
          return { zoom, shift: plus(plus(goal.shift, right, (x - centre[0]) * change), up, (centre[1] - y) * change) };
        });
      },
      press: (x, y) => {
        const hit = state.hits.find((item) => Math.hypot(item.x - x, item.y - y) < Math.max(18, Math.min(item.size, 60)));
        if (hit && (hit.name !== "@body" || aboard())) element.dispatchEvent(new CustomEvent("scene-focus", { detail: hit.name }));
      },
    });
    const steer = (event: Event) => aim((event as CustomEvent<(goal: View) => Partial<View>>).detail);
    element.addEventListener("scene-aim", steer);
    const observer = new ResizeObserver(() => { size = box(); state.draw(); });
    observer.observe(element);
    const forget = onSurfaceReady(() => state.draw());
    return () => { detach(); forget(); observer.disconnect(); element.removeEventListener("scene-aim", steer); cancelAnimationFrame(state.request); state.request = 0; };
  }, [home]);

  useEffect(() => {
    latest.current = { props, bounds, focus, swing, gaze, peaks };
    // While the camera is moving its own loop repaints with the newest frame.
    if (camera.current && !camera.current.request) camera.current.draw();
  });

  const crew = riders(props);
  const aboard = boarded(focus) && crew.some((item) => item.name === subject(focus));
  const views: [string, string][] = [
    [AHEAD, "Ahead"], [BACK, "Back"],
    ...[...new Set(spheres(props, props.frame ?? 0).map((item) => item.name))].slice(0, 9).map((name): [string, string] => [name, name]),
  ];
  const aim = (change: (goal: View) => Partial<View>) => canvas.current?.dispatchEvent(new CustomEvent("scene-aim", { detail: change }));
  const fade = () => {
    if (!window.matchMedia("(prefers-reduced-motion: reduce)").matches) canvas.current?.animate([{ opacity: 0.05 }, { opacity: 1 }], { duration: 420, easing: "ease-out" });
  };
  function board(name: string) {
    const state = camera.current, craft = riders(props).find((item) => item.name === name);
    if (!state || !craft) return;
    const now = props.frame ?? 0;
    const goals = movers.filter((item) => item.name !== "Earth" && (item.texture || getBodyPreset(item.name))).map((item) => {
      const gaps = craft.points.map((point, index) => Math.hypot(...plus(point, sampleAt(item.points, index), -1)));
      return { name: item.name, met: gaps.indexOf(Math.min(...gaps)) };
    }).sort((a, b) => a.met - b.met);
    // Close to the ground the horizon is the view. Farther out, look at the next world on the way.
    const low = body && !body.glow && craft.points.every((point) => Math.hypot(...point) < 1.5 * body.radius);
    setGaze(low ? AHEAD : (goals.find((item) => item.met >= now) ?? goals[goals.length - 1])?.name ?? body?.name ?? spheres(props, now)[0]?.name ?? AHEAD);
    state.now = state.goal = LOOK;
    setFixed(false); setAngle(null); setFocus(`${name}/onboard`);
    props.onBoard?.(true);
    fade();
  }
  function leave() {
    const state = camera.current;
    if (state) state.now = state.goal = home;
    setFocus(""); setAngle(home.elevation);
    props.onBoard?.(false);
    fade();
  }
  function look(next: string) {
    const state = camera.current, craft = riders(props).find((item) => item.name === subject(focus));
    if (!state || !craft) return;
    // Turn the head from the present direction to the new one.
    const { toward } = lensFor(props, state.now, focus, bounds, { width: 100, height: 100, ratio: 1, inset: 0 }, gaze);
    const { front, pole, tilt } = seat(props, craft, next), side = cross(pole, front);
    const turned = Math.atan2(dot(toward, side), dot(toward, front)) * 180 / Math.PI;
    state.now = { ...LOOK, azimuth: turned < 0 ? turned + 360 : turned, elevation: Math.asin(Math.max(-1, Math.min(1, dot(toward, pole)))) * 180 / Math.PI - tilt, zoom: state.now.zoom };
    setGaze(next);
    aim((goal) => ({ ...LOOK, zoom: goal.zoom }));
  }
  function follow(next: string) {
    const state = camera.current;
    if (!state) return;
    const { props: scene, bounds: edge, focus: before } = latest.current;
    // Start from where the camera looks now, then glide to the new subject.
    const from = plus(focusPoint(scene, before, edge), state.now.shift), to = focusPoint(scene, next, edge);
    state.now = { ...state.now, shift: plus(from, to, -1) };
    setFocus(next);
    const globe = scene.movers?.find((item) => item.name === next)?.radius ?? (next === "@body" ? scene.body?.radius : undefined);
    if (chased(next)) {
      aim(() => behind(scene, next, edge));
      setAngle(null);
    } else if (!next) aim(() => ({ ...home }));
    else aim((goal) => ({ shift: [0, 0, 0], zoom: globe ? Math.max(1, edge.radius / globe * 0.4) : Math.max(goal.zoom, 4), ...(chased(before) ? { azimuth: home.azimuth, elevation: home.elevation } : {}) }));
  }
  const reset = () => {
    if (boarded(focus)) { aim(() => LOOK); return; }
    setFixed(false); if (focus) follow(""); setAngle(home.elevation); aim(() => ({ ...home }));
  };
  useEffect(() => {
    const element = canvas.current;
    const listen = (event: Event) => {
      const name = (event as CustomEvent<string>).detail;
      if (boarded(focus)) { const seen = name === "@body" ? body?.name ?? AHEAD : name; if (views.some(([value]) => value === seen)) look(seen); }
      else follow(name);
    };
    element?.addEventListener("scene-focus", listen);
    return () => element?.removeEventListener("scene-focus", listen);
  });

  function keys(event: KeyboardEvent) {
    const turn = (dx: number, dy: number) => {
      if (boarded(focus)) { aim((goal) => ({ azimuth: goal.azimuth - dx, elevation: goal.elevation - dy })); return; }
      setAngle(null); aim((goal) => ({ azimuth: goal.azimuth + dx, elevation: goal.elevation + dy }));
    };
    const zoom = (factor: number) => aim((goal) => ({ zoom: goal.zoom * factor }));
    const actions: Record<string, () => void> = {
      ArrowLeft: () => turn(-8, 0), ArrowRight: () => turn(8, 0), ArrowUp: () => turn(0, 8), ArrowDown: () => turn(0, -8),
      "+": () => zoom(1.3), "=": () => zoom(1.3), "-": () => zoom(1 / 1.3), "0": reset,
    };
    if (!actions[event.key] || event.ctrlKey || event.metaKey) return;
    event.preventDefault();
    actions[event.key]();
  }

  const legend = tracks.filter((track, index) => track.legend !== false && tracks.findIndex((other) => other.name === track.name) === index);
  const targets = [
    ...(body && !centerOnBody ? [["@body", body.name]] : []),
    ...movers.filter((mover, index) => mover.follow !== false && movers.findIndex((other) => other.name === mover.name) === index)
      .flatMap((mover) => [[mover.name, mover.name], ...(mover.chase ? [[`${mover.name}/chase`, `Fly behind ${mover.name}`]] : [])]),
  ];
  return (
    <figure className="space-scene">
      <div className={`space-view${tall ? " tall" : ""}`} data-aboard={aboard || undefined}>
        <canvas ref={canvas} tabIndex={0} role="img" onKeyDown={keys} onDoubleClick={reset}
          aria-label={`${label}. Use the arrow keys to turn, plus and minus to zoom, 0 to reset.`} />
        {overlay ? <div className="space-overlay">{overlay}</div> : null}
        <div className="space-tools">
          {crew.length ? <button type="button" className="space-board" aria-pressed={aboard} title="See what the spacecraft sees"
            onClick={() => (aboard ? leave() : board(crew.find((item) => item.name === subject(focus))?.name ?? crew[0].name))}><Eye size={16} aria-hidden="true" />On board</button> : null}
          {aboard && crew.length > 1 ? <label className="space-follow"><select value={subject(focus)} onChange={(event) => board(event.target.value)} aria-label="Craft">
            {crew.map((item) => <option key={item.name} value={item.name}>{item.name}</option>)}
          </select></label> : null}
          {aboard ? <label className="space-follow" title="Where to look"><Crosshair size={15} aria-hidden="true" />
            <select value={gaze} onChange={(event) => look(event.target.value)} aria-label="Look at">
              {views.map(([value, name]) => <option key={value} value={value}>{value.startsWith("@") ? name : `At ${name}`}</option>)}
            </select>
          </label> : null}
          {!aboard && targets.length ? <label className="space-follow" title="Keep the camera on one object">
            <Crosshair size={15} aria-hidden="true" />
            <select value={focus} onChange={(event) => follow(event.target.value)} aria-label="Follow">
              <option value="">Whole view</option>
              {targets.map(([value, name]) => <option key={value} value={value}>{name}</option>)}
            </select>
          </label> : null}
          {aboard ? null : <div className="tool-set" role="group" aria-label="Camera angle">
            {ANGLES.map(([name, value]) => <button type="button" key={name} aria-pressed={angle === value || (name === "3D" && angle !== null && angle !== 90 && angle !== 0)}
              onClick={() => { setFixed(name !== "3D"); setAngle(value); aim((goal) => ({ elevation: name === "3D" && !top && home.elevation > 0 && home.elevation < 90 ? home.elevation : value, azimuth: name === "Top" && !top ? -90 : Math.abs(goal.azimuth) > 360 ? home.azimuth : name === "3D" ? home.azimuth : goal.azimuth })); }}>{name}</button>)}
          </div>}
          <div className="tool-set" role="group" aria-label="Zoom">
            <button type="button" onClick={() => aim((goal) => ({ zoom: goal.zoom / 1.5 }))} aria-label="Zoom out" title="Zoom out"><Minus size={16} /></button>
            <button type="button" onClick={() => aim((goal) => ({ zoom: goal.zoom * 1.5 }))} aria-label="Zoom in" title="Zoom in"><Plus size={16} /></button>
            <button type="button" onClick={reset} aria-label="Reset view" title="Reset view"><RotateCcw size={15} /></button>
          </div>
          <ExpandButton />
        </div>
      </div>
      <figcaption>
        <div className="scene-legend">{legend.map((track) => <span key={track.name}><i style={{ borderTopColor: track.color, borderTopStyle: track.dash ? "dashed" : "solid" }} />{track.name}</span>)}</div>
        {body?.texture === "earth" && !body.minimum ? <label className="scene-peaks">Mountains<select value={peaks} onChange={(event) => setPeaks(Number(event.target.value))}>
          {PEAKS.map(([value, name]) => <option key={value} value={value}>{name}</option>)}
        </select></label> : null}
        {note ? <p>{note}</p> : null}
        <p className="view-hint">{aboard ? <><span>Drag to look around, scroll to magnify.</span><span>Drag to look around, pinch to magnify.</span></> : <><span>Drag to turn, scroll to zoom, Shift + drag to move.</span><span>Drag to turn, pinch to zoom.</span></>}</p>
      </figcaption>
    </figure>
  );
}

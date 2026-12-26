// Draws the landing simulator. Positions, thrust and terrain come from the API; this file only paints them.
export interface FlightState { downrange_m: number; height_m: number; horizontal_m_s: number; vertical_m_s: number; tilt_deg: number; mass_kg: number; elapsed_s: number }
export interface Ground { downrange_m: number[]; height_m: number[]; site_half_width_m: number }
export interface View { metres: number; x: number }

export function groundAt(ground: Ground, x: number): number {
  const xs = ground.downrange_m;
  let low = 0, high = xs.length - 1;
  while (high - low > 1) { const middle = (low + high) >> 1; if (xs[middle] <= x) low = middle; else high = middle; }
  const share = (x - xs[low]) / (xs[high] - xs[low] || 1);
  return ground.height_m[low] + Math.max(0, Math.min(1, share)) * (ground.height_m[high] - ground.height_m[low]);
}

const random = (seed: number) => { const value = Math.sin(seed * 127.1) * 43758.5453; return value - Math.floor(value); };
const STARS = Array.from({ length: 170 }, (_, index) => [random(index + 1), random(index + 400) * 0.86, 0.5 + random(index + 900) * 1.1]);

/** Where the camera should look: the lander, the ground and, when it fits, the pad. */
/** The part of the picture, in pixels from the top, that the readings cover. */
const READINGS = 96;

export function wantedView(state: FlightState, ground: Ground, width: number, height: number): View {
  const above = Math.max(0, state.height_m - groundAt(ground, state.downrange_m));
  const metres = Math.max(36, above / (0.86 - Math.min(0.4, READINGS / height)) + 24);
  const reach = metres * (width / height) * 0.34;
  return { metres, x: Math.max(state.downrange_m - reach, Math.min(state.downrange_m + reach, 0)) };
}

export function paintLanding(ctx: CanvasRenderingContext2D, width: number, height: number, state: FlightState, throttle: number, ground: Ground, view: View, options: { crewed: boolean; accent: string; broken: boolean; time: number; earth?: boolean }) {
  const scale = height / view.metres;
  const base = Math.min(groundAt(ground, view.x), groundAt(ground, state.downrange_m));
  const px = (x: number) => width / 2 + (x - view.x) * scale;
  const py = (y: number) => height * 0.86 - (y - base) * scale;

  ctx.fillStyle = "#070910";
  ctx.fillRect(0, 0, width, height);
  for (const [x, y, size] of STARS) { ctx.globalAlpha = 0.25 + size * 0.4; ctx.fillStyle = "#e6ecff"; ctx.fillRect(x * width, y * height, size, size); }
  ctx.globalAlpha = 1;
  // The Earth hangs low over the landing site, unless it is below the horizon.
  if (options.earth !== false) {
    const [ex, ey, er] = [width * 0.83, height * 0.17, Math.max(11, height * 0.034)];
    const sea = ctx.createLinearGradient(ex - er, ey - er, ex + er, ey + er);
    sea.addColorStop(0, "#9ccbff"); sea.addColorStop(0.45, "#2f6fc4"); sea.addColorStop(0.75, "#0b1530");
    ctx.fillStyle = sea; ctx.beginPath(); ctx.arc(ex, ey, er, 0, 7); ctx.fill();
  }

  // Ground
  const left = view.x - width / scale / 2, right = view.x + width / scale / 2;
  const points: [number, number][] = [[left, groundAt(ground, left)]];
  ground.downrange_m.forEach((x, index) => { if (x > left && x < right) points.push([x, ground.height_m[index]]); });
  points.push([right, groundAt(ground, right)]);
  ctx.beginPath();
  points.forEach(([x, y], index) => (index ? ctx.lineTo(px(x), py(y)) : ctx.moveTo(px(x), py(y))));
  ctx.lineTo(width, height); ctx.lineTo(0, height); ctx.closePath();
  const soil = ctx.createLinearGradient(0, py(base) - 30, 0, height);
  soil.addColorStop(0, "#9a9da6"); soil.addColorStop(1, "#3c3f4a");
  ctx.fillStyle = soil; ctx.fill();
  ctx.save(); ctx.clip();
  // Stones and small pits fixed to the ground give a feeling of speed.
  const step = 10 ** Math.floor(Math.log10(view.metres / 6));
  for (let cell = Math.floor(left / step); cell <= right / step; cell += 1) {
    const x = (cell + random(cell)) * step, depth = random(cell + 77) ** 1.6;
    const y = py(groundAt(ground, x)) + 5 + depth * (height - py(base));
    const size = 1.5 + random(cell + 5) * 5 * (0.5 + depth);
    ctx.fillStyle = "#2a2d3799"; ctx.beginPath(); ctx.ellipse(px(x), y, size * 2.1, size * 0.7, 0, 0, 7); ctx.fill();
    ctx.fillStyle = "#c9ccd544"; ctx.beginPath(); ctx.ellipse(px(x) + size * 0.5, y + size * 0.35, size * 1.8, size * 0.45, 0, 0, 7); ctx.fill();
  }
  ctx.restore();
  ctx.beginPath(); points.forEach(([x, y], index) => (index ? ctx.lineTo(px(x), py(y)) : ctx.moveTo(px(x), py(y))));
  ctx.strokeStyle = "#d9dce5"; ctx.lineWidth = 1.6; ctx.stroke();

  // Pad
  const half = ground.site_half_width_m, level = py(groundAt(ground, 0));
  ctx.strokeStyle = options.accent; ctx.lineWidth = 5; ctx.beginPath(); ctx.moveTo(px(-half), level); ctx.lineTo(px(half), level); ctx.stroke();
  if (half * scale > 26) for (const side of [-half, half]) {
    ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(px(side), level); ctx.lineTo(px(side), level - 20); ctx.stroke();
    ctx.fillStyle = Math.sin(options.time / 260) > 0 ? options.accent : "#ffffff"; ctx.beginPath(); ctx.arc(px(side), level - 23, 4, 0, 7); ctx.fill();
  } else { ctx.fillStyle = options.accent; ctx.beginPath(); ctx.moveTo(px(0), level - 6); ctx.lineTo(px(0) - 6, level - 17); ctx.lineTo(px(0) + 6, level - 17); ctx.fill(); }

  // Lander: drawn at true size when close, with a smallest readable size from afar.
  const size = Math.max(26, (options.crewed ? 7 : 3.6) * scale);
  const [x, y] = [px(state.downrange_m), py(state.height_m)];
  const above = state.height_m - groundAt(ground, state.downrange_m);
  if (throttle > 0 && above < 26) for (let puff = 0; puff < 12; puff += 1) {
    const age = (options.time / 700 + puff / 12) % 1, side = puff % 2 ? 1 : -1;
    ctx.fillStyle = `rgba(214,216,224,${0.3 * (1 - age) * (1 - above / 26) * (0.4 + throttle)})`;
    ctx.beginPath(); ctx.ellipse(x + side * age * size * 3.4, py(groundAt(ground, state.downrange_m)) - age * 9, size * (0.25 + age * 0.7), size * (0.08 + age * 0.2), 0, 0, 7); ctx.fill();
  }
  ctx.save(); ctx.translate(x, y); ctx.rotate(state.tilt_deg * Math.PI / 180); ctx.scale(size, size);
  if (options.broken) ctx.rotate(0.55);
  if (throttle > 0) {
    const length = (0.3 + 1.15 * throttle) * (0.92 + 0.08 * Math.sin(options.time / 23));
    const flame = ctx.createLinearGradient(0, -0.2, 0, -0.2 + length);
    flame.addColorStop(0, "#fffbe9"); flame.addColorStop(0.25, "#ffcf6b"); flame.addColorStop(1, "#ff6a2a00");
    ctx.fillStyle = flame; ctx.beginPath(); ctx.moveTo(-0.1, -0.2); ctx.quadraticCurveTo(-0.2, length * 0.3, 0, -0.2 + length); ctx.quadraticCurveTo(0.2, length * 0.3, 0.1, -0.2); ctx.fill();
  }
  // Feet sit at the origin, so touchdown looks right.
  ctx.lineWidth = 0.045; ctx.lineCap = "round"; ctx.strokeStyle = "#cdd2df";
  for (const side of [-1, 1]) {
    ctx.beginPath(); ctx.moveTo(side * 0.3, -0.42); ctx.lineTo(side * 0.56, -0.02); ctx.moveTo(side * 0.2, -0.26); ctx.lineTo(side * 0.5, -0.1); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(side * 0.47, 0); ctx.lineTo(side * 0.65, 0); ctx.stroke();
  }
  ctx.fillStyle = "#737a8d"; ctx.beginPath(); ctx.moveTo(-0.07, -0.3); ctx.lineTo(-0.13, -0.17); ctx.lineTo(0.13, -0.17); ctx.lineTo(0.07, -0.3); ctx.fill();
  const foil = ctx.createLinearGradient(-0.36, 0, 0.36, 0); foil.addColorStop(0, "#ffd98a"); foil.addColorStop(0.55, "#d19a3c"); foil.addColorStop(1, "#7c5518");
  ctx.fillStyle = foil; ctx.beginPath(); ctx.moveTo(-0.36, -0.52); ctx.lineTo(0.36, -0.52); ctx.lineTo(0.3, -0.28); ctx.lineTo(-0.3, -0.28); ctx.closePath(); ctx.fill();
  const hull = ctx.createLinearGradient(-0.3, 0, 0.3, 0); hull.addColorStop(0, "#ffffff"); hull.addColorStop(1, "#8b92a6");
  ctx.fillStyle = hull;
  if (options.crewed) {
    ctx.beginPath(); ctx.moveTo(-0.27, -0.54); ctx.lineTo(-0.3, -0.8); ctx.lineTo(-0.15, -1); ctx.lineTo(0.17, -1); ctx.lineTo(0.3, -0.78); ctx.lineTo(0.27, -0.54); ctx.closePath(); ctx.fill();
    ctx.fillStyle = "#1c2a4a"; ctx.beginPath(); ctx.moveTo(0.04, -0.93); ctx.lineTo(0.15, -0.93); ctx.lineTo(0.24, -0.78); ctx.lineTo(0.04, -0.78); ctx.fill();
  } else {
    ctx.fillRect(-0.2, -0.74, 0.4, 0.2);
    ctx.fillStyle = "#24407c"; ctx.fillRect(-0.34, -0.82, 0.68, 0.075);
    ctx.strokeStyle = "#cdd2df"; ctx.beginPath(); ctx.moveTo(0.12, -0.82); ctx.lineTo(0.12, -1); ctx.stroke();
  }
  ctx.restore();
  if (view.metres > 900) { ctx.strokeStyle = "#ffffff66"; ctx.lineWidth = 1; ctx.beginPath(); ctx.arc(x, y - 12, 29, 0, 7); ctx.stroke(); }
}

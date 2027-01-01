"use client";

import { memo, useCallback, useId, useMemo, useState, type PointerEvent } from "react";

export interface ChartSeries { name: string; values: (number | null)[]; slot?: 1 | 2 | 3 | 4; area?: boolean; dashed?: boolean }
export interface ChartProps {
  title: string; x: number[]; series: ChartSeries[]; xLabel: string; unit: string;
  /** Current animation position in x units. */
  cursor?: number; limits?: { value: number; label: string }[]; log?: boolean; zero?: boolean; height?: number;
  formatX?: (value: number) => string; yMax?: number; digits?: number; step?: boolean;
}

/** A number that changes during a playback: always the same decimals, never an exponent. */
export function steady(value: number, digits = 0): string {
  const rounded = Number(value.toFixed(digits));
  return (rounded === 0 ? 0 : rounded).toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits });
}

export function format(value: number | null | undefined, digits = 3): string {
  if (value == null || !Number.isFinite(value)) return "—";
  if (value !== 0 && (Math.abs(value) < 10 ** -digits || Math.abs(value) >= 1e9)) return value.toExponential(2);
  return value.toLocaleString("en-US", { maximumFractionDigits: digits });
}

export function niceTicks(low: number, high: number, count: number): number[] {
  const raw = (high - low) / count || 1;
  const power = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].find((candidate) => candidate * power >= raw * 0.999)! * power;
  const first = Math.ceil(low / step - 1e-9);
  return Array.from({ length: Math.max(0, Math.floor(high / step + 1e-9) - first + 1) }, (_, index) => Number(((first + index) * step).toPrecision(12)));
}

/** How many decimals a tick distance needs, so that two neighbouring ticks never show the same text. */
function decimals(step: number): number {
  let places = 0;
  while (places < 9 && Math.abs(step * 10 ** places - Math.round(step * 10 ** places)) > 1e-6 * step * 10 ** places) places++;
  return places;
}

/** The text of one tick. `step` is the distance to the next one. Ticks of a logarithmic axis are powers of ten. */
function tickText(value: number, step = Math.abs(value) || 1, log?: boolean): string {
  if (value === 0) return "0";
  const size = Math.abs(value);
  if (size < 1e-3 || (log && size < 0.01)) return value.toExponential(decimals(step / 10 ** Math.floor(Math.log10(size) + 1e-9)));
  if (size >= 1e6) return `${format(value / 1e6, decimals(step / 1e6))}M`;
  if (size >= 1e4) return `${format(value / 1e3, decimals(step / 1e3))}K`;
  return format(value, decimals(step));
}

export function useWidth<T extends HTMLElement>() {
  const [width, setWidth] = useState(0);
  // Measure on attach so the first paint does not wait for the observer.
  const ref = useCallback((node: T | null) => {
    if (!node) return;
    setWidth(node.clientWidth);
    const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width));
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  return [ref, width] as const;
}

export function DataTable({ head, rows }: { head: string[]; rows: string[][] }) {
  const [open, setOpen] = useState(false);
  return (
    <details className="chart-data" onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary>View data</summary>
      {open ? <div className="table-scroll"><table><thead><tr>{head.map((cell) => <th key={cell}>{cell}</th>)}</tr></thead>
        <tbody>{rows.map((row, index) => <tr key={index}>{row.map((cell, column) => <td key={column}>{cell}</td>)}</tr>)}</tbody></table></div> : null}
    </details>
  );
}

function LineChartView({ title, x, series, xLabel, unit, cursor, limits = [], log, zero, height = 280, formatX = (value) => format(value, 2), yMax, digits = 3, step }: ChartProps) {
  const [box, width] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const clip = useId();
  const margin = { left: 62, right: 18, top: 16, bottom: 46 };
  const inner = { width: Math.max(10, width - margin.left - margin.right), height: height - margin.top - margin.bottom };
  const plot = useMemo(() => {
    const all = [...series.flatMap((item) => item.values), ...limits.map((limit) => limit.value)].filter((value): value is number => value != null && Number.isFinite(value) && (!log || value > 0));
    let low = all.reduce((a, b) => Math.min(a, b), Infinity);
    let high = all.reduce((a, b) => Math.max(a, b), -Infinity);
    if (!Number.isFinite(low)) { low = log ? 1 : 0; high = log ? 10 : 1; }
    if (yMax !== undefined) high = Math.min(high, yMax);
    if (log) {
      low = 10 ** Math.floor(Math.log10(low));
      high = 10 ** Math.ceil(Math.log10(high) + 1e-9);
    } else {
      if (zero) { low = Math.min(0, low); high = Math.max(0, high); }
      const pad = (high - low || Math.abs(high) || 1) * 0.07;
      high += pad;
      if (!zero || low < 0) low -= pad;
    }
    const [x0, x1] = [x[0], x[x.length - 1]];
    const sx = (value: number) => margin.left + (value - x0) / (x1 - x0 || 1) * inner.width;
    const sy = (value: number) => {
      const share = log ? Math.log(Math.max(value, low) / low) / Math.log(high / low) : (value - low) / (high - low);
      return margin.top + (1 - share) * inner.height;
    };
    const yTicks = log
      ? Array.from({ length: Math.round(Math.log10(high / low)) + 1 }, (_, index) => low * 10 ** index).filter((_, index, list) => list.length < 8 || index % 2 === 0)
      : niceTicks(low, high, 4);
    const paths = series.map((item) => {
      let line = "";
      let open = false;
      item.values.forEach((value, index) => {
        if (value == null || (log && value <= 0)) { open = false; return; }
        const [px, py] = [sx(x[index]).toFixed(1), sy(value).toFixed(1)];
        line += !open ? `M${px},${py}` : step ? `H${px}V${py}` : `L${px},${py}`;
        open = true;
      });
      const area = item.area && line ? `${line}L${sx(x1).toFixed(1)},${sy(log ? low : Math.max(low, 0)).toFixed(1)}L${sx(x0).toFixed(1)},${sy(log ? low : Math.max(low, 0)).toFixed(1)}Z` : "";
      return { line, area };
    });
    return { sx, sy, yTicks, xTicks: niceTicks(x0, x1, Math.max(2, Math.floor(inner.width / 110))), paths, x0, x1 };
    // Margins are constants; width and height cover every layout change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [x, series, limits, log, zero, yMax, step, inner.width, inner.height]);

  function nearest(value: number) {
    let low = 0;
    let high = x.length - 1;
    while (high - low > 1) { const middle = (low + high) >> 1; if (x[middle] < value) low = middle; else high = middle; }
    return value - x[low] < x[high] - value ? low : high;
  }
  function track(event: PointerEvent<SVGSVGElement>) {
    const left = event.clientX - event.currentTarget.getBoundingClientRect().left;
    setHover(nearest(plot.x0 + (left - margin.left) / inner.width * (plot.x1 - plot.x0)));
  }
  const active = hover ?? (cursor === undefined ? null : nearest(cursor));
  const rows = Math.max(1, Math.ceil(x.length / 60));
  return (
    <div className="line-chart">
      {series.length > 1 ? <div className="chart-legend">{series.map((item, index) => <span key={item.name}><i className={`series-${item.slot ?? index + 1}`} style={{ borderTopStyle: item.dashed ? "dashed" : "solid" }} />{item.name}</span>)}</div> : null}
      <div ref={box} className="chart-box" style={{ height }}>
        {width > 0 ? <svg width={width} height={height} role="img" aria-label={`${title}. ${xLabel} against ${unit}.`} tabIndex={0}
          onPointerMove={track} onPointerDown={track} onPointerLeave={() => setHover(null)} onBlur={() => setHover(null)}
          onKeyDown={(event) => {
            const change = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
            if (!change) return;
            event.preventDefault();
            setHover(Math.max(0, Math.min(x.length - 1, (active ?? 0) + change * Math.max(1, Math.round(x.length / 80)))));
          }}>
          <clipPath id={clip}><rect x={margin.left} y={margin.top - 2} width={inner.width} height={inner.height + 4} /></clipPath>
          {plot.yTicks.map((tick) => <g key={tick}><line className="chart-grid" x1={margin.left} x2={width - margin.right} y1={plot.sy(tick)} y2={plot.sy(tick)} />
            <text className="chart-tick" x={margin.left - 9} y={plot.sy(tick) + 4} textAnchor="end">{tickText(tick, log ? undefined : plot.yTicks[1] - plot.yTicks[0] || undefined, log)}</text></g>)}
          {plot.xTicks.map((tick) => <text key={tick} className="chart-tick" x={plot.sx(tick)} y={height - margin.bottom + 20} textAnchor="middle">{formatX(tick)}</text>)}
          <text className="chart-axis" x={margin.left + inner.width / 2} y={height - 6} textAnchor="middle">{xLabel}</text>
          <g clipPath={`url(#${clip})`}>
            {plot.paths.map((path, index) => path.area ? <path key={index} d={path.area} className={`series-area series-${series[index].slot ?? index + 1}`} /> : null)}
            {limits.map((limit) => <line key={limit.label} className="chart-limit" x1={margin.left} x2={width - margin.right} y1={plot.sy(limit.value)} y2={plot.sy(limit.value)} />)}
            {plot.paths.map((path, index) => <path key={index} d={path.line} className={`series-line series-${series[index].slot ?? index + 1}`} strokeDasharray={series[index].dashed ? "6 5" : undefined} />)}
          </g>
          {limits.map((limit) => <text key={limit.label} className="chart-limit-label" x={width - margin.right - 4} y={plot.sy(limit.value) - 6} textAnchor="end">{limit.label}</text>)}
          {active !== null ? <g><line className="chart-cursor" x1={plot.sx(x[active])} x2={plot.sx(x[active])} y1={margin.top} y2={margin.top + inner.height} />
            {series.map((item, index) => { const value = item.values[active]; return value == null || (yMax !== undefined && value > yMax) ? null : <circle key={item.name} className={`series-dot series-${item.slot ?? index + 1}`} cx={plot.sx(x[active])} cy={plot.sy(value)} r={4.5} />; })}</g> : null}
        </svg> : null}
        {hover !== null ? <div className="chart-tip" style={{ left: Math.max(4, Math.min(width - 190, plot.sx(x[hover]) + (plot.sx(x[hover]) > width / 2 ? -188 : 14))) }}>
          <small>{xLabel}: {formatX(x[hover])}</small>
          {series.map((item, index) => <div key={item.name}><i className={`series-${item.slot ?? index + 1}`} /><strong>{format(item.values[hover], digits)} {unit}</strong><span>{item.name}</span></div>)}
        </div> : null}
      </div>
      <DataTable head={[xLabel, ...series.map((item) => `${item.name} (${unit})`)]}
        rows={x.filter((_, index) => index % rows === 0).map((value, index) => [formatX(value), ...series.map((item) => format(item.values[index * rows], digits))])} />
    </div>
  );
}
export const LineChart = memo(LineChartView);

export const Histogram = memo(function Histogram({ title, count, edges, unit, limits = [] }: { title: string; count: number[]; edges: number[]; unit: string; limits?: { value: number; label: string }[] }) {
  const [box, width] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const [height, left, bottom] = [230, 46, 44];
  const top = Math.max(...count);
  const ticks = niceTicks(0, top * 1.08, 3).filter(Number.isInteger);
  const sx = (value: number) => left + (value - edges[0]) / (edges[edges.length - 1] - edges[0] || 1) * (width - left - 14);
  const sy = (value: number) => 14 + (1 - value / (top * 1.08)) * (height - bottom - 14);
  return (
    <div className="line-chart"><div ref={box} className="chart-box" style={{ height }}>
      {width > 0 ? <svg width={width} height={height} role="img" aria-label={title}>
        {ticks.map((tick) => <g key={tick}><line className="chart-grid" x1={left} x2={width - 14} y1={sy(tick)} y2={sy(tick)} /><text className="chart-tick" x={left - 8} y={sy(tick) + 4} textAnchor="end">{tick}</text></g>)}
        {niceTicks(edges[0], edges[edges.length - 1], Math.max(2, Math.floor(width / 110))).map((tick) => <text className="chart-tick" key={tick} x={sx(tick)} y={height - 24} textAnchor="middle">{tickText(tick)}</text>)}
        <text className="chart-axis" x={(left + width) / 2} y={height - 5} textAnchor="middle">{unit}</text>
        {count.map((value, index) => { const [a, b] = [sx(edges[index]), sx(edges[index + 1])]; return <g key={index} onPointerEnter={() => setHover(index)} onPointerLeave={() => setHover(null)}>
          <rect x={a} y={14} width={b - a} height={height - bottom - 14} fill="transparent" />
          <rect className={`histogram-bar${hover === index ? " active" : ""}`} x={a + 1} y={sy(value)} width={Math.max(1, b - a - 2)} height={height - bottom - sy(value)} rx={Math.min(3, (b - a) / 3)} /></g>; })}
        {limits.filter((limit) => limit.value > edges[0] && limit.value < edges[edges.length - 1]).map((limit) => <g key={limit.label}><line className="chart-limit" x1={sx(limit.value)} x2={sx(limit.value)} y1={14} y2={height - bottom} /><text className="chart-limit-label" x={sx(limit.value) + 5} y={24}>{limit.label}</text></g>)}
      </svg> : null}
      {hover !== null ? <div className="chart-tip" style={{ left: Math.min(width - 190, Math.max(4, sx(edges[hover]) - 60)) }}><strong>{count[hover]} samples</strong><small>{format(edges[hover], 2)} to {format(edges[hover + 1], 2)} {unit}</small></div> : null}
    </div><DataTable head={[`From (${unit})`, `To (${unit})`, "Samples"]} rows={count.map((value, index) => [format(edges[index]), format(edges[index + 1]), String(value)])} /></div>
  );
});

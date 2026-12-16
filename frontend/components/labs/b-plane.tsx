"use client";

import { memo } from "react";

import { niceTicks, useWidth } from "@/components/line-chart";

/** Planet-centred target plot. T points right and R points down, as on navigation charts. */
export const BPlane = memo(function BPlane({ label, impact, aim, points = [], ellipse, corridor, ring, extent, center = [0, 0] }: {
  label: string; impact: number; aim: number[]; points?: number[][]; ellipse?: number[][]; corridor?: number[]; ring?: number; extent: number; center?: number[];
}) {
  const [box, width] = useWidth<HTMLDivElement>();
  const size = Math.min(width, 520);
  const half = size / 2;
  const scale = (half - 12) / extent;
  const sx = (t: number) => width / 2 + (t - center[0]) * scale;
  const sy = (r: number) => half + (r - center[1]) * scale;
  const columns = niceTicks(center[0] - extent, center[0] + extent, 4);
  const lines = niceTicks(center[1] - extent, center[1] + extent, 4);
  const compact = (value: number) => Math.abs(value) >= 1e6 ? `${Number((value / 1e6).toPrecision(3))}M` : Math.abs(value) >= 1e4 ? `${Number((value / 1e3).toPrecision(3))}K` : value.toLocaleString("en-US");
  const tint = Math.hypot(aim[0] - center[0], aim[1] - center[1]) < extent * 1.4;
  return (
    <div ref={box} className="b-plane" style={{ height: size || 360 }}>
      {width > 0 ? <svg width={width} height={size} role="img" aria-label={label}>
        {columns.map((tick) => <g key={tick}><line className="chart-grid" x1={sx(tick)} x2={sx(tick)} y1={0} y2={size} />{Math.abs(sx(tick) - width / 2) < half - 34 ? <text className="chart-tick" x={sx(tick)} y={size - 7} textAnchor="middle">{compact(tick)}</text> : null}</g>)}
        {lines.map((tick) => <g key={tick}><line className="chart-grid" x1={0} x2={width} y1={sy(tick)} y2={sy(tick)} />{sy(tick) > 36 && sy(tick) < size - 30 ? <text className="chart-tick" x={6} y={sy(tick) - 4}>{compact(tick)}</text> : null}</g>)}
        <circle className="bp-impact" cx={sx(0)} cy={sy(0)} r={impact * scale} />
        {corridor ? <path className="bp-corridor" fillRule="evenodd" d={corridor.map((b) => `M${sx(-b)},${sy(0)}a${b * scale},${b * scale} 0 1 0 ${2 * b * scale},0a${b * scale},${b * scale} 0 1 0 ${-2 * b * scale},0`).join("")} /> : null}
        {ring ? <circle className="bp-ring" cx={sx(0)} cy={sy(0)} r={ring * scale} /> : null}
        {points.map(([t, r], index) => <circle key={index} className="bp-point" cx={sx(t)} cy={sy(r)} r={2.6} />)}
        {ellipse ? <polygon className="bp-ellipse" points={ellipse.map(([t, r]) => `${sx(t)},${sy(r)}`).join(" ")} /> : null}
        {tint ? <g className="bp-aim" transform={`translate(${sx(aim[0])} ${sy(aim[1])})`}><circle r={7} /><path d="M-13,0H-4M4,0H13M0,-13V-4M0,4V13" /><text x={17} y={5}>Aim point</text></g> : null}
        {impact * scale > 34 && Math.abs(sx(0) - width / 2) < half && Math.abs(sy(0) - half) < half ? <text className="bp-label" x={sx(0)} y={sy(0) + 5} textAnchor="middle">Hits Mars</text> : null}
        <text className="chart-axis" x={width - 8} y={size - 24} textAnchor="end">B·T, km →</text>
        <text className="chart-axis" x={8} y={16}>B·R, km ↓</text>
      </svg> : null}
    </div>
  );
});

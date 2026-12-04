"use client";

import { Pause, Play } from "lucide-react";
import { useEffect, useMemo, useState } from "react";

import Plot from "@/components/plot";
import type { TrajectoryData } from "@/lib/api";

function coordinates(series: number[][], axis: number): number[] {
  return series.map((point) => point[axis]);
}

export function TrajectoryView({ data }: { data: TrajectoryData }) {
  const [frame, setFrame] = useState(0);
  const [playing, setPlaying] = useState(false);
  const lastFrame = data.elapsed_days.length - 1;

  useEffect(() => {
    if (!playing) return;
    const timer = window.setInterval(() => {
      setFrame((current) => {
        if (current >= lastFrame) {
          setPlaying(false);
          return lastFrame;
        }
        return current + 1;
      });
    }, 75);
    return () => window.clearInterval(timer);
  }, [lastFrame, playing]);

  const traces = useMemo(() => {
    const path = (
      name: string,
      positions: number[][],
      color: string,
      width: number,
      dash?: "solid" | "dot",
    ) => ({
      type: "scatter3d" as const,
      mode: "lines" as const,
      name,
      x: coordinates(positions, 0),
      y: coordinates(positions, 1),
      z: coordinates(positions, 2),
      line: { color, width, dash },
      hovertemplate: `${name}<extra></extra>`,
    });
    const marker = (name: string, position: number[], color: string, size: number) => ({
      type: "scatter3d" as const,
      mode: "markers" as const,
      name,
      x: [position[0]],
      y: [position[1]],
      z: [position[2]],
      marker: { color, size },
      hovertemplate: `${name}<extra></extra>`,
      showlegend: false,
    });

    return [
      path("Earth ephemeris", data.earth.positions_km, "#4f9dcc", 3, "dot"),
      path("Mars ephemeris", data.mars.positions_km, "#ce6d4d", 3, "dot"),
      path("Transfer arc", data.spacecraft.positions_km, "#e6b65c", 5),
      marker("Sun", [0, 0, 0], "#f2bb54", 8),
      marker("Earth", data.earth.positions_km[frame], "#4f9dcc", 5),
      marker("Mars", data.mars.positions_km[frame], "#ce6d4d", 5),
      marker("Spacecraft", data.spacecraft.positions_km[frame], "#f5e9c7", 4),
    ];
  }, [data, frame]);

  return (
    <div>
      <div className="animation-bar">
        <button
          type="button"
          className="icon-button"
          onClick={() => {
            if (frame >= lastFrame) setFrame(0);
            setPlaying((current) => !current);
          }}
          aria-label={playing ? "Pause trajectory animation" : "Play trajectory animation"}
        >
          {playing ? <Pause size={15} /> : <Play size={15} />}
        </button>
        <input
          aria-label="Animation mission time"
          type="range"
          min={0}
          max={lastFrame}
          value={frame}
          onChange={(event) => {
            setPlaying(false);
            setFrame(Number(event.target.value));
          }}
        />
        <span>{data.elapsed_days[frame].toFixed(1)} / {data.tof_days} days</span>
      </div>
      <Plot
        data={traces}
        layout={{
          autosize: true,
          height: 560,
          margin: { l: 0, r: 0, b: 0, t: 12 },
          paper_bgcolor: "rgba(0,0,0,0)",
          plot_bgcolor: "rgba(0,0,0,0)",
          font: { color: "#91a2ab", family: "Inter, sans-serif", size: 11 },
          legend: { orientation: "h", x: 0, y: 1 },
          scene: {
            aspectmode: "data",
            bgcolor: "rgba(0,0,0,0)",
            xaxis: { title: { text: "X · km" }, gridcolor: "rgba(130,150,160,.2)", zerolinecolor: "rgba(130,150,160,.28)" },
            yaxis: { title: { text: "Y · km" }, gridcolor: "rgba(130,150,160,.2)", zerolinecolor: "rgba(130,150,160,.28)" },
            zaxis: { title: { text: "Z · km" }, gridcolor: "rgba(130,150,160,.2)", zerolinecolor: "rgba(130,150,160,.28)" },
          },
        }}
        config={{ responsive: true, displaylogo: false, scrollZoom: true }}
        style={{ width: "100%" }}
        useResizeHandler
      />
      <p className="chart-note">Frame: {data.frame}. Planet tracks use ephemeris samples; the spacecraft arc uses solar two-body propagation.</p>
    </div>
  );
}

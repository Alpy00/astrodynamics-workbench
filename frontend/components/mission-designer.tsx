"use client";

import { AlertCircle, ArrowDown, CheckCircle2, LoaderCircle, SlidersHorizontal } from "lucide-react";
import { FormEvent, useEffect, useMemo, useState } from "react";
import Link from "next/link";

import { NumberInput } from "@/components/number-input";
import Plot from "@/components/plot";
import { TrajectoryView } from "@/components/trajectory-view";
import {
  Candidate,
  fetchTrajectory,
  MissionSearchRequest,
  MissionSearchResult,
  searchEarthMars,
  TrajectoryData,
} from "@/lib/api";

type PlotMode = "arrival" | "tof";
type MetricKey = "c3_km2_s2" | "departure_v_inf_km_s" | "arrival_v_inf_km_s";

const initialRequest: MissionSearchRequest = {
  departure_start_date: "2033-01-01",
  departure_end_date: "2033-12-31",
  minimum_tof_days: 150,
  maximum_tof_days: 400,
  departure_step_days: 5,
  tof_step_days: 5,
  optimization_metric: "c3",
};

const metricMetadata: Record<MetricKey, { label: string; unit: string; decimals: number }> = {
  c3_km2_s2: { label: "C3", unit: "km²/s²", decimals: 2 },
  departure_v_inf_km_s: { label: "Departure v∞", unit: "km/s", decimals: 3 },
  arrival_v_inf_km_s: { label: "Arrival v∞", unit: "km/s", decimals: 3 },
};

function addDays(isoDate: string, days: number): string {
  const value = new Date(`${isoDate}T00:00:00Z`);
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}

function metricValue(candidate: Candidate, metric: MetricKey): number {
  return candidate[metric];
}

function candidateTooltip(candidate: Candidate): (string | number)[] {
  return [
    candidate.departure_date,
    candidate.arrival_date,
    candidate.tof_days,
    candidate.c3_km2_s2,
    candidate.departure_v_inf_km_s,
    candidate.arrival_v_inf_km_s,
  ];
}

function EmptyState() {
  return (
    <div className="empty-analysis">
      <div className="empty-orbit"><span /></div>
      <h3>Define a launch window to begin</h3>
      <p>The 2033 Earth–Mars reference search is preloaded. A full run tries 3,723 different flights.</p>
    </div>
  );
}

function ResultsSummary({ result }: { result: MissionSearchResult }) {
  const best = result.best_candidate;
  const field = result.optimization_metric === "c3" ? "c3_km2_s2" : result.optimization_metric === "departure_v_inf" ? "departure_v_inf_km_s" : "arrival_v_inf_km_s";
  const meta = metricMetadata[field];
  return <div className="summary-strip">
    <div><span>Attempted</span><strong>{result.attempted_solution_count.toLocaleString("en-US")}</strong></div>
    <div><span>Converged</span><strong>{result.successful_solution_count.toLocaleString("en-US")}</strong></div>
    <div><span>Failed</span><strong>{result.failed_solution_count.toLocaleString("en-US")}</strong></div>
    <div className="summary-best"><span>Minimum {meta.label}</span><strong>{best ? `${best[field].toFixed(meta.decimals)} ${meta.unit}` : "—"}</strong></div>
    <div><span>Departure</span><strong>{best?.departure_date ?? "—"}</strong></div>
    <div><span>Flight time</span><strong>{best ? `${best.tof_days} days` : "—"}</strong></div>
  </div>;
}

interface PorkchopProps {
  result: MissionSearchResult;
  selected: Candidate | null;
  onSelect: (candidate: Candidate) => void;
}

function PorkchopPlot({ result, selected, onSelect }: PorkchopProps) {
  // Arrival dates only line up in rows when the departure step is a multiple of the flight time step.
  const inRows = useMemo(() => {
    const [first, second] = result.grid.departure_dates.map((day) => Date.parse(day) / 86400000), [shortest, next] = result.grid.tof_days;
    return second === undefined || (next !== undefined && (second - first) % (next - shortest) === 0);
  }, [result]);
  const [wanted, setMode] = useState<PlotMode>("arrival");
  const mode: PlotMode = inRows ? wanted : "tof";
  const [metric, setMetric] = useState<MetricKey>("c3_km2_s2");
  const [autoScale, setAutoScale] = useState(true);
  const [manualMin, setManualMin] = useState(7);
  const [manualMax, setManualMax] = useState(30);
  const [maskEnabled, setMaskEnabled] = useState(true);
  const [maskThreshold, setMaskThreshold] = useState(50);
  const [showContours, setShowContours] = useState(true);
  const [showGuides, setShowGuides] = useState(true);

  const plot = useMemo(() => {
    const meta = metricMetadata[metric];
    const departures = result.grid.departure_dates;
    const candidateMap = new Map(
      result.candidates.map((candidate) => [
        `${candidate.departure_date}|${candidate.arrival_date}`,
        candidate,
      ]),
    );
    const idMap = new Map(result.candidates.map((candidate) => [candidate.candidate_id, candidate]));
    let y: (string | number)[];
    let z: (number | null)[][];
    let customdata: ((string | number)[] | null)[][];

    const limit = Number.isNaN(maskThreshold) ? Infinity : maskThreshold;
    const visibleValue = (value: number | null): number | null => {
      if (value === null) return null;
      return maskEnabled && value > limit ? null : value;
    };

    if (mode === "arrival") {
      const arrivals = [...new Set(result.grid.arrival_dates.flat())].sort();
      y = arrivals;
      z = arrivals.map((arrival) =>
        departures.map((departure) => {
          const candidate = candidateMap.get(`${departure}|${arrival}`);
          return candidate ? visibleValue(metricValue(candidate, metric)) : null;
        }),
      );
      customdata = arrivals.map((arrival) =>
        departures.map((departure) => {
          const candidate = candidateMap.get(`${departure}|${arrival}`);
          return candidate ? candidateTooltip(candidate) : null;
        }),
      );
    } else {
      y = result.grid.tof_days;
      const source = result.grid[metric];
      z = source.map((row) => row.map(visibleValue));
      customdata = result.grid.tof_days.map((tof) =>
        departures.map((departure) => {
          const candidate = idMap.get(`${departure}-${tof}`);
          return candidate ? candidateTooltip(candidate) : null;
        }),
      );
    }

    const hovertemplate =
      "Departure %{customdata[0]}<br>Arrival %{customdata[1]}<br>Flight time %{customdata[2]} days" +
      "<br>C3 %{customdata[3]:.2f} km²/s²<br>Departure v∞ %{customdata[4]:.3f} km/s" +
      "<br>Arrival v∞ %{customdata[5]:.3f} km/s<extra></extra>";
    const data: Plotly.Data[] = [
      {
        type: "heatmap",
        x: departures,
        y,
        z,
        customdata: customdata as unknown as Plotly.Datum[][],
        hovertemplate,
        colorscale: "Cividis",
        colorbar: { title: { text: `${meta.label}<br>${meta.unit}` }, thickness: 12 },
        zauto: autoScale,
        zmin: autoScale || Number.isNaN(manualMin) ? undefined : manualMin,
        zmax: autoScale || Number.isNaN(manualMax) ? undefined : manualMax,
        hoverongaps: false,
      } as unknown as Plotly.Data,
    ];
    if (showContours) {
      data.push({
        type: "contour",
        x: departures,
        y,
        z,
        hoverinfo: "skip",
        showscale: false,
        opacity: 0.6,
        contours: {
          coloring: "none",
          showlabels: true,
          start: metric === "c3_km2_s2" ? 8 : undefined,
          end: metric === "c3_km2_s2" ? Math.min(50, limit) : undefined,
          size: metric === "c3_km2_s2" ? 2 : undefined,
        },
        line: { color: "rgba(240,246,248,.72)", width: 1 },
      });
    }
    const best = selected ?? result.best_candidate;
    if (best) {
      data.push({
        type: "scatter",
        mode: "markers",
        name: "Selected candidate",
        x: [best.departure_date],
        y: [mode === "arrival" ? best.arrival_date : best.tof_days],
        customdata: [candidateTooltip(best)],
        hovertemplate,
        marker: { symbol: "diamond-open", size: 13, color: "#f5f7f8", line: { width: 2 } },
      });
    }

    const shapes: Partial<Plotly.Shape>[] = [];
    if (showGuides) {
      const guideTofs = [
        result.grid.tof_days[0],
        result.grid.tof_days[Math.floor(result.grid.tof_days.length / 2)],
        result.grid.tof_days[result.grid.tof_days.length - 1],
      ];
      guideTofs.forEach((tof) => {
        shapes.push(
          mode === "arrival"
            ? {
                type: "line",
                x0: departures[0],
                x1: departures[departures.length - 1],
                y0: addDays(departures[0], tof),
                y1: addDays(departures[departures.length - 1], tof),
                line: { color: "rgba(142,163,173,.45)", width: 1, dash: "dot" },
              }
            : {
                type: "line",
                x0: departures[0],
                x1: departures[departures.length - 1],
                y0: tof,
                y1: tof,
                line: { color: "rgba(142,163,173,.45)", width: 1, dash: "dot" },
              },
        );
      });
    }
    return { data, shapes, meta };
  }, [autoScale, manualMax, manualMin, maskEnabled, maskThreshold, metric, mode, result, selected, showContours, showGuides]);

  return (
    <div>
      <div className="plot-controls">
        <label>Vertical axis
          <select value={mode} disabled={!inRows} onChange={(event) => setMode(event.target.value as PlotMode)}>
            <option value="arrival">Arrival date</option>
            <option value="tof">Time of flight</option>
          </select>
        </label>
        <label>Metric
          <select value={metric} onChange={(event) => setMetric(event.target.value as MetricKey)}>
            <option value="c3_km2_s2">Launch energy (C3)</option>
            <option value="departure_v_inf_km_s">Departure v∞</option>
            <option value="arrival_v_inf_km_s">Arrival v∞</option>
          </select>
        </label>
        <label className="check-control"><input type="checkbox" checked={autoScale} onChange={(event) => setAutoScale(event.target.checked)} /> Auto scale</label>
        {!autoScale ? <>
          <label>Scale min<NumberInput step={0.5} value={manualMin} set={setManualMin} /></label>
          <label>Scale max<NumberInput step={0.5} value={manualMax} set={setManualMax} /></label>
        </> : null}
        <label className="check-control"><input type="checkbox" checked={maskEnabled} onChange={(event) => setMaskEnabled(event.target.checked)} /> High-value mask</label>
        {maskEnabled ? <label>Mask above<NumberInput step={1} value={maskThreshold} set={setMaskThreshold} /></label> : null}
        <label className="check-control"><input type="checkbox" checked={showContours} onChange={(event) => setShowContours(event.target.checked)} /> Contours</label>
        <label className="check-control"><input type="checkbox" checked={showGuides} onChange={(event) => setShowGuides(event.target.checked)} /> Lines of equal flight time</label>
      </div>
      <Plot
        data={plot.data}
        layout={{
          autosize: true,
          height: 570,
          margin: { l: 78, r: 44, b: 76, t: 20 },
          paper_bgcolor: "rgba(0,0,0,0)",
          plot_bgcolor: "rgba(0,0,0,0)",
          font: { color: "#91a2ab", family: "Inter, sans-serif", size: 11 },
          xaxis: { title: { text: "Departure date · UTC" }, gridcolor: "rgba(130,150,160,.18)" },
          yaxis: { title: { text: mode === "arrival" ? "Arrival date · UTC" : "Time of flight · days" }, gridcolor: "rgba(130,150,160,.18)" },
          shapes: plot.shapes,
          showlegend: false,
          hovermode: "closest",
        }}
        config={{ responsive: true, displaylogo: false, scrollZoom: true }}
        style={{ width: "100%" }}
        useResizeHandler
        onClick={(event) => {
          const custom = event.points[0]?.customdata as (string | number)[] | undefined;
          if (!custom) return;
          const candidate = result.candidates.find(
            (item) => item.departure_date === custom[0] && item.tof_days === Number(custom[2]),
          );
          if (candidate) onSelect(candidate);
        }}
      />
      <p className="chart-note">{inRows ? "" : "With these steps the arrival dates do not line up in rows, so the map shows the flight time. "}Recommended C3 reference contours begin at 8 km²/s². Masking is applied only to the visualization; candidates remain available in the table.</p>
    </div>
  );
}

function CandidateTable({ candidates, selected, onSelect, metric }: { metric: MissionSearchRequest["optimization_metric"]; candidates: Candidate[]; selected: Candidate | null; onSelect: (candidate: Candidate) => void }) {
  const [page, setPage] = useState(0);
  const pageSize = 15;
  const field = metric === "c3" ? "c3_km2_s2" : metric === "departure_v_inf" ? "departure_v_inf_km_s" : "arrival_v_inf_km_s";
  const sorted = useMemo(() => [...candidates].sort((a, b) => a[field] - b[field]), [candidates, field]);
  const pageCount = Math.max(1, Math.ceil(sorted.length / pageSize));
  const rows = sorted.slice(page * pageSize, (page + 1) * pageSize);

  return (
    <div>
      <div className="table-scroll">
        <table className="candidate-table">
          <thead><tr><th>Rank</th><th>Departure</th><th>Arrival</th><th>Flight time</th><th>C3 · km²/s²</th><th>Dep. v∞ · km/s</th><th>Arr. v∞ · km/s</th></tr></thead>
          <tbody>
            {rows.map((candidate, index) => (
              <tr
                key={candidate.candidate_id}
                className={selected?.candidate_id === candidate.candidate_id ? "selected" : ""}
                onClick={() => onSelect(candidate)}
                tabIndex={0}
                onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); onSelect(candidate); } }}
              >
                <td>{page * pageSize + index + 1}</td>
                <td>{candidate.departure_date}</td>
                <td>{candidate.arrival_date}</td>
                <td>{candidate.tof_days} d</td>
                <td>{candidate.c3_km2_s2.toFixed(2)}</td>
                <td>{candidate.departure_v_inf_km_s.toFixed(3)}</td>
                <td>{candidate.arrival_v_inf_km_s.toFixed(3)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="pagination">
        <span>Showing {sorted.length ? page * pageSize + 1 : 0}–{Math.min((page + 1) * pageSize, sorted.length)} of {sorted.length.toLocaleString("en-US")}</span>
        <div><button type="button" disabled={page === 0} onClick={() => setPage((value) => value - 1)}>Previous</button><span>{page + 1} / {pageCount}</span><button type="button" disabled={page >= pageCount - 1} onClick={() => setPage((value) => value + 1)}>Next</button></div>
      </div>
    </div>
  );
}

export function MissionDesigner() {
  const [dirty, setDirty] = useState(false);
  const [request, setRequest] = useState(initialRequest);
  const [result, setResult] = useState<MissionSearchResult | null>(null);
  const [selected, setSelected] = useState<Candidate | null>(null);
  const [trajectory, setTrajectory] = useState<TrajectoryData | null>(null);
  const [loading, setLoading] = useState(false);
  const [trajectoryLoading, setTrajectoryLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!selected) return;
    let cancelled = false;
    fetchTrajectory(selected)
      .then((payload) => { if (!cancelled) setTrajectory(payload); })
      .catch((reason: unknown) => { if (!cancelled) setError(reason instanceof Error ? reason.message : "Trajectory request failed."); })
      .finally(() => { if (!cancelled) setTrajectoryLoading(false); });
    return () => { cancelled = true; };
  }, [selected]);

  function selectCandidate(candidate: Candidate) {
    if (candidate.candidate_id === selected?.candidate_id && (trajectory || trajectoryLoading)) return;
    setError(null);
    setTrajectory(null);
    setTrajectoryLoading(true);
    // A new object, so that the same candidate is asked for again after an error.
    setSelected({ ...candidate });
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setDirty(false);
    setLoading(true);
    setError(null);
    setResult(null);
    setSelected(null);
    setTrajectory(null);
    try {
      const payload = await searchEarthMars(request);
      setResult(payload);
      setTrajectoryLoading(payload.best_candidate !== null);
      setSelected(payload.best_candidate);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Mission search failed.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <>
      {dirty && result ? <p className="stale-notice" role="status">Search inputs changed. Displayed candidates belong to the previous search.</p> : null}
      <section className="mission-layout" id="analysis">
        <form className="mission-form panel" onSubmit={submit} onChange={() => setDirty(true)}>
          <fieldset className="tool-fieldset" disabled={loading}>
          <div className="panel-title"><SlidersHorizontal size={16} /><div><h2>Search definition</h2><p>From the Earth to Mars in less than one lap of the Sun</p></div></div>
          <div className="form-grid">
            <label>Departure start<input type="date" min="1972-01-01" max="2099-12-31" value={request.departure_start_date} onChange={(event) => setRequest({ ...request, departure_start_date: event.target.value })} required /></label>
            <label>Departure end<input type="date" min="1972-01-01" max="2099-12-31" value={request.departure_end_date} onChange={(event) => setRequest({ ...request, departure_end_date: event.target.value })} required /></label>
            <label>Shortest flight <span>days</span><NumberInput min={30} max={1500} step={1} value={request.minimum_tof_days} set={(next) => setRequest({ ...request, minimum_tof_days: next })} /></label>
            <label>Longest flight <span>days</span><NumberInput min={30} max={1500} step={1} value={request.maximum_tof_days} set={(next) => setRequest({ ...request, maximum_tof_days: next })} /></label>
            <label>Departure step <span>days</span><NumberInput min={1} max={90} step={1} value={request.departure_step_days} set={(next) => setRequest({ ...request, departure_step_days: next })} /></label>
            <label>Flight time step <span>days</span><NumberInput min={1} max={90} step={1} value={request.tof_step_days} set={(next) => setRequest({ ...request, tof_step_days: next })} /></label>
            <label className="wide">Look for
              <select value={request.optimization_metric} onChange={(event) => setRequest({ ...request, optimization_metric: event.target.value as MissionSearchRequest["optimization_metric"] })}>
                <option value="c3">The least launch energy (C3)</option><option value="departure_v_inf">The slowest departure (v∞)</option><option value="arrival_v_inf">The slowest arrival (v∞)</option>
              </select>
            </label>
          </div>
          <button className="button run-button" type="submit" disabled={loading}>{loading ? <><LoaderCircle className="spin" size={16} /> Evaluating grid…</> : <>Run mission search <ArrowDown size={16} /></>}</button>
          <p className="form-note">UTC civil dates, 1972–2099. Arrival must also fall within this range. Maximum 10,000 grid cells.</p>
          </fieldset>
        </form>
        <div className="analysis-stage panel">
          {loading ? <div className="empty-analysis"><LoaderCircle className="spin" size={28} /><h3>Trying every pair of dates</h3><p>Each pair gives one path around the Sun. This takes a few seconds.</p></div> : null}
          {!loading && !result ? <EmptyState /> : null}
          {error ? <div className="error-banner" role="alert"><AlertCircle size={17} /><span>{error}</span></div> : null}
          {!loading && result ? <div className="live-porkchop"><div className="panel-heading"><div><h2>Cheap and expensive dates (porkchop plot)</h2></div></div><PorkchopPlot result={result} selected={selected} onSelect={selectCandidate} /></div> : null}
        </div>
      </section>

      {result ? <>
        <ResultsSummary result={result} />
        <section className="results-section panel">
          <div className="panel-heading"><div><h2>Ranked solutions</h2></div><p>Ranked by the completed search’s optimization metric. Select a candidate to inspect its trajectory.</p></div>
          <CandidateTable metric={result.optimization_metric} candidates={result.candidates} selected={selected} onSelect={selectCandidate} />
        </section>
        <section className="results-section panel">
          <div className="panel-heading"><div><h2>Trajectory & animation</h2></div>{selected ? <p>{selected.departure_date} → {selected.arrival_date} · {selected.tof_days} days</p> : null}</div>
          {selected && !dirty && !loading && (
            <Link className="button" href={`/mission-builder?departure=${selected.departure_date}&arrival=${selected.arrival_date}`}>
              Open in Mission Builder →
            </Link>
          )}
          {trajectoryLoading ? <div className="trajectory-loading"><LoaderCircle className="spin" size={20} /> Sampling trajectory…</div> : null}
          {selected && !trajectoryLoading && !trajectory ? <p>The path of this flight could not be loaded. <button type="button" className="button secondary" onClick={() => selectCandidate(selected)}>Try again</button></p> : null}
          {!trajectoryLoading && trajectory ? <TrajectoryView key={`${trajectory.departure_date}-${trajectory.tof_days}`} data={trajectory} /> : null}
        </section>
        <section className="diagnostics-grid">
          <div className="panel"><h3>Diagnostics</h3>{Object.entries(result.diagnostics).map(([key, value]) => <div className="diagnostic-row" key={key}><span>{key.replaceAll("_", " ")}</span><p>{value}</p></div>)}</div>
          <div className="panel"><h3>Solver notices</h3>{result.warnings.map((warning) => <p className="notice" key={warning}><CheckCircle2 size={14} />{warning}</p>)}</div>
        </section>
      </> : null}
    </>
  );
}

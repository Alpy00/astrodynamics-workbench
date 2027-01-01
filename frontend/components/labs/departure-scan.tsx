"use client";

import { LoaderCircle } from "lucide-react";
import { type FormEvent, useMemo, useState } from "react";

import { ChartPanel } from "@/components/lab";
import { format, LineChart } from "@/components/line-chart";
import { calculate } from "@/lib/api";

interface Row { departure_utc: string; solved: boolean; reason?: string; arrival_utc?: string; flight_days?: number; tli_delta_v_km_s?: number; loi_delta_v_km_s?: number; total_delta_v_km_s?: number; c3_km2_s2?: number; loi_propellant_kg?: number; moon_distance_km?: number }
interface Scan { dates: Row[]; best_index: number; span_days: number; step_days: number; notices: string[] }

const date = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });

function Charts({ scan }: { scan: Scan }) {
  const best = scan.dates[scan.best_index];
  const x = scan.dates.map((_, index) => index * scan.step_days);
  const relative = useMemo(() => {
    const delta = (key: "tli_delta_v_km_s" | "loi_delta_v_km_s" | "total_delta_v_km_s") => scan.dates.map((row) => row.solved ? (row[key]! - best[key]!) * 1000 : null);
    return [
      { name: "Total", values: delta("total_delta_v_km_s"), slot: 1 as const },
      { name: "Departure burn (TLI)", values: delta("tli_delta_v_km_s"), slot: 2 as const, dashed: true },
      { name: "Braking burn (LOI)", values: delta("loi_delta_v_km_s"), slot: 3 as const, dashed: true },
    ];
  }, [scan, best]);
  const distance = useMemo(() => [{ name: "Moon distance at arrival", values: scan.dates.map((row) => row.solved ? row.moon_distance_km! / 1000 : null), slot: 4 as const }], [scan]);
  const formatX = (value: number) => date(new Date(new Date(scan.dates[0].departure_utc).getTime() + value * 86400000).toISOString());
  const failed = scan.dates.filter((row) => !row.solved);
  return <>
    <p className="study-lead">Cheapest departure: <strong>{date(best.departure_utc)}</strong>, {format(best.total_delta_v_km_s! * 1000, 0)} m/s in total (TLI {format(best.tli_delta_v_km_s! * 1000, 0)} m/s, LOI {format(best.loi_delta_v_km_s! * 1000, 0)} m/s). {failed.length ? `${failed.length} date${failed.length > 1 ? "s" : ""} had no solution: ${failed.map((row) => date(row.departure_utc)).join(", ")}.` : "Every date had a solution."}</p>
    <div className="chart-pair">
      <ChartPanel title="Extra Δv compared with the best date" note="Leaving is cheapest when the Moon is close; braking is cheapest when it is far and moves slowly. The two pull in opposite directions, so the total changes by only tens of m/s.">
        <LineChart title="Δv relative to the cheapest departure" x={x} series={relative} xLabel="Departure date" unit="m/s" zero digits={1} formatX={formatX} />
      </ChartPanel>
      <ChartPanel title="Where the Moon is at arrival" note="The Moon’s distance changes by 43,000 km on average between perigee and apogee every 27.6 days.">
        <LineChart title="Earth–Moon distance at arrival" x={x} series={distance} xLabel="Departure date" unit="thousand km" digits={1} formatX={formatX} />
      </ChartPanel>
    </div>
  </>;
}

/** Direct-transfer solves for a run of departure dates with the lab's other inputs. */
export function DepartureScan({ body }: { body: Record<string, unknown> }) {
  const [span, setSpan] = useState(28);
  const [step, setStep] = useState(2);
  const [state, setState] = useState<{ loading: boolean; scan: Scan | null; error: string | null }>({ loading: false, scan: null, error: null });
  const count = Math.floor(span / step + 1e-9) + 1;
  async function run(event: FormEvent) {
    event.preventDefault();
    setState({ loading: true, scan: state.scan, error: null });
    try {
      const scan = await calculate<Scan>("lunar-transfer/scan", { ...body, kind: "direct", span_days: span, step_days: step });
      setState({ loading: false, scan, error: null });
    } catch (reason) {
      setState({ loading: false, scan: null, error: reason instanceof Error ? reason.message : "Scan failed." });
    }
  }
  return <section className="panel study">
    <h2>Departure window</h2>
    <p className="study-lead">The Moon’s distance and direction change through the month, and so does the cost of getting there. Solve the direct transfer for a series of departure dates starting at your TLI time, with the same parking orbit, flight time and lunar orbit.</p>
    <form className="study-form" onSubmit={run}>
      <label><span>Span<small> days</small></span><input type="number" step="any" min={1} max={60} required value={span} onChange={(e) => setSpan(e.target.valueAsNumber)} /></label>
      <label><span>Step<small> days</small></span><input type="number" step="any" min={0.25} max={10} required value={step} onChange={(e) => setStep(e.target.valueAsNumber)} /></label>
      <button className="button run-button" type="submit" disabled={state.loading || !(count <= 16)}>{state.loading ? <><LoaderCircle className="spin" size={16} />Solving {count} dates…</> : count <= 16 ? `Scan ${count} dates` : "At most 16 dates"}</button>
    </form>
    {state.loading ? <p className="study-lead">Each date is a full solve with Sun and Moon gravity, about 1.5 s each.</p> : null}
    {state.error ? <div className="error-banner lab-error" role="alert"><span>{state.error}</span></div> : null}
    {state.scan ? <Charts scan={state.scan} /> : null}
  </section>;
}

"use client";

import { AlertCircle, ArrowRight, ChevronDown, LoaderCircle, PanelLeftClose, PanelLeftOpen } from "lucide-react";
import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from "react";

import { useMeaning } from "@/components/term";
import { calculate } from "@/lib/api";

export type LabValues = Record<string, number | string | boolean>;
export interface LabField { key: string; label: string; unit?: string; min?: number; max?: number; kind?: "number" | "date" | "datetime" | "check" | "select"; options?: [string | number, string][]; hint?: string; wide?: boolean;
  /** Show this input only for matching values, for example a custom place. */
  when?: (values: LabValues) => boolean }
export interface LabGroup { title: string; fields: LabField[]; advanced?: boolean;
  /** Something to click instead of typing, for example a map. It changes several values at once. */
  picker?: (values: LabValues, change: (next: LabValues) => void) => ReactNode }
export interface LabPreset { name: string; values: LabValues }
export interface LabResultBase { notices: string[]; frame: string }

export function Lab<T extends LabResultBase>({ path, defaults, groups, presets = [], payload = (values) => values, action, waiting, children }: {
  path: string; defaults: LabValues; groups: LabGroup[]; presets?: LabPreset[]; payload?: (values: LabValues) => unknown;
  action: string; waiting: string;
  /** `change` sets some inputs from inside the results and runs again, for example after a click on a map. */
  children: (result: T, values: LabValues, change: (next: LabValues) => void) => ReactNode;
}) {
  const [values, setValues] = useState(defaults);
  const [done, setDone] = useState<{ result: T; values: LabValues; run: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [wide, setWide] = useState(false);
  const revision = useRef(0);
  const first = useRef({ path, body: payload(defaults), defaults });

  useEffect(() => {
    const id = ++revision.current;
    const { path: url, body, defaults: initial } = first.current;
    calculate<T>(url, body).then(
      (result) => { if (id === revision.current) setDone({ result, values: initial, run: id }); },
      (reason: Error) => { if (id === revision.current) setError(reason.message); },
    ).finally(() => { if (id === revision.current) setLoading(false); });
    return () => { revision.current += 1; };
  }, []);

  async function run(next: LabValues) {
    const id = ++revision.current;
    setLoading(true);
    setError(null);
    try {
      const result = await calculate<T>(path, payload(next));
      if (id === revision.current) setDone({ result, values: next, run: id });
    } catch (reason) {
      if (id === revision.current) setError(reason instanceof Error ? reason.message : "Calculation failed.");
    } finally {
      if (id === revision.current) setLoading(false);
    }
  }
  function submit(event: FormEvent) {
    event.preventDefault();
    void run(values);
  }
  const control = (field: LabField) => <Control key={field.key} field={field} value={values[field.key]} set={(next) => setValues({ ...values, [field.key]: next })} />;
  const visible = groups.map((group) => ({ ...group, fields: group.fields.filter((field) => field.when?.(values) ?? true) })).filter((group) => group.fields.length);
  const dirty = done && JSON.stringify(done.values) !== JSON.stringify(values);
  return (
    <div className={wide ? "lab wide" : "lab"}>
      <form className="panel lab-form" onSubmit={submit}>
        <button type="button" className="lab-toggle" onClick={() => setWide(true)}><PanelLeftClose size={16} />Hide inputs for a wider view</button>
        {presets.length ? <div className="lab-presets"><span>Try an example</span><div>{presets.map((preset) => {
          const next = { ...defaults, ...preset.values };
          return <button type="button" key={preset.name} disabled={loading} aria-pressed={JSON.stringify(next) === JSON.stringify(values)}
            onClick={() => { setValues(next); void run(next); }}>{preset.name}</button>;
        })}</div></div> : null}
        {visible.map((group) => group.advanced
          ? <details key={group.title} className="lab-group"><summary>{group.title}<ChevronDown size={15} /></summary><div className="lab-fields">{group.fields.map(control)}</div></details>
          : <fieldset key={group.title} className="lab-group"><legend>{group.title}</legend>{group.picker?.(values, (next) => setValues({ ...values, ...next }))}<div className="lab-fields">{group.fields.map(control)}</div></fieldset>)}
        <button className="button run-button" type="submit" disabled={loading}>{loading ? <><LoaderCircle className="spin" size={17} />{waiting}</> : <>{action}<ArrowRight size={17} /></>}</button>
        {dirty && !loading ? <p className="lab-dirty" role="status">Inputs changed. Run again to update the results.</p> : null}
      </form>
      <div className="lab-results" aria-busy={loading}>
        {wide ? <button type="button" className="lab-toggle" onClick={() => setWide(false)}><PanelLeftOpen size={16} />Show inputs</button> : null}
        {error ? <div className="error-banner lab-error" role="alert"><AlertCircle size={18} /><span>{error}</span></div> : null}
        {!done && loading ? <div className="panel lab-loading" role="status"><div className="orbit-loader"><i /><i /></div><h2>{waiting}</h2></div> : null}
        {done ? <div key={done.run} className={`lab-output${loading || error ? " stale" : ""}`}>
          <Output result={done.result} values={done.values} change={(next) => { const all = { ...done.values, ...next }; setValues(all); void run(all); }}>{children}</Output>
          <details className="panel lab-model"><summary>Model limits and reference frame<ChevronDown size={16} /></summary><p>{done.result.frame}</p><ul>{done.result.notices.map((notice) => <li key={notice}>{notice}</li>)}</ul></details>
        </div> : null}
      </div>
    </div>
  );
}

/** A component of its own, so that `change` is handed over as a property and only called after a click. */
function Output<T>({ result, values, change, children }: { result: T; values: LabValues; change: (next: LabValues) => void; children: (result: T, values: LabValues, change: (next: LabValues) => void) => ReactNode }) {
  return children(result, values, change);
}

function Control({ field, value, set }: { field: LabField; value: number | string | boolean; set: (next: number | string | boolean) => void }) {
  const { kind = "number" } = field;
  const id = useId();
  const meaning = useMeaning(field.label);
  if (kind === "check") return <div className="lab-check"><label><input type="checkbox" checked={value as boolean} onChange={(event) => set(event.target.checked)} /><span>{field.label}{field.hint ? <small>{field.hint}</small> : null}</span></label>{meaning.button}{meaning.text}</div>;
  return (
    <div className={field.wide || kind === "date" || kind === "datetime" ? "wide" : undefined}>
      <div className="lab-label"><label htmlFor={id}>{field.label}</label>{meaning.button}{field.unit ? <em>{field.unit}</em> : null}</div>
      {kind === "select"
        ? <select id={id} aria-describedby={meaning.id} value={value as string | number} onChange={(event) => set(typeof value === "number" ? Number(event.target.value) : event.target.value)}>{field.options?.map(([option, text]) => <option key={option} value={option}>{text}</option>)}</select>
        : <input id={id} aria-describedby={meaning.id} type={kind === "datetime" ? "datetime-local" : kind} required step={kind === "number" ? "any" : undefined}
            min={kind === "number" ? field.min : "1972-01-01" + (kind === "datetime" ? "T00:00" : "")} max={kind === "number" ? field.max : "2099-12-30" + (kind === "datetime" ? "T23:59" : "")}
            value={Number.isNaN(value) ? "" : value as string | number}
            onChange={(event) => set(kind === "number" ? event.target.valueAsNumber : event.target.value)} />}
      {field.hint ? <small>{field.hint}</small> : null}
      {meaning.text}
    </div>
  );
}

export function Takeaway({ tone = "plain", title, children }: { tone?: "good" | "warn" | "plain"; title: ReactNode; children: ReactNode }) {
  return <section className={tone === "plain" ? "takeaway" : `takeaway ${tone}`}><h2>{title}</h2><p>{children}</p></section>;
}

export interface Stat { label: string; value: ReactNode; unit?: string; note?: ReactNode }

function StatCell({ item }: { item: Stat }) {
  const meaning = useMeaning(item.label);
  return <div><dt>{item.label} {meaning.button}{meaning.text}</dt><dd>{item.value}{item.unit ? <small>{item.unit}</small> : null}</dd>{item.note ? <dd className="stat-note">{item.note}</dd> : null}</div>;
}

export function Stats({ items }: { items: Stat[] }) {
  return <dl className="stats">{items.map((item) => <StatCell key={item.label} item={item} />)}</dl>;
}

export function ChartPanel({ title, children, note, action }: { title: string; children: ReactNode; note?: ReactNode; action?: ReactNode }) {
  return <section className="panel chart-panel"><header><h2>{title}</h2>{action}</header>{children}{note ? <p className="chart-note">{note}</p> : null}</section>;
}

export function Choice<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: readonly (readonly [T, string])[]; onChange: (value: T) => void }) {
  return <div className="choice" role="group" aria-label={label}>{options.map(([key, text]) => <button type="button" key={key} aria-pressed={key === value} onClick={() => onChange(key)}>{text}</button>)}</div>;
}

export function Readout({ items }: { items: [string, ReactNode][] }) {
  return <>{items.map(([label, value]) => <div key={label}><small>{label}</small><strong>{value}</strong></div>)}</>;
}

/** Everyday number: no exponents, no minus zero. */
export function plain(value: number | null | undefined, digits = 0): string {
  if (value == null || !Number.isFinite(value)) return "—";
  const rounded = Number(value.toFixed(digits));
  return (rounded === 0 ? 0 : rounded).toLocaleString("en-US", { maximumFractionDigits: digits });
}

export function day(iso: string): string {
  return new Date(`${iso.slice(0, 10)}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
}

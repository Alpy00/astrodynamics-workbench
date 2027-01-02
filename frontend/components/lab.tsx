"use client";

import { AlertCircle, ArrowRight, ChevronDown, LoaderCircle, PanelLeftClose, PanelLeftOpen } from "lucide-react";
import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from "react";
import { flushSync } from "react-dom";

import { ChallengeOffer, ChallengePanel, leaveChallenge, ONE_WAY } from "@/components/challenge";
import { useMeaning } from "@/components/term";
import { calculate } from "@/lib/api";
import type { ChallengeText, Judgement } from "@/lib/challenges";

export type LabValues = Record<string, number | string | boolean>;
export interface LabField { key: string; label: string; unit?: string; min?: number; max?: number; kind?: "number" | "date" | "datetime" | "check" | "select"; options?: [string | number, string][]; hint?: string; wide?: boolean;
  /** Show this input only for matching values, for example a custom place. */
  when?: (values: LabValues) => boolean }
export interface LabGroup { title: string; fields: LabField[]; advanced?: boolean;
  /** Something to click instead of typing, for example a map. It changes several values at once. */
  picker?: (values: LabValues, change: (next: LabValues) => void) => ReactNode }
export interface LabPreset { name: string; values: LabValues }
export interface LabResultBase { notices: string[]; frame: string; challenge?: Judgement }
/** A goal for this page. `payload` sees `challenge: true` in the values and passes it on, and the answer brings the judgement. */
export interface LabChallenge {
  text: ChallengeText; start: LabValues; solution: LabValues;
  /** Inputs that the rules keep, by key, and whole groups by title. They disappear from the form. */
  fixed: string[]; hidden: string[];
  /** Open the page with it. */
  open?: boolean;
}
/** The run before this one, and what the reader changed since. */
export interface Before<T> { result: T; changes: string[] }
type Draw<T> = (result: T, values: LabValues, change: (next: LabValues) => void, before: Before<T> | null) => ReactNode;

function changesBetween(groups: LabGroup[], was: LabValues, now: LabValues): string[] {
  const fields = groups.flatMap((group) => group.fields);
  return Object.keys(now).filter((key) => was[key] !== now[key]).map((key) => {
    const field = fields.find((item) => item.key === key);
    if (!field) return `${key[0].toUpperCase()}${key.slice(1)} changed`;
    const show = (value: number | string | boolean) => typeof value === "boolean" ? (value ? "on" : "off") : field.options?.find(([option]) => option === value)?.[1] ?? (typeof value === "number" ? plain(value, 6) : value);
    return `${field.label}: ${show(was[key])} → ${show(now[key])}${field.unit ? ` ${field.unit}` : ""}`;
  });
}

export function Lab<T extends LabResultBase>({ path, defaults, groups, presets = [], challenge, payload = (values) => values, action, waiting, children }: {
  path: string; defaults: LabValues; groups: LabGroup[]; presets?: LabPreset[]; challenge?: LabChallenge; payload?: (values: LabValues) => unknown;
  action: string; waiting: string;
  /** `change` sets some inputs from inside the results and runs again, for example after a click on a map. */
  children: Draw<T>;
}) {
  const opening = challenge?.open ? { ...defaults, ...challenge.start, challenge: true } : defaults;
  const [values, setValues] = useState<LabValues>(opening);
  const [done, setDone] = useState<{ result: T; values: LabValues; run: number; tries: number; helped?: boolean; last?: { result: T; values: LabValues } } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [wide, setWide] = useState(false);
  const revision = useRef(0), form = useRef<HTMLFormElement>(null);
  const first = useRef({ path, body: payload(opening), defaults: opening });

  useEffect(() => {
    const id = ++revision.current;
    const { path: url, body, defaults: initial } = first.current;
    calculate<T>(url, body).then(
      (result) => { if (id === revision.current) setDone({ result, values: initial, run: id, tries: 1 }); },
      (reason: Error) => { if (id === revision.current) setError(reason.message); },
    ).finally(() => { if (id === revision.current) setLoading(false); });
    return () => { revision.current += 1; };
  }, []);

  /** `fresh` forgets the run before, because the question has changed. */
  async function run(next: LabValues, { fresh = false, helped = false } = {}) {
    const id = ++revision.current;
    setLoading(true);
    setError(null);
    try {
      const result = await calculate<T>(path, payload(next));
      if (id === revision.current) setDone((last) => ({ result, values: next, run: id, tries: fresh || !last ? 1 : last.tries + 1, helped, last: last && !fresh ? { result: last.result, values: last.values } : undefined }));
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
  const rules = values.challenge && challenge ? challenge : null;
  const enter = (next: LabValues, options: { fresh?: boolean; helped?: boolean }) => { setValues(next); void run(next, options); };
  /** A click in the results sets some inputs. What else stands in the form stays and counts, and a form with a gap is not calculated. */
  function change(next: LabValues) {
    const all = { ...values, ...next };
    flushSync(() => setValues(all));
    if (form.current?.checkValidity()) { void run(all); return; }
    // The browser can only point at a field that is on the screen.
    flushSync(() => { setWide(false); setError("One of the inputs is empty or outside its range. Correct it and run again."); });
    form.current?.reportValidity();
  }
  const visible = groups.filter((group) => !rules?.hidden.includes(group.title))
    .map((group) => ({ ...group, fields: group.fields.filter((field) => !rules?.fixed.includes(field.key) && (field.when?.(values) ?? true)) }))
    .filter((group) => group.fields.length || group.picker);
  const changes = done?.last ? changesBetween(groups, done.last.values, done.values) : [];
  const dirty = done && JSON.stringify(done.values) !== JSON.stringify(values);
  return (
    <div className={wide ? "lab wide" : "lab"}>
      <form ref={form} className="panel lab-form" onSubmit={submit}>
        <button type="button" className="lab-toggle" onClick={() => setWide(true)}><PanelLeftClose size={16} />Hide inputs for a wider view</button>
        {challenge && !rules ? <ChallengeOffer text={challenge.text} busy={loading} onStart={() => enter({ ...defaults, ...challenge.start, challenge: true }, { fresh: true })} /> : null}
        {presets.length && !rules ? <div className="lab-presets"><span>Try an example</span><div>{presets.map((preset) => {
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
          {rules && done.result.challenge ? <ChallengePanel text={rules.text} judgement={done.result.challenge} before={done.last?.result.challenge} changes={changes} tries={done.tries} helped={done.helped && ONE_WAY} busy={loading}
            onSolution={() => enter({ ...defaults, ...rules.start, ...rules.solution, challenge: true }, { helped: true })} onLeave={() => { leaveChallenge(); enter(defaults, { fresh: true }); }} /> : null}
          <Output result={done.result} values={done.values} before={done.last && changes.length && !rules ? { result: done.last.result, changes } : null} change={change}>{children}</Output>
          <details className="panel lab-model"><summary>Model limits and reference frame<ChevronDown size={16} /></summary><p>{done.result.frame}</p><ul>{done.result.notices.map((notice) => <li key={notice}>{notice}</li>)}</ul></details>
        </div> : null}
      </div>
    </div>
  );
}

/** A component of its own, so that `change` is handed over as a property and only called after a click. */
function Output<T>({ result, values, change, before, children }: { result: T; values: LabValues; change: (next: LabValues) => void; before: Before<T> | null; children: Draw<T> }) {
  return children(result, values, change, before);
}

/** One input with its label, unit and explanation. */
export function Control({ field, value, set }: { field: LabField; value: number | string | boolean; set: (next: number | string | boolean) => void }) {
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

/** This run beside the one before it. Each row gives both numbers, how to write them, and whether more is better. */
export function Compare({ changes, rows }: { changes: string[]; rows: { label: string; was: number; now: number; show: (value: number) => string; more: "better" | "worse" }[] }) {
  return <section className="compare" aria-label="Compared with your last try">
    <p><strong>Compared with your last try</strong>{changes.length > 3 ? `${changes.length} inputs changed` : changes.join(" · ")}</p>
    <dl>{rows.map(({ label, was, now, show, more }) => {
      const same = show(was) === show(now);
      return <div key={label} data-result={same ? undefined : now > was === (more === "better") ? "better" : "worse"}><dt>{label}</dt><dd>{same ? <>{show(now)}<small>no change</small></> : <><s>{show(was)}</s> → {show(now)}</>}</dd></div>;
    })}</dl>
  </section>;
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

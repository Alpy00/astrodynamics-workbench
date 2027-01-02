"use client";

import { AlertCircle, ArrowRight, Check, ChevronDown, ChevronLeft, ChevronRight, CircleHelp, Copy, Download, FileText, FolderOpen, LoaderCircle, RotateCcw, Search, Trash2 } from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useState, type FormEvent } from "react";

import { Choice, Control, day, plain, Takeaway } from "@/components/lab";
import { PicturePass, type ObservationResult } from "@/components/labs/earth-observation";
import { RelayStage, type RelayResult, type RelayView } from "@/components/labs/lunar-relay";
import { list, locate, short, StationPicker } from "@/components/stations";
import { KINDS, type GoalField, type Requirement } from "@/lib/mission-kinds";
import { download, fileName, gapsOf, writeMission } from "@/lib/mission-file";
import { Report } from "./report";
import { differences, Effects, goalText, RequirementTable, resultText, type Column } from "./requirements";
import { keyOf, type Answer, type Best, type WorkBench } from "./use-work";

const lower = (text: string) => text[0].toLowerCase() + text.slice(1);

function GoalInput({ field, value, set }: { field: GoalField; value: number | null; set: (value: number | null) => void }) {
  return <label><span>{field.label}</span><span className="goal-value"><small>{field.atLeast ? "at least" : "at most"}</small>
    <input type="number" step="any" min={field.min} max={field.max} value={value ?? ""} placeholder="any" onChange={(event) => set(Number.isNaN(event.target.valueAsNumber) ? null : event.target.valueAsNumber)} />
    <em>{field.unit}</em></span></label>;
}

/** The pictures of a watch design. It opens with the one that takes longest to arrive. */
function Pictures({ data, name }: { data: ObservationResult; name: string }) {
  const open = useMemo(() => data.chances.filter((item) => item.geometry), [data]);
  const slow = open.map((item) => item.state === "lost" ? Infinity : item.state === "taken" ? 1e12 - item.time_s : item.arrives_s ?? 0);
  const [at, setAt] = useState(() => Math.max(0, slow.indexOf(Math.max(...slow)))), chance = open[at];
  return <section className="stage">
    <header><h2>{chance ? `${name}, ${day(new Date(Date.parse(data.epoch_utc) + chance.time_s * 1000).toISOString())}` : `No daylight pass of ${name}`}</h2>
      {open.length > 1 ? <div className="picture-steps"><button type="button" onClick={() => setAt(Math.max(0, at - 1))} disabled={at === 0} aria-label="Picture before"><ChevronLeft size={18} /></button><span>Picture {at + 1} of {open.length}</span><button type="button" onClick={() => setAt(Math.min(open.length - 1, at + 1))} disabled={at === open.length - 1} aria-label="Next picture"><ChevronRight size={18} /></button></div> : null}</header>
    {chance ? <PicturePass key={chance.time_s} data={data} chance={chance} name={name} /> : <p className="stage-message">There is nothing to show. Change the height, the side look or the crossing time.</p>}
  </section>;
}

function Relays({ data, south }: { data: RelayResult; south: boolean }) {
  const [on, setOn] = useState(() => data.relays.map(() => true)), [view, setView] = useState<RelayView>("moon");
  return <RelayStage data={data} on={on} toggle={(index) => setOn(on.map((yes, at) => at === index ? !yes : yes))} south={south} view={view} setView={setView} />;
}

/** What the search tried, as a small map: how many requirements each pair of values meets. */
function Searched({ best, kind, name, opened }: { best: Best; kind: "watch" | "contact"; name: string; opened: string | null }) {
  const spec = KINDS[kind].best, { cells } = best.map;
  const xs = [...new Set(cells.map((item) => item.x))].sort((a, b) => a - b), ys = [...new Set(cells.map((item) => item.y))].sort((a, b) => b - a);
  const fixed = kind === "watch" ? `at a height of ${plain(best.design.altitude_km)} km` : `with ${plain(best.design.relays)} relay${best.design.relays === 1 ? "" : "s"}`;
  return <section className="panel searched" aria-label="Find the best">
    <h2>{!opened ? `${name} is already the best of ${plain(best.tried)} designs` : best.works ? `Found: ${opened} is the best of ${plain(best.tried)} designs` : `None of ${plain(best.tried)} designs does everything. ${opened} comes closest`}</h2>
    <p>{best.works ? <>{plain(best.working)} of them do everything you asked. {spec.winner}</> : <>It meets {best.met} of {best.asked} requirements{opened ? `, ${name} meets ${best.met_before}` : ""}. Relax a requirement, or change an input that the search leaves alone.</>} {spec.range}</p>
    <div className="search-map"><table><caption>Requirements met {fixed}<small>{spec.y} ↑</small></caption>
      <tbody>{ys.map((y) => <tr key={y}><th scope="row">{plain(y, 3)}</th>{xs.map((x) => {
        const cell = cells.find((item) => item.x === x && item.y === y), met = cell?.met ?? 0;
        return <td key={x} data-best={(x === best.map.best[0] && y === best.map.best[1]) || undefined} data-all={met === best.asked || undefined} style={{ "--share": met / best.asked } as React.CSSProperties} title={`${spec.x} ${plain(x, 3)}, ${lower(spec.y)} ${plain(y, 3)}: ${met} of ${best.asked} met`}>{met === best.asked ? <Check size={16} aria-label="All met" /> : met}</td>;
      })}</tr>)}</tbody>
      <tfoot><tr><td />{xs.map((x) => <th key={x} scope="col">{plain(x, 3)}</th>)}</tr></tfoot></table><p>{spec.x} →</p></div>
  </section>;
}

function Headline({ name, answer, stale, busy }: { name: string; answer?: Answer; stale: boolean; busy: boolean }) {
  if (!answer || stale) return <Takeaway tone="plain" title={busy ? `Calculating ${name}…` : answer ? `The numbers of ${name} are out of date` : `${name} is not calculated yet`}>{busy ? "Orbits, radio and mass are worked out one after the other." : answer ? "You changed something. Press “Calculate” to judge the mission again." : "Press “Calculate” to judge it."}</Takeaway>;
  const { requirements: lines } = answer, broken = lines.filter((line) => line.state === "broken"), unknown = lines.filter((line) => line.state === "unknown");
  if (answer.works) {
    const share = (line: Requirement) => line.margin! / Math.max(Math.abs(line.goal), 1e-9), tight = [...lines].sort((a, b) => share(a) - share(b))[0];
    return <Takeaway tone="good" title={`${name} does everything you asked`}>The tightest requirement is “{lower(tight.label)}”: {resultText(tight)}, and you asked for {goalText({ unit: tight.unit, atLeast: tight.at_least }, tight.goal)}.</Takeaway>;
  }
  const names = (items: Requirement[]) => list(items.map((line) => `“${lower(line.label)}”`));
  return <Takeaway tone="warn" title={broken.length ? `${name} misses ${broken.length} of ${lines.length} requirements` : `${name} cannot be judged completely`}>
    {broken.length ? <>Not met: {names(broken)}. {broken.length === 1 ? broken[0].why : null} </> : null}{unknown.length ? <>Could not be evaluated, so not counted as met: {names(unknown)}.</> : null}</Takeaway>;
}

/** Whether a mission from a file gives the numbers that it had when it was saved. */
function Reopened({ bench, columns }: { bench: WorkBench; columns: Column[] }) {
  const { opened, mission } = bench.work;
  if (!opened || opened.mission !== JSON.stringify(mission) || columns.some((item) => item.busy)) return null;
  const pairs = columns.flatMap((column) => (opened.results[column.id] ?? []).map((was) => ({ was, now: column.stale ? undefined : column.lines?.find((line) => line.key === was.key) })));
  const same = pairs.filter(({ was, now }) => now && now.state === was.state && (was.result === null ? now.result === null : now.result !== null && Math.abs(now.result - was.result) <= Math.max(2e-4, Math.abs(was.result) * 1e-6)));
  const when = opened.saved ? ` on ${day(opened.saved)}` : "";
  return <p className="reopened" role="status" data-same={(pairs.length > 0 && same.length === pairs.length) || undefined}>
    {!pairs.length ? <><CircleHelp size={18} aria-hidden="true" />“{mission.name}” is open. It was saved{when} without results, so there is nothing to compare.</>
      : same.length === pairs.length ? <><Check size={18} aria-hidden="true" />“{mission.name}” is open. All {pairs.length} results are the same as when it was saved{when}.</>
      : <><AlertCircle size={18} aria-hidden="true" />“{mission.name}” is open, but {pairs.length - same.length} of {pairs.length} results differ from the ones saved{when}. The calculation may have changed since then.</>}</p>;
}

export function Designer({ bench, openFile, fileError }: { bench: WorkBench; openFile: (file: File) => void; fileError: string | null }) {
  const { work, current, run } = bench, { mission, active } = work, kind = KINDS[mission.kind];
  const [report, setReport] = useState(false), [unsaved, setUnsaved] = useState(false);
  // The ready mission is calculated as soon as the page opens. An answered request is not sent again.
  const started = Boolean(Object.keys(work.answers).length || Object.keys(work.busy).length || Object.keys(work.errors).length);
  useEffect(() => { if (!started) run(); }, [started, run]);

  const columns: Column[] = mission.drafts.map((draft) => {
    const answer = work.answers[draft.id], from = mission.drafts.find((item) => item.id === draft.from);
    return { id: draft.id, name: draft.name, lines: answer?.data.requirements ?? null, stale: answer?.key !== keyOf(mission, draft), busy: work.busy[draft.id], error: work.errors[draft.id],
      changes: from ? differences(mission.kind, from.values, draft.values).map((item) => item.key === "stations" ? item.now : `${item.label} ${item.now}${item.unit ? ` ${item.unit}` : ""}`) : [] };
  });
  const own = columns.find((item) => item.id === active)!, answer = work.answers[active]?.data, stale = own.stale, waiting = columns.some((item) => item.stale), busy = columns.some((item) => item.busy);
  const parent = mission.drafts.find((item) => item.id === current.from), before = parent && !columns.find((item) => item.id === parent.id)!.stale ? work.answers[parent.id].data : null;
  const place = mission.kind === "watch" ? short(locate(String(mission.place.place)).name) : `${plain(Math.abs(Number(mission.place.latitude)), 1)}° ${Number(mission.place.latitude) < 0 ? "south" : "north"}`;
  const errors = columns.filter((item) => item.error);
  // Every design goes into the file, also the ones that are not on the screen.
  const gaps = gapsOf(mission);
  const save = () => { setUnsaved(gaps.length > 0); if (!gaps.length) download(fileName(mission.name), writeMission(mission, columns.map((item) => item.stale ? null : item.lines))); };
  const submit = (event: FormEvent) => { event.preventDefault(); run(); };

  if (report && !waiting) return <Report mission={mission} place={place} close={() => setReport(false)} designs={mission.drafts.map((draft, at) => ({ ...columns[at], values: draft.values, chain: work.answers[draft.id].data.chain, notices: work.answers[draft.id].data.notices }))} />;
  return <>
    <div className="mission-bar">
      <label><span>Name of the mission</span><input value={mission.name} maxLength={60} onChange={(event) => bench.change({ name: event.target.value })} /></label>
      <div><button type="button" className="button secondary" onClick={save} disabled={!mission.name.trim()} title="Writes the mission to a file on this computer"><Download size={17} />Save to a file</button>
        <label className="button secondary file-button"><FolderOpen size={17} />Open a file<input type="file" accept=".json,application/json" onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ""; if (file) openFile(file); }} /></label>
        <button type="button" className="button secondary" onClick={() => setReport(true)} disabled={waiting} title={waiting ? "Calculate the mission first" : "A page to print or to save as a PDF"}><FileText size={17} />Report</button>
        <button type="button" className="button secondary" onClick={bench.reset} title="Back to the ready mission"><RotateCcw size={17} />Start again</button></div>
    </div>
    {fileError ? <div className="error-banner lab-error" role="alert"><AlertCircle size={18} /><span>{fileError}</span></div> : null}
    {unsaved && gaps.length ? <div className="error-banner lab-error" role="alert"><AlertCircle size={18} /><span>The mission was not saved, because an incomplete file could not be opened again. Fill in {list(gaps)} first.</span></div> : null}
    <Reopened bench={bench} columns={columns} />
    <div className="lab">
      <form className="panel lab-form mission-form" onSubmit={submit}>
        <fieldset className="lab-group goals"><legend>What must it do?</legend>
          {mission.kind === "watch" ? <StationPicker values={mission.place} change={(next) => bench.change({ place: next })} most={1} field="place" />
            : <div className="lab-fields">{([["latitude", "Latitude", -90, 90], ["longitude", "Longitude", -180, 180]] as const).map(([key, label, min, max]) => <Control key={key} field={{ key, label, unit: "°", min, max }} value={mission.place[key]} set={(next) => bench.change({ place: { ...mission.place, [key]: next } })} />)}</div>}
          {kind.goals.map((field) => <GoalInput key={field.key} field={field} value={mission.goals[field.key]} set={(value) => bench.change({ goals: { ...mission.goals, [field.key]: value } })} />)}
          <p>Clear a field to drop that requirement.</p>
        </fieldset>
        <fieldset className="lab-group experiments"><legend>Change one thing</legend>
          <div className="lab-presets"><div>{kind.experiments.map(({ name, change }) => {
            const next = change(current.values), nothing = Object.entries(next).every(([key, value]) => current.values[key] === value);
            return <button type="button" key={name} disabled={bench.full || nothing} onClick={() => bench.copy(next)}>{name}</button>;
          })}</div></div>
          <p>{bench.full ? "Four designs are the limit. Remove one to go on." : `Each button copies ${current.name} and changes only that.`}</p>
        </fieldset>
        <div className="design-head"><h2>{current.name}</h2>
          <button type="button" onClick={() => bench.copy()} disabled={bench.full}><Copy size={16} aria-hidden="true" />Copy</button>
          <button type="button" onClick={() => bench.remove(active)} disabled={mission.drafts.length < 2}><Trash2 size={16} aria-hidden="true" />Remove</button></div>
        {mission.drafts.length > 1 ? <Choice label="Design to change" value={String(active)} options={mission.drafts.map((item) => [String(item.id), item.name.replace(/^Design /, "")] as const)} onChange={(id) => bench.choose(Number(id))} /> : null}
        {kind.groups.map((group) => <fieldset key={group.title} className="lab-group"><legend>{group.title}</legend><div className="lab-fields">{group.fields.map((field) => <Control key={field.key} field={field} value={current.values[field.key]} set={(value) => bench.edit({ [field.key]: value })} />)}</div></fieldset>)}
        <fieldset className="lab-group"><legend>Stations on the Earth</legend><StationPicker values={current.values} change={bench.edit} field="stations" /></fieldset>
        <button className="button run-button" type="submit" disabled={busy || !waiting}>{busy ? <><LoaderCircle className="spin" size={17} />Calculating…</> : waiting ? <>Calculate<ArrowRight size={17} /></> : <>Up to date<Check size={17} /></>}</button>
        <button type="button" className="button secondary find-best" onClick={() => void bench.best()} disabled={work.searching || bench.full} title={bench.full ? "Remove a design first" : kind.best.range}>{work.searching ? <><LoaderCircle className="spin" size={17} />Trying every design…</> : <><Search size={17} />Find the best</>}</button>
      </form>
      <div className="lab-results" aria-busy={busy}>
        {[...errors.map((item) => `${item.name}: ${item.error}`), ...(work.searchError ? [work.searchError] : [])].map((text) => <div key={text} className="error-banner lab-error" role="alert"><AlertCircle size={18} /><span>{text}</span></div>)}
        <Headline name={own.name} answer={answer} stale={stale} busy={Boolean(own.busy)} />
        <RequirementTable goals={kind.goals} asked={mission.goals} columns={columns} active={active} choose={bench.choose} />
        {work.best ? <Searched best={work.best.data} kind={mission.kind} name={work.best.name} opened={work.best.opened} /> : null}
        {answer ? <div className={`lab-output${stale ? " stale" : ""}`}>
          <Effects name={own.name} lines={answer.requirements} chain={answer.chain} base={before && !stale ? { name: parent!.name, lines: before.requirements, chain: before.chain, changes: differences(mission.kind, parent!.values, current.values) } : null} />
          {answer.observation ? <Pictures key={work.answers[active].key} data={answer.observation} name={place} /> : null}
          {answer.relay ? <Relays key={work.answers[active].key} data={answer.relay} south={Number(mission.place.latitude) < 0} /> : null}
          <p className="lab-aside">Look closer in {kind.modules.map(([name, href], index) => <span key={href}>{index ? index === kind.modules.length - 1 ? " and " : ", " : ""}<Link href={href}>{name}</Link></span>)}.</p>
          <details className="panel lab-model"><summary>What the calculation leaves out<ChevronDown size={16} /></summary><ul>{answer.notices.map((text) => <li key={text}>{text}</li>)}</ul></details>
        </div> : null}
      </div>
    </div>
  </>;
}

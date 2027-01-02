import { Check, CircleHelp, History, X } from "lucide-react";

import { amount } from "@/components/challenge";
import { plain } from "@/components/lab";
import type { LabValues } from "@/components/lab";
import { split } from "@/components/stations";
import { locate, short } from "@/components/stations";
import { KINDS, type ChainLink, type GoalField, type Kind, type Requirement } from "@/lib/mission-kinds";

export interface Column {
  id: number; name: string; changes: string[];
  /** Nothing yet, or the lines of the last calculation. */
  lines: Requirement[] | null;
  /** The inputs or the requirements have changed since that calculation. */
  stale: boolean; busy?: boolean; error?: string;
}

const NAMES = { met: "Met", broken: "Not met", unknown: "Could not be evaluated" } as const;
const ICONS = { met: Check, broken: X, unknown: CircleHelp } as const;
const unit = (text: string) => !text ? "" : text === "%" ? "%" : ` ${text}`;

/** “at most 6 days”. */
export const goalText = ({ unit: name, atLeast }: Pick<GoalField, "unit" | "atLeast">, value: number) => `${atLeast ? "at least" : "at most"} ${plain(value, 4)}${unit(value === 1 && name === "days" ? "day" : name)}`;

/** What never happens: the end of a silence, or else the arrival of a picture. */
const endless = (line: Requirement) => line.key.endsWith("silence_h");

export function resultText(line: Requirement): string {
  if (line.never) return endless(line) ? "no end" : "never";
  if (line.result === null) return "—";
  const text = amount(line.result, { limit: line.goal, unit: line.unit, at_least: line.at_least });
  return `${line.open ? "over " : ""}${text === "0" && line.result > 0 ? "under 0.1" : text}${unit(line.unit)}`;
}

function marginText(line: Requirement): string {
  if (line.never) return endless(line) ? "It never ends" : "It never arrives";
  if (line.margin === null) return "No result, so it does not count as met";
  if (line.state === "unknown") return "Still going on when the study ends";
  const size = Math.abs(line.margin), digits = size >= 100 ? 0 : size >= 1 ? 1 : 2;
  const value = `${size > 0 && Number(size.toFixed(digits)) === 0 ? `under ${10 ** -digits}` : plain(size, digits)}${unit(line.unit)}`;
  if (line.margin >= 0) return size === 0 ? "Exactly at the goal" : `${value} to spare`;
  return line.at_least ? `${value} missing` : `${value} too ${line.unit === "kg" || line.unit === "" ? "many" : "much"}`;
}

/** Every requirement against every design: goal, result, margin and state. Old results lose their state. */
export function RequirementTable({ goals, asked, columns, active, choose }: { goals: GoalField[]; asked: Record<string, number | null>; columns: Column[]; active?: number; choose?: (id: number) => void }) {
  const rows = goals.filter(({ key }) => asked[key] !== null);
  return <div className="requirements" data-columns={columns.length}><table>
    <thead><tr><th scope="col">Requirement</th>{columns.map((column) => <th key={column.id} scope="col" data-active={column.id === active || undefined}>
      {choose ? <button type="button" aria-pressed={column.id === active} onClick={() => choose(column.id)}>{column.name}</button> : <strong>{column.name}</strong>}
      <small>{column.stale ? "Old numbers" : column.changes.length > 2 ? `${column.changes.length} changes` : column.changes.join(", ") || " "}</small>
    </th>)}</tr></thead>
    <tbody>{rows.map((goal) => <tr key={goal.key} data-requirement={goal.key}>
      <th scope="row">{goal.label}<small>{goalText(goal, asked[goal.key]!)}</small></th>
      {columns.map((column) => {
        const line = column.lines?.find((item) => item.key === goal.key);
        const state = column.stale || !line ? "old" : line.state, Icon = state === "old" ? History : ICONS[state];
        return <td key={column.id} data-state={state} data-active={column.id === active || undefined} data-result={line?.result ?? undefined}>
          <span><Icon size={18} aria-hidden="true" />{state === "old" ? column.busy ? "Calculating" : line ? "Out of date" : "Not calculated" : NAMES[state]}</span>
          <b>{line ? resultText(line) : "—"}</b>
          <small>{state === "old" ? " " : marginText(line!)}</small>
        </td>;
      })}
    </tr>)}</tbody>
  </table></div>;
}

/** Inputs that differ between two designs: “Antenna 0.2 → 0.1 m”. */
export function differences(kind: Kind, was: LabValues, now: LabValues): { key: string; label: string; was: string; now: string; unit: string }[] {
  const fields = KINDS[kind].groups.flatMap((group) => group.fields);
  const found = fields.filter(({ key }) => was[key] !== now[key]).map(({ key, label, unit: name = "" }) => ({ key, label, was: plain(Number(was[key]), 4), now: plain(Number(now[key]), 4), unit: name }));
  const names = (values: LabValues) => split(values.stations).map((entry) => short(locate(entry).name));
  if (was.stations !== now.stations) found.push({ key: "stations", label: "Stations", was: names(was).join(", ") || "none", now: names(now).join(", ") || "none", unit: "" });
  return found;
}

/** Three figures are enough to follow a chain of effects. */
export const figure = (value: number | null) => value === null ? "none" : plain(value, value >= 100 ? 0 : value >= 10 ? 1 : value >= 1 ? 2 : 3);

/** Why each requirement ends where it does, and what the change set off on the way there. */
export function Effects({ lines, chain, name, base }: {
  lines: Requirement[]; chain: ChainLink[]; name: string;
  base: { name: string; lines: Requirement[]; chain: ChainLink[]; changes: ReturnType<typeof differences> } | null;
}) {
  const was = (key: string) => base?.lines.find((item) => item.key === key);
  const moved = (line: Requirement) => { const before = was(line.key); return Boolean(before && (resultText(before) !== resultText(line) || before.state !== line.state)); };
  const open = lines.filter((line) => line.state !== "met"), changed = lines.filter((line) => line.state === "met" && moved(line));
  const rest = lines.filter((line) => !open.includes(line) && !changed.includes(line));
  const shown = [...open, ...changed];
  const steps = (line: Requirement) => !moved(line) || line.result === null ? [] : chain.filter((item) => item.feeds.includes(line.key)).flatMap((item) => {
    const old = base!.chain.find((entry) => entry.key === item.key);
    return !old || figure(old.value) === figure(item.value) ? [] : [{ ...item, old: old.value }];
  });
  // Requirements that move for the same reason are told together.
  const groups: { lines: Requirement[]; steps: ReturnType<typeof steps> }[] = [];
  for (const line of shown.length ? shown : base ? [] : lines) {
    const own = steps(line), path = own.map((item) => item.key).join();
    const same = path || line.result === null ? groups.find((group) => group.steps.map((item) => item.key).join() === path && (path || group.lines[0].why === line.why)) : undefined;
    if (same) same.lines.push(line); else groups.push({ lines: [line], steps: own });
  }
  return <section className="panel outcomes"><h2>{base ? "What the change does" : open.length ? "Why is something missing?" : "What sets the limits?"}</h2>
    {base ? <p className="outcomes-lead">{base.changes.length ? <>{name} is {base.name} with {base.changes.map((item, index) => <span key={item.key}>{index ? ", " : ""}{item.label.toLowerCase()} <b>{item.was} → {item.now}</b>{unit(item.unit)}</span>)}.</> : <>{name} is still the same as {base.name}. Change one input to see what follows.</>}</p> : null}
    <ul>{groups.map((group) => <li key={group.lines[0].key}>
      {group.lines.map((line) => {
        const before = was(line.key), Icon = ICONS[line.state];
        return <h3 key={line.key} data-state={line.state}><Icon size={18} aria-label={NAMES[line.state]} />{line.label}<b>{before && moved(line) ? <><s>{resultText(before)}</s> → </> : null}{resultText(line)}</b></h3>;
      })}
      {group.steps.length ? <ol className="chain" aria-label="How the change gets there">{group.steps.map((item) => <li key={item.key}><small>{item.label}</small><strong><s>{figure(item.old)}</s> → {figure(item.value)}</strong><small>{item.unit}</small></li>)}</ol> : null}
      {[...new Set(group.lines.map((line) => line.why))].filter((why, _, all) => !all.some((other) => other !== why && other.includes(why))).map((why) => <p key={why}>{why}</p>)}
    </li>)}</ul>
    {base && base.changes.length && rest.length ? <p className="outcomes-rest">Not touched: {rest.map((line) => `${line.label.toLowerCase()} (${resultText(line)})`).join(", ")}.</p> : null}
    {base ? null : <p className="outcomes-rest">Copy the design and change one thing. This panel then shows what follows from it, step by step.</p>}
  </section>;
}

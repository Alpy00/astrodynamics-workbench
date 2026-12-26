"use client";

import { ArrowLeft, Printer } from "lucide-react";

import { day } from "@/components/lab";
import { list, locate, short, split } from "@/components/stations";
import { BRAND } from "@/lib/brand";
import { KINDS, type ChainLink } from "@/lib/mission-kinds";
import type { Mission } from "@/lib/mission-file";
import { figure, RequirementTable, resultText, type Column } from "./requirements";

export interface ReportDesign extends Column { chain: ChainLink[]; notices: string[]; values: Mission["drafts"][number]["values"] }

/** The whole mission on paper. The browser prints it or saves it as a PDF. */
export function Report({ mission, place, designs, close }: { mission: Mission; place: string; designs: ReportDesign[]; close: () => void }) {
  const kind = KINDS[mission.kind], fields = kind.groups.flatMap((group) => group.fields);
  const show = (values: ReportDesign["values"], key: string) => key === "stations" ? list(split(values.stations).map((entry) => short(locate(entry).name))) || "none" : Number(values[key]).toLocaleString("en-US", { maximumFractionDigits: 4 });
  const rows = [...fields.map(({ key, label, unit }) => ({ key, label, unit })), { key: "stations", label: "Stations", unit: undefined }];
  const works = designs.filter((item) => item.lines?.every((line) => line.state === "met")).map((item) => item.name);
  return <>
    <div className="report-bar"><button type="button" className="button secondary" onClick={close}><ArrowLeft size={17} />Back to the mission</button><button type="button" className="button" onClick={() => window.print()}><Printer size={17} />Print or save as PDF</button></div>
    <article className="report" aria-label="Mission report">
      <header><p>Mission report, {day(new Date().toISOString())}</p><h2>{mission.name}</h2><p>{kind.task(place)}</p>
        <p><strong>{works.length ? `${list(works)} ${works.length > 1 ? "do" : "does"} everything that was asked.` : designs.length > 1 ? "None of the designs does everything that was asked." : `${designs[0].name} does not do everything that was asked.`}</strong></p></header>
      <section><h3>Requirements and results</h3><RequirementTable goals={kind.goals} asked={mission.goals} columns={designs} /></section>
      {designs.some((item) => item.lines?.some((line) => line.state !== "met")) ? <section><h3>What is missing, and why</h3>
        <ul>{designs.flatMap((item) => (item.lines ?? []).filter((line) => line.state !== "met").map((line) => <li key={`${item.id}${line.key}`}><strong>{item.name}, {line.label.toLowerCase()}: {line.state === "unknown" ? "could not be evaluated" : resultText(line)}.</strong> {line.why}</li>))}</ul></section> : null}
      <section><h3>Designs</h3><table className="report-table"><thead><tr><th scope="col">Input</th>{designs.map((item) => <th key={item.id} scope="col">{item.name}</th>)}</tr></thead>
        <tbody>{rows.map(({ key, label, unit }) => {
          const texts = designs.map((item) => show(item.values, key));
          return <tr key={key}><th scope="row">{label}{unit ? <small>, {unit}</small> : null}</th>{texts.map((text, at) => <td key={designs[at].id} data-differs={text !== texts[0] || undefined}>{text}</td>)}</tr>;
        })}</tbody></table></section>
      <section><h3>Numbers in between</h3><table className="report-table"><thead><tr><th scope="col">Number</th>{designs.map((item) => <th key={item.id} scope="col">{item.name}</th>)}</tr></thead>
        <tbody>{designs[0].chain.map((link) => <tr key={link.key}><th scope="row">{link.label}{link.unit ? <small>, {link.unit}</small> : null}</th>{designs.map((item) => <td key={item.id}>{figure(item.chain.find((entry) => entry.key === link.key)?.value ?? null)}</td>)}</tr>)}</tbody></table></section>
      <section><h3>What the calculation leaves out</h3><ul>{designs[0].notices.map((text) => <li key={text}>{text}</li>)}</ul></section>
      <footer>Made with {BRAND}. An educational estimate, not a basis for a real flight.</footer>
    </article>
  </>;
}

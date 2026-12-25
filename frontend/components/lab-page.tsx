import type { ReactNode } from "react";

import { CalculationWalkthrough } from "@/components/calculation-walkthrough";
import { ModulePage } from "@/components/module-page";

/** The technical half of a page. The plain half lives in lib/labs.ts. */
export interface LabGuide {
  lead: string; intro: string;
  steps: { title: string; explanation: string; equation?: string; result: string }[];
  symbols: { symbol: string; meaning: string }[];
  limits?: string[];
  sources: [string, string][];
}

export function LabPage({ path, guide, children }: { path: string; guide: LabGuide; children: ReactNode }) {
  return (
    <ModulePage path={path} deeper={<>
      <p className="deeper-lead">{guide.lead}</p>
      <CalculationWalkthrough intro={guide.intro} steps={guide.steps} symbols={guide.symbols} />
      {guide.limits ? <section><h3>What the model leaves out</h3><ul>{guide.limits.map((limit) => <li key={limit}>{limit}</li>)}</ul></section> : null}
      <Sources items={guide.sources} />
    </>}>{children}</ModulePage>
  );
}

export function Sources({ items }: { items: readonly (readonly [string, string])[] }) {
  return <section><h3>Sources</h3><div className="source-links">{items.map(([name, href]) => <a key={href} href={href} target="_blank" rel="noreferrer">{name}</a>)}</div></section>;
}

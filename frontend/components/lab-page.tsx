import type { ReactNode } from "react";

import { CalculationWalkthrough } from "@/components/calculation-walkthrough";

export interface LabGuide {
  title: string; lead: string; intro: string;
  steps: { title: string; explanation: string; equation?: string; result: string }[];
  symbols: { symbol: string; meaning: string }[];
  sources: [string, string][];
}

export function LabPage({ guide, children }: { guide: LabGuide; children: ReactNode }) {
  return (
    <div className="page-shell mission-page">
      <header className="lab-intro"><h1>{guide.title}</h1><p className="lead">{guide.lead}</p></header>
      {children}
      <section className="methodology section">
        <CalculationWalkthrough title="How it is calculated" intro={guide.intro} steps={guide.steps} symbols={guide.symbols} />
        <section className="limitations panel"><h3>References</h3><div className="source-links">{guide.sources.map(([name, href]) => <a key={href} href={href} target="_blank" rel="noreferrer">{name} ↗</a>)}</div></section>
      </section>
    </div>
  );
}

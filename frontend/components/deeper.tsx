"use client";

import { ChevronDown, Sigma } from "lucide-react";
import type { ReactNode } from "react";

/** Everything a first-time visitor can skip: equations, symbols, limits and sources. */
export function Deeper({ children }: { children: ReactNode }) {
  return (
    <details className="deeper" id="deeper">
      <summary><Sigma size={26} aria-hidden="true" /><span><strong>Go deeper</strong><small>The equations step by step, every symbol, what the model leaves out, and the sources</small></span><ChevronDown size={22} aria-hidden="true" /></summary>
      <div className="deeper-body">{children}</div>
    </details>
  );
}

export function DeeperLink() {
  return <button type="button" className="deeper-link" onClick={() => {
    const box = document.getElementById("deeper") as HTMLDetailsElement | null;
    if (!box) return;
    box.open = true;
    box.scrollIntoView({ block: "start" });
    box.querySelector("summary")?.focus({ preventScroll: true });
  }}><Sigma size={16} aria-hidden="true" />Show me the maths</button>;
}

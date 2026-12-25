import type { ReactNode } from "react";

/** The step a flight is in, told in one or two plain sentences on top of the picture. */
export function StepText({ step, of, title, children }: { step: number; of: number; title: string; children: ReactNode }) {
  return <div className="step-text"><small>Step {step} of {of}</small><strong>{title}</strong><p>{children}</p></div>;
}

/** All steps in a row. Each one jumps to its start. */
export function Steps({ items, active }: { items: { title: string; detail?: string; go: () => void }[]; active: number }) {
  return <ol className="story-steps">{items.map((item, index) => <li key={item.title}>
    <button type="button" aria-current={index === active ? "step" : undefined} data-done={index < active || undefined} onClick={item.go}><strong>{item.title}</strong>{item.detail ? <small>{item.detail}</small> : null}</button>
  </li>)}</ol>;
}

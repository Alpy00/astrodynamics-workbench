"use client";

import { ArrowLeft, ArrowRight, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { findModule } from "@/lib/labs";
import { guideFor, type GuideStep } from "@/lib/guides";

const WIDE = "(min-width: 1280px)";

/** The first visible element a step talks about. */
function locate(target?: string): HTMLElement | null {
  if (!target) return null;
  const [selector, text] = target.split("~");
  return [...document.querySelectorAll<HTMLElement>(selector)].find((item) => item.getClientRects().length > 0 && (!text || (item.textContent ?? "").trim().startsWith(text))) ?? null;
}

/** Space between the top bar and the guide, in window pixels. */
function room(panel: HTMLElement | null): [number, number] {
  const top = (document.querySelector(".bar")?.getBoundingClientRect().bottom ?? 0) + 14;
  return [top, window.matchMedia(WIDE).matches || !panel ? window.innerHeight - 14 : panel.getBoundingClientRect().top - 14];
}

function reveal(step: GuideStep, panel: HTMLElement | null) {
  const item = locate(step.target);
  if (!item || item.closest(".bar")) return;
  // The input form scrolls on its own next to the results.
  const form = item.closest<HTMLElement>(".lab-form");
  if (form && form !== item) form.scrollTop += item.getBoundingClientRect().top - form.getBoundingClientRect().top - 40;
  const [top, bottom] = room(panel), box = item.getBoundingClientRect();
  if (box.top >= top && box.bottom <= bottom) return;
  const place = box.height < bottom - top ? top + (bottom - top - box.height) / 2 : top;
  window.scrollBy({ top: box.top - place, behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
}

/** Explains the page on the screen: what it is for, then one step at a time, each with a frame around the thing it talks about. */
export function Guide({ path, onClose }: { path: string; onClose: () => void }) {
  // The Mars mission has a screen of its own inside the Mission Builder.
  const [part] = useState(() => document.querySelector('[data-mission="mars"][aria-pressed="true"]') ? "?mission=mars" : "");
  const guide = guideFor(path + part, findModule(path)?.lab);
  const [step, setStep] = useState(-1);
  const [missing, setMissing] = useState(false);
  const panel = useRef<HTMLElement>(null), frame = useRef<HTMLDivElement>(null), heading = useRef<HTMLHeadingElement>(null);
  const current = guide.steps[step];

  useEffect(() => {
    const root = document.documentElement;
    root.dataset.guide = "open";
    heading.current?.focus({ preventScroll: true });
    return () => { delete root.dataset.guide; };
  }, []);

  useEffect(() => {
    const key = (event: KeyboardEvent) => { if (event.key === "Escape" && !document.querySelector(".stage[data-expanded]")) onClose(); };
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  }, [onClose]);

  // The frame follows its element while the page scrolls, loads or changes.
  useEffect(() => {
    let request = 0, shown: boolean | undefined;
    const follow = () => {
      const outline = frame.current, item = locate(current?.target);
      if (outline) {
        outline.hidden = !item;
        if (item) {
          const box = item.getBoundingClientRect();
          outline.style.transform = `translate(${box.left - 6}px, ${box.top - 6}px)`;
          outline.style.width = `${box.width + 12}px`;
          outline.style.height = `${box.height + 12}px`;
          outline.dataset.bar = String(Boolean(item.closest(".bar")));
        }
      }
      const found = Boolean(item) || !current?.target;
      if (found !== shown) { shown = found; setMissing(!found); }
      request = requestAnimationFrame(follow);
    };
    request = requestAnimationFrame(follow);
    return () => cancelAnimationFrame(request);
  }, [current]);

  const go = (next: number) => {
    setStep(next);
    // Wait until the panel has its new height.
    if (guide.steps[next]) requestAnimationFrame(() => requestAnimationFrame(() => reveal(guide.steps[next], panel.current)));
  };
  const last = guide.steps.length - 1;
  return <>
    <div className="guide-frame" ref={frame} hidden aria-hidden="true" />
    <aside className="guide" id="guide" ref={panel} aria-label={`Guide: ${guide.title}`} data-group={findModule(path)?.group.id}>
      <header><h2 ref={heading} tabIndex={-1}>{guide.title}</h2><button type="button" className="icon-button" onClick={onClose} aria-label="Close the guide"><X size={18} /></button></header>
      <p className="guide-what" data-open={step < 0 || undefined}>{guide.what}</p>
      <ol>{guide.steps.map((item, index) => (
        <li key={item.title} data-done={index < step || undefined} data-open={index === step || undefined}>
          <button type="button" aria-expanded={index === step} onClick={() => go(index)}><span aria-hidden="true">{index + 1}</span>{item.title}</button>
          {index === step ? <p>{item.text}{missing ? <em> This part is not on the screen yet. It appears when the calculation is done, or when you show the inputs again.</em> : null}</p> : null}
        </li>
      ))}</ol>
      <footer>
        <button type="button" className="guide-back" disabled={step < 0} onClick={() => go(step - 1)}><ArrowLeft size={16} aria-hidden="true" />Back</button>
        <span role="status">{step < 0 ? `${guide.steps.length} steps` : `Step ${step + 1} of ${guide.steps.length}`}</span>
        <button type="button" className="button" onClick={() => (step === last ? onClose() : go(step + 1))}>{step < 0 ? "Show me" : step === last ? "Done" : "Next"}{step === last ? null : <ArrowRight size={16} aria-hidden="true" />}</button>
      </footer>
    </aside>
  </>;
}

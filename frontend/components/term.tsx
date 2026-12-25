"use client";

import { useId, useState, type ReactNode } from "react";

import { meaningOf } from "@/lib/glossary";

/** A label with a small "?" that explains the technical word in plain language. */
export function useMeaning(label: string): { button: ReactNode; text: ReactNode; id?: string } {
  const [open, setOpen] = useState(false);
  const id = useId();
  const meaning = meaningOf(label);
  if (!meaning) return { button: null, text: null };
  return {
    button: <button type="button" className="lab-hint" aria-expanded={open} aria-controls={id} aria-label={`What does ${label} mean?`} onClick={() => setOpen(!open)}>?</button>,
    text: open ? <span className="lab-meaning" id={id}>{meaning}</span> : null,
    id: open ? id : undefined,
  };
}

/** Label text for the tools that build their own forms: the words, a "?" and, when open, the meaning. */
export function Explained({ children }: { children: string }) {
  const meaning = useMeaning(children);
  return <><b className="explained">{children}{meaning.button}</b>{meaning.text}</>;
}

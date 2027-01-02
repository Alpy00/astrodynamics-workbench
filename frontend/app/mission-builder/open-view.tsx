"use client";

import { createContext, useContext, useEffect, useState, type ReactNode } from "react";

/** What is open in the Mission Builder. The advice at the top of the page is written outside the builder and has to know. */
export type OpenView = "watch" | "contact" | "mars" | "challenge";

const View = createContext<OpenView>("watch"), Show = createContext<(view: OpenView) => void>(() => {});

export function OpenViewProvider({ children }: { children: ReactNode }) {
  const [view, setView] = useState<OpenView>("watch");
  return <Show value={setView}><View value={view}>{children}</View></Show>;
}

/** Tells the page what is open. `null` says nothing, for a part that waits in the background. */
export function useShowView(view: OpenView | null) {
  const show = useContext(Show);
  useEffect(() => { if (view) show(view); }, [show, view]);
}

/** Each advice names something that this view has. */
const ADVICE: Record<Exclude<OpenView, "watch">, string> = {
  contact: "Press “One relay less”. The team still talks to the Earth almost all the time, but after a breakdown the silence lasts much longer.",
  mars: "Raise the “C₃ limit” from 8 to 9 and press “Apply flight plan”. A slightly stronger rocket opens eight arrival days instead of two.",
  challenge: "Move the arrival window later and press “Apply flight plan”. The launch then needs less energy. The list shows what is still missing.",
};

/** `watch` is the advice that the module list already has. */
export function Advice({ watch }: { watch: string }) {
  const view = useContext(View);
  return view === "watch" ? watch : ADVICE[view];
}

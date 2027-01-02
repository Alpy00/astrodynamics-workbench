import { useCallback, useEffect, useRef, useState } from "react";

import type { LabValues } from "@/components/lab";
import type { ObservationResult } from "@/components/labs/earth-observation";
import type { RelayResult } from "@/components/labs/lunar-relay";
import { calculate } from "@/lib/api";
import { KINDS, type ChainLink, type Kind, type Requirement } from "@/lib/mission-kinds";
import { MOST_DESIGNS, requestOf, type Draft, type Mission, type OpenedMission, type SavedResult } from "@/lib/mission-file";

export interface Answer { requirements: Requirement[]; met: number; unknown: number; works: boolean; chain: ChainLink[]; notices: string[]; observation?: ObservationResult | null; relay?: RelayResult | null }
export interface Best {
  design: Record<string, number>; changed: string[]; works: boolean; met: number; met_before: number; asked: number; tried: number; working: number;
  map: { x: string; y: string; cells: { x: number; y: number; met: number }[]; best: [number, number] }; requirements: Requirement[];
}
interface Work {
  mission: Mission; active: number;
  /** The last good answer of each design, with the request it belongs to. */
  answers: Record<number, { key: string; data: Answer }>;
  busy: Record<number, boolean>; errors: Record<number, string>;
  best: { data: Best; name: string; opened: string | null } | null; searching: boolean; searchError: string | null;
  /** The design that the last search started from. */
  searched: number | null;
  /** The numbers in the file, to compare with the new ones, and the mission as it was opened. */
  opened: { results: Record<number, SavedResult[] | null>; saved: string; mission: string } | null;
}

export const keyOf = (mission: Mission, draft: Draft) => JSON.stringify(requestOf(mission, draft));

function fresh(kind: Kind): Work {
  const spec = KINDS[kind];
  return { mission: { kind, name: spec.name, goals: spec.start, place: spec.place, drafts: [{ id: 1, name: "Design A", from: null, values: spec.design }] }, active: 1, answers: {}, busy: {}, errors: {}, best: null, searching: false, searchError: null, searched: null, opened: null };
}
const nextName = (drafts: Draft[]) => [..."ABCDEFGHIJKLMNOPQRSTUVWXYZ"].map((letter) => `Design ${letter}`).find((name) => !drafts.some((item) => item.name === name)) ?? "Another design";
const without = <T,>(record: Record<number, T>, id: number) => Object.fromEntries(Object.entries(record).filter(([key]) => Number(key) !== id)) as Record<number, T>;

/** One mission on the workbench: its designs, their answers, and everything that can be done with them. */
export function useWork(kind: Kind) {
  const [work, setWork] = useState(() => fresh(kind));
  /** Requests on their way and requests that are answered, by design. */
  const asked = useRef<Record<number, string>>({}), known = useRef<Record<number, string>>({});
  const search = useRef(0), latest = useRef(work);
  useEffect(() => { latest.current = work; }, [work]);

  const run = useCallback((mission: Mission) => {
    for (const draft of mission.drafts) {
      const key = keyOf(mission, draft), { id } = draft;
      if (known.current[id] === key || asked.current[id] === key) continue;
      asked.current[id] = key;
      setWork((old) => ({ ...old, busy: { ...old.busy, [id]: true }, errors: without(old.errors, id) }));
      const settle = (change: (old: Work) => Partial<Work>) => {
        // A newer request for the same design has taken over.
        if (asked.current[id] !== key) return;
        delete asked.current[id];
        setWork((old) => ({ ...old, busy: without(old.busy, id), ...change(old) }));
      };
      calculate<Answer>(`mission-design/${mission.kind}`, JSON.parse(key)).then(
        (data) => { if (asked.current[id] === key) known.current[id] = key; settle((old) => ({ answers: { ...old.answers, [id]: { key, data } } })); },
        (error: Error) => settle((old) => ({ errors: { ...old.errors, [id]: error.message } })),
      );
    }
  }, []);

  const forget = () => { asked.current = {}; known.current = {}; search.current += 1; };
  /** A search answers one question. When the question changes, its answer goes, and one still on its way is not waited for. */
  const unsearch = (): Partial<Work> => { search.current += 1; return { best: null, searching: false, searchError: null, searched: null }; };
  const change = (mission: Partial<Mission>) => setWork({ ...work, ...(mission.goals || mission.place ? unsearch() : {}), mission: { ...work.mission, ...mission } });
  const { mission, active } = work, current = mission.drafts.find((item) => item.id === active)!;

  /** Puts a new design beside the others. It takes the newest state, because a search takes a while. */
  function add(values: LabValues, from: Draft, extra: (name: string) => Partial<Work> = () => ({})) {
    const { mission, answers } = latest.current;
    const draft: Draft = { id: Math.max(...mission.drafts.map((item) => item.id)) + 1, name: nextName(mission.drafts), from: from.id, values };
    const next = { ...mission, drafts: [...mission.drafts, draft] }, old = answers[from.id];
    const same = old?.key === keyOf(next, draft);
    if (same) known.current[draft.id] = old.key;
    setWork((now) => ({ ...now, mission: next, active: draft.id, answers: same ? { ...now.answers, [draft.id]: old } : now.answers, ...extra(draft.name) }));
    run(next);
  }

  return {
    work, current, run: () => run(mission), full: mission.drafts.length >= MOST_DESIGNS,
    edit: (values: LabValues) => setWork({ ...work, ...(work.searched === active ? unsearch() : {}), mission: { ...mission, drafts: mission.drafts.map((item) => item.id === active ? { ...item, values: { ...item.values, ...values } } : item) } }),
    change,
    choose: (id: number) => setWork({ ...work, active: id }),
    copy: (values: LabValues = {}) => { add({ ...current.values, ...values }, current); },
    remove: (id: number) => {
      const drafts = mission.drafts.filter((item) => item.id !== id).map((item) => item.from === id ? { ...item, from: null } : item);
      delete asked.current[id]; delete known.current[id];
      setWork({ ...work, ...(work.searched === id ? unsearch() : {}), mission: { ...mission, drafts }, active: active === id ? drafts[drafts.length - 1].id : active, answers: without(work.answers, id), errors: without(work.errors, id), busy: without(work.busy, id) });
    },
    async best() {
      const turn = ++search.current, from = current;
      setWork({ ...work, searching: true, searchError: null, best: null, searched: from.id });
      try {
        const data = await calculate<Best>(`mission-design/${mission.kind}/best`, requestOf(mission, from));
        if (turn !== search.current) return;
        if (!data.changed.length || latest.current.mission.drafts.length >= MOST_DESIGNS) { setWork((old) => ({ ...old, searching: false, best: { data, name: from.name, opened: null } })); return; }
        add({ ...from.values, ...Object.fromEntries(data.changed.map((key) => [key, data.design[key]])) }, from, (opened) => ({ searching: false, best: { data, name: from.name, opened } }));
      } catch (reason) {
        if (turn === search.current) setWork((old) => ({ ...old, searching: false, searchError: reason instanceof Error ? reason.message : "The search failed." }));
      }
    },
    reset() { forget(); const next = fresh(kind); setWork(next); run(next.mission); },
    open({ mission: next, results, saved }: OpenedMission) {
      forget();
      setWork({ ...fresh(kind), mission: next, active: next.drafts[next.drafts.length - 1].id, opened: { saved, results: Object.fromEntries(next.drafts.map((item, at) => [item.id, results[at]])), mission: JSON.stringify(next) } });
      run(next);
    },
  };
}
export type WorkBench = ReturnType<typeof useWork>;

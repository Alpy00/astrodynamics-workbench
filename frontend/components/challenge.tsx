"use client";

import { Check, Flag, Minus, X } from "lucide-react";
import { useSearchParams } from "next/navigation";

import type { ChallengeText, Condition, Judgement } from "@/lib/challenges";

/** Whether the address asks to open the page with its challenge. */
export const useChallengeAsked = () => useSearchParams().has("challenge");

/**
 * Takes the challenge out of the address, so that a reload shows the page as it is now. Everything else in the address stays.
 * `view` names what is open instead, where the page needs to know. Returns the new search text, or null if nothing had to change.
 */
export function leaveChallenge(view: Record<string, string> = {}): string | null {
  const url = new URL(window.location.href);
  if (!url.searchParams.has("challenge")) return null;
  url.searchParams.delete("challenge");
  for (const [key, value] of Object.entries(view)) url.searchParams.set(key, value);
  window.history.replaceState(null, "", url);
  return url.searchParams.toString();
}

const DIGITS: Record<string, number> = { "%": 1, hours: 1, "km²/s²": 2, s: 1, days: 1, h: 1, m: 2, Gbit: 1 };
/** Rounded, but never so far that a number seems to be on the other side of its limit, or that 99.99% becomes 100%. */
export function amount(value: number | null, { limit, unit, at_least: least }: Pick<Condition, "limit" | "unit" | "at_least">): string {
  if (value === null) return "—";
  let digits = DIGITS[unit] ?? 0;
  const passes = (number: number) => least ? number >= limit : number <= limit;
  const misleads = (number: number) => passes(number) !== passes(value) || (unit === "%" && number === 100 && value < 100);
  while (digits < 6 && misleads(Number(value.toFixed(digits)))) digits += 1;
  return value.toLocaleString("en-US", { maximumFractionDigits: digits });
}

/** The unit with its space: “99%”, “1 hour”, “12 km²/s²”. A limit “4” needs no “of 4”. */
const unitOf = ({ unit, limit }: Condition, isLimit = false) => !unit || (isLimit && unit.startsWith("of")) ? "" : unit === "%" ? "%" : ` ${isLimit && limit === 1 ? unit.replace(/^hours$/, "hour") : unit}`;

/** One line for each condition: met or not, the number, the limit, and the number of the try before. */
export function Conditions({ judgement, before }: { judgement: Judgement; before?: Judgement | null }) {
  return <ul className="conditions">{judgement.conditions.map((item, index) => {
    const was = before?.conditions[index], now = amount(item.value, item), then = was ? amount(was.value, was) : now;
    const better = was && was.value !== null && item.value !== null && (item.at_least ? item.value > was.value : item.value < was.value);
    return <li key={item.label} data-passed={item.passed}>
      {item.passed ? <Check size={20} aria-label="Met" /> : <X size={20} aria-label="Not met" />}
      <div><strong>{item.label}</strong>{item.passed ? null : <small>{item.hint}</small>}</div>
      <p><b>{now}{item.value === null ? "" : unitOf(item)}</b><small>{!item.at_least && item.limit === 0 ? "none allowed" : `${item.at_least ? "at least" : "at most"} ${item.limit.toLocaleString("en-US")}${unitOf(item, true)}`}</small></p>
      {before ? <em data-better={then === now || (!better && item.passed) ? undefined : better}>{then === now ? <><Minus size={14} aria-hidden="true" /> no change</> : <>was {then}</>}</em> : null}
    </li>;
  })}</ul>;
}

export function ChallengePanel({ text, judgement, before, changes = [], tries, helped, busy, solution = "Show a solution", onSolution, onLeave }: {
  text: ChallengeText; judgement: Judgement | null; before?: Judgement | null; changes?: string[]; tries: number;
  /** The heading after success when the reader asked for help. Without it the page congratulates. */
  helped?: string | false; busy?: boolean; solution?: string; onSolution: () => void; onLeave: () => void;
}) {
  const met = judgement?.conditions.filter((item) => item.passed).length ?? 0;
  return <section className="panel challenge" data-passed={judgement?.passed || undefined} aria-label={`Challenge: ${text.name}`}>
    <header><h2><Flag size={22} aria-hidden="true" />{text.name}</h2>{judgement ? <span>Try {tries}, {met} of {judgement.conditions.length} met</span> : null}</header>
    {judgement?.passed
      ? <div role="status"><h3>{helped ? helped : tries === 1 ? "Solved on the first try" : `Solved in ${tries} tries`}</h3><p>{text.won}</p></div>
      : <><p>{text.goal}</p><p className="challenge-fixed">{text.fixed}</p></>}
    {judgement ? <Conditions judgement={judgement} before={before} /> : null}
    {before && changes.length ? <p className="challenge-changes"><strong>Since your last try</strong> {changes.join(" · ")}</p> : null}
    <footer>{judgement?.passed ? null : <button type="button" className="button secondary" disabled={busy} onClick={onSolution}>{solution}</button>}
      <button type="button" className="button secondary" disabled={busy} onClick={onLeave}>Leave the challenge</button></footer>
  </section>;
}

export const ONE_WAY = "This is one way to do it";

/** The way into a challenge from its own page. */
export function ChallengeOffer({ text, busy, onStart }: { text: ChallengeText; busy?: boolean; onStart: () => void }) {
  return <div className="challenge-offer"><button type="button" disabled={busy} onClick={onStart}><Flag size={18} aria-hidden="true" /><span><strong>Challenge: {text.name}</strong>{text.short}</span></button></div>;
}

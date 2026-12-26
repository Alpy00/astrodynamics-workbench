"use client";

import { Search } from "lucide-react";
import Link from "next/link";
import { useState, type ReactNode } from "react";

import { GROUPS } from "@/lib/labs";

/** `children` hold the challenges. They stay while nothing else is typed. */
export function ModuleFinder({ children }: { children?: ReactNode }) {
  const [query, setQuery] = useState("");
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const goals = Boolean(children) && "challenges".startsWith(words.join(" "));
  const groups = GROUPS.map((group) => ({ ...group, labs: group.labs.filter((lab) => {
    const text = `${group.name} ${lab.title} ${lab.question} ${lab.what} ${lab.how}`.toLowerCase();
    return words.every((word) => text.includes(word));
  }) })).filter((group) => group.labs.length);
  return (
    <div className="finder">
      <label><Search size={20} aria-hidden="true" /><span className="visually-hidden">Search the modules</span>
        <input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Try fuel, Moon or collision" /></label>
      <p role="status" className={groups.length || goals ? "visually-hidden" : ""}>{groups.length ? `${groups.reduce((sum, group) => sum + group.labs.length, 0)} modules shown` : `Nothing matches “${query}”. Try a shorter word.`}</p>
      {goals ? children : null}
      {groups.map((group) => (
        <section key={group.id} data-group={group.id}>
          <h2>{group.name}</h2>
          <ul>{group.labs.map((lab) => <li key={lab.href}><Link href={lab.href}><strong>{lab.title}</strong><span>{lab.question}</span></Link></li>)}</ul>
        </section>
      ))}
    </div>
  );
}

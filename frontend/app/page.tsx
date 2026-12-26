import { ArrowRight } from "lucide-react";
import Link from "next/link";

import { GroupFigure, OrbitFigure } from "@/components/figure";
import { LabArt } from "@/components/lab-art";
import { FIGURES } from "@/lib/figures";
import { GROUPS } from "@/lib/labs";
import { MISSIONS, SHELVES } from "@/lib/missions";

/** Logarithmic place on the ruler: 100 km at the left edge, 10 billion km at the right. */
const at = (km: number) => (Math.log10(km) - 2) / 8 * 100;

// Distance from the Earth, in km. Planets are given at their closest.
const PLACES: [string, number, string][] = [
  ["Space station", 420, "420 km"], ["TV satellites", 35786, "35,786 km"], ["Moon", 384400, "384,400 km"],
  ["Mars", 5.46e7, "55 million km"], ["Neptune", 4.3e9, "4.3 billion km"],
];
const REACH: Record<string, [number, number]> = {
  basics: [110, 9.4e9], earth: [200, 1e5], moon: [6e4, 1.6e6], planets: [3.8e7, 4e8], missions: [3e5, 4.7e9],
};

export default function HomePage() {
  const count = GROUPS.slice(0, 4).reduce((sum, group) => sum + group.labs.length, 0) + 1;
  return (
    <>
      <section className="hero">
        <div className="hero-words">
          <h1>Fly real orbits, landings and missions</h1>
          <p>Gravity calculates every path you see here. Each of the {count} modules starts with a question in plain words, and the full maths is one click away.</p>
        </div>
        <div className="ruler">
          <p className="ruler-title">How far from home? Pick a distance</p>
          <div className="ruler-scale">
            <div className="ruler-places">{PLACES.map(([name, km, text]) => (
              <div key={name} style={{ left: `${at(km)}%` }} data-last={name === "Neptune" || undefined}><strong>{name}</strong><small>{text}</small></div>
            ))}</div>
            <nav aria-label="Module groups by distance">{GROUPS.map((group) => {
              const [near, far] = REACH[group.id];
              return <a key={group.id} href={`#${group.id}`} data-group={group.id} style={{ marginLeft: `${at(near)}%`, width: `${at(far) - at(near)}%` }}><span>{group.name}</span><span aria-hidden="true">{group.short}</span></a>;
            })}</nav>
          </div>
          <p className="ruler-note">Each step to the right is ten times farther. Photo: NASA, Apollo 17 crew, 1972.</p>
        </div>
      </section>
      {GROUPS.map((group) => (
        <section className="band" id={group.id} key={group.id} data-group={group.id} aria-labelledby={`${group.id}-name`}>
          <div className="band-inner">
            <div className="band-side">
              <h2 id={`${group.id}-name`}>{group.name}</h2>
              <p>{group.tagline}</p>
              <GroupFigure group={group.id} />
            </div>
            {group.id === "missions" ? <div className="mission-shelves">{SHELVES.map((shelf) => (
              <section key={shelf.id}><h3>{shelf.name}</h3>
                <ul className="band-modules">{MISSIONS.filter((mission) => mission.shelf === shelf.id).map((mission) => (
                  <li key={mission.key}><Link href={`/tools/mission-replay?mission=${mission.key}`}>
                    <OrbitFigure figure={FIGURES.missions[mission.key]} /><h4>{mission.name}</h4><p>{mission.question}<small>{mission.agency}, {mission.when.match(/\d{4}/)![0]}</small></p>
                  </Link></li>
                ))}</ul></section>
            ))}</div> : <ul className="band-modules">{group.labs.map((lab) => (
              <li key={lab.href}><Link href={lab.href}>
                <LabArt href={lab.href} /><h3>{lab.title}</h3><p>{lab.question}</p><ArrowRight size={18} aria-hidden="true" />
              </Link></li>
            ))}</ul>}
          </div>
        </section>
      ))}
    </>
  );
}

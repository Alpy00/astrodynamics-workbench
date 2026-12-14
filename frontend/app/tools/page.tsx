import { ArrowRight } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = { title: "Astrodynamics Tools" };

const tools = [
  ["Interplanetary mission design", "Earth–Mars launch windows, Lambert transfers, porkchop plots, and trajectory animation.", "/tools/earth-mars"],
  ["Orbital elements", "Convert between Cartesian states and classical orbital elements.", "/tools/orbital-elements"],
  ["Maneuver analysis", "Compare Hohmann, bi-elliptic, plane-change, and combined maneuvers.", "/tools/maneuver-analysis"],
  ["Orbit propagation", "Advance an Earth orbit through time. Compare numerical integration with Kepler and inspect conservation errors.", "/tools/orbit-propagation"],
  ["Perturbations", "Isolate Earth oblateness, atmospheric drag, and lunar or solar gravity. Track their physical effects.", "/tools/perturbations"],
  ["Ground tracks & visibility", "Follow the spacecraft over Earth and calculate geometric access windows for a ground station.", "/tools/ground-tracks"],
] as const;

export default function ToolsPage() {
  return (
    <div className="page-shell">
      <header className="page-intro">
        <p className="eyebrow">Astrodynamics tools</p>
        <h1>Choose your laboratory.</h1>
        <p className="lead">
          Interactive engineering tools with explicit units, frames, assumptions, and methodology.
        </p>
        <Link href="/mission-builder" className="button">Mission Builder · Mars 2033 <ArrowRight size={16} /></Link>
      </header>
      <section className="section">
        <div className="module-grid">
          {tools.map(([title, description, href], index) => {
            const available = href !== null;
            const content = (
              <>
                <span className="card-index">0{index + 1}</span>
                <h3>{title}</h3>
                <p>{description}</p>
                <span className={`card-status ${available ? "" : "muted"}`}>
                  {available ? <>Open tool <ArrowRight size={13} /></> : "Coming soon"}
                </span>
              </>
            );
            return available ? (
              <Link className="module-card available" href={href} key={title}>
                {content}
              </Link>
            ) : (
              <article className="module-card" key={title}>{content}</article>
            );
          })}
        </div>
      </section>
    </div>
  );
}

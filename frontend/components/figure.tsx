import { FIGURES, type Figure } from "@/lib/figures";

/** A computed path from lib/figures.ts, drawn with the current text colour. */
export function OrbitFigure({ figure, className = "" }: { figure: Figure; className?: string }) {
  return (
    <svg className={`orbit-figure ${className}`} viewBox="0 0 240 124" aria-hidden="true">
      {figure.equator ? <path d={figure.equator} className="figure-dim" /> : null}
      {figure.rings?.map((ring, index) => <path key={index} d={ring} className="figure-ring" />)}
      <path d={figure.path} className="figure-path" />
      {figure.bodies.map(([body, x, y, r], index) => <circle key={index} cx={x} cy={y} r={r} data-body={body} />)}
    </svg>
  );
}

/** The large drawing of each group on the home page. Every line is a computed orbit. */
export function GroupFigure({ group }: { group: string }) {
  if (group === "basics") return (
    <figure className="group-figure"><svg viewBox="0 0 240 124" aria-hidden="true">
      {FIGURES.wedges.paths.map((path, index) => <path key={index} d={path} className={index % 2 ? "wedge" : "wedge alt"} />)}
      <circle cx={FIGURES.wedges.focus[0]} cy={FIGURES.wedges.focus[1]} r={5} />
    </svg><figcaption>One orbit cut into twelve equal times. Near the planet the ship races; far away it dawdles. Every slice has the same area.</figcaption></figure>
  );
  if (group === "earth" || group === "moon") {
    const { paths, disc: [x, y, r] } = FIGURES[group];
    return (
      <figure className="group-figure"><svg viewBox="0 0 240 124" aria-hidden="true">
        <defs><clipPath id={`disc-${group}`}><circle cx={x} cy={y} r={r} /></clipPath></defs>
        {paths.map((path, index) => <path key={index} d={path} className="figure-path" />)}
        <circle cx={x} cy={y} r={r} className="disc" />
        <image href={group === "earth" ? "/textures/earth-blue-marble.jpg" : "/textures/moon-lroc.jpg"} x={x - 2 * r} y={y - r} width={4 * r} height={2 * r} preserveAspectRatio="none" clipPath={`url(#disc-${group})`} />
      </svg><figcaption>{group === "earth" ? "Drawn to scale: the space station hugs the Earth, navigation and TV satellites fly far out, and Molniya swings between the two." : "Drawn to scale: a low mapping orbit and a stretched one that keeps its shape while the Earth pulls on it."}</figcaption></figure>
    );
  }
  if (group === "planets") {
    const { paths, flight, ends, sun } = FIGURES.planets;
    return (
      <figure className="group-figure"><svg viewBox="0 0 240 124" aria-hidden="true">
        {paths.map((path, index) => <path key={index} d={path} className="figure-dim solid" />)}
        <path d={flight} className="figure-path" />
        <circle cx={sun[0]} cy={sun[1]} r={3.2} />
        {ends.map(([x, y], index) => <circle key={index} cx={x} cy={y} r={2.6} />)}
      </svg><figcaption>Venus, the Earth and Mars around the Sun, and the path the Perseverance rover flew between two of them.</figcaption></figure>
    );
  }
  const { path, bodies } = FIGURES.missions["artemis-2"];
  return (
    <figure className="group-figure"><svg viewBox="0 0 240 124" aria-hidden="true">
      <path d={path} className="figure-path" />
      {bodies.map(([body, x, y, r]) => <g key={body}><circle cx={x} cy={y} r={r} />
        <text x={body === "earth" ? x : x - 7} y={body === "earth" ? y + 15 : y + 2.5} textAnchor={body === "earth" ? "middle" : "end"}>{body === "earth" ? "Earth" : "Moon"}</text></g>)}
    </svg><figcaption>Artemis II in April 2026, seen from a frame that turns with the Moon: out from the Earth, around the far side and home again.</figcaption></figure>
  );
}

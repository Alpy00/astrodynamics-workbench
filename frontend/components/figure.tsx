import { FIGURES, type Figure } from "@/lib/figures";

/**
 * The Earth or the Moon as a line drawing: real coasts, and the dark plains traced from NASA's map.
 * Too small to recognise, it becomes a plain dot. Any other body stays a plain disc.
 */
export function DrawnGlobe({ body, x, y, r, minimum = 7 }: { body: string; x: number; y: number; r: number; minimum?: number }) {
  const globe = r >= minimum ? FIGURES.globes[body] : undefined;
  if (!globe) return <circle cx={x} cy={y} r={r} data-body={body} />;
  return (
    <g className="drawn-globe" data-body={body} transform={`translate(${x} ${y}) scale(${r / 100})`}>
      <circle r={100} />
      <path d={globe.land} className="globe-land" />
      {globe.craters && r >= 24 ? <path d={globe.craters} className="globe-crater" /> : null}
    </g>
  );
}

/** A computed path from lib/figures.ts, drawn with the current text colour. */
export function OrbitFigure({ figure, className = "" }: { figure: Figure; className?: string }) {
  return (
    <svg className={`orbit-figure ${className}`} viewBox="0 0 240 124" aria-hidden="true">
      {figure.equator ? <path d={figure.equator} className="figure-dim" /> : null}
      {figure.rings?.map((ring, index) => <path key={index} d={ring} className="figure-ring" />)}
      {figure.bodies.map(([body, x, y, r], index) => <DrawnGlobe key={index} body={body} x={x} y={y} r={r} />)}
      <path d={figure.path} className="figure-path" />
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
        <DrawnGlobe body={group} x={x} y={y} r={r} />
        {paths.map((path, index) => <path key={index} d={path} className="figure-path" />)}
      </svg><figcaption>{group === "earth" ? "Drawn to scale: the space station hugs the Earth, navigation and TV satellites fly far out, and Molniya swings between the two." : "Drawn to scale: a low mapping orbit and a stretched one that keeps its shape while the Earth pulls on it."}</figcaption></figure>
    );
  }
  if (group === "spacecraft") return (
    <figure className="group-figure"><svg viewBox="0 0 240 124" aria-hidden="true">
      <path d="M0 116C60 102 180 102 240 116V124H0Z" className="figure-ground" />
      <path d="M118 58L84 107M124 58L140 105" className="figure-dim solid" />
      <path d="M106 26H136V58H106Z" className="figure-path" />
      <path d="M106 34H46V50H106M66 34V50M86 34V50M136 34H196V50H136M156 34V50M176 34V50" className="figure-path" />
      <path d="M114 58V64H128V58M136 26L146 14M138 10C142 18 148 20 156 18" className="figure-path" />
    </svg><figcaption>Every part depends on the others. A bigger camera needs more power, more power needs larger panels, and larger panels are harder to turn.</figcaption></figure>
  );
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
      {bodies.map(([body, x, y, r]) => <g key={body}><DrawnGlobe body={body} x={x} y={y} r={body === "earth" ? 6.5 : r} minimum={3} />
        <text x={body === "earth" ? x : x - 7} y={body === "earth" ? y + 15 : y + 2.5} textAnchor={body === "earth" ? "middle" : "end"}>{body === "earth" ? "Earth" : "Moon"}</text></g>)}
    </svg><figcaption>Artemis II in April 2026, seen from a frame that turns with the Moon: out from the Earth, around the far side and home again.</figcaption></figure>
  );
}

import type { ReactNode } from "react";

// Small figures that show what each laboratory computes. Not to scale.
const earth = (x = 120, y = 62, r = 15) => <circle cx={x} cy={y} r={r} className="art-earth" />;
const ship = (x: number, y: number) => <><circle cx={x} cy={y} r={8} className="art-halo" /><circle cx={x} cy={y} r={3.6} className="art-ship" /></>;
const sun = <><circle cx={120} cy={62} r={14} className="art-glow" /><circle cx={120} cy={62} r={7} className="art-sun" /></>;

const ART: Record<string, ReactNode> = {
  "orbital-elements": <><ellipse cx={138} cy={62} rx={78} ry={42} className="art-path" /><path d="M60 62H216" className="art-dim" />{earth(86)}{ship(190, 30)}<path d="M86 62L190 30" className="art-warm" /></>,
  "maneuver-analysis": <><circle cx={120} cy={62} r={26} className="art-dim" /><circle cx={120} cy={62} r={54} className="art-dim" /><path d="M146 62A40 37 0 0 0 66 62" className="art-path" />{earth(120, 62, 10)}{ship(146, 62)}<circle cx={66} cy={62} r={5} className="art-ring" /></>,
  "orbit-propagation": <><ellipse cx={120} cy={62} rx={88} ry={36} className="art-dim" /><path d="M32 62A88 36 0 0 1 182 36" className="art-path" />{earth()}{ship(182, 36)}</>,
  perturbations: <>{[-22, -11, 0, 11].map((turn) => <ellipse key={turn} cx={120} cy={62} rx={86} ry={24} className={turn === 11 ? "art-path" : "art-dim"} transform={`rotate(${turn} 120 62)`} />)}{earth()}{ship(204, 78)}</>,
  "ground-tracks": <><path d="M24 24H216V100H24ZM24 62H216M72 24V100M120 24V100M168 24V100" className="art-grid" /><path d="M24 74C48 74 52 30 84 30S118 94 150 94 186 40 216 40" className="art-path" /><path d="M100 88L107 80 114 88 107 96Z" className="art-mark" />{ship(96, 35)}</>,
  "eclipse-power": <><path d="M104 47H228V77H104Z" className="art-shadow" /><ellipse cx={104} cy={62} rx={74} ry={40} className="art-path" /><path d="M163 38A74 40 0 0 1 163 86" className="art-night" />{earth(104)}<path d="M14 46H40M14 62H48M14 78H40" className="art-warm" />{ship(60, 30)}</>,
  rendezvous: <><circle cx={176} cy={62} r={22} className="art-warm-dash" /><path d="M170 62L176 55 182 62 176 69Z" className="art-mark" /><path d="M28 86C56 20 108 28 146 62" className="art-path" />{ship(76, 43)}<circle cx={28} cy={86} r={5} className="art-ring" /></>,
  "earth-mars": <><circle cx={120} cy={62} r={30} className="art-blue" /><circle cx={120} cy={62} r={50} className="art-red" /><path d="M150 62A40 37 0 0 0 70 62" className="art-path" />{sun}<circle cx={150} cy={62} r={5} className="art-earth" /><circle cx={70} cy={62} r={4.5} className="art-mars" />{ship(112, 25)}</>,
  "gravity-assist": <><path d="M20 20C90 26 128 40 130 62S100 98 70 112" className="art-path" /><circle cx={108} cy={64} r={13} className="art-venus" /><path d="M20 20L52 23M88 103L70 112" className="art-warm" />{ship(126, 48)}<path d="M20 20L220 40" className="art-dim" /></>,
  "low-thrust": <><path d="M150 62A30 30 0 1 0 120 94 46 42 0 0 0 168 50" className="art-dim" /><path d="M150 62A30 30 0 0 0 92 52" className="art-thrust" /><path d="M120 94A46 42 0 0 0 166 72" className="art-thrust" />{sun}{ship(92, 52)}<path d="M92 52L80 72" className="art-warm" /></>,
  "mars-arrival": <><circle cx={78} cy={62} r={17} className="art-mars" />{[130, 98, 70, 48].map((width, index) => <ellipse key={width} cx={57 + width / 2 + 0} cy={62} rx={width / 2} ry={18 + width / 7} className={index === 3 ? "art-path" : "art-thrust"} opacity={0.35 + index * 0.2} />)}{ship(187, 62)}</>,
  cislunar: <><path d="M20 62H220" className="art-dim" /><ellipse cx={156} cy={62} rx={30} ry={46} className="art-path" transform="rotate(-14 156 62)" /><circle cx={118} cy={62} r={9} className="art-moon" /><path d="M176 57L181 62 176 67 171 62Z" className="art-mark" /><path d="M68 57L73 62 68 67 63 62Z" className="art-mark" /><circle cx={24} cy={62} r={7} className="art-earth" />{ship(170, 19)}</>,
  "lunar-transfer": <><circle cx={62} cy={62} r={30} className="art-dim" /><circle cx={62} cy={62} r={9} className="art-earth" /><circle cx={84} cy={42} r={5} className="art-moon" /><path d="M70 66C112 98 214 96 220 58C226 22 140 14 89 40" className="art-path" /><path d="M71 58Q80 44 84 47" className="art-thrust" />{ship(220, 58)}</>,
  "sun-earth-moon": <><circle cx={30} cy={62} r={16} className="art-glow" /><circle cx={30} cy={62} r={9} className="art-sun" /><path d="M58 62H130" className="art-dim" /><circle cx={160} cy={62} r={52} className="art-dim" /><circle cx={160} cy={62} r={17} className="art-earth" /><path d="M160 45A17 17 0 0 1 160 79Z" className="art-night" /><circle cx={204} cy={36} r={6} className="art-moon" /><path d="M204 30A6 6 0 0 1 204 42Z" className="art-night" /></>,
  dispersion: <><circle cx={120} cy={62} r={44} className="art-dim" /><circle cx={120} cy={62} r={22} className="art-warm-dash" /><path d="M120 8V116M66 62H174" className="art-grid" />{Array.from({ length: 46 }, (_, index) => { const angle = index * 2.39996; const radius = 3.1 * Math.sqrt(index); return <circle key={index} cx={Number((126 + radius * 1.5 * Math.cos(angle)).toFixed(2))} cy={Number((58 + radius * Math.sin(angle)).toFixed(2))} r={1.7} className="art-dot" />; })}</>,
};

export function LabArt({ href }: { href: string }) {
  return <svg className="lab-art" viewBox="0 0 240 124" aria-hidden="true">{ART[href.split("/").pop()!]}</svg>;
}

import type { ReactNode } from "react";

import { DrawnGlobe } from "@/components/figure";
import { FIGURES } from "@/lib/figures";

// Small figures that show what each laboratory computes. Not to scale. Those with a real path
// come from scripts/draw_figures.py; the rest are plain diagrams.
const earth = (x = 120, y = 62, r = 15) => r >= 12 ? <DrawnGlobe body="earth" x={x} y={y} r={r} /> : <circle cx={x} cy={y} r={r} className="art-earth" />;
const ship = (x: number, y: number) => <><circle cx={x} cy={y} r={8} className="art-halo" /><circle cx={x} cy={y} r={3.6} className="art-ship" /></>;
const sun = <><circle cx={120} cy={62} r={14} className="art-glow" /><circle cx={120} cy={62} r={7} className="art-sun" /></>;

const ART: Record<string, ReactNode> = {
  "orbital-elements": <><ellipse cx={138} cy={62} rx={78} ry={42} className="art-path" /><path d="M60 62H216" className="art-dim" />{earth(86)}{ship(190, 30)}<path d="M86 62L190 30" className="art-warm" /></>,
  "maneuver-analysis": <><circle cx={120} cy={62} r={26} className="art-dim" /><circle cx={120} cy={62} r={54} className="art-dim" /><path d="M146 62A40 37 0 0 0 66 62" className="art-path" />{earth(120, 62, 10)}{ship(146, 62)}<circle cx={66} cy={62} r={5} className="art-ring" /></>,
  "orbit-propagation": <><ellipse cx={120} cy={62} rx={88} ry={36} className="art-dim" /><path d="M32 62A88 36 0 0 1 182 36" className="art-path" />{earth()}{ship(182, 36)}</>,
  perturbations: <>{[-22, -11, 0, 11].map((turn) => <ellipse key={turn} cx={120} cy={62} rx={86} ry={24} className={turn === 11 ? "art-path" : "art-dim"} transform={`rotate(${turn} 120 62)`} />)}{earth()}{ship(204, 78)}</>,
  "ground-tracks": <><path d="M24 24H216V100H24ZM24 62H216M72 24V100M120 24V100M168 24V100" className="art-grid" /><path d="M24 74C48 74 52 30 84 30S118 94 150 94 186 40 216 40" className="art-path" /><path d="M100 88L107 80 114 88 107 96Z" className="art-mark" />{ship(96, 35)}</>,
  "ground-stations": <><circle cx={120} cy={62} r={51} className="art-dim" /><path d="M133.2 12.7L137.8 45.9 170.4 54.0M95.3 106.6L98.8 73.3 69.2 57.6" className="art-warm" /><path d="M133.2 12.7A51 51 0 0 1 170.4 54.0M95.3 106.6A51 51 0 0 1 69.2 57.6" className="art-path" />{earth(120, 62, 23)}<path d="M131.8 45.9L137.8 39.9 143.8 45.9 137.8 51.9ZM92.8 73.3L98.8 67.3 104.8 73.3 98.8 79.3Z" className="art-mark" />{ship(151.4, 21.8)}</>,
  "eclipse-power": <><path d="M104 47H228V77H104Z" className="art-shadow" /><ellipse cx={104} cy={62} rx={74} ry={40} className="art-path" /><path d="M163 38A74 40 0 0 1 163 86" className="art-night" />{earth(104)}<path d="M14 46H40M14 62H48M14 78H40" className="art-warm" />{ship(60, 30)}</>,
  "earth-mars": <><circle cx={120} cy={62} r={30} className="art-blue" /><circle cx={120} cy={62} r={50} className="art-red" /><path d="M150 62A40 37 0 0 0 70 62" className="art-path" />{sun}<circle cx={150} cy={62} r={5} className="art-earth" /><circle cx={70} cy={62} r={4.5} className="art-mars" />{ship(112, 25)}</>,
  "mars-arrival": <><circle cx={78} cy={62} r={17} className="art-mars" />{[130, 98, 70, 48].map((width, index) => <ellipse key={width} cx={57 + width / 2 + 0} cy={62} rx={width / 2} ry={18 + width / 7} className={index === 3 ? "art-path" : "art-thrust"} opacity={0.35 + index * 0.2} />)}{ship(187, 62)}</>,
  cislunar: <><path d="M20 62H220" className="art-dim" /><ellipse cx={156} cy={62} rx={30} ry={46} className="art-path" transform="rotate(-14 156 62)" /><circle cx={118} cy={62} r={9} className="art-moon" /><path d="M176 57L181 62 176 67 171 62Z" className="art-mark" /><path d="M68 57L73 62 68 67 63 62Z" className="art-mark" /><circle cx={24} cy={62} r={7} className="art-earth" />{ship(170, 19)}</>,
  "sun-earth-moon": <><circle cx={30} cy={62} r={16} className="art-glow" /><circle cx={30} cy={62} r={9} className="art-sun" /><path d="M58 62H130" className="art-dim" /><circle cx={160} cy={62} r={52} className="art-dim" /><DrawnGlobe body="earth" x={160} y={62} r={19} /><path d="M160 43A19 19 0 0 1 160 81Z" className="art-night" /><circle cx={204} cy={36} r={6} className="art-moon" /><path d="M204 30A6 6 0 0 1 204 42Z" className="art-night" /></>,
  dispersion: <><circle cx={120} cy={62} r={44} className="art-dim" /><circle cx={120} cy={62} r={22} className="art-warm-dash" /><path d="M120 8V116M66 62H174" className="art-grid" />{Array.from({ length: 46 }, (_, index) => { const angle = index * 2.39996; const radius = 3.1 * Math.sqrt(index); return <circle key={index} cx={Number((126 + radius * 1.5 * Math.cos(angle)).toFixed(2))} cy={Number((58 + radius * Math.sin(angle)).toFixed(2))} r={1.7} className="art-dot" />; })}</>,
  "orbit-determination": <><path d="M20 108Q120 90 220 108" className="art-grid" />{[[52, 101], [182, 101]].map(([x, y]) => <path key={x} d={`M${x - 7} ${y}L${x} ${y - 12} ${x + 7} ${y}Z`} className="art-mark" />)}<path d="M24 70C70 22 170 22 216 70" className="art-path" /><path d="M52 89L96 36M182 89L150 33" className="art-warm-dash" />{Array.from({ length: 9 }, (_, i) => <circle key={i} cx={40 + i * 20} cy={70 - Math.sin((i + 0.5) / 9 * Math.PI) * 36 + ((i * 7) % 5 - 2) * 1.6} r={2.2} className="art-dot" />)}{ship(150, 33)}</>,
  conjunction: <><path d="M16 96L224 28" className="art-dim" /><path d="M16 30L224 94" className="art-line" /><ellipse cx={120} cy={62} rx={30} ry={13} className="art-warm-dash" transform="rotate(17 120 62)" /><circle cx={120} cy={62} r={4} className="art-mark" /><path d="M16 96C84 74 146 34 224 8" className="art-path" />{ship(64, 78.6)}</>,
  "lunar-landing": <><path d="M14 108H226" className="art-grid" /><circle cx={120} cy={430} r={322} className="art-dim" /><path d="M28 34C96 38 150 60 176 104" className="art-path" /><path d="M176 104L176 84" className="art-thrust" /><path d="M170 108L176 100 182 108" className="art-mark" />{ship(96, 44)}</>,
  "moon-mission": <><circle cx={34} cy={84} r={12} className="art-earth" /><circle cx={198} cy={44} r={11} className="art-moon" /><path d="M46 80C96 64 140 30 186 44" className="art-path" />{[[46, 80, 10], [108, 54, 7], [186, 44, 9], [198, 56, 12]].map(([x, y, h], i) => <path key={i} d={`M${x} ${y - 6}V${y - 6 - h}`} className="art-thrust" />)}{[0, 1, 2, 3].map((i) => <path key={i} d={`M${36 + i * 44} 116H${74 + i * 44}`} className={i === 3 ? "art-warm" : "art-blue"} />)}</>,
  "landing-simulator": <><path d="M8 104L44 100 70 108 104 104H144L170 110 196 98 232 102" className="art-path" /><path d="M106 104V96M142 104V96" className="art-warm" /><path d="M112 50H136L142 66H106ZM110 66L100 82M138 66L148 82" className="art-path" /><path d="M118 68L124 92 130 68" className="art-thrust" /><path d="M46 16C80 16 108 24 121 44" className="art-dim" /></>,
  "mission-builder": <><circle cx={120} cy={62} r={30} className="art-blue" /><circle cx={120} cy={62} r={50} className="art-red" /><path d="M150 62A40 37 0 0 0 70 62" className="art-path" />{sun}<circle cx={150} cy={62} r={5} className="art-earth" /><circle cx={70} cy={62} r={4.5} className="art-mars" />{[0, 1, 2, 3].map((i) => <path key={i} d={`M${16 + i * 54} 118H${60 + i * 54}`} className={i === 0 ? "art-thrust" : "art-grid"} />)}</>,
};

export function LabArt({ href }: { href: string }) {
  const key = href.split("/").pop()!;
  const drawn = FIGURES.art[key];
  return <svg className="lab-art" viewBox="0 0 240 124" aria-hidden="true">{drawn ? <>
    {drawn.lines.map(([kind, path], index) => <path key={index} d={path} className={kind} />)}
    {drawn.dots.map(([kind, x, y, r], index) => kind === "art-ship" ? <g key={index}>{ship(x, y)}</g> : kind === "art-earth" && r >= 12 ? <DrawnGlobe key={index} body="earth" x={x} y={y} r={r} /> : <circle key={index} cx={x} cy={y} r={r} className={kind} />)}
  </> : ART[key]}</svg>;
}

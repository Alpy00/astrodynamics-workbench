import { LabPage, type LabGuide } from "@/components/lab-page";
import { PointingLab } from "@/components/labs/pointing";
import { moduleMetadata } from "@/lib/labs";

export const metadata = moduleMetadata("/tools/pointing");

const guide: LabGuide = {
  lead: "Plan a turn that the wheels can deliver, then fly it in small steps with a noisy sensor and a controller that answers ten times a second.",
  intro: "In space there is nothing to push against. A satellite turns by spinning a wheel the other way, so what it can do depends on how strong its wheels are and how fast they already spin.",
  steps: [
    { title: "How hard is it to turn?", explanation: "Mass far from the middle is harder to turn than mass close to it. Long panels count more than a heavy body.", equation: "I = m_body · (b² + h²) / 12 + m_panel · r²", result: "I is the moment of inertia. r is how far out the panels sit." },
    { title: "The shortest turn", explanation: "Speed up for half of the angle, brake for the other half. If the wheel is full before that, the satellite must coast in between.", equation: "t = 2 · √(θ · I / T),   or   t = θ · I / h + h / T", result: "T is the torque of the wheel and h the momentum it can still take. The plan uses 85% of both." },
    { title: "Follow the motion", explanation: "The body and its wheels exchange momentum. The total changes only when something outside pushes.", equation: "I · dω/dt = u + d − ω × (I · ω + h),   dh/dt = −u", result: "The tests check that momentum and energy stay the same when nothing pushes." },
    { title: "Correct the error", explanation: "The controller compares the attitude with the plan. It pushes back against the error and against the wrong turning speed.", equation: "u = I · α_plan − I · (2πf)² · e − 2ζ · I · 2πf · ė", result: "f is the control strength and ζ the damping. The answer comes a tenth of a second late, so too much strength makes it shake." },
  ],
  symbols: [
    { symbol: "I", meaning: "Moment of inertia (kg·m²)" },
    { symbol: "θ, ω, α", meaning: "Angle, turning speed and its change" },
    { symbol: "T, u", meaning: "Largest and present torque of a wheel (N·m)" },
    { symbol: "h", meaning: "Momentum stored in the wheels (N·m·s)" },
    { symbol: "d", meaning: "Steady torque from outside (N·m)" },
    { symbol: "e, f, ζ", meaning: "Pointing error, control strength (Hz) and damping" },
  ],
  sources: [
    ["Wertz (ed.), Spacecraft Attitude Determination and Control", "https://doi.org/10.1007/978-94-009-9907-7"],
    ["Markley & Crassidis, Fundamentals of Spacecraft Attitude Determination and Control", "https://doi.org/10.1007/978-1-4939-0802-8"],
    ["Reaction wheels in plain words", "https://en.wikipedia.org/wiki/Reaction_wheel"],
  ],
};

export default function Page() {
  return <LabPage path="/tools/pointing" guide={guide}><PointingLab /></LabPage>;
}

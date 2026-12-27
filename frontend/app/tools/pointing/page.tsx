import { LabPage, type LabGuide } from "@/components/lab-page";
import { PointingLab } from "@/components/labs/pointing";
import { moduleMetadata } from "@/lib/labs";
import { tex } from "@/lib/tex";

export const metadata = moduleMetadata("/tools/pointing");

const guide: LabGuide = {
  lead: "Plan a turn that the wheels can deliver, then fly it in small steps with a noisy sensor and a controller that answers ten times a second.",
  intro: "In space there is nothing to push against. A satellite turns by spinning a wheel the other way, so what it can do depends on how strong its wheels are and how fast they already spin.",
  steps: [
    { title: "How hard is it to turn?", explanation: "Mass far from the middle is harder to turn than mass close to it. Long panels count more than a heavy body.", equation: [tex`I = \frac{m_{\text{body}}\,(b^2 + h^2)}{12} + m_{\text{panel}}\,r^2`], result: tex`$I$ is the moment of inertia. $r$ is how far out the panels sit.` },
    { title: "The shortest turn", explanation: "Speed up for half of the angle, brake for the other half. If the wheel is full before that, the satellite must coast in between.", equation: [tex`t = 2\sqrt{\frac{\theta\,I}{T}}\quad\text{or}\quad t = \frac{\theta\,I}{h} + \frac{h}{T}`], result: tex`$T$ is the torque of the wheel and $h$ the momentum it can still take. The plan uses 85% of both.` },
    { title: "Follow the motion", explanation: "The body and its wheels exchange momentum. The total changes only when something outside pushes.", equation: [tex`I\,\frac{\dd\bm{\omega}}{\dd t} = \bm{u} + \bm{d} - \bm{\omega} \times (I\,\bm{\omega} + \bm{h})`, tex`\frac{\dd\bm{h}}{\dd t} = -\bm{u}`], result: "The tests check that momentum and energy stay the same when nothing pushes." },
    { title: "Correct the error", explanation: "The controller compares the attitude with the plan. It pushes back against the error and against the wrong turning speed.", equation: [tex`\bm{u} = I\,\bm{\alpha}_{\text{plan}} - I\,(2\pi f)^2\,\bm{e} - 2\zeta\,I\,(2\pi f)\,\dot{\bm{e}}`], result: tex`$f$ is the control strength and $\zeta$ the damping. The answer comes a tenth of a second late, so too much strength makes it shake.` },
  ],
  symbols: [
    { symbol: tex`$I$`, meaning: "Moment of inertia (kg·m²)" },
    { symbol: tex`$\theta$, $\bm{\omega}$, $\bm{\alpha}$`, meaning: "Angle, turning speed and its change" },
    { symbol: tex`$T$, $\bm{u}$`, meaning: "Largest and present torque of a wheel (N·m)" },
    { symbol: tex`$\bm{h}$`, meaning: "Momentum stored in the wheels (N·m·s)" },
    { symbol: tex`$\bm{d}$`, meaning: "Steady torque from outside (N·m)" },
    { symbol: tex`$\bm{e}$, $f$, $\zeta$`, meaning: "Pointing error, control strength (Hz) and damping" },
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

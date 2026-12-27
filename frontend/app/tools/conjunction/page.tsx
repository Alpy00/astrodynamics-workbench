import { LabPage, type LabGuide } from "@/components/lab-page";
import { ConjunctionLab } from "@/components/labs/conjunction";
import { moduleMetadata } from "@/lib/labs";
import { tex } from "@/lib/tex";

export const metadata = moduleMetadata("/tools/conjunction");

const guide: LabGuide = {
  lead: "Find the closest approach between two satellites, compute the probability that they collide, and size the smallest burn that makes the pass safe.",
  intro: "Operators receive warnings when another object is predicted to pass close to their satellite. Nobody knows either position exactly, so the decision rests on a probability. This lab builds such an encounter, measures it like a conjunction message does and plans the avoidance burn.",
  steps: [
    { title: "Find the closest approach", explanation: "Fly both objects forward and sample their distance every 10 s. Where the distance stops shrinking, refine the time until the relative position is perpendicular to the relative velocity.", equation: [tex`\bm{\rho} = \bm{r}_2 - \bm{r}_1`, tex`\bm{\rho}\cdot\dot{\bm{\rho}} = 0`], result: "Time of closest approach (TCA) and the miss vector." },
    { title: "Add up the uncertainties", explanation: tex`Each object’s position error is given as $1\sigma$ values along its radial, along-track and cross-track axes, like a Conjunction Data Message. Rotate both into common axes and add them.`, equation: [tex`\mathbf{C} = \mathbf{R}_1^{\T}\operatorname{diag}(\bm{\sigma}_1^2)\,\mathbf{R}_1 + \mathbf{R}_2^{\T}\operatorname{diag}(\bm{\sigma}_2^2)\,\mathbf{R}_2`], result: tex`One $3 \times 3$ covariance for the relative position.` },
    { title: "Look along the relative velocity", explanation: "At several km/s the encounter lasts a fraction of a second, so motion along the relative velocity does not matter. Project the miss and the covariance onto the plane perpendicular to it.", equation: [tex`\bm{m} = \mathbf{B}\,\bm{\rho}`, tex`\mathbf{P} = \mathbf{B}\,\mathbf{C}\,\mathbf{B}^{\T}`], result: "A 2-D miss point and a 2-D uncertainty ellipse." },
    { title: "Integrate the probability", explanation: "Both objects are treated as one sphere whose radius is the sum of theirs. The probability of collision is the share of the Gaussian cloud that falls inside that circle.", equation: [tex`P_c = \iint\limits_{|\bm{x}|<R} \frac{e^{-q/2}}{2\pi\sqrt{|\mathbf{P}|}}\,\dd\bm{x}`, tex`q = (\bm{x} - \bm{m})^{\T}\,\mathbf{P}^{-1}(\bm{x} - \bm{m})`], result: tex`$P_c$, checked against Chan’s series and a Monte Carlo test.` },
    { title: "Plan the burn", explanation: tex`A small burn of your satellite moves the miss at TCA. The state transition matrix gives that shift for each warning time; a bisection finds the smallest burn that brings $P_c$ below the threshold. Exact two-body flight then checks it.`, equation: [tex`\Delta\bm{m} = -\mathbf{B}\,\mathbf{\Phi}_{rv}(t_{\text{TCA}},\,t_b)\,\Delta\bm{v}`, tex`P_c(\bm{m} + \Delta\bm{m}) \le \text{threshold}`], result: "Burn size and direction, and the new miss." },
    { title: "Beware of dilution", explanation: tex`Scaling all uncertainties by $k$ changes $P_c$ in a surprising way: very large uncertainty spreads the cloud so thin that $P_c$ becomes small even for a direct hit. Alfano’s maximum $P_c$ shows the worst case.`, equation: [tex`P_{c,\max} = \max_k\,P_c(\bm{m},\,k^2\,\mathbf{P})`], result: tex`Whether a low $P_c$ reflects safety or just poor knowledge.` },
  ],
  symbols: [
    { symbol: tex`$\bm{\rho}$, $\dot{\bm{\rho}}$`, meaning: "Relative position and velocity" },
    { symbol: tex`$\sigma$ (RTN)`, meaning: tex`$1\sigma$ position error: radial, along-track, cross-track` },
    { symbol: tex`$\mathbf{B}$`, meaning: "Projection onto the encounter plane" },
    { symbol: tex`$R$`, meaning: "Combined hard-body radius" },
    { symbol: tex`$\mathbf{\Phi}_{rv}$`, meaning: "Position change per velocity change, from the transition matrix" },
    { symbol: tex`$P_c$`, meaning: "Probability of collision" },
  ],
  sources: [
    ["NASA Conjunction Assessment and Collision Avoidance Best Practices Handbook (2026)", "https://ntrs.nasa.gov/citations/20260000453"],
    ["Alfano, Relating position uncertainty to maximum conjunction probability (2005)", "https://doi.org/10.1007/bf03546350"],
    ["Chan, Spacecraft Collision Probability (AIAA 2008)", "https://doi.org/10.2514/4.989186"],
    ["CelesTrak: Iridium 33 and Cosmos 2251 collision (2009)", "https://celestrak.org/events/collision/"],
    ["2009 satellite collision, height and speed", "https://en.wikipedia.org/wiki/2009_satellite_collision"],
    ["Collision avoidance (spacecraft)", "https://en.wikipedia.org/wiki/Collision_avoidance_(spacecraft)"],
  ],
};

export default function Page() {
  return <LabPage path="/tools/conjunction" guide={guide}><ConjunctionLab /></LabPage>;
}

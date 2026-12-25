import { LabPage, type LabGuide } from "@/components/lab-page";
import { ConjunctionLab } from "@/components/labs/conjunction";
import { moduleMetadata } from "@/lib/labs";

export const metadata = moduleMetadata("/tools/conjunction");

const guide: LabGuide = {
  lead: "Find the closest approach between two satellites, compute the probability that they collide, and size the smallest burn that makes the pass safe.",
  intro: "Operators receive warnings when another object is predicted to pass close to their satellite. Nobody knows either position exactly, so the decision rests on a probability. This lab builds such an encounter, measures it like a conjunction message does and plans the avoidance burn.",
  steps: [
    { title: "Find the closest approach", explanation: "Fly both objects forward and sample their distance every 10 s. Where the distance stops shrinking, refine the time until the relative position is perpendicular to the relative velocity.", equation: "ρ = r₂ − r₁,  ρ · ρ̇ = 0", result: "Time of closest approach (TCA) and the miss vector." },
    { title: "Add up the uncertainties", explanation: "Each object’s position error is given as 1σ values along its radial, along-track and cross-track axes, like a Conjunction Data Message. Rotate both into common axes and add them.", equation: "C = R₁ᵀ diag(σ₁²) R₁ + R₂ᵀ diag(σ₂²) R₂", result: "One 3 × 3 covariance for the relative position." },
    { title: "Look along the relative velocity", explanation: "At several km/s the encounter lasts a fraction of a second, so motion along the relative velocity does not matter. Project the miss and the covariance onto the plane perpendicular to it.", equation: "m = B ρ,  P = B C Bᵀ", result: "A 2-D miss point and a 2-D uncertainty ellipse." },
    { title: "Integrate the probability", explanation: "Both objects are treated as one sphere whose radius is the sum of theirs. The probability of collision is the share of the Gaussian cloud that falls inside that circle.", equation: "Pc = ∬_{|x|<R} exp(−½(x−m)ᵀP⁻¹(x−m)) / (2π√|P|) dx", result: "Pc, checked against Chan’s series and a Monte Carlo test." },
    { title: "Plan the burn", explanation: "A small burn of your satellite moves the miss at TCA. The state transition matrix gives that shift for each warning time; a bisection finds the smallest burn that brings Pc below the threshold. Exact two-body flight then checks it.", equation: "Δm = −B Φ_rv(t_TCA, t_b) Δv\nPc(m + Δm) ≤ threshold", result: "Burn size and direction, and the new miss." },
    { title: "Beware of dilution", explanation: "Scaling all uncertainties by k changes Pc in a surprising way: very large uncertainty spreads the cloud so thin that Pc becomes small even for a direct hit. Alfano’s maximum Pc shows the worst case.", equation: "Pc_max = max_k Pc(m, k² P)", result: "Whether a low Pc reflects safety or just poor knowledge." },
  ],
  symbols: [
    { symbol: "ρ, ρ̇", meaning: "Relative position and velocity" },
    { symbol: "σ (RTN)", meaning: "1σ position error: radial, along-track, cross-track" },
    { symbol: "B", meaning: "Projection onto the encounter plane" },
    { symbol: "R", meaning: "Combined hard-body radius" },
    { symbol: "Φ_rv", meaning: "Position change per velocity change, from the transition matrix" },
    { symbol: "Pc", meaning: "Probability of collision" },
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

import type { Metadata } from "next";

import { LabPage, type LabGuide } from "@/components/lab-page";
import { RendezvousLab } from "@/components/labs/rendezvous";

export const metadata: Metadata = { title: "Orbital rendezvous", description: "Bring a spacecraft to a hold point beside another one with two burns, and check that a failed burn never causes a collision." };

const guide: LabGuide = {
  title: "Orbital rendezvous",
  lead: "Bring a spacecraft to a hold point beside another one with two burns, and check that a failed burn never causes a collision.",
  intro: "Everything is described from the target’s point of view. Near it, a simple linear model gives a good first guess, which exact two-body motion then corrects.",
  steps: [
    { title: "Stand on the target", explanation: "Put the target at the centre. One axis points away from Earth, one along the direction of flight, and one out of the orbit plane.", equation: "x: up · y: forward · z: sideways", result: "A starting position and speed relative to the target." },
    { title: "Use the relative motion equations", explanation: "The Clohessy-Wiltshire equations describe nearby motion on a circular orbit. Moving forward also makes a spacecraft rise and fall behind, so the paths curve.", equation: "ẍ − 2nẏ − 3n²x = 0\nÿ + 2nẋ = 0\nz̈ + n²z = 0", result: "The relative position at any later time." },
    { title: "Estimate the first burn", explanation: "Choose the velocity that reaches the hold point exactly when the transfer time ends.", equation: "v₀ = Φ_rv⁻¹ (r_f − Φ_rr r₀)", result: "A first burn that is nearly right." },
    { title: "Correct it, then stop", explanation: "Fly the burn with exact two-body motion, measure the miss and adjust. Repeat until the path arrives within a millimetre, then cancel the relative velocity that is left.", equation: "v₀ ← v₀ + Φ_rv⁻¹ (r_f − r_reached)\nΔv₂ = −v_f", result: "Both burns, valid for the exact path." },
    { title: "Assume the second burn fails", explanation: "Let the spacecraft drift for one more orbit and measure how close it comes. This check also uses the exact path.", equation: "min |r(t)| > keep-out radius", result: "A clear answer on whether a failed burn is safe." },
  ],
  symbols: [
    { symbol: "n", meaning: "Orbital rate of the target (rad/s)" },
    { symbol: "r₀, r_f", meaning: "Start and hold positions (km)" },
    { symbol: "Φ", meaning: "Matrix that maps a relative state to a later time" },
    { symbol: "Keep-out", meaning: "Distance from the target that must stay empty (km)" },
  ],
  sources: [
    ["Clohessy-Wiltshire equations", "https://en.wikipedia.org/wiki/Clohessy%E2%80%93Wiltshire_equations"],
    ["Orbital Mechanics & Astrodynamics", "https://orbital-mechanics.space/"],
  ],
};

export default function Page() {
  return <LabPage guide={guide}><RendezvousLab /></LabPage>;
}

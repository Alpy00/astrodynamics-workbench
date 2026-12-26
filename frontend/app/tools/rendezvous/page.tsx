import { Suspense } from "react";

import { LabPage, type LabGuide } from "@/components/lab-page";
import { RendezvousLab } from "@/components/labs/rendezvous";
import { moduleMetadata } from "@/lib/labs";

export const metadata = moduleMetadata("/tools/rendezvous");

const guide: LabGuide = {
  lead: "Bring a spacecraft from a lower orbit to a station’s docking port, with a safe stop before every step.",
  intro: "Far away, the two orbits are compared. Close by, everything is described from the station’s point of view, with a simple linear model for the first guess and exact two-body motion for the final answer.",
  steps: [
    { title: "Wait on a lower orbit", explanation: "A lower orbit has a shorter lap, so the ship gains angle on the station. The climb must start when the angle between them has shrunk to the right value.", equation: "n = √(μ/a³)\nφ = d_hold / r_station + π − n_station t_transfer\nwait = (gap − φ) / (n_ship − n_station)", result: "The waiting time, and the kilometres gained on every lap." },
    { title: "Climb with two burns", explanation: "A Hohmann transfer touches the ship’s circle on one side and the station’s circle on the other. The second burn matches the station’s speed at the holding point.", equation: "Δv₁ = v_transfer − v_ship\nΔv₂ = v_station − v_transfer", result: "The two largest burns of the flight, and a stop a few kilometres away." },
    { title: "Stand on the station", explanation: "Put the station at the centre. The Clohessy-Wiltshire equations describe nearby motion. Moving forward also makes a spacecraft rise and fall behind, so paths curve.", equation: "ẍ − 2nẏ − 3n²x = 0\nÿ + 2nẋ = 0\nz̈ + n²z = 0", result: "The relative position at any later time." },
    { title: "Hop closer", explanation: "Choose the push that arrives at the last stop half a lap later. Fly it with exact two-body motion, measure the miss and correct it until it is below a millimetre.", equation: "v₀ ← v₀ + Φ_rv⁻¹ (r_f − r_reached)", result: "A small push and a drift with the engines off." },
    { title: "Final approach in a straight line", explanation: "The ship slows down in proportion to the distance, until it touches at the contact speed. Small thrusters cancel the sideways force that would bend the line.", equation: "speed = k · distance + contact speed\na = (−k · speed, 2n · speed)", result: "The time to touch and the propellant for the straight line." },
    { title: "Let the engines fail", explanation: "At each stop and on the way in, switch the engines off and let the ship drift for one full lap. The closest distance shows whether waiting is safe.", equation: "min |r(t)| over one lap", result: "Safe or not safe, for each moment of the approach." },
  ],
  symbols: [
    { symbol: "n", meaning: "Orbital rate: angle per second (rad/s)" },
    { symbol: "x, y, z", meaning: "Up, forward and sideways from the station (km)" },
    { symbol: "Φ", meaning: "Matrix that maps a relative state to a later time" },
    { symbol: "φ", meaning: "Angle by which the ship trails when the climb starts (rad)" },
  ],
  sources: [
    ["Clohessy-Wiltshire equations", "https://en.wikipedia.org/wiki/Clohessy%E2%80%93Wiltshire_equations"],
    ["Orbital Mechanics & Astrodynamics", "https://orbital-mechanics.space/"],
  ],
};

export default function Page() {
  return <LabPage path="/tools/rendezvous" guide={guide}><Suspense fallback={<p role="status">Loading the flight…</p>}><RendezvousLab /></Suspense></LabPage>;
}

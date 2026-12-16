import type { Metadata } from "next";

import { LabPage, type LabGuide } from "@/components/lab-page";
import { DispersionLab } from "@/components/labs/dispersion";

export const metadata: Metadata = { title: "Delivery accuracy", description: "No launch is perfect. Fly many slightly wrong spacecraft to Mars, correct their course twice, and see how many arrive where you wanted." };

const guide: LabGuide = {
  title: "Delivery accuracy",
  lead: "No launch is perfect. Fly many slightly wrong spacecraft to Mars, correct their course twice, and see how many arrive where you wanted.",
  intro: "One planned transfer is repeated many times with random errors. The spread of outcomes shows how much correction the mission needs.",
  steps: [
    { title: "Start with a launch error", explanation: "Give every spacecraft a small random velocity error at departure. Over months, a few metres per second grows into a very large miss.", equation: "v = v_planned + N(0, σ²)", result: "A cloud of slightly different departures." },
    { title: "Fly each one to Mars", explanation: "Move every sample along its own orbit around the Sun. No shortcut assumes the errors stay small.", equation: "r̈ = −μ r / |r|³", result: "The distance from the planned path on every day." },
    { title: "Correct the course", explanation: "Tracking gives an imperfect estimate of position and velocity. From it, compute the burn that returns the spacecraft to the planned arrival point.", equation: "Δv = −Φ_rv⁻¹ δr_arrival", result: "A correction for each spacecraft, with its own execution error." },
    { title: "Correct again near Mars", explanation: "The second burn removes what the first one left. It is small because it happens late, but tracking errors still limit the result.", result: "The final spread on arrival." },
    { title: "Read the target plot", explanation: "Project each miss onto the B-plane and convert it to closest-approach altitude. Count how many are in the corridor and how many hit the planet.", equation: "|B| → r_p − R_Mars", result: "Corridor success, impact risk and the fuel to carry." },
  ],
  symbols: [
    { symbol: "σ", meaning: "Standard deviation. About 68% of errors are within one σ" },
    { symbol: "Φ_rv", meaning: "How a velocity change now moves the arrival position" },
    { symbol: "B", meaning: "Arrival offset from Mars’s centre in the target plane (km)" },
    { symbol: "99%", meaning: "Level that 99 of 100 samples stay below" },
    { symbol: "R_Mars", meaning: "Mars equatorial radius (km)" },
  ],
  sources: [
    ["NASA interplanetary trajectories", "https://science.nasa.gov/learn/basics-of-space-flight/chapter4-1/"],
    ["Monte Carlo method", "https://en.wikipedia.org/wiki/Monte_Carlo_method"],
    ["NASA Mars fact sheet", "https://nssdc.gsfc.nasa.gov/planetary/factsheet/marsfact.html"],
  ],
};

export default function Page() {
  return <LabPage guide={guide}><DispersionLab /></LabPage>;
}

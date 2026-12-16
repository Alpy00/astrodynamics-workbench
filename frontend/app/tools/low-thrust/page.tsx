import type { Metadata } from "next";

import { LabPage, type LabGuide } from "@/components/lab-page";
import { LowThrustLab } from "@/components/labs/low-thrust";

export const metadata: Metadata = { title: "Low-thrust transfer", description: "An ion engine pushes gently for months. Find when to thrust and when to coast so the least propellant reaches Mars." };

const guide: LabGuide = {
  title: "Low-thrust transfer",
  lead: "An ion engine pushes gently for months. Find when to thrust and when to coast so the least propellant reaches Mars.",
  intro: "The flight is cut into equal segments. An optimizer sets the thrust in each one until the path closes with the least propellant.",
  steps: [
    { title: "Cut the flight into segments", explanation: "Continuous thrust in each segment is replaced by one small velocity change at its middle. Between them the spacecraft follows an ordinary orbit around the Sun.", equation: "Sims-Flanagan transcription", result: "A path the optimizer can adjust piece by piece." },
    { title: "Limit each push", explanation: "The engine can only do so much in one segment. A lighter spacecraft gets more out of the same thrust.", equation: "Δv_max = T Δt / m", result: "An upper limit for every segment." },
    { title: "Track the mass", explanation: "Every push burns propellant. A higher specific impulse burns less for the same velocity change.", equation: "m₂ = m₁ exp(−Δv / (g₀ I_sp))", result: "Spacecraft mass along the whole flight." },
    { title: "Make both halves meet", explanation: "One half is flown forward from Earth, the other backward from Mars. Position and velocity must agree in the middle.", equation: "[r, v]_forward = [r, v]_backward", result: "A complete path that matches Mars’s position and speed on arrival." },
    { title: "Use the least propellant", explanation: "A gradient-based optimizer (SLSQP) lowers the total push while keeping the path closed. It finds a local optimum, so another solution may be slightly better.", equation: "minimize Σ|Δv|", result: "The thrust and coast schedule shown above." },
  ],
  symbols: [
    { symbol: "T", meaning: "Engine thrust (N)" },
    { symbol: "I_sp", meaning: "Specific impulse, the engine’s propellant efficiency (s)" },
    { symbol: "g₀", meaning: "Standard gravity, 9.80665 m/s²" },
    { symbol: "m", meaning: "Spacecraft mass including propellant (kg)" },
    { symbol: "r, v", meaning: "Position (km) and velocity (km/s) around the Sun" },
  ],
  sources: [
    ["ESA pykep, Sims-Flanagan legs", "https://esa.github.io/pykep/"],
    ["SciPy SLSQP", "https://docs.scipy.org/doc/scipy/reference/optimize.minimize-slsqp.html"],
    ["Astropy ephemerides", "https://docs.astropy.org/en/stable/coordinates/solarsystem.html"],
  ],
};

export default function Page() {
  return <LabPage guide={guide}><LowThrustLab /></LabPage>;
}

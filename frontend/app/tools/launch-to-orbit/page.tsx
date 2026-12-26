import { LabPage, type LabGuide } from "@/components/lab-page";
import { LaunchLab } from "@/components/labs/launch";
import { moduleMetadata } from "@/lib/labs";

export const metadata = moduleMetadata("/tools/launch-to-orbit");

const guide: LabGuide = {
  lead: "Fly the rocket step by step, from the ground until it is as fast as an orbit needs. After one small lean it always points along its own path.",
  intro: "To stay up, a rocket must move sideways at almost 8 km/s. Climbing straight up spends the propellant on height, and height alone does not last.",
  steps: [
    { title: "Add up the forces", explanation: "The engine pushes along the rocket. Gravity pulls down, and the air pushes back. The mass falls with every second.", equation: "m · dv/dt = T − D − m · g,   dm/dt = −T_vac / (g₀ · I_sp)", result: "Four numbers describe the flight: height, distance, speed upward and speed sideways." },
    { title: "Lean once", explanation: "For ten seconds the rocket tips over by the lean angle. After that it follows its own motion through the air, and gravity bends the path further.", equation: "dγ/dt = −(g / v − v / r) · cos γ", result: "γ is the angle above the horizon. The bend is strongest while the rocket is slow." },
    { title: "Let the air work", explanation: "Air pushes back with the flight pressure q. It also presses on the engine opening, so the lower stage pushes less near the ground.", equation: "q = ½ · ρ · v²,   T = T_vac − (T_vac − T_sea) · p / p₀", result: "Max Q is the moment when q is largest." },
    { title: "Drop the empty stage", explanation: "When the lower tanks are empty, their mass is taken away once. The upper stage then pushes a much lighter rocket.", equation: "Δv = g₀ · I₁ · ln(m₀ / m₁) + g₀ · I₂ · ln(m₂ / m₃)", result: "Without gravity and air the program gives exactly this number." },
    { title: "Is it an orbit?", explanation: "The engine stops at the speed of a circular orbit. The Kepler path from there shows the lowest point. It must lie above 150 km.", equation: "v² = μ / r,   r_low = p / (1 + e)", result: "If the lowest point is inside the Earth, the rocket falls back." },
  ],
  symbols: [
    { symbol: "T, D", meaning: "Push of the engine and drag of the air (N)" },
    { symbol: "I_sp", meaning: "Specific impulse: how well the engine uses propellant (s)" },
    { symbol: "m₀ … m₃", meaning: "Mass at lift-off, at the end of the lower stage, without it, and at the end of the upper stage" },
    { symbol: "γ", meaning: "Angle of the path above the horizon" },
    { symbol: "ρ, p, p₀", meaning: "Density and pressure of the air, and pressure at sea level" },
    { symbol: "μ, r, e", meaning: "Gravity of the Earth, distance from its middle, and stretch of the orbit" },
  ],
  sources: [
    ["NASA SP-4029, Apollo by the Numbers: weights and ascent data of Apollo 11, used as a test", "https://www.nasa.gov/wp-content/uploads/static/history/SP-4029/Apollo_11d_Ascent_Phase.htm"],
    ["Masses and thrusts of the education rocket: Falcon 9 Block 5", "https://en.wikipedia.org/wiki/Falcon_9_Block_5"],
    ["Specific impulse of its engines: Merlin 1D", "https://en.wikipedia.org/wiki/SpaceX_Merlin"],
    ["U.S. Standard Atmosphere, 1976 (NASA)", "https://ntrs.nasa.gov/citations/19770009539"],
  ],
};

export default function Page() {
  return <LabPage path="/tools/launch-to-orbit" guide={guide}><LaunchLab /></LabPage>;
}

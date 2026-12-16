import type { Metadata } from "next";

import { LabPage, type LabGuide } from "@/components/lab-page";
import { MarsArrivalLab } from "@/components/labs/mars-arrival";

export const metadata: Metadata = { title: "Mars arrival", description: "Choose where to aim, then decide how to slow down: one large engine burn, or a small one followed by months of skimming the atmosphere." };

const guide: LabGuide = {
  title: "Mars arrival",
  lead: "Choose where to aim, then decide how to slow down: one large engine burn, or a small one followed by months of skimming the atmosphere.",
  intro: "Aiming and braking are separate steps. Aiming sets how close the spacecraft passes. Braking sets the orbit it ends up in.",
  steps: [
    { title: "Find the arrival speed", explanation: "The transfer from Earth gives the velocity relative to Mars far from the planet. Its direction sets the axes of the target plane.", equation: "v∞ = v_spacecraft − v_Mars", result: "An approach direction S and speed v∞." },
    { title: "Aim on the B-plane", explanation: "The B-plane passes through Mars’s centre at right angles to the approach. The aim point sits wider than the closest pass because gravity pulls the path inward.", equation: "|B| = r_p √(1 + 2μ/(r_p v∞²))", result: "B·T and B·R, the two target numbers navigators use." },
    { title: "Pick the inclination", explanation: "The angle of the aim point around Mars sets the orbit’s tilt. The tilt can never be smaller than the approach latitude.", equation: "cos i = cos δ cos θ", result: "Two possible aim points, one passing north and one south." },
    { title: "Skim the atmosphere", explanation: "Each pass through the thin upper air removes a little energy, which lowers the far side of the orbit. An exponential atmosphere supplies the density.", equation: "Δε = −∮ ½ ρ (C_d A/m) v³ dt", result: "Orbit height, period and heating for every pass." },
    { title: "Compare the two plans", explanation: "The engine-only plan brakes straight into the final orbit. The aerobraking plan adds a small capture burn and the burns that enter and leave the atmosphere.", result: "Fuel saved against time spent." },
  ],
  symbols: [
    { symbol: "v∞", meaning: "Speed relative to Mars, far from it (km/s)" },
    { symbol: "B", meaning: "Aim-point offset from Mars’s centre (km)" },
    { symbol: "T, R", meaning: "B-plane axes. T is parallel to Mars’s equator, R points south of it" },
    { symbol: "θ, δ", meaning: "Aim-point angle and latitude of the approach direction" },
    { symbol: "ρ", meaning: "Atmospheric density (kg/m³)" },
    { symbol: "C_d A/m", meaning: "Drag area per unit mass (m²/kg)" },
  ],
  sources: [
    ["NASA Mars Reconnaissance Orbiter", "https://science.nasa.gov/mission/mars-reconnaissance-orbiter/"],
    ["NASA Mars fact sheet", "https://nssdc.gsfc.nasa.gov/planetary/factsheet/marsfact.html"],
    ["NAIF planetary orientation", "https://naif.jpl.nasa.gov/pub/naif/toolkit_docs/C/req/pck.html"],
  ],
};

export default function Page() {
  return <LabPage guide={guide}><MarsArrivalLab /></LabPage>;
}

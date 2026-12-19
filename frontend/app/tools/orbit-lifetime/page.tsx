import type { Metadata } from "next";

import { LabPage, type LabGuide } from "@/components/lab-page";
import { OrbitLifetimeLab } from "@/components/labs/orbit-lifetime";

export const metadata: Metadata = { title: "Orbit lifetime and disposal", description: "Predict how long atmospheric drag keeps a satellite in low Earth orbit, check the 5- and 25-year disposal rules and size the burn that meets them." };

const guide: LabGuide = {
  title: "Orbit lifetime and disposal",
  lead: "Predict how long atmospheric drag keeps a satellite in low Earth orbit, check the 5- and 25-year disposal rules and size the burn that meets them.",
  intro: "A satellite in low orbit must leave it after its mission. Regulators require re-entry within a set time; mission designers must show how. This lab follows the decay under drag and finds the smallest perigee-lowering burn that complies.",
  steps: [
    { title: "Model the atmosphere", explanation: "Density falls roughly exponentially with altitude. Vallado’s table gives a base density and scale height for each altitude band. One factor scales it for solar activity.", equation: "ρ(h) = k ρ₀ exp(−(h − h₀) / H)", result: "Density between 0 and 1000 km." },
    { title: "Drag on the satellite", explanation: "Drag acts against the velocity. Its size depends on the ballistic coefficient: heavy, compact satellites lose less speed per orbit.", equation: "a_D = −½ ρ (C_D A / m) v² v̂", result: "Deceleration at every point of the orbit." },
    { title: "Average over one orbit", explanation: "Gauss’s equations give how drag changes the semi-major axis and eccentricity. Averaging over one revolution removes the fast motion, so decades can be integrated in seconds.", equation: "ȧ = 2a²v a_D / μ\nė = 2(e + cos ν) a_D / v\n⟨f⟩ = (1/2π)∮ f (1 − e cos E) dE", result: "Slow rates of change for a and e." },
    { title: "Integrate until re-entry", explanation: "The averaged equations run until the perigee drops below 120 km, after which the satellite comes down within hours.", equation: "r_p = a(1 − e) − R_⊕ < 120 km", result: "Natural lifetime and approximate re-entry date." },
    { title: "Check the rules", explanation: "The US FCC requires low-orbit satellites to leave within five years of mission end. The IADC guideline allows 25 years.", result: "Pass or fail for each rule." },
    { title: "Size the disposal burn", explanation: "A burn against the velocity at apogee lowers the perigee. A root search finds the highest perigee that still re-enters in time, which gives the smallest burn.", equation: "Δv = v_a(r_p) − v_a(r_p′)\nm_p = m (1 − e^(−Δv / I_sp g₀))", result: "Burn size and propellant." },
  ],
  symbols: [
    { symbol: "ρ₀, h₀, H", meaning: "Base density, base altitude and scale height of a band" },
    { symbol: "k", meaning: "Solar activity factor" },
    { symbol: "C_D A / m", meaning: "Drag coefficient times area over mass (1 / ballistic coefficient)" },
    { symbol: "a, e, ν, E", meaning: "Semi-major axis, eccentricity, true and eccentric anomaly" },
    { symbol: "r_p, v_a", meaning: "Perigee radius and speed at apogee" },
  ],
  sources: [
    ["Vallado (2013) exponential atmosphere constants, SatelliteToolbox", "https://github.com/JuliaSpace/SatelliteToolboxAtmosphericModels.jl/blob/main/src/exponential/constants.jl"],
    ["FCC Second Report and Order on space debris, FCC 22-74 (2022)", "https://docs.fcc.gov/public/attachments/FCC-22-74A1.pdf"],
    ["Inter-Agency Space Debris Coordination Committee", "https://en.wikipedia.org/wiki/Inter-Agency_Space_Debris_Coordination_Committee"],
    ["Orbital decay", "https://en.wikipedia.org/wiki/Orbital_decay"],
  ],
};

export default function Page() {
  return <LabPage guide={guide}><OrbitLifetimeLab /></LabPage>;
}

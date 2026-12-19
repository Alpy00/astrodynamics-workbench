import type { Metadata } from "next";

import { LabPage, type LabGuide } from "@/components/lab-page";
import { LunarMissionLab } from "@/components/labs/lunar-mission";

export const metadata: Metadata = { title: "Moon mission budget", description: "Join the lunar transfer and the guided landing into one Δv and mass budget, size the stages and see how payload and margin drive the launch mass." };

const guide: LabGuide = {
  title: "Moon mission budget",
  lead: "Join the lunar transfer and the guided landing into one Δv and mass budget, size the stages and see how payload and margin drive the launch mass.",
  intro: "A mission analyst’s first deliverable is the budget: how much Δv each phase needs, how much propellant that takes, and whether the result fits on the launcher. This lab runs the transfer and landing calculations of this workbench and closes the mass loop between them.",
  steps: [
    { title: "Solve the transfer", explanation: "The direct transfer is solved with Earth, Moon and Sun gravity for your departure. Its lunar orbit is inclined just enough to pass over the landing site.", equation: "i_moon = max(10°, |φ_site| + 2°)", result: "TLI, C3 and the LOI burn." },
    { title: "Add the allowances", explanation: "Correction burns during the cruise and hover time before touchdown are allowances, not computed manoeuvres. A percentage margin covers everything still uncertain.", equation: "Δv_hover = g_moon t_hover", result: "The full Δv list after TLI." },
    { title: "Size the stage", explanation: "Each stage’s inert mass is a fixed dry mass plus a tank mass proportional to its propellant. The rocket equation then gives the propellant in closed form.", equation: "R = e^(Δv / I_sp g₀)\nm_p = (R − 1)(P + D) / (1 − (R − 1) f)", result: "Propellant, tanks and wet mass." },
    { title: "Stack the stages", explanation: "With a carrier stage the lander is sized first and becomes the carrier’s payload. The carrier is dropped in lunar orbit, before descent.", equation: "P_carrier = m_wet, lander", result: "Mass the launcher must inject at TLI." },
    { title: "Close the landing loop", explanation: "The descent Δv depends on the lander’s mass through its thrust-to-weight ratio. The guided landing is re-run with the sized lander until its Δv stops changing.", result: "A budget consistent with its own landing." },
    { title: "Read the sensitivities", explanation: "Launch mass is linear in payload for a fixed budget, which gives the largest payload a given launcher can deliver. Margin compounds through the rocket equation.", equation: "m_TLI = a + b P,  P_max = (C − a) / b", result: "Payload capacity and the cost of margin." },
  ],
  symbols: [
    { symbol: "R", meaning: "Mass ratio of a stage" },
    { symbol: "P, D, f", meaning: "Stage payload, fixed dry mass and tank fraction" },
    { symbol: "I_sp, g₀", meaning: "Specific impulse and standard gravity" },
    { symbol: "C", meaning: "Launcher capacity to TLI (your input)" },
    { symbol: "φ_site", meaning: "Landing-site latitude" },
  ],
  sources: [
    ["Wilhite et al., Lunar module descent mission design (AIAA 2008-6939)", "https://www.ssdl1.gatech.edu/sites/default/files/ssdl-files/papers/conferencePapers/AIAA-2008-6939.pdf"],
    ["Parker and Anderson, Low-Energy Lunar Trajectory Design (2014)", "https://doi.org/10.1002/9781118855065"],
    ["Tsiolkovsky rocket equation", "https://en.wikipedia.org/wiki/Tsiolkovsky_rocket_equation"],
    ["Multistage rocket", "https://en.wikipedia.org/wiki/Multistage_rocket"],
  ],
};

export default function Page() {
  return <LabPage guide={guide}><LunarMissionLab /></LabPage>;
}

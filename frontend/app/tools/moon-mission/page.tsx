import { LabPage, type LabGuide } from "@/components/lab-page";
import { LunarMissionLab } from "@/components/labs/lunar-mission";
import { moduleMetadata } from "@/lib/labs";
import { tex } from "@/lib/tex";

export const metadata = moduleMetadata("/tools/moon-mission");

const guide: LabGuide = {
  lead: "Join the lunar transfer and the guided landing into one Δv and mass budget, size the stages and see how payload and margin drive the launch mass.",
  intro: "A mission analyst’s first deliverable is the budget: how much Δv each phase needs, how much propellant that takes, and whether the result fits on the launcher. This lab runs the transfer and landing calculations of Trajectarium and closes the mass loop between them.",
  steps: [
    { title: "Solve the transfer", explanation: "The direct transfer is solved with Earth, Moon and Sun gravity for your departure. Its lunar orbit is inclined just enough to pass over the landing site.", equation: [tex`i_{\text{Moon}} = \min\left(90^\circ,\ \max(10^\circ,\ |\varphi_{\text{site}}| + 2^\circ)\right)`], result: "TLI, C3 and the LOI burn." },
    { title: "Add the allowances", explanation: "Correction burns during the cruise and hover time before touchdown are allowances, not computed manoeuvres. A percentage margin covers everything still uncertain.", equation: [tex`\Delta v_{\text{hover}} = g_{\text{Moon}}\,t_{\text{hover}}`], result: "The full Δv list after TLI." },
    { title: "Size the stage", explanation: "Each stage’s inert mass is a fixed dry mass plus a tank mass proportional to its propellant. The rocket equation then gives the propellant in closed form.", equation: [tex`R = e^{\Delta v/(\Isp\,g_0)}`, tex`m_p = \frac{(R - 1)(P + D)}{1 - (R - 1)\,f}`], result: "Propellant, tanks and wet mass." },
    { title: "Stack the stages", explanation: "With a carrier stage the lander is sized first and becomes the carrier’s payload. The carrier is dropped in lunar orbit, before descent.", equation: [tex`P_{\text{carrier}} = m_{\text{wet, lander}}`], result: "Mass the launcher must inject at TLI." },
    { title: "Close the landing loop", explanation: "The descent Δv depends on the lander’s mass through its thrust-to-weight ratio. The guided landing is re-run with the sized lander until its Δv stops changing.", result: "A budget consistent with its own landing." },
    { title: "Read the sensitivities", explanation: "Launch mass is linear in payload for a fixed budget, which gives the largest payload a given launcher can deliver. Margin compounds through the rocket equation.", equation: [tex`m_{\text{TLI}} = a + b\,P`, tex`P_{\max} = \frac{C - a}{b}`], result: "Payload capacity and the cost of margin." },
  ],
  symbols: [
    { symbol: tex`$R$`, meaning: "Mass ratio of a stage" },
    { symbol: tex`$P$, $D$, $f$`, meaning: "Stage payload, fixed dry mass and tank fraction" },
    { symbol: tex`$\Isp$, $g_0$`, meaning: "Specific impulse and standard gravity" },
    { symbol: tex`$C$`, meaning: "Launcher capacity to TLI (your input)" },
    { symbol: tex`$\varphi_{\text{site}}$`, meaning: "Landing-site latitude" },
  ],
  sources: [
    ["Wilhite et al., Lunar module descent mission design (AIAA 2008-6939)", "https://www.ssdl1.gatech.edu/sites/default/files/ssdl-files/papers/conferencePapers/AIAA-2008-6939.pdf"],
    ["Parker and Anderson, Low-Energy Lunar Trajectory Design (2014)", "https://doi.org/10.1002/9781118855065"],
    ["Tsiolkovsky rocket equation", "https://en.wikipedia.org/wiki/Tsiolkovsky_rocket_equation"],
    ["Multistage rocket", "https://en.wikipedia.org/wiki/Multistage_rocket"],
  ],
};

export default function Page() {
  return <LabPage path="/tools/moon-mission" guide={guide}><LunarMissionLab /></LabPage>;
}

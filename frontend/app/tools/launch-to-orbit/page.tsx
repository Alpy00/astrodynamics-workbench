import { LabPage, type LabGuide } from "@/components/lab-page";
import { LaunchLab } from "@/components/labs/launch";
import { moduleMetadata } from "@/lib/labs";
import { tex } from "@/lib/tex";

export const metadata = moduleMetadata("/tools/launch-to-orbit");

const guide: LabGuide = {
  lead: "Fly the rocket step by step, from the ground until it is as fast as an orbit needs. After one small lean it always points along its own path.",
  intro: "To stay up, a rocket must move sideways at almost 8 km/s. Climbing straight up spends the propellant on height, and height alone does not last.",
  steps: [
    { title: "Add up the forces", explanation: "The engine pushes along the rocket. Gravity pulls down, and the air pushes back. The mass falls with every second.", equation: [tex`m\,\frac{\dd\bm{v}}{\dd t} = \bm{T} + \bm{D} + m\,\bm{g}`, tex`\frac{\dd m}{\dd t} = -\frac{T_{\text{vac}}}{g_0\,\Isp}`], result: "Four numbers describe the flight: height, distance, speed upward and speed sideways." },
    { title: "Lean once", explanation: "For ten seconds the rocket tips over by the lean angle. After that it follows its own motion through the air, and gravity bends the path further.", equation: [tex`\frac{\dd\gamma}{\dd t} = -\left(\frac{g}{v} - \frac{v}{r}\right)\cos\gamma`], result: tex`$\gamma$ is the angle above the horizon. The bend is strongest while the rocket is slow.` },
    { title: "Let the air work", explanation: tex`Air pushes back with the flight pressure $q$. It also presses on the engine opening, so the lower stage pushes less near the ground.`, equation: [tex`q = \frac{1}{2}\,\rho\,v^2`, tex`T = T_{\text{vac}} - (T_{\text{vac}} - T_{\text{sea}})\,\frac{p}{p_0}`], result: tex`Max Q is the moment when $q$ is largest.` },
    { title: "Drop the empty stage", explanation: "When the lower tanks are empty, their mass is taken away once. The upper stage then pushes a much lighter rocket.", equation: [tex`\Delta v = g_0\,I_1\ln\frac{m_0}{m_1} + g_0\,I_2\ln\frac{m_2}{m_3}`], result: "Without gravity and air the program gives exactly this number." },
    { title: "Is it an orbit?", explanation: "The engine stops at the speed of a circular orbit. The Kepler path from there shows the lowest point. It must lie above 150 km.", equation: [tex`v^2 = \frac{\mu}{r}`, tex`r_{\text{low}} = a\,(1 - e)`], result: "If the lowest point is inside the Earth, the rocket falls back." },
  ],
  symbols: [
    { symbol: tex`$\bm{T}$, $\bm{D}$`, meaning: "Push of the engine and drag of the air (N)" },
    { symbol: tex`$\Isp$`, meaning: "Specific impulse: how well the engine uses propellant (s)" },
    { symbol: tex`$m_0$ … $m_3$`, meaning: "Mass at lift-off, at the end of the lower stage, without it, and at the end of the upper stage" },
    { symbol: tex`$\gamma$`, meaning: "Angle of the path above the horizon" },
    { symbol: tex`$\rho$, $p$, $p_0$`, meaning: "Density and pressure of the air, and pressure at sea level" },
    { symbol: tex`$\mu$, $r$, $a$, $e$`, meaning: "Gravity of the Earth, distance from its middle, size and stretch of the orbit" },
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

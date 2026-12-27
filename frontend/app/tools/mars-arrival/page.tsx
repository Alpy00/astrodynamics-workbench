import { LabPage, type LabGuide } from "@/components/lab-page";
import { MarsArrivalLab } from "@/components/labs/mars-arrival";
import { moduleMetadata } from "@/lib/labs";
import { tex } from "@/lib/tex";

export const metadata = moduleMetadata("/tools/mars-arrival");

const guide: LabGuide = {
  lead: "Choose where to aim, then decide how to slow down: one large engine burn, or a small one followed by months of skimming the atmosphere.",
  intro: "Aiming and braking are separate steps. Aiming sets how close the spacecraft passes. Braking sets the orbit it ends up in.",
  steps: [
    { title: "Find the arrival speed", explanation: "The transfer from Earth gives the velocity relative to Mars far from the planet. Its direction sets the axes of the target plane.", equation: [tex`\bm{v}_\infty = \bm{v}_{\text{spacecraft}} - \bm{v}_{\text{Mars}}`], result: tex`An approach direction $\bm{S}$ and speed $v_\infty$.` },
    { title: "Aim on the B-plane", explanation: "The B-plane passes through Mars’s centre at right angles to the approach. The aim point sits wider than the closest pass because gravity pulls the path inward.", equation: [tex`|\bm{B}| = r_p\sqrt{1 + \frac{2\mu}{r_p\,v_\infty^2}}`], result: tex`$\bm{B}\cdot\bm{T}$ and $\bm{B}\cdot\bm{R}$, the two target numbers navigators use.` },
    { title: "Pick the inclination", explanation: "The angle of the aim point around Mars sets the orbit’s tilt. The tilt can never be smaller than the approach latitude.", equation: [tex`\cos i = \cos\delta\,\cos\theta`], result: "Two possible aim points, one passing north and one south." },
    { title: "Skim the atmosphere", explanation: "Each pass through the thin upper air removes a little energy, which lowers the far side of the orbit. An exponential atmosphere supplies the density.", equation: [tex`\Delta\varepsilon = -\oint\frac{1}{2}\,\rho\,\frac{C_d\,A}{m}\,v^3\,\dd t`], result: "Orbit height, period and heating for every pass." },
    { title: "Compare the two plans", explanation: "The engine-only plan brakes straight into the final orbit. The aerobraking plan adds a small capture burn and the burns that enter and leave the atmosphere.", result: "Fuel saved against time spent." },
  ],
  symbols: [
    { symbol: tex`$v_\infty$`, meaning: "Speed relative to Mars, far from it (km/s)" },
    { symbol: tex`$\bm{B}$`, meaning: "Aim-point offset from Mars’s centre (km)" },
    { symbol: tex`$\bm{T}$, $\bm{R}$`, meaning: tex`B-plane axes. $\bm{T}$ is parallel to Mars’s equator, $\bm{R}$ points south of it` },
    { symbol: tex`$\theta$, $\delta$`, meaning: "Aim-point angle and latitude of the approach direction" },
    { symbol: tex`$\rho$`, meaning: "Atmospheric density (kg/m³)" },
    { symbol: tex`$C_d\,A/m$`, meaning: "Drag area per unit mass (m²/kg)" },
  ],
  sources: [
    ["NASA Mars Reconnaissance Orbiter", "https://science.nasa.gov/mission/mars-reconnaissance-orbiter/"],
    ["NASA Mars fact sheet", "https://nssdc.gsfc.nasa.gov/planetary/factsheet/marsfact.html"],
    ["NAIF planetary orientation", "https://naif.jpl.nasa.gov/pub/naif/toolkit_docs/C/req/pck.html"],
  ],
};

export default function Page() {
  return <LabPage path="/tools/mars-arrival" guide={guide}><MarsArrivalLab /></LabPage>;
}

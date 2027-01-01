import { LabPage, type LabGuide } from "@/components/lab-page";
import { DispersionLab } from "@/components/labs/dispersion";
import { moduleMetadata } from "@/lib/labs";
import { tex } from "@/lib/tex";

export const metadata = moduleMetadata("/tools/dispersion");

const guide: LabGuide = {
  lead: "No launch is perfect. Fly many slightly wrong spacecraft to Mars, correct their course twice, and see how many arrive where you wanted.",
  intro: "One planned transfer is repeated many times with random errors. The spread of outcomes shows how much correction the mission needs.",
  steps: [
    { title: "Start with a launch error", explanation: "Give every spacecraft a small random velocity error at departure. Over months, a few metres per second grows into a very large miss.", equation: [tex`\bm{v} = \bm{v}_{\text{planned}} + \mathcal{N}(0,\ \sigma^2)`], result: "A cloud of slightly different departures." },
    { title: "Fly each one to Mars", explanation: "Move every sample along its own orbit around the Sun. No shortcut assumes the errors stay small.", equation: [tex`\ddot{\bm{r}} = -\frac{\mu\,\bm{r}}{|\bm{r}|^3}`], result: "The distance from the planned path on every day." },
    { title: "Correct the course", explanation: "Tracking gives an imperfect estimate of position and velocity. From it, compute the burn that returns the spacecraft to the planned arrival point.", equation: [tex`\Delta\bm{v} = -\mathbf{\Phi}_{rv}^{-1}\,\delta\bm{r}_{\text{arrival}}`], result: "A correction for each spacecraft, with its own execution error." },
    { title: "Correct again near Mars", explanation: "The second burn removes what the first one left. So late, each kilometre costs far more speed, but little is left to correct. Tracking errors still limit the result.", result: "The final spread on arrival." },
    { title: "Read the target plot", explanation: "Project each miss onto the B-plane and convert it to closest-approach altitude. Count how many are in the corridor and how many hit the planet.", equation: [tex`|\bm{B}| \;\to\; r_p - R_{\text{Mars}}`], result: "Corridor success, impact risk and the fuel to carry." },
  ],
  symbols: [
    { symbol: tex`$\sigma$`, meaning: tex`Standard deviation. About 68% of errors are within one $\sigma$` },
    { symbol: tex`$\mathbf{\Phi}_{rv}$`, meaning: "How a velocity change now moves the arrival position" },
    { symbol: tex`$\bm{B}$`, meaning: "Arrival offset from Mars’s centre in the target plane (km)" },
    { symbol: "99%", meaning: "Level that 99 of 100 samples stay below" },
    { symbol: tex`$R_{\text{Mars}}$`, meaning: "Mars mean radius (km)" },
  ],
  sources: [
    ["NASA interplanetary trajectories", "https://science.nasa.gov/learn/basics-of-space-flight/chapter4-1/"],
    ["Monte Carlo method", "https://en.wikipedia.org/wiki/Monte_Carlo_method"],
    ["NASA Mars fact sheet", "https://nssdc.gsfc.nasa.gov/planetary/factsheet/marsfact.html"],
  ],
};

export default function Page() {
  return <LabPage path="/tools/dispersion" guide={guide}><DispersionLab /></LabPage>;
}

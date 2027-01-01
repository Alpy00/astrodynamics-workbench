import { Suspense } from "react";

import { LabPage, type LabGuide } from "@/components/lab-page";
import { LandingSimulator } from "@/components/labs/landing-simulator";
import { moduleMetadata } from "@/lib/labs";
import { tex } from "@/lib/tex";

export const metadata = moduleMetadata("/tools/landing-simulator");

const guide: LabGuide = {
  lead: "The lander flies in one vertical plane over a round Moon with real lunar gravity, a throttled engine and a mass that falls as fuel burns. The scientific core computes the motion in short stretches from your controls; the page only draws it.",
  intro: "Each stretch takes the complete state and your controls, and returns where the lander is a moment later.",
  steps: [
    { title: "Add up the pulls", explanation: "Gravity pulls down. Moving sideways fast makes the ground curve away, which feels like less weight. The engine pushes along the lander’s axis.", equation: [tex`\dot{w} = \frac{u^2}{r} - \frac{\mu}{r^2} + \frac{T}{m}\cos\varphi`, tex`\dot{u} = -\frac{u\,w}{r} + \frac{T}{m}\sin\varphi`], result: "How the speed changes at this instant." },
    { title: "Burn the fuel", explanation: "Every newton of thrust costs mass. As the lander gets lighter, the same thrust pushes harder.", equation: [tex`\dot{m} = -\frac{T}{\Isp\,g_0}`], result: "Fuel left and the growing engine strength." },
    { title: "Step forward", explanation: "A fourth-order Runge–Kutta method advances the state in steps of 0.02 seconds. The moment of touchdown is found inside the last step.", equation: [tex`\bm{x}(t + h) = \bm{x}(t) + \frac{h}{6}\left(\bm{k}_1 + 2\bm{k}_2 + 2\bm{k}_3 + \bm{k}_4\right)`], result: "Positions every 0.1 seconds for the drawing." },
    { title: "How the autopilot thinks", explanation: "It asks for the steady change of push that reaches a gate beside the pad at the right speed, and picks the arrival time that needs the least thrust. A gentler rule handles the last 100 metres.", equation: [tex`\bm{a} = \frac{6\,(\bm{r}_f - \bm{r} - \bm{v}\,t_{\text{go}})}{t_{\text{go}}^2} - \frac{2\,(\bm{v}_f - \bm{v})}{t_{\text{go}}} - \bm{g}`], result: "Engine setting and tilt, renewed twice a second." },
    { title: "Look for the Earth", explanation: "In the challenge near the south pole, the place of the Earth comes from the same tables as the Sun, Earth and Moon page. The angle is measured from the horizon, which drops as the lander climbs. The Earth’s centre must stand at least 1° above it, so that practically the whole disc is in view.", equation: [tex`\varepsilon = \arcsin(\hat{\bm{e}}\cdot\hat{\bm{u}}) + \arccos\frac{R}{R + h}`], result: "Seconds without a view of the Earth." },
    { title: "Judge the touchdown", explanation: "Four numbers decide: falling speed, sideways speed, tilt and slope. Up to 1.8 times a limit means damage, and more than that means a crash.", result: "The list you see after landing." },
  ],
  symbols: [
    { symbol: tex`$u$, $w$`, meaning: "Horizontal and vertical speed (km/s)" }, { symbol: tex`$r$`, meaning: "Distance from the Moon’s centre (km)" }, { symbol: tex`$\varphi$`, meaning: "Tilt of the engine axis from the vertical, positive to the right" },
    { symbol: tex`$T$, $m$`, meaning: "Thrust and total mass" }, { symbol: tex`$\Isp$, $g_0$`, meaning: "Engine efficiency (s) and standard gravity" }, { symbol: tex`$t_{\text{go}}$`, meaning: "Time left until the gate (s)" },
  ],
  limits: [
    "Motion stays in one plane. The Moon does not rotate, and its gravity is that of a perfect sphere.",
    "The ground, the pad and both landers are invented. Their masses and engines are typical values, not a real vehicle.",
    "Small jets that turn the lander use no fuel, and fuel does not slosh in the tanks.",
    "In “Land near Shackleton” the Moon is a smooth ball. The hills around the real crater would hide the Earth more often, and the ground is still the invented one.",
  ],
  sources: [
    ["Wilhite et al. (2008), lunar module descent mission design", "https://www.ssdl1.gatech.edu/sites/default/files/ssdl-files/papers/conferencePapers/AIAA-2008-6939.pdf"],
    ["D’Souza (1997), optimal guidance law for planetary landing", "https://doi.org/10.2514/6.1997-3709"],
    ["NASA Moon fact sheet", "https://nssdc.gsfc.nasa.gov/planetary/factsheet/moonfact.html"],
  ],
};

export default function Page() {
  return <LabPage path="/tools/landing-simulator" guide={guide}><Suspense fallback={<p role="status">Loading the lander…</p>}><LandingSimulator /></Suspense></LabPage>;
}

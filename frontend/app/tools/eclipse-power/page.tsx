import { LabPage, type LabGuide } from "@/components/lab-page";
import { EclipsePowerLab } from "@/components/labs/eclipse-power";
import { moduleMetadata } from "@/lib/labs";
import { tex } from "@/lib/tex";

export const metadata = moduleMetadata("/tools/eclipse-power");

const guide: LabGuide = {
  lead: "A satellite loses the Sun on almost every low orbit. Find each eclipse and check that the battery lasts until sunrise.",
  intro: "Geometry says when the Sun is visible. An energy balance then follows the battery through light and dark.",
  steps: [
    { title: "Locate the Sun", explanation: "Compute the direction and distance of the Sun at each moment, in the same axes as the orbit.", result: "A Sun vector for every sample." },
    { title: "Compare two discs", explanation: "Seen from the satellite, Earth and the Sun are two discs. When they overlap, part of the Sun is hidden. When Earth covers it completely, the satellite is in full shadow.", equation: [tex`\theta_{\text{Sun}} = \arcsin\frac{R_{\text{Sun}}}{d_{\text{Sun}}}`, tex`\theta_{\text{Earth}} = \arcsin\frac{R_{\text{Earth}}}{r}`], result: "The visible fraction of the Sun, from 0 to 1." },
    { title: "Generate power", explanation: "Sunlight, array area and efficiency set the power. Panels that follow the Sun always face it. Fixed ones lose power with the angle.", equation: [tex`P = S\,A\,\eta\,f\cos\alpha`], result: "Solar power at each moment." },
    { title: "Follow the battery", explanation: "Extra power charges the battery, with some loss. A shortfall drains it. Charge stays between empty and full.", equation: [tex`\frac{\dd E}{\dd t} = \eta_c\,(P - P_{\text{load}})\quad\text{when charging}`], result: "Lowest charge and any energy the load did not get." },
    { title: "Size the panels and the battery", explanation: "Scale the panels until the energy stored in sunlight equals the energy used in the dark. The battery then covers the deepest dip without going below the chosen limit.", equation: [tex`\oint\left(\eta_c\,P^+ - P^-\right)\dd t = 0`, tex`E_{\text{battery}} = \frac{\text{deepest dip}}{\text{allowed depth}}`], result: "The smallest sizes that work on this date, without margin." },
    { title: "Look at a whole year", explanation: "Earth’s bulge slowly turns the orbit, so the Sun angle keeps changing. High angles can mean weeks without any eclipse.", equation: [tex`\sin\beta = \hat{\bm{s}}\cdot\hat{\bm{h}}`], result: "The seasons with the longest eclipses." },
  ],
  symbols: [
    { symbol: tex`$\beta$`, meaning: "Angle between the Sun and the orbit plane" },
    { symbol: tex`$f$`, meaning: "Visible fraction of the Sun" },
    { symbol: tex`$S$`, meaning: "Solar flux at the satellite’s distance from the Sun (W/m²)" },
    { symbol: tex`$\eta$, $\eta_c$`, meaning: "Array and charging efficiency" },
    { symbol: tex`$\alpha$`, meaning: "Angle between the panel and the Sun" },
    { symbol: tex`$\hat{\bm{s}}$, $\hat{\bm{h}}$`, meaning: "Directions to the Sun and normal to the orbit" },
  ],
  sources: [
    ["NASA small spacecraft power", "https://www.nasa.gov/smallsat-institute/sst-soa/power-subsystems/"],
    ["Astropy Sun position", "https://docs.astropy.org/en/stable/coordinates/solarsystem.html"],
  ],
};

export default function Page() {
  return <LabPage path="/tools/eclipse-power" guide={guide}><EclipsePowerLab /></LabPage>;
}

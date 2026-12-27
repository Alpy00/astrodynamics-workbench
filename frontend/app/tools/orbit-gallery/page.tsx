import { LabPage, type LabGuide } from "@/components/lab-page";
import { OrbitGallery } from "@/components/labs/orbit-gallery";
import { moduleMetadata } from "@/lib/labs";
import { tex } from "@/lib/tex";

export const metadata = moduleMetadata("/tools/orbit-gallery");

const guide: LabGuide = {
  lead: tex`Orbits near the Earth use point-mass gravity plus the Earth’s equatorial bulge ($J_2$). Orbits near the Moon add the Earth’s gravity. The five orbits that belong to neither world alone are periodic solutions of the circular restricted three-body problem.`,
  intro: "A special orbit is one where a slow disturbance cancels, or is put to work. The steps show which condition fixes each family.",
  steps: [
    { title: "Let the bulge turn the orbit", explanation: "The Earth is 21 km wider at the equator. Averaged over a lap, that extra mass turns the orbital plane and slides the lowest point along the orbit.", equation: [tex`\dot{\Omega} = -\frac{3}{2}\,J_2\,n\left(\frac{R}{p}\right)^2\cos i`, tex`\dot{\omega} = \frac{3}{4}\,J_2\,n\left(\frac{R}{p}\right)^2(5\cos^2 i - 1)`], result: "Two drift rates in radians per second, shown as degrees over a year." },
    { title: "Keep pace with the Sun", explanation: "A Sun-synchronous orbit asks the plane to turn once per year. The equation above then gives one inclination for each size, slightly more than 90°.", equation: [tex`\dot{\Omega} = \frac{2\pi}{365.2422\ \text{days}}`], result: "About 98° for the usual heights." },
    { title: "Freeze the lowest point", explanation: "The drift of the lowest point vanishes where the bracket is zero. That angle depends on nothing else, which is why Molniya and Tundra share it.", equation: [tex`5\cos^2 i = 1 \;\Rightarrow\; i = 63.43^\circ`], result: "A high point that stays over the north." },
    { title: "Close the path on the ground", explanation: "For orbits that repeat every day, the size is solved so that the orbit’s phase and the Earth’s spin line up again, with the drift included.", equation: [tex`k\ \text{laps of}\ (M + \omega) = 1\ \text{turn of the Earth,}\allowbreak\ \text{seen from the node}`], result: "The exact size of the navigation, geostationary, Molniya, Tundra and quasi-zenith orbits." },
    { title: "Balance the Earth’s pull at the Moon", explanation: "High lunar orbits are stretched and squeezed by the Earth. With the low point at 90° and a matching inclination, the averaged change of shape is zero. The page integrates that orbit and a twin turned by 45°.", equation: [tex`\ddot{\bm{r}} = -\frac{\mu_M\,\bm{r}}{r^3} + \mu_E\left[\frac{\bm{r}_E - \bm{r}}{|\bm{r}_E - \bm{r}|^3} - \frac{\bm{r}_E}{r_E^3}\right]`], result: "Lowest height over 120 days for both." },
    { title: "Solve for closed paths between two worlds", explanation: "In the frame that turns with the Earth and the Moon, a guess is corrected with the state-transition matrix until the path returns to where it began.", equation: [tex`\ddot{x} - 2\dot{y} = \frac{\partial U}{\partial x}`, tex`\ddot{y} + 2\dot{x} = \frac{\partial U}{\partial y}`, tex`\ddot{z} = \frac{\partial U}{\partial z}`, tex`\delta\bm{x}_0 = -(\mathbf{\Phi} - \mathbf{I})^{-1}\,(\bm{x}(T) - \bm{x}_0)`], result: "Halo, distant retrograde, figure-of-eight and triangle orbits." },
    { title: "Measure how touchy it is", explanation: "The transition matrix over one lap tells how small errors grow. Its largest eigenvalue is the growth factor per lap.", equation: [tex`\text{growth} = \max\left|\operatorname{eig}\,\mathbf{\Phi}(T,\ 0)\right|`], result: "1 means calm. Hundreds mean constant corrections." },
  ],
  symbols: [
    { symbol: tex`$\Omega$, $\omega$, $i$`, meaning: "Node direction, place of the lowest point, inclination" }, { symbol: tex`$n$, $p$`, meaning: "Mean motion (rad/s) and semi-latus rectum (km)" },
    { symbol: tex`$J_2$, $R$`, meaning: "Earth’s bulge coefficient and equatorial radius (6378.137 km)" }, { symbol: tex`$\mu_E$, $\mu_M$`, meaning: "Gravitational parameters of the Earth and the Moon (km³/s²)" },
    { symbol: tex`$U$`, meaning: "Combined potential of gravity and rotation" }, { symbol: tex`$\mathbf{\Phi}$`, meaning: "State-transition matrix" },
  ],
  limits: [
    tex`The yearly drift uses averaged first-order $J_2$ rates. Drag, sunlight pressure and higher gravity terms are left out.`,
    "The Moon moves on a circle of 384,400 km in the gallery. The real distance varies by about 6% either way.",
    "Real satellites burn fuel to hold these orbits. The gallery shows the path before any correction.",
  ],
  sources: [
    ["ESA, types of orbits", "https://www.esa.int/Enabling_Support/Space_Transportation/Types_of_orbits"],
    ["JPL three-body periodic orbits", "https://ssd.jpl.nasa.gov/tools/periodic_orbits.html"],
    ["Ely (2005), frozen lunar orbits", "https://doi.org/10.1007/BF03546355"],
    ["MIT, gravitational perturbations", "https://ocw.mit.edu/courses/16-346-astrodynamics-fall-2008/resources/lec_30/"],
  ],
};

export default function Page() {
  return <LabPage path="/tools/orbit-gallery" guide={guide}><OrbitGallery /></LabPage>;
}

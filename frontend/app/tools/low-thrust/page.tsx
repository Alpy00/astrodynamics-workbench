import { LabPage, type LabGuide } from "@/components/lab-page";
import { LowThrustLab } from "@/components/labs/low-thrust";
import { moduleMetadata } from "@/lib/labs";
import { tex } from "@/lib/tex";

export const metadata = moduleMetadata("/tools/low-thrust");

const guide: LabGuide = {
  lead: "An ion engine pushes gently for months. Find when to thrust and when to coast so the least propellant reaches Mars.",
  intro: "The flight is cut into equal segments. An optimizer sets the thrust in each one until the path closes with the least propellant.",
  steps: [
    { title: "Cut the flight into segments", explanation: "Continuous thrust in each segment is replaced by one small velocity change at its middle. Between them the spacecraft follows an ordinary orbit around the Sun. This is called the Sims-Flanagan method.", equation: [tex`\bm{v}_k^{+} = \bm{v}_k^{-} + \Delta\bm{v}_k\quad\text{in the middle of segment}\ k`], result: "A path the optimizer can adjust piece by piece." },
    { title: "Limit each push", explanation: "The engine can only do so much in one segment. A lighter spacecraft gets more out of the same thrust.", equation: [tex`\Delta v_{\max} = \frac{T\,\Delta t}{m}`], result: "An upper limit for every segment." },
    { title: "Track the mass", explanation: "Every push burns propellant. A higher specific impulse burns less for the same velocity change.", equation: [tex`m_2 = m_1\exp\left(-\frac{\Delta v}{g_0\,\Isp}\right)`], result: "Spacecraft mass along the whole flight." },
    { title: "Make both halves meet", explanation: "One half is flown forward from Earth, the other backward from Mars. Position and velocity must agree in the middle.", equation: [tex`[\bm{r},\ \bm{v}]_{\text{forward}} = [\bm{r},\ \bm{v}]_{\text{backward}}`], result: "A complete path that matches Mars’s position and speed on arrival." },
    { title: "Use the least propellant", explanation: "A gradient-based optimizer (SLSQP) lowers the total push while keeping the path closed. It finds a local optimum, so another solution may be slightly better.", equation: [tex`\text{minimize}\ \sum_k|\Delta\bm{v}_k|`], result: "The thrust and coast schedule shown above." },
  ],
  symbols: [
    { symbol: tex`$T$`, meaning: "Engine thrust (N)" },
    { symbol: tex`$\Isp$`, meaning: "Specific impulse, the engine’s propellant efficiency (s)" },
    { symbol: tex`$g_0$`, meaning: "Standard gravity, 9.80665 m/s²" },
    { symbol: tex`$m$`, meaning: "Spacecraft mass including propellant (kg)" },
    { symbol: tex`$\bm{r}$, $\bm{v}$`, meaning: "Position (km) and velocity (km/s) around the Sun" },
  ],
  sources: [
    ["ESA pykep, Sims-Flanagan legs", "https://esa.github.io/pykep/"],
    ["SciPy SLSQP", "https://docs.scipy.org/doc/scipy/reference/optimize.minimize-slsqp.html"],
    ["Astropy ephemerides", "https://docs.astropy.org/en/stable/coordinates/solarsystem.html"],
  ],
};

export default function Page() {
  return <LabPage path="/tools/low-thrust" guide={guide}><LowThrustLab /></LabPage>;
}

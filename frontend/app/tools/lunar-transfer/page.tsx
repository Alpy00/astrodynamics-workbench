import { LabPage, type LabGuide } from "@/components/lab-page";
import { LunarTransferLab } from "@/components/labs/lunar-transfer";
import { moduleMetadata } from "@/lib/labs";
import { tex } from "@/lib/tex";

export const metadata = moduleMetadata("/tools/lunar-transfer");

const guide: LabGuide = {
  lead: "Design a fast direct transfer and a low-energy ballistic transfer to the same lunar orbit, then compare their burns, flight times and sensitivity.",
  intro: "Both routes start with the same burn from a low parking orbit and end with a braking burn into a circular lunar orbit. The direct route takes a few days. The low-energy route goes about four times farther than the Moon, lets the Sun’s pull reshape the orbit, and returns months later moving almost with the Moon.",
  steps: [
    { title: "Write down the forces", explanation: "Work around Earth’s centre. The Moon and the Sun pull on the spacecraft and on Earth itself, so each adds the difference between the two. Their positions come from the ephemeris at every instant.", equation: [tex`\ddot{\bm{r}} = -\frac{\mu_\oplus\,\bm{r}}{r^3} + \sum_b\mu_b\left(\frac{\bm{d}_b}{d_b^3} - \frac{\bm{r}_b}{r_b^3}\right)`, tex`\bm{d}_b = \bm{r}_b - \bm{r} \qquad b = \text{Moon},\ \text{Sun}`], result: "A four-body model with the real Moon and Sun." },
    { title: "Leave the parking orbit", explanation: "The trans-lunar injection (TLI) burn adds speed along the circular parking orbit, so the departure point becomes perigee. Three numbers fix the departure: the parking orbit’s node, the burn point along it and the speed after the burn.", equation: [tex`v_c = \sqrt{\frac{\mu_\oplus}{r_0}}`, tex`\Delta v_{\text{TLI}} = v_0 - v_c`, tex`C_3 = v_0^2 - \frac{2\mu_\oplus}{r_0}`], result: tex`$\bm{x} = (\Omega,\ u,\ v_0)$ with the date and inclination held fixed.` },
    { title: "Survey many departures", explanation: "Fly a grid of thousands of departures, each with its own adaptive step size. When a path comes within 40,000 km of the Moon, read its Moon-centred conic: where its perilune would be and how fast it would pass.", equation: [tex`E = \frac{v^2}{2} - \frac{\mu_M}{r}`, tex`r_p = a\,(1 - e)`, tex`v_p = \sqrt{2\left(E + \frac{\mu_M}{r_{\text{target}}}\right)}`], result: "A short list of promising departures." },
    { title: "Correct with Newton’s method", explanation: "Move the departure until perilune has the right altitude and inclination and, for the direct route, the right time. Neighbouring trajectories integrated with shared steps give the Jacobian. The low-energy route has one condition fewer than unknowns, so the smallest change is taken.", equation: [tex`\bm{F}(\bm{x}) = [\,r_p - r^*,\ \ i - i^*,\ \ t_p - T\,]`, tex`\Delta\bm{x} = -\mathbf{J}^{+}\bm{F}`, tex`\mathbf{J} = \frac{\partial\bm{F}}{\partial\bm{x}}`], result: "Perilune within 50 m and 0.001°." },
    { title: "See why the long route is cheap", explanation: "At 1.5 million km the Sun’s tide is about two thirds as strong as Earth’s own pull. In the right quarter of the Sun–Earth frame it adds angular momentum, raising perigee from Earth up to the Moon’s orbit. The spacecraft then meets the Moon slowly and can even arrive already bound to it: ballistic capture.", equation: [tex`\bm{a}_{\text{tide}} \approx \frac{\mu_\odot}{d_\odot^3}\left(3\,(\bm{r}\cdot\hat{\bm{s}})\,\hat{\bm{s}} - \bm{r}\right)`, tex`\text{at}\ r = 1.5 \times 10^6\ \text{km:}\quad a_{\text{tide}} \approx 0.67\,\frac{\mu_\oplus}{r^2}`], result: "A slower arrival, so a smaller braking burn." },
    { title: "Brake into lunar orbit", explanation: "At perilune the lunar orbit insertion (LOI) burn slows the spacecraft to circular speed. The rocket equation turns that burn into propellant.", equation: [tex`\Delta v_{\text{LOI}} = v_p - \sqrt{\frac{\mu_M}{r_p}}`, tex`m_{\text{prop}} = m_0\left(1 - e^{-\Delta v/(\Isp\,g_0)}\right)`], result: "The propellant each route needs." },
  ],
  symbols: [
    { symbol: tex`$\mu_\oplus$, $\mu_M$, $\mu_\odot$`, meaning: "Gravitational parameters of Earth, Moon and Sun" },
    { symbol: tex`$\Omega$, $u$, $v_0$`, meaning: "Parking-orbit node, burn point and TLI speed" },
    { symbol: tex`$C_3$`, meaning: "Departure energy, twice the orbital energy" },
    { symbol: tex`$r_p$, $v_p$`, meaning: "Perilune radius and speed" },
    { symbol: tex`$\mathbf{J}^{+}$`, meaning: "Pseudo-inverse of the Jacobian" },
    { symbol: tex`$\Isp$, $g_0$`, meaning: "Specific impulse and standard gravity" },
  ],
  sources: [
    ["Parker & Anderson, Low-Energy Lunar Trajectory Design (2014)", "https://doi.org/10.1002/9781118855065"],
    ["Belbruno & Miller, Sun-perturbed Earth-to-Moon transfers with ballistic capture (1993)", "https://doi.org/10.2514/3.21079"],
    ["Low-energy transfer", "https://en.wikipedia.org/wiki/Low-energy_transfer"],
    ["Trans-lunar injection", "https://en.wikipedia.org/wiki/Trans-lunar_injection"],
    ["Ballistic capture", "https://en.wikipedia.org/wiki/Ballistic_capture"],
  ],
};

export default function Page() {
  return <LabPage path="/tools/lunar-transfer" guide={guide}><LunarTransferLab /></LabPage>;
}

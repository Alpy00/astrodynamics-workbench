import { LabPage, type LabGuide } from "@/components/lab-page";
import { AsteroidDeflectionLab } from "@/components/labs/asteroid-deflection";
import { moduleMetadata } from "@/lib/labs";
import { tex } from "@/lib/tex";

export const metadata = moduleMetadata("/tools/asteroid-deflection");

const guide: LabGuide = {
  lead: "Go back along the asteroid’s orbit, change its speed a little, fly forward again to the day of the hit, and measure the shift in the plane that faces the asteroid.",
  intro: "The asteroid is invented, but the motion is not. A push of a few centimetres per second is far too weak to see. It works because the asteroid needs a little longer for every lap.",
  steps: [
    { title: "Build the collision", explanation: tex`The invented orbit passes through the Earth’s real position on the day of the hit. Its size $a$ gives the speed there, its stretch $e$ and tilt $i$ give the direction.`, equation: [tex`v^2 = \mu\left(\frac{2}{r} - \frac{1}{a}\right)`, tex`r\,v_{\text{across}} = \sqrt{\mu\,a\,(1 - e^2)}`], result: "An orbit that never reaches the Earth’s distance from the Sun is refused." },
    { title: "Push it earlier", explanation: "Kepler’s equation takes the asteroid back to the moment of the push. Its speed changes along its path, and the same equation takes it forward again.", equation: [tex`\Delta a \approx \frac{2a^2\,v\,\Delta v}{\mu}`], result: "A faster asteroid gets a longer lap and comes late." },
    { title: "Measure the shift", explanation: tex`Seen from the Earth, the asteroid comes in on an almost straight line. The target plane stands at a right angle to it. The shift $b$ is how far from the middle the line goes through.`, equation: [tex`b = \left|\bm{g} - (\bm{g}\cdot\bm{S})\,\bm{S}\right|`], result: tex`$\bm{g}$ is the gap at the closest moment, $\bm{S}$ the direction of the approach.` },
    { title: "Bend the last part", explanation: "The Earth pulls the asteroid in. A line that would pass just outside the ground still ends on it. So the asteroid must be moved by more than the Earth’s radius.", equation: [tex`b^2 = r^2 + \frac{2\,\mu_E\,r}{v^2}`], result: "For a slow asteroid the dangerous ring is much larger than the Earth." },
    { title: "Hit it with a spacecraft", explanation: tex`The spacecraft brings its momentum $m\,U$. Rock thrown out backwards pushes the asteroid further. The factor $\beta$ counts both.`, equation: [tex`\Delta v = \beta\,\frac{m\,U}{M}`], result: tex`DART moved Dimorphos by 2.70 mm/s with $\beta = 3.6$. The program finds the same from the published numbers.` },
  ],
  symbols: [
    { symbol: tex`$a$, $e$, $i$`, meaning: "Size, stretch and tilt of the orbit" },
    { symbol: tex`$\mu$, $\mu_E$`, meaning: "Gravity of the Sun and of the Earth (km³/s²)" },
    { symbol: tex`$r$, $v$`, meaning: "Distance and speed, first from the Sun, then from the Earth" },
    { symbol: tex`$b$`, meaning: "Shift in the target plane (km)" },
    { symbol: tex`$M$, $m$, $U$`, meaning: "Mass of the asteroid, mass of the spacecraft and its speed at the hit" },
    { symbol: tex`$\beta$`, meaning: "Momentum the asteroid gets, divided by that of the spacecraft" },
  ],
  sources: [
    ["Cheng et al., Momentum transfer from the DART mission kinetic impact on asteroid Dimorphos, Nature (2023), used as a test", "https://doi.org/10.1038/s41586-023-05878-z"],
    ["Thomas et al., Orbital period change of Dimorphos due to the DART kinetic impact, Nature (2023)", "https://arxiv.org/abs/2303.02077"],
    ["JPL Center for Near Earth Object Studies: real asteroids and their risk", "https://cneos.jpl.nasa.gov/"],
    ["ERFA, position of the Earth", "https://github.com/liberfa/erfa"],
  ],
};

export default function Page() {
  return <LabPage path="/tools/asteroid-deflection" guide={guide}><AsteroidDeflectionLab /></LabPage>;
}

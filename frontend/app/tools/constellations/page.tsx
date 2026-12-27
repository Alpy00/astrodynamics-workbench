import { LabPage, type LabGuide } from "@/components/lab-page";
import { ConstellationsLab } from "@/components/labs/constellations";
import { moduleMetadata } from "@/lib/labs";
import { tex } from "@/lib/tex";

export const metadata = moduleMetadata("/tools/constellations");

const guide: LabGuide = {
  lead: tex`Place $T$ satellites in $P$ planes with the shift $F$, find every rise and set at one place, and repeat that for every arrangement of the same $T$ satellites and for the whole Earth.`,
  intro: "John Walker described such patterns with three whole numbers, T/P/F. The page works out how long each pattern leaves a place alone, how close its satellites come to each other, and how high they must fly to leave nobody out.",
  steps: [
    { title: "Place the satellites", explanation: tex`The planes are shared evenly around the Earth, and so are the satellites in each plane. The shift moves every plane a few steps ahead of the one before. One step is a lap divided by $T$, and a shift of $P$ steps changes nothing.`, equation: [tex`\text{node}(j) = j\cdot\frac{\text{spread}}{P}`, tex`\text{phase}(j, k) = 360^\circ\left(\frac{k}{P'} + \frac{j\,F}{T}\right)`, tex`P' = \frac{T}{P}`], result: tex`$T$ circular orbits with one height and one tilt.` },
    { title: "Find every rise and set", explanation: "A satellite is in view while it stands above your lowest angle. The Earth turns by its rotation angle, and each crossing is solved on its own.", equation: [tex`(\bm{r} - \bm{s})\cdot\hat{\bm{u}}_{\text{up}} \ge |\bm{r} - \bm{s}|\,\sin\varepsilon`], result: "Windows for each satellite, solved to about 0.01 s." },
    { title: "Join the windows", explanation: "The windows of all satellites are laid over each other and counted. Where the count is zero, the place is alone. Four or more at once are enough for satellite navigation.", equation: [tex`\text{silence} = \text{longest time with count} = 0`], result: "The strips, and the longest silence." },
    { title: "Try every arrangement", explanation: tex`$T$ satellites can be shared among as many planes as $T$ has divisors, and each number of planes has $P$ different shifts. Every one of them is tried at your place.`, equation: [tex`\text{number of arrangements} = \sum_{d\,\mid\,T} d`, tex`d = \text{every divisor of}\ T`], result: "28 arrangements for 12 satellites, 195 for 72." },
    { title: "Keep them apart", explanation: tex`Two orbits of one height cross at two points. With the angle $\beta$ between the planes, and one satellite $\Delta$ ahead of the other at the crossing, the smallest distance follows directly.`, equation: [tex`D = 2a\left|\sin\frac{\Delta}{2}\right|\cos\frac{\beta}{2}`, tex`\cos\beta = \cos^2 i + \sin^2 i\,\cos\Delta\Omega`], result: "Arrangements in which two satellites would meet are marked and never recommended." },
    { title: "Cover the whole Earth", explanation: "The loneliest point lies in the middle of the largest empty circle between the points below the satellites. That circle depends on the pattern and the tilt, but not on the height. Flying higher widens each satellite’s view until it fills the hole.", equation: [tex`a = \frac{R\cos\varepsilon}{\cos(\theta + \varepsilon)}`], result: "The height from which no place is ever alone, on a round Earth." },
  ],
  symbols: [
    { symbol: tex`$T$, $P$, $F$`, meaning: "Number of satellites, number of planes, and shift in steps" },
    { symbol: tex`$j$, $k$`, meaning: "Number of the plane, and of the satellite in it, both from 0" },
    { symbol: tex`$\bm{r}$, $\bm{s}$`, meaning: "Position of the satellite and of your place (km)" },
    { symbol: tex`$a$, $i$, $\Delta\Omega$`, meaning: "Distance from the Earth’s centre (km), tilt, and angle between two nodes" },
    { symbol: tex`$\theta$, $\varepsilon$`, meaning: "Radius of the largest empty circle, and the lowest angle" },
    { symbol: tex`$R$`, meaning: "Radius of the Earth, 6378.137 km" },
  ],
  sources: [
    ["Walker, Continuous whole-earth coverage by circular-orbit satellite patterns, RAE TR 77044 (1977)", "https://apps.dtic.mil/sti/tr/pdf/ADA044593.pdf"],
    ["Ballard, Rosette constellations of Earth satellites (1980)", "https://doi.org/10.1109/TAES.1980.308932"],
    ["Jeon and Park, Communication constellation design of minimum number of satellites (2025), used as a test", "https://arxiv.org/abs/2410.03354"],
    ["Iridium in the ns manual: height, tilt, spacing of the planes and lowest angle", "https://www.isi.edu/websites/nsnam/ns/doc/node199.html"],
    ["ESA Navipedia, Galileo architecture", "https://gssc.esa.int/navipedia/index.php/Galileo_Architecture"],
    ["ERFA Earth rotation", "https://github.com/liberfa/erfa"],
  ],
};

export default function Page() {
  return <LabPage path="/tools/constellations" guide={guide}><ConstellationsLab /></LabPage>;
}

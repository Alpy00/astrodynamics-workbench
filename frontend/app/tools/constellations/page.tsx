import { LabPage, type LabGuide } from "@/components/lab-page";
import { ConstellationsLab } from "@/components/labs/constellations";
import { moduleMetadata } from "@/lib/labs";

export const metadata = moduleMetadata("/tools/constellations");

const guide: LabGuide = {
  lead: "Place T satellites in P planes with the shift F, find every rise and set at one place, and repeat that for every arrangement of the same T satellites and for the whole Earth.",
  intro: "John Walker described such patterns with three whole numbers, T/P/F. The page works out how long each pattern leaves a place alone, how close its satellites come to each other, and how high they must fly to leave nobody out.",
  steps: [
    { title: "Place the satellites", explanation: "The planes are shared evenly around the Earth, and so are the satellites in each plane. The shift moves every plane a few steps ahead of the one before. One step is a lap divided by T, and a shift of P steps changes nothing.", equation: "node(j) = j · spread / P\nphase(j, k) = 360° · (k / P′ + j · F / T)      P′ = T / P", result: "T circular orbits with one height and one tilt." },
    { title: "Find every rise and set", explanation: "A satellite is in view while it stands above your lowest angle. The Earth turns by its rotation angle, and each crossing is solved on its own.", equation: "(r − s) · up ≥ |r − s| · sin(lowest angle)", result: "Windows for each satellite, solved to about 0.01 s." },
    { title: "Join the windows", explanation: "The windows of all satellites are laid over each other and counted. Where the count is zero, the place is alone. Four or more at once are enough for satellite navigation.", equation: "silence = longest time with count = 0", result: "The strips, and the longest silence." },
    { title: "Try every arrangement", explanation: "T satellites can be shared among as many planes as T has divisors, and each number of planes has P different shifts. Every one of them is tried at your place.", equation: "number of arrangements = sum of the divisors of T", result: "28 arrangements for 12 satellites, 195 for 72." },
    { title: "Keep them apart", explanation: "Two orbits of one height cross at two points. With the angle β between the planes, and one satellite Δ ahead of the other at the crossing, the smallest distance follows directly.", equation: "D = 2a · |sin(Δ/2)| · cos(β/2)\ncos β = cos²i + sin²i · cos ΔΩ", result: "Arrangements in which two satellites would meet are marked and never recommended." },
    { title: "Cover the whole Earth", explanation: "The loneliest point lies in the middle of the largest empty circle between the points below the satellites. That circle depends on the pattern and the tilt, but not on the height. Flying higher widens each satellite’s view until it fills the hole.", equation: "a = R · cos ε / cos(θ + ε)", result: "The height from which no place is ever alone, on a round Earth." },
  ],
  symbols: [
    { symbol: "T, P, F", meaning: "Number of satellites, number of planes, and shift in steps" },
    { symbol: "j, k", meaning: "Number of the plane, and of the satellite in it, both from 0" },
    { symbol: "r, s", meaning: "Position of the satellite and of your place (km)" },
    { symbol: "a, i, ΔΩ", meaning: "Distance from the Earth’s centre (km), tilt, and angle between two nodes" },
    { symbol: "θ, ε", meaning: "Radius of the largest empty circle, and the lowest angle" },
    { symbol: "R", meaning: "Radius of the Earth, 6378.137 km" },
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

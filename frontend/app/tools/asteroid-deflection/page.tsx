import { LabPage, type LabGuide } from "@/components/lab-page";
import { AsteroidDeflectionLab } from "@/components/labs/asteroid-deflection";
import { moduleMetadata } from "@/lib/labs";

export const metadata = moduleMetadata("/tools/asteroid-deflection");

const guide: LabGuide = {
  lead: "Go back along the asteroid’s orbit, change its speed a little, fly forward again to the day of the hit, and measure the shift in the plane that faces the asteroid.",
  intro: "The asteroid is invented, but the motion is not. A push of a few centimetres per second is far too weak to see. It works because the asteroid needs a little longer for every lap.",
  steps: [
    { title: "Build the collision", explanation: "The invented orbit passes through the Earth’s real position on the day of the hit. Its size a gives the speed there, its stretch e and tilt i give the direction.", equation: "v² = μ · (2/r − 1/a),   r · v_across = √(μ · a · (1 − e²))", result: "An orbit that never reaches the Earth’s distance from the Sun is refused." },
    { title: "Push it earlier", explanation: "Kepler’s equation takes the asteroid back to the moment of the push. Its speed changes along its path, and the same equation takes it forward again.", equation: "Δa ≈ 2 · a² · v · Δv / μ", result: "A faster asteroid gets a longer lap and comes late." },
    { title: "Measure the shift", explanation: "Seen from the Earth, the asteroid comes in on an almost straight line. The target plane stands at a right angle to it. The shift b is how far from the middle the line goes through.", equation: "b = |g − (g · S) · S|", result: "g is the gap at the closest moment, S the direction of the approach." },
    { title: "Bend the last part", explanation: "The Earth pulls the asteroid in. A line that would pass just outside the ground still ends on it. So the asteroid must be moved by more than the Earth’s radius.", equation: "b² = r² + 2 · μ_E · r / v²", result: "For a slow asteroid the dangerous ring is much larger than the Earth." },
    { title: "Hit it with a spacecraft", explanation: "The spacecraft brings its momentum m · U. Rock thrown out backwards pushes the asteroid further. The factor β counts both.", equation: "Δv = β · m · U / M", result: "DART moved Dimorphos by 2.70 mm/s with β = 3.6. The program finds the same from the published numbers." },
  ],
  symbols: [
    { symbol: "a, e, i", meaning: "Size, stretch and tilt of the orbit" },
    { symbol: "μ, μ_E", meaning: "Gravity of the Sun and of the Earth (km³/s²)" },
    { symbol: "r, v", meaning: "Distance and speed, first from the Sun, then from the Earth" },
    { symbol: "b", meaning: "Shift in the target plane (km)" },
    { symbol: "M, m, U", meaning: "Mass of the asteroid, mass of the spacecraft and its speed at the hit" },
    { symbol: "β", meaning: "Momentum the asteroid gets, divided by that of the spacecraft" },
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

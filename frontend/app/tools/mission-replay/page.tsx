import { Suspense } from "react";

import { LabPage, type LabGuide } from "@/components/lab-page";
import { MissionReplay } from "@/components/labs/mission-replay";
import { moduleMetadata } from "@/lib/labs";
import { MISSIONS } from "@/lib/missions";

export const metadata = moduleMetadata("/tools/mission-replay");

const guide: LabGuide = {
  lead: "Flights near the Moon are integrated numerically from tracked states. Tours of the planets are solved from their encounter dates. Every result is compared with a published path or number.",
  intro: "The same three questions apply to each mission: what goes in, which law moves the spacecraft, and what is left as an honest test.",
  steps: [
    { title: "Read the tracked path", explanation: "JPL Horizons publishes where the spacecraft was. A jump in the speed that gravity cannot explain marks an engine burn.", result: "A list of burns, with their size and time." },
    { title: "Coast under gravity", explanation: "Right after a burn we copy one position and one velocity. From there only the Earth, the Moon and the Sun pull, plus the Earth’s bulge.", equation: "r̈ = −μ_E r/r³ + a_J₂ + Σ μ_k [(r_k − r)/|r_k − r|³ − r_k/r_k³],  k = Moon, Sun", result: "Our own path until the next burn." },
    { title: "Measure the gap", explanation: "Subtract the tracked position at the same moments. Nothing pulls our path back to the real one, so the gap shows what the model misses.", equation: "miss(t) = |r_ours(t) − r_tracked(t)|", result: "The distance chart under the animation." },
    { title: "Apollo 11: start from printed numbers", explanation: "No tracking file exists. NASA’s mission report gives height, speed and direction after the third-stage burn, rounded. A small speed change makes the path meet the published course correction. The return is solved to meet the published entry height and angle.", result: "Rows marked “Used” are inputs. The other rows are tests." },
    { title: "Company landers: start from press releases", explanation: "ispace and Intuitive Machines published dates and orbit heights, but no tracking file. The solver searches for a path that leaves on the launch day and arrives at the published height above the Moon.", result: "For HAKUTO-R the arrival date and the farthest point are tests. For IM-1 it is the braking burn." },
    { title: "Between planets: only dates go in", explanation: "For each leg, Lambert’s problem finds the one path around the Sun that joins the two planets in the given time. A large engine burn on the way splits a leg in two; its place comes from the tracked path.", equation: "Lambert(r₁, r₂, Δt, μ_Sun) → (v₁, v₂)", result: "Speeds just before and just after each planet and each burn." },
    { title: "Work out the flyby distance", explanation: "Seen from the planet, the probe arrives and leaves with almost the same speed but in a new direction. The bend tells how close it must have passed.", equation: "sin(δ/2) = 1 / (1 + r_p v∞² / μ_planet)", result: "A distance to compare with the tracked one." },
    { title: "See where the speed comes from", explanation: "The planet’s own motion is added back after the bend. A turn in the planet’s direction of travel raises the speed around the Sun.", equation: "v_after = V_planet + R(δ) (v_before − V_planet)", result: "The jumps in the speed chart." },
    { title: "Hayabusa2: weigh the ion engine", explanation: "Take two tracked states four days apart. Let the Sun’s pull carry the first one forward and compare the speeds. The difference is what the engine added.", equation: "Δv = |v_tracked(t + 4 d) − v_Sun only(t + 4 d)|", result: "The staircase in the engine chart, and a total to compare with JAXA’s." },
  ],
  symbols: [
    { symbol: "r, v", meaning: "Position (km) and velocity (km/s) of the spacecraft" }, { symbol: "μ", meaning: "Gravitational parameter (km³/s²)" },
    { symbol: "v∞", meaning: "Speed relative to the planet, far from it (km/s)" }, { symbol: "δ", meaning: "Angle by which the planet bends the path" }, { symbol: "r_p", meaning: "Closest distance to the planet’s centre (km)" },
  ],
  limits: [
    "Burns are treated as sudden. Sunlight pressure, thruster puffs and the uneven gravity of the Moon are left out.",
    "Planet tours ignore course corrections and the pull of the other planets during a leg.",
    "This explains the flights. It is not a reconstruction for engineering use, and no space agency or company has reviewed it.",
  ],
  sources: [
    ["JPL Horizons, spacecraft trajectories", "https://ssd.jpl.nasa.gov/horizons/"],
    ...MISSIONS.flatMap((mission) => mission.sources.filter(([name]) => !name.startsWith("JPL Horizons")).map(([name, url]): [string, string] => [`${mission.name}, ${name}`, url])),
  ],
};

export default function Page() {
  return <LabPage path="/tools/mission-replay" guide={guide}><Suspense fallback={<p role="status">Loading the missions…</p>}><MissionReplay /></Suspense></LabPage>;
}

import { Suspense } from "react";

import { LabPage, type LabGuide } from "@/components/lab-page";
import { MissionReplay } from "@/components/labs/mission-replay";
import { moduleMetadata } from "@/lib/labs";

export const metadata = moduleMetadata("/tools/mission-replay");

const guide: LabGuide = {
  lead: "Flights near the Moon are integrated numerically from tracked states. Tours of the planets are solved from their encounter dates. Every result is compared with a published path or number.",
  intro: "The same three questions apply to each mission: what goes in, which law moves the spacecraft, and what is left as an honest test.",
  steps: [
    { title: "Read the tracked path", explanation: "JPL Horizons publishes where the spacecraft was. A jump in the speed that gravity cannot explain marks an engine burn.", result: "A list of burns, with their size and time." },
    { title: "Coast under gravity", explanation: "Right after a burn we copy one position and one velocity. From there only the Earth, the Moon and the Sun pull, plus the Earth’s bulge.", equation: "r̈ = −μ_E r/r³ + a_J₂ + Σ μ_k [(r_k − r)/|r_k − r|³ − r_k/r_k³],  k = Moon, Sun", result: "Our own path until the next burn." },
    { title: "Measure the gap", explanation: "Subtract the tracked position at the same moments. Nothing pulls our path back to the real one, so the gap shows what the model misses.", equation: "miss(t) = |r_ours(t) − r_tracked(t)|", result: "The distance chart under the animation." },
    { title: "Apollo 11: start from printed numbers", explanation: "No tracking file exists. NASA’s mission report gives height, speed and direction after the third-stage burn, rounded. A small speed change makes the path meet the published course correction. The return is solved to meet the published entry height and angle.", result: "Rows marked “Used” are inputs. The other rows are tests." },
    { title: "Voyager: only dates go in", explanation: "For each leg, Lambert’s problem finds the one path around the Sun that joins the two planets in the given time.", equation: "Lambert(r₁, r₂, Δt, μ_Sun) → (v₁, v₂)", result: "Speeds just before and just after each planet." },
    { title: "Work out the flyby distance", explanation: "Seen from the planet, the probe arrives and leaves with almost the same speed but in a new direction. The bend tells how close it must have passed.", equation: "sin(δ/2) = 1 / (1 + r_p v∞² / μ_planet)", result: "A distance to compare with the tracked one." },
    { title: "See where the speed comes from", explanation: "The planet’s own motion is added back after the bend. A turn in the planet’s direction of travel raises the speed around the Sun.", equation: "v_after = V_planet + R(δ) (v_before − V_planet)", result: "The jumps in the speed chart." },
  ],
  symbols: [
    { symbol: "r, v", meaning: "Position (km) and velocity (km/s) of the spacecraft" }, { symbol: "μ", meaning: "Gravitational parameter (km³/s²)" },
    { symbol: "v∞", meaning: "Speed relative to the planet, far from it (km/s)" }, { symbol: "δ", meaning: "Angle by which the planet bends the path" }, { symbol: "r_p", meaning: "Closest distance to the planet’s centre (km)" },
  ],
  limits: [
    "Burns are treated as sudden. Sunlight pressure, thruster puffs and the uneven gravity of the Moon are left out.",
    "Planet tours ignore course corrections and the pull of the other planets during a leg.",
    "This explains the flights. It is not a reconstruction for engineering use, and NASA has not reviewed it.",
  ],
  sources: [
    ["JPL Horizons, spacecraft trajectories", "https://ssd.jpl.nasa.gov/horizons/"],
    ["NASA SP-4029, Apollo by the Numbers", "https://history.nasa.gov/SP-4029/Apollo_18-24_Translunar_Injection.htm"],
    ["NASA, Voyager mission", "https://science.nasa.gov/mission/voyager/"],
    ["NASA, Artemis", "https://www.nasa.gov/humans-in-space/artemis/"],
    ["NASA, CAPSTONE", "https://www.nasa.gov/smallspacecraft/capstone/"],
  ],
};

export default function Page() {
  return <LabPage path="/tools/mission-replay" guide={guide}><Suspense fallback={<p role="status">Loading the missions…</p>}><MissionReplay /></Suspense></LabPage>;
}

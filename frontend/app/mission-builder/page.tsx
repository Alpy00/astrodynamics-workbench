import { Suspense } from "react";

import { CalculationWalkthrough } from "@/components/calculation-walkthrough";
import { ModulePage } from "@/components/module-page";
import { ScientificSources } from "@/components/scientific-sources";
import { moduleMetadata } from "@/lib/labs";
import { MissionBuilder } from "./builder";

export const metadata = moduleMetadata("/mission-builder");

export default function MissionBuilderPage() {
  return (
    <ModulePage path="/mission-builder" deeper={<>
      <p className="deeper-lead">The builder adds no physics of its own. It feeds the results of the other modules into each other and holds the end of the chain against what you asked for.</p>
      <CalculationWalkthrough
        title="Watch a city, talk to the Moon"
        intro="Every design goes through the same steps. “Find the best” repeats them for every combination in a small, fixed range and keeps the best one."
        steps={[
          { title: "Find the chances", explanation: "For the city, the satellite is followed for 30 days, and every daylight pass inside its side look counts. For the Moon, the relays, the turning Moon and the turning Earth are followed for 28 days.", result: "When something can be seen, and from how far." },
          { title: "Size the radio", explanation: "A dish twice as wide sends its power into a narrower beam and collects four times the power. The speed, or the distance the radio can bridge, follows from that.", equation: "G = η (π D / λ)²\nR = (P G_t G_r / (k T_s)) (λ / 4πd)² / (E_b/N₀)", result: "Download speed at the edge of a pass, or the reach of the team’s radio." },
          { title: "Follow the data", explanation: "Pictures wait in the memory until a station comes into view. When the camera makes more than the radio can send, the queue grows, and new pictures find no room.", equation: "stored(t) = stored(0) + ∫ (made − sent) dt,  0 ≤ stored ≤ memory", result: "When each picture reaches the ground, or that it never does." },
          { title: "Weigh the satellite", explanation: "Camera, antenna, panels, battery and fuel are estimated from the design. More fuel needs a stronger body, which needs more fuel, so the sum is repeated until it stands still.", equation: "m_fuel = m_dry (e^(Δv / (I_sp g₀)) − 1)", result: "Mass at launch." },
          { title: "Compare with the goal", explanation: "The margin is the distance between the result and your goal, counted so that a positive number is good. No result means no margin, and the requirement stays open.", equation: "margin = goal − result   (at most)\nmargin = result − goal   (at least)", result: "Met, not met, or could not be evaluated." },
        ]}
        symbols={[
          { symbol: "G, D, η", meaning: "Antenna gain, dish width (m) and efficiency" }, { symbol: "λ, d", meaning: "Wavelength (m) and distance (m)" },
          { symbol: "P, T_s, k", meaning: "Transmitted power (W), noise temperature (K) and Boltzmann’s constant (J/K)" }, { symbol: "E_b/N₀", meaning: "Signal needed per bit, relative to the noise" },
          { symbol: "Δv, I_sp, g₀", meaning: "Change of speed (m/s), engine efficiency (s) and standard gravity (m/s²)" },
        ]}
      />
      <CalculationWalkthrough
        title="Fly to Mars"
        intro="One plan joins four calculations: a transfer between two dates, the burn that leaves the Earth, the coast around the Sun and the burn that enters orbit at Mars. The builder solves the same transfer for every arrival day in your window, then checks each one against the launcher limit and the fuel on board."
        steps={[
          { title: "Place both planets", explanation: "Read where the Earth is on the departure day and where Mars is on the arrival day. Dates are UTC midnights, converted to the even clock (TDB) that planetary tables use.", result: "Two positions and velocities relative to the Sun." },
          { title: "Connect them", explanation: "Lambert’s problem asks for the one path that joins two points in a given time under the Sun’s gravity. The builder uses the short, forward solution with less than one lap.", equation: "Lambert(r_Earth, r_Mars, Δt, μ_Sun) → (v₁, v₂)", result: "The speed needed at both ends." },
          { title: "Leave the Earth", explanation: "Compare the required speed with the Earth’s own speed. The square of the difference is the launch energy, which rocket makers quote as a limit.", equation: "C₃ = |v₁ − v_Earth|²\nΔv = √(C₃ + 2μ/r) − √(μ/r)", result: "Launch energy and the burn from a low circular orbit." },
          { title: "Stop at Mars", explanation: "The same relation gives the braking burn from the arrival speed into a circular orbit. The rocket equation turns it into fuel.", equation: "Δv_available = g₀ I_sp ln(m_full / m_dry)", result: "Which arrival days fit your spacecraft." },
          { title: "Check with more gravity", explanation: "The cruise comparison flies the same path again with the pull of the Earth, the Moon, Venus, Mars, Jupiter and Saturn added.", equation: "r¨ = −μ_Sun r/|r|³ + Σ planet terms", result: "How far the simple path is from a richer model." },
        ]}
        symbols={[
          { symbol: "Δt", meaning: "Flight time (s)" }, { symbol: "C₃", meaning: "Launch energy per unit of mass (km²/s²)" },
          { symbol: "Δv", meaning: "Change of speed in a burn (km/s)" }, { symbol: "I_sp, g₀", meaning: "Engine efficiency (s) and standard gravity (km/s²)" },
          { symbol: "μ, r", meaning: "Gravity strength of the planet (km³/s²) and distance from its centre (km)" },
        ]}
      />
      <ScientificSources />
    </>}>
      <Suspense fallback={<p role="status">Loading Mission Builder…</p>}>
        <MissionBuilder />
      </Suspense>
    </ModulePage>
  );
}

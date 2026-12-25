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
      <p className="deeper-lead">One plan joins four calculations: a transfer between two dates, the burn that leaves the Earth, the coast around the Sun and the burn that enters orbit at Mars.</p>
      <CalculationWalkthrough
        intro="The builder solves the same transfer for every arrival day in your window, then checks each one against the launcher limit and the fuel on board."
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

import type { Metadata } from "next";

import { LabPage, type LabGuide } from "@/components/lab-page";
import { CislunarLab } from "@/components/labs/cislunar";

export const metadata: Metadata = { title: "Earth–Moon orbits", description: "Find halo, near-rectilinear and Lyapunov orbits in the Earth–Moon three-body problem, then see how fast a small error grows and where the free paths lead." };

const guide: LabGuide = {
  title: "Earth–Moon orbits",
  lead: "Find halo, near-rectilinear and Lyapunov orbits in the Earth–Moon three-body problem, then see how fast a small error grows and where the free paths lead.",
  intro: "Near the Moon, Earth’s gravity is too strong to ignore. The circular restricted three-body problem keeps both bodies and describes the motion in a frame that turns with the Moon. There, whole families of orbits repeat exactly.",
  steps: [
    { title: "Scale the problem", explanation: "Measure lengths in Earth–Moon distances and time so that the Moon turns once every 2π units. Only one number is left: the Moon’s share of the total mass.", equation: "μ = m_Moon / (m_Earth + m_Moon) ≈ 0.01215\nL = 384,400 km · T* ≈ 4.34 days", result: "Earth at x = −μ and the Moon at x = 1 − μ." },
    { title: "Write the motion in the turning frame", explanation: "The rotating frame adds Coriolis and centrifugal terms. Together with both gravities they come from one potential Ω.", equation: "ẍ − 2ẏ = ∂Ω/∂x\nÿ + 2ẋ = ∂Ω/∂y\nz̈ = ∂Ω/∂z\nΩ = (x² + y²)/2 + (1 − μ)/r₁ + μ/r₂", result: "The Jacobi constant C = 2Ω − v² stays fixed along every path." },
    { title: "Find the balance points", explanation: "Five points let a spacecraft hover in the turning frame. L1 and L2 sit on either side of the Moon, about 60,000 km away.", equation: "∂Ω/∂x = 0 on the x-axis → L1, L2, L3\nL4, L5 form equilateral triangles", result: "The points that halo and Lyapunov orbits circle." },
    { title: "Correct an orbit until it closes", explanation: "Start on the x–z plane moving straight across it. Integrate to the next crossing together with the state transition matrix and adjust the start until the crossing is perpendicular too. Symmetry then closes the orbit.", equation: "Φ̇ = A(t) Φ\n[δẋ δż] = (Φ − f Φ_y / ẏ) [δx₀ δz₀ δẏ₀]", result: "An orbit that repeats to better than a millimetre." },
    { title: "Grow a family", explanation: "Step along the family with pseudo-arclength continuation. A halo family branches from the planar Lyapunov family where two of its stability multipliers reach +1. Followed towards the Moon, halos become near-rectilinear halo orbits.", equation: "(p − p_prev) · t = Δs", result: "Dozens of orbits from the libration point to the Moon." },
    { title: "Measure stability and drift", explanation: "The monodromy matrix maps an error once around the orbit. Its largest eigenvalue says how fast errors grow, and its eigenvectors start the manifolds: the free paths that leave and arrive.", equation: "M = R Φ(T/2)⁻¹ R Φ(T/2)\nν = (|λ|max + 1/|λ|max) / 2", result: "A correction schedule estimate and free transfer routes." },
  ],
  symbols: [
    { symbol: "μ", meaning: "Moon’s share of the Earth–Moon mass" },
    { symbol: "Ω", meaning: "Combined gravity and centrifugal potential" },
    { symbol: "C", meaning: "Jacobi constant, the energy-like quantity of a path" },
    { symbol: "Φ", meaning: "State transition matrix" },
    { symbol: "M, λ", meaning: "Monodromy matrix and its eigenvalues" },
    { symbol: "ν", meaning: "Stability index; 1 is stable" },
  ],
  sources: [
    ["JPL three-body periodic orbits", "https://ssd.jpl.nasa.gov/tools/periodic_orbits.html"],
    ["Halo orbit", "https://en.wikipedia.org/wiki/Halo_orbit"],
    ["Near-rectilinear halo orbit", "https://en.wikipedia.org/wiki/Near-rectilinear_halo_orbit"],
    ["Lagrange point", "https://en.wikipedia.org/wiki/Lagrange_point"],
  ],
};

export default function Page() {
  return <LabPage guide={guide}><CislunarLab /></LabPage>;
}

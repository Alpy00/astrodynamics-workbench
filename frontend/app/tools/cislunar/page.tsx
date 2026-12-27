import { LabPage, type LabGuide } from "@/components/lab-page";
import { CislunarLab } from "@/components/labs/cislunar";
import { moduleMetadata } from "@/lib/labs";
import { tex } from "@/lib/tex";

export const metadata = moduleMetadata("/tools/cislunar");

const guide: LabGuide = {
  lead: "Find halo, near-rectilinear and Lyapunov orbits in the Earth–Moon three-body problem, then see how fast a small error grows and where the free paths lead.",
  intro: "Near the Moon, Earth’s gravity is too strong to ignore. The circular restricted three-body problem keeps both bodies and describes the motion in a frame that turns with the Moon. There, whole families of orbits repeat exactly.",
  steps: [
    { title: "Scale the problem", explanation: "Measure lengths in Earth–Moon distances and time so that the Moon turns once every 2π units. Only one number is left: the Moon’s share of the total mass.", equation: [tex`\mu = \frac{m_{\text{Moon}}}{m_{\text{Earth}} + m_{\text{Moon}}} \approx 0.01215`, tex`L = 384\,400\ \text{km}`, tex`T^* \approx 4.34\ \text{days}`], result: tex`Earth at $x = -\mu$ and the Moon at $x = 1 - \mu$.` },
    { title: "Write the motion in the turning frame", explanation: tex`The rotating frame adds Coriolis and centrifugal terms. Together with both gravities they come from one potential $\Omega$.`, equation: [tex`\ddot{x} - 2\dot{y} = \frac{\partial\Omega}{\partial x}`, tex`\ddot{y} + 2\dot{x} = \frac{\partial\Omega}{\partial y}`, tex`\ddot{z} = \frac{\partial\Omega}{\partial z}`, tex`\Omega = \frac{x^2 + y^2}{2} + \frac{1 - \mu}{r_1} + \frac{\mu}{r_2}`], result: tex`The Jacobi constant $C = 2\Omega - v^2$ stays fixed along every path.` },
    { title: "Find the balance points", explanation: "Five points let a spacecraft hover in the turning frame. L1 and L2 sit on either side of the Moon, about 60,000 km away.", equation: [tex`\frac{\partial\Omega}{\partial x} = 0\ \text{on the}\ x\text{-axis} \;\Rightarrow\; L_1,\ L_2,\ L_3`, tex`L_4,\ L_5\ \text{form equilateral triangles}`], result: "The points that halo and Lyapunov orbits circle." },
    { title: "Correct an orbit until it closes", explanation: tex`Start on the $x$–$z$ plane moving straight across it. Integrate to the next crossing together with the state transition matrix and adjust the start until the crossing is perpendicular too. Symmetry then closes the orbit.`, equation: [tex`\dot{\mathbf{\Phi}} = \mathbf{A}(t)\,\mathbf{\Phi}`, tex`\begin{bmatrix}\delta\dot{x}\\ \delta\dot{z}\end{bmatrix} = \left(\mathbf{\Phi} - \frac{\bm{f}\,\mathbf{\Phi}_y}{\dot{y}}\right)\begin{bmatrix}\delta x_0\\ \delta z_0\\ \delta\dot{y}_0\end{bmatrix}`], result: "An orbit that repeats to better than a millimetre." },
    { title: "Grow a family", explanation: "Step along the family with pseudo-arclength continuation. A halo family branches from the planar Lyapunov family where two of its stability multipliers reach +1. Followed towards the Moon, halos become near-rectilinear halo orbits.", equation: [tex`(\bm{p} - \bm{p}_{\text{prev}})\cdot\bm{t} = \Delta s`], result: "Dozens of orbits from the libration point to the Moon." },
    { title: "Measure stability and drift", explanation: "The monodromy matrix maps an error once around the orbit. Its largest eigenvalue says how fast errors grow, and its eigenvectors start the manifolds: the free paths that leave and arrive.", equation: [tex`\mathbf{M} = \mathbf{R}\,\mathbf{\Phi}(T/2)^{-1}\,\mathbf{R}\,\mathbf{\Phi}(T/2)`, tex`\nu = \frac{1}{2}\left(|\lambda|_{\max} + \frac{1}{|\lambda|_{\max}}\right)`], result: "A correction schedule estimate and free transfer routes." },
  ],
  symbols: [
    { symbol: tex`$\mu$`, meaning: "Moon’s share of the Earth–Moon mass" },
    { symbol: tex`$\Omega$`, meaning: "Combined gravity and centrifugal potential" },
    { symbol: tex`$C$`, meaning: "Jacobi constant, the energy-like quantity of a path" },
    { symbol: tex`$\mathbf{\Phi}$`, meaning: "State transition matrix" },
    { symbol: tex`$\mathbf{M}$, $\lambda$`, meaning: "Monodromy matrix and its eigenvalues" },
    { symbol: tex`$\nu$`, meaning: "Stability index; 1 is stable" },
  ],
  sources: [
    ["JPL three-body periodic orbits", "https://ssd.jpl.nasa.gov/tools/periodic_orbits.html"],
    ["Halo orbit", "https://en.wikipedia.org/wiki/Halo_orbit"],
    ["Near-rectilinear halo orbit", "https://en.wikipedia.org/wiki/Near-rectilinear_halo_orbit"],
    ["Lagrange point", "https://en.wikipedia.org/wiki/Lagrange_point"],
  ],
};

export default function Page() {
  return <LabPage path="/tools/cislunar" guide={guide}><CislunarLab /></LabPage>;
}

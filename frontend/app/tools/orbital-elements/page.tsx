import { CalculationWalkthrough } from "@/components/calculation-walkthrough";
import { Equation, MathText } from "@/components/math";
import { OrbitalElementsTool } from "@/components/orbital-elements-tool";
import { ScientificSources } from "@/components/scientific-sources";
import { ModulePage } from "@/components/module-page";
import { moduleMetadata } from "@/lib/labs";
import { tex } from "@/lib/tex";

export const metadata = moduleMetadata("/tools/orbital-elements");

export default function OrbitalElementsPage() {
  return (
    <ModulePage path="/tools/orbital-elements" className="orbital-page" deeper={<>
        <p className="deeper-lead">Turn state vectors into orbit geometry. Explore the elements, inspect the invariants, and follow the mathematics. Classical elements describe the instantaneous two-body conic. They do not include perturbations or guarantee future ephemeris accuracy.</p>
        <section><h3>The model at a glance</h3><dl className="glance"><div><dt>Dynamics</dt><dd>Point-mass two-body</dd></div><div><dt>Input frame</dt><dd>Central-body inertial</dd></div><div><dt>Distance</dt><dd>km</dd></div><div><dt>Velocity</dt><dd>km/s</dd></div><div><dt>Internal angles</dt><dd>radians</dd></div><div><dt>Conics</dt><dd>Elliptic · parabolic · hyperbolic</dd></div></dl></section>
        <section><h3>Key ideas</h3><div className="method-grid">
          <article><h4>Angular momentum</h4><p><MathText>{tex`The orbit normal comes from $\bm{h} = \bm{r} \times \bm{v}$. Its direction defines inclination and the line of nodes; its magnitude defines semi-latus rectum.`}</MathText></p><Equation lines={[tex`\bm{h} = \bm{r} \times \bm{v}`, tex`p = \frac{h^2}{\mu}`]} /></article>
          <article><h4>Eccentricity</h4><p>The eccentricity vector points toward periapsis. Its magnitude classifies circular, elliptic, parabolic, and hyperbolic motion.</p><Equation lines={[tex`\bm{e} = \frac{1}{\mu}\left[\left(v^2 - \frac{\mu}{r}\right)\bm{r} - (\bm{r}\cdot\bm{v})\,\bm{v}\right]`]} /></article>
          <article><h4>Orientation angles</h4><p>Inclination, right ascension of the ascending node, and argument of periapsis orient the perifocal conic inside the supplied inertial frame.</p></article>
          <article><h4>Position on the conic</h4><p>True anomaly measures the current position from periapsis in the direction of motion. The radius follows the polar conic equation.</p><Equation lines={[tex`r = \frac{p}{1 + e\cos\nu}`]} /></article>
          <article><h4>Reverse conversion</h4><p><MathText>{tex`The state is first formed in perifocal coordinates, then rotated by $\Omega$, $i$, and $\omega$ into the central-body-centered inertial frame.`}</MathText></p></article>
          <article><h4>Singular cases</h4><p>When circularity or equatorial geometry makes classical angles undefined, the tool uses explicit zero-angle conventions and substitutes argument of latitude, longitude of periapsis, or true longitude.</p></article>
        </div></section>
        <CalculationWalkthrough
          intro="The forward calculation turns one Cartesian state into six classical elements. The reverse calculation reconstructs the same state by building it in the orbital plane and rotating it into the supplied inertial frame."
          symbols={[
            { symbol: tex`$\bm{r}$, $\bm{v}$`, meaning: "Position vector (km) and velocity vector (km/s) at one common epoch" },
            { symbol: tex`$\mu$`, meaning: "Central-body gravitational parameter (km³/s²)" },
            { symbol: tex`$\bm{h}$`, meaning: "Specific angular-momentum vector, normal to the orbital plane (km²/s)" },
            { symbol: tex`$\bm{n}$`, meaning: "Node vector pointing toward the ascending node" },
            { symbol: tex`$\bm{e}$`, meaning: "Eccentricity vector; its magnitude is the scalar eccentricity" },
            { symbol: tex`$a$, $p$`, meaning: "Semi-major axis and semi-latus rectum (km)" },
            { symbol: tex`$i$, $\Omega$, $\omega$, $\nu$`, meaning: "Inclination, RAAN, argument of periapsis, and true anomaly" },
          ]}
          steps={[
            {
              title: "Check the state and compute magnitudes",
              explanation: tex`Confirm that $\bm{r}$ and $\bm{v}$ contain three finite components, use the same inertial frame and epoch, and that $\mu$ is positive. Their magnitudes are needed by every later equation.`,
              equation: [tex`r = |\bm{r}| = \sqrt{\bm{r}\cdot\bm{r}}`, tex`v = |\bm{v}| = \sqrt{\bm{v}\cdot\bm{v}}`],
              result: "The spacecraft’s instantaneous distance and speed.",
            },
            {
              title: "Find the orbital-plane normal",
              explanation: tex`The cross product of position and velocity produces specific angular momentum. Because $\bm{h}$ is perpendicular to both $\bm{r}$ and $\bm{v}$, it identifies the orientation of the orbital plane.`,
              equation: [tex`\bm{h} = \bm{r} \times \bm{v}`, tex`p = \frac{|\bm{h}|^2}{\mu}`],
              result: tex`The plane normal $\bm{h}$ and semi-latus rectum $p$.`,
            },
            {
              title: "Locate the line of nodes",
              explanation: tex`Cross the inertial +Z unit vector $\hat{\bm{k}}$ with $\bm{h}$. The resulting node vector lies in the reference XY plane and points toward the ascending node, where the orbit crosses from negative to positive Z.`,
              equation: [tex`\bm{n} = \hat{\bm{k}} \times \bm{h} \qquad \hat{\bm{k}} = [0,\ 0,\ 1]`],
              result: "The reference direction needed to measure RAAN and argument of periapsis.",
            },
            {
              title: "Calculate the eccentricity vector",
              explanation: "The eccentricity vector lies in the orbital plane and points from the focus toward periapsis. Its magnitude determines the conic shape.",
              equation: [tex`\bm{e} = \frac{1}{\mu}\left[\left(v^2 - \frac{\mu}{r}\right)\bm{r} - (\bm{r}\cdot\bm{v})\,\bm{v}\right]`, tex`e = |\bm{e}|`],
              result: "Periapsis direction and classification: circular, elliptic, parabolic, or hyperbolic.",
            },
            {
              title: "Calculate orbital energy and semi-major axis",
              explanation: "Specific mechanical energy combines kinetic and gravitational potential energy. Elliptic energy is negative, parabolic energy is zero, and hyperbolic energy is positive.",
              equation: [tex`\varepsilon = \frac{v^2}{2} - \frac{\mu}{r}`, tex`a = -\frac{\mu}{2\varepsilon}\quad\text{when}\ \varepsilon \ne 0`],
              result: "The conic’s energy and size. An exactly parabolic orbit has no finite semi-major axis.",
            },
            {
              title: "Determine the three orientation angles",
              explanation: tex`Inclination is measured from +Z to $\bm{h}$. RAAN is measured in the reference XY plane from +X to $\bm{n}$. Argument of periapsis is measured in the orbital plane from $\bm{n}$ to $\bm{e}$. Signed atan2-style relations preserve the correct quadrant.`,
              equation: [tex`i = \operatorname{atan2}\left(\sqrt{h_x^2 + h_y^2},\ h_z\right)`, tex`\Omega = \operatorname{atan2}(n_y,\ n_x)`, tex`\omega = \text{signed angle from}\ \bm{n}\ \text{to}\ \bm{e}\ \text{about}\ \bm{h}`],
              result: "The complete orientation of the orbital plane and periapsis direction.",
            },
            {
              title: "Locate the spacecraft with true anomaly",
              explanation: tex`True anomaly is the signed angle from the eccentricity vector to the current position, measured about $\bm{h}$ in the direction of motion. The polar conic equation must reproduce the current radius.`,
              equation: [tex`\nu = \text{signed angle from}\ \bm{e}\ \text{to}\ \bm{r}\ \text{about}\ \bm{h}`, tex`r = \frac{p}{1 + e\cos\nu}`],
              result: "The spacecraft’s instantaneous location on the osculating conic.",
            },
            {
              title: "Derive useful orbit properties",
              explanation: tex`Once $p$, $e$, $a$, and $\mu$ are known, apsis radii and the elliptic period follow directly. Apoapsis and period do not exist for open conics.`,
              equation: [tex`r_p = \frac{p}{1 + e}`, tex`r_a = \frac{p}{1 - e}\quad\text{for}\ e < 1`, tex`T = 2\pi\sqrt{\frac{a^3}{\mu}}\quad\text{for}\ a > 0`],
              result: "Periapsis, apoapsis, period, surface-intersection status, and plot limits.",
            },
            {
              title: "Reverse the conversion in perifocal coordinates",
              explanation: tex`For COE-to-state conversion, first construct position and velocity in the perifocal PQW frame. In this frame, P points toward periapsis and W is parallel to $\bm{h}$.`,
              equation: [tex`\bm{r}_{PQW} = \frac{p}{1 + e\cos\nu}\begin{bmatrix}\cos\nu\\ \sin\nu\\ 0\end{bmatrix}`, tex`\bm{v}_{PQW} = \sqrt{\frac{\mu}{p}}\begin{bmatrix}-\sin\nu\\ e + \cos\nu\\ 0\end{bmatrix}`],
              result: "A simple state expressed directly in the orbital plane.",
            },
            {
              title: "Rotate PQW into the inertial frame",
              explanation: "Apply the RAAN, inclination, and argument-of-periapsis rotations to both vectors. Using the same rotation for position and velocity preserves the orbital geometry.",
              equation: [tex`\mathbf{Q} = \mathbf{R}_3(\Omega)\,\mathbf{R}_1(i)\,\mathbf{R}_3(\omega)`, tex`\bm{r} = \mathbf{Q}\,\bm{r}_{PQW}`, tex`\bm{v} = \mathbf{Q}\,\bm{v}_{PQW}`],
              result: "The Cartesian state in the user-supplied central-body inertial axes.",
            },
            {
              title: "Handle singular cases explicitly",
              explanation: "Circular or equatorial orbits make some classical angles physically undefined. The tool sets undefined angles to zero and stores the remaining observable longitude as argument of latitude, longitude of periapsis, or true longitude.",
              result: "Deterministic, repeatable elements instead of unstable angles caused by floating-point noise.",
            },
          ]}
        />
        <section><h3>What the model leaves out</h3><p><MathText>{tex`The input position and velocity must share one central-body-centered inertial Cartesian frame and one epoch. The model assumes a point-mass central body and an osculating two-body conic. It excludes $J_2$, drag, third bodies, thrust, body-fixed frames, and uncertainty. Conics with $|e - 1| \le 10^{-8}$ use the parabolic convention and have no reported finite semi-major axis. Finite-$a$ input excludes this band. Circular classification uses $e < 10^{-10}$.`}</MathText></p></section>
        <ScientificSources />
      </>}>
      <OrbitalElementsTool />
    </ModulePage>
  );
}

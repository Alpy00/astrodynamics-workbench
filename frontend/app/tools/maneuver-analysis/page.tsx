import { CalculationWalkthrough } from "@/components/calculation-walkthrough";
import { ManeuverAnalysisTool } from "@/components/maneuver-analysis-tool";
import { Equation } from "@/components/math";
import { ScientificSources } from "@/components/scientific-sources";
import { ModulePage } from "@/components/module-page";
import { moduleMetadata } from "@/lib/labs";
import { tex } from "@/lib/tex";

export const metadata = moduleMetadata("/tools/maneuver-analysis");

export default function ManeuverAnalysisPage() {
  return (
    <ModulePage path="/tools/maneuver-analysis" className="maneuver-page" deeper={<>
        <p className="deeper-lead">Compare Hohmann and bi-elliptic transfers, quantify plane-change placement, and optimize combined burns. Each study uses vis-viva for coast-arc velocities and ideal vector geometry for impulsive burns.</p>
        <section><h3>The model at a glance</h3><dl className="glance"><div><dt>Dynamics</dt><dd>Point-mass two-body</dd></div><div><dt>Boundary orbits</dt><dd>Circular</dd></div><div><dt>Burn model</dt><dd>Instantaneous impulses</dd></div><div><dt>Distance</dt><dd>km</dd></div><div><dt>Velocity</dt><dd>km/s</dd></div><div><dt>Plane-change split</dt><dd>Bounded optimization</dd></div></dl></section>
        <section><h3>Key ideas</h3><div className="method-grid">
          <article><h4>Hohmann transfer</h4><p>Two tangential burns connect circular orbits through one half-ellipse. It is the baseline minimum-energy two-impulse transfer.</p><Equation lines={[tex`v = \sqrt{\mu\left(\frac{2}{r} - \frac{1}{a}\right)}`]} /></article>
          <article><h4>Bi-elliptic transfer</h4><p>Two half-ellipses and three burns pass through a user-selected high apsis. At large radius ratios it can save Δv, usually at a major time cost.</p></article>
          <article><h4>Plane change</h4><p>The tool compares a pure inclination change at the initial orbit, final orbit, and the slowest Hohmann apsis.</p><Equation lines={[tex`\Delta v = 2v\sin\frac{\Delta i}{2}`]} /></article>
          <article><h4>Combined burns</h4><p>Transfer and plane-change velocity vectors are combined at each Hohmann burn instead of simply adding their scalar costs.</p><Equation lines={[tex`\Delta v = \sqrt{v_1^2 + v_2^2 - 2v_1v_2\cos\Delta i}`]} /></article>
          <article><h4>Optimal split</h4><p>A bounded scalar optimization divides the requested inclination change between the first and second Hohmann burns to minimize total Δv.</p></article>
          <article><h4>Interpretation</h4><p>The lower-Δv transfer is not automatically the best mission choice. Transfer duration, operations, perturbations, and finite-burn losses also matter.</p></article>
        </div></section>
        <CalculationWalkthrough
          intro="Start with two circular orbit radii and compare how much velocity change and coast time each ideal impulsive strategy requires. Radius is measured from the body center—not from its surface."
          symbols={[
            { symbol: tex`$r_1$, $r_2$`, meaning: "Initial and final circular-orbit radii (km)" },
            { symbol: tex`$r_b$`, meaning: "Bi-elliptic intermediate high-apsis radius (km)" },
            { symbol: tex`$\mu$`, meaning: "Central-body gravitational parameter (km³/s²)" },
            { symbol: tex`$a_T$`, meaning: "Transfer-ellipse semi-major axis (km)" },
            { symbol: tex`$v_c$, $v_T$`, meaning: "Circular-orbit and transfer-orbit speeds (km/s)" },
            { symbol: tex`$\Delta v$`, meaning: "Magnitude of an instantaneous velocity-vector change (km/s)" },
            { symbol: tex`$\Delta i$`, meaning: "Requested inclination change (degrees in the interface; radians internally)" },
          ]}
          steps={[
            {
              title: "Convert altitudes to central radii when necessary",
              explanation: tex`The equations use distance from the central body’s center. If a problem gives altitude $h$ above a mean-radius body $R$, add them before calculating any orbital speed.`,
              equation: [tex`r = R + h`],
              result: "Valid initial and final radii greater than the selected body radius.",
            },
            {
              title: "Calculate the circular speeds",
              explanation: "For a circular orbit, gravitational acceleration supplies exactly the required centripetal acceleration. Solving that balance gives the speed at each boundary orbit.",
              equation: [tex`v_{c,1} = \sqrt{\frac{\mu}{r_1}}`, tex`v_{c,2} = \sqrt{\frac{\mu}{r_2}}`],
              result: "The velocity magnitude before the first burn and after the final circularization burn.",
            },
            {
              title: "Construct the Hohmann transfer ellipse",
              explanation: tex`The Hohmann ellipse is tangent to both circular orbits, so its apsis radii are $r_1$ and $r_2$. The semi-major axis is the average of those two radii.`,
              equation: [tex`a_T = \frac{r_1 + r_2}{2}`],
              result: "The size of the unique half-ellipse connecting the two tangent points.",
            },
            {
              title: "Use vis-viva at both transfer endpoints",
              explanation: tex`Vis-viva gives speed anywhere on a two-body conic. Evaluate it once at $r_1$ and once at $r_2$ using the Hohmann semi-major axis.`,
              equation: [tex`v_{T,1} = \sqrt{\mu\left(\frac{2}{r_1} - \frac{1}{a_T}\right)}`, tex`v_{T,2} = \sqrt{\mu\left(\frac{2}{r_2} - \frac{1}{a_T}\right)}`],
              result: "The required transfer-orbit speeds immediately after burn 1 and immediately before burn 2.",
            },
            {
              title: "Find both Hohmann impulses and their direction",
              explanation: "At each tangent point the circular and transfer velocities are parallel, so the burn is the absolute difference of their speeds. Raising both apses uses prograde burns; lowering them uses retrograde burns.",
              equation: [tex`\Delta v_1 = |v_{T,1} - v_{c,1}|`, tex`\Delta v_2 = |v_{c,2} - v_{T,2}|`, tex`\Delta v_{\text{total}} = \Delta v_1 + \Delta v_2`],
              result: "Two burn magnitudes, prograde/retrograde labels, and total Hohmann Δv.",
            },
            {
              title: "Calculate Hohmann coast time",
              explanation: "A Hohmann transfer covers half an ellipse, so its ideal coast time is half the Keplerian period of that transfer ellipse.",
              equation: [tex`t_H = \pi\sqrt{\frac{a_T^3}{\mu}}`],
              result: "The two-body time between the departure and circularization burns.",
            },
            {
              title: "Build the two bi-elliptic coast arcs",
              explanation: tex`A bi-elliptic transfer first travels from $r_1$ to $r_b$, changes to a second ellipse at $r_b$, and returns to $r_2$. Apply vis-viva at both ends of both ellipses.`,
              equation: [tex`a_A = \frac{r_1 + r_b}{2}`, tex`a_B = \frac{r_2 + r_b}{2}`, tex`t_{BE} = \pi\left(\sqrt{\frac{a_A^3}{\mu}} + \sqrt{\frac{a_B^3}{\mu}}\right)`],
              result: "Four endpoint speeds, three speed differences, total bi-elliptic Δv, and the longer two-arc coast time.",
            },
            {
              title: "Evaluate a pure plane change",
              explanation: "A pure inclination change rotates the velocity vector without changing its magnitude. The chord between the old and new velocity vectors gives the impulse. Because Δv scales with speed, plane changes are cheaper where the spacecraft is slower.",
              equation: [tex`\Delta v_{\text{plane}} = 2v\sin\frac{\Delta i}{2}`],
              result: "Plane-change costs at the initial circular orbit, final circular orbit, and slow Hohmann apsis.",
            },
            {
              title: "Combine energy and plane changes vectorially",
              explanation: "When one burn changes both speed and direction, do not add the tangential and plane-change costs as scalars. Use the law of cosines between the pre-burn and post-burn velocity vectors.",
              equation: [tex`\Delta v_{\text{combined}} = \sqrt{v_{\text{before}}^2 + v_{\text{after}}^2 - 2\,v_{\text{before}}\,v_{\text{after}}\cos\delta}`],
              result: tex`The physically correct magnitude of each combined burn for an assigned plane-change angle $\delta$.`,
            },
            {
              title: "Optimize the inclination split",
              explanation: tex`Let $\delta_1$ occur at the first Hohmann burn and $\delta_2 = \Delta i - \delta_1$ at the second. The tool searches $0 \le \delta_1 \le \Delta i$ for the split that minimizes the sum of the two combined burn magnitudes.`,
              equation: [tex`\text{minimize}\ \ \Delta v_1(\delta_1) + \Delta v_2(\Delta i - \delta_1)`],
              result: "The optimal angle assigned to each burn, combined total Δv, and savings relative to separate maneuvers.",
            },
            {
              title: "Interpret the engineering trade",
              explanation: tex`Compare Δv and time together. A bi-elliptic transfer may save propellant only for suitable radius ratios and a sufficiently high $r_b$, while greatly increasing travel time. Real mission selection must also consider propulsion, phasing, operations, and perturbations.`,
              result: "A transparent preliminary trade study rather than a single automatically ‘best’ maneuver.",
            },
          ]}
        />
        <section><h3>What the model leaves out</h3><p>This tool models ideal circular boundary orbits, instantaneous impulses, point-mass gravity, and unperturbed coast arcs. It excludes finite burn duration, J2, drag, third bodies, phasing, rendezvous timing, launch-site geometry, propulsion performance, mass depletion, and uncertainty. Plane-change geometry represents inclination only; RAAN and argument-of-latitude constraints are outside this study.</p></section>
        <ScientificSources />
      </>}>
      <ManeuverAnalysisTool />
    </ModulePage>
  );
}

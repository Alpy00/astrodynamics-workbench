import { ScientificSources } from "@/components/scientific-sources";
import type { Metadata } from "next";

import { CalculationWalkthrough } from "@/components/calculation-walkthrough";
import { ManeuverAnalysisTool } from "@/components/maneuver-analysis-tool";

export const metadata: Metadata = { title: "Maneuver Analysis" };

export default function ManeuverAnalysisPage() {
  return (
    <div className="page-shell mission-page maneuver-page">
      <header className="tool-intro">
        <div>
          <p className="eyebrow">03 / Impulsive maneuvers</p>
          <h1>Maneuver analysis</h1>
          <p className="lead">Compare Hohmann and bi-elliptic transfers, quantify plane-change placement, and optimize combined burns.</p>
        </div>
        <div className="model-card">
          <span>MODEL SCOPE</span>
          <dl><div><dt>Dynamics</dt><dd>Point-mass two-body</dd></div><div><dt>Boundary orbits</dt><dd>Circular</dd></div><div><dt>Burn model</dt><dd>Instantaneous impulses</dd></div><div><dt>Distance</dt><dd>km</dd></div><div><dt>Velocity</dt><dd>km/s</dd></div><div><dt>Plane-change split</dt><dd>Bounded optimization</dd></div></dl>
        </div>
      </header>
      <ManeuverAnalysisTool />
      <section className="methodology section">
        <div className="section-heading"><div><p className="eyebrow">Methodology</p><h2>Trade propellant against time.</h2></div><p>Each study uses vis-viva for coast-arc velocities and ideal vector geometry for impulsive burns.</p></div>
        <div className="method-grid">
          <article><span>01</span><h3>Hohmann transfer</h3><p>Two tangential burns connect circular orbits through one half-ellipse. It is the baseline minimum-energy two-impulse transfer.</p><div className="equation">v = √(μ(2/r − 1/a))</div></article>
          <article><span>02</span><h3>Bi-elliptic transfer</h3><p>Two half-ellipses and three burns pass through a user-selected high apsis. At large radius ratios it can save Δv, usually at a major time cost.</p></article>
          <article><span>03</span><h3>Plane change</h3><p>The tool compares a pure inclination change at the initial orbit, final orbit, and the slowest Hohmann apsis.</p><div className="equation">Δv = 2v sin(Δi / 2)</div></article>
          <article><span>04</span><h3>Combined burns</h3><p>Transfer and plane-change velocity vectors are combined at each Hohmann burn instead of simply adding their scalar costs.</p><div className="equation">Δv = √(v₁² + v₂² − 2v₁v₂ cos Δi)</div></article>
          <article><span>05</span><h3>Optimal split</h3><p>A bounded scalar optimization divides the requested inclination change between the first and second Hohmann burns to minimize total Δv.</p></article>
          <article><span>06</span><h3>Interpretation</h3><p>The lower-Δv transfer is not automatically the best mission choice. Transfer duration, operations, perturbations, and finite-burn losses also matter.</p></article>
        </div>
        <div className="limitations panel"><h3>Assumptions & limitations</h3><p>This tool models ideal circular boundary orbits, instantaneous impulses, point-mass gravity, and unperturbed coast arcs. It excludes finite burn duration, J2, drag, third bodies, phasing, rendezvous timing, launch-site geometry, propulsion performance, mass depletion, and uncertainty. Plane-change geometry represents inclination only; RAAN and argument-of-latitude constraints are outside this study.</p></div>
        <CalculationWalkthrough
          title="Maneuver analysis calculation step by step"
          intro="Start with two circular orbit radii and compare how much velocity change and coast time each ideal impulsive strategy requires. Radius is measured from the body center—not from its surface."
          symbols={[
            { symbol: "r₁, r₂", meaning: "Initial and final circular-orbit radii (km)" },
            { symbol: "rb", meaning: "Bi-elliptic intermediate high-apsis radius (km)" },
            { symbol: "μ", meaning: "Central-body gravitational parameter (km³/s²)" },
            { symbol: "aT", meaning: "Transfer-ellipse semi-major axis (km)" },
            { symbol: "vc, vT", meaning: "Circular-orbit and transfer-orbit speeds (km/s)" },
            { symbol: "Δv", meaning: "Magnitude of an instantaneous velocity-vector change (km/s)" },
            { symbol: "Δi", meaning: "Requested inclination change (degrees in the interface; radians internally)" },
          ]}
          steps={[
            {
              title: "Convert altitudes to central radii when necessary",
              explanation: "The equations use distance from the central body’s center. If a problem gives altitude h above a mean-radius body R, add them before calculating any orbital speed.",
              equation: "r = R + h",
              result: "Valid initial and final radii greater than the selected body radius.",
            },
            {
              title: "Calculate the circular speeds",
              explanation: "For a circular orbit, gravitational acceleration supplies exactly the required centripetal acceleration. Solving that balance gives the speed at each boundary orbit.",
              equation: "vc,1 = √(μ/r₁)\nvc,2 = √(μ/r₂)",
              result: "The velocity magnitude before the first burn and after the final circularization burn.",
            },
            {
              title: "Construct the Hohmann transfer ellipse",
              explanation: "The Hohmann ellipse is tangent to both circular orbits, so its apsis radii are r₁ and r₂. The semi-major axis is the average of those two radii.",
              equation: "aT = (r₁ + r₂)/2",
              result: "The size of the unique half-ellipse connecting the two tangent points.",
            },
            {
              title: "Use vis-viva at both transfer endpoints",
              explanation: "Vis-viva gives speed anywhere on a two-body conic. Evaluate it once at r₁ and once at r₂ using the Hohmann semi-major axis.",
              equation: "vT,1 = √[μ(2/r₁ − 1/aT)]\nvT,2 = √[μ(2/r₂ − 1/aT)]",
              result: "The required transfer-orbit speeds immediately after burn 1 and immediately before burn 2.",
            },
            {
              title: "Find both Hohmann impulses and their direction",
              explanation: "At each tangent point the circular and transfer velocities are parallel, so the burn is the absolute difference of their speeds. Raising both apses uses prograde burns; lowering them uses retrograde burns.",
              equation: "Δv₁ = |vT,1 − vc,1|\nΔv₂ = |vc,2 − vT,2|\nΔvtotal = Δv₁ + Δv₂",
              result: "Two burn magnitudes, prograde/retrograde labels, and total Hohmann Δv.",
            },
            {
              title: "Calculate Hohmann coast time",
              explanation: "A Hohmann transfer covers half an ellipse, so its ideal coast time is half the Keplerian period of that transfer ellipse.",
              equation: "tH = π√(aT³/μ)",
              result: "The two-body time between the departure and circularization burns.",
            },
            {
              title: "Build the two bi-elliptic coast arcs",
              explanation: "A bi-elliptic transfer first travels from r₁ to rb, changes to a second ellipse at rb, and returns to r₂. Apply vis-viva at both ends of both ellipses.",
              equation: "aA = (r₁ + rb)/2\naB = (r₂ + rb)/2\ntBE = π[√(aA³/μ) + √(aB³/μ)]",
              result: "Four endpoint speeds, three speed differences, total bi-elliptic Δv, and the longer two-arc coast time.",
            },
            {
              title: "Evaluate a pure plane change",
              explanation: "A pure inclination change rotates the velocity vector without changing its magnitude. The chord between the old and new velocity vectors gives the impulse. Because Δv scales with speed, plane changes are cheaper where the spacecraft is slower.",
              equation: "Δvplane = 2v sin(Δi/2)",
              result: "Plane-change costs at the initial circular orbit, final circular orbit, and slow Hohmann apsis.",
            },
            {
              title: "Combine energy and plane changes vectorially",
              explanation: "When one burn changes both speed and direction, do not add the tangential and plane-change costs as scalars. Use the law of cosines between the pre-burn and post-burn velocity vectors.",
              equation: "Δvcombined = √(vbefore² + vafter² − 2vbeforevafter cos δ)",
              result: "The physically correct magnitude of each combined burn for an assigned plane-change angle δ.",
            },
            {
              title: "Optimize the inclination split",
              explanation: "Let δ₁ occur at the first Hohmann burn and δ₂ = Δi − δ₁ at the second. The tool searches 0 ≤ δ₁ ≤ Δi for the split that minimizes the sum of the two combined burn magnitudes.",
              equation: "minimize  Δv₁(δ₁) + Δv₂(Δi − δ₁)",
              result: "The optimal angle assigned to each burn, combined total Δv, and savings relative to separate maneuvers.",
            },
            {
              title: "Interpret the engineering trade",
              explanation: "Compare Δv and time together. A bi-elliptic transfer may save propellant only for suitable radius ratios and a sufficiently high rb, while greatly increasing travel time. Real mission selection must also consider propulsion, phasing, operations, and perturbations.",
              result: "A transparent preliminary trade study rather than a single automatically ‘best’ maneuver.",
            },
          ]}
        />
        <ScientificSources />
      </section>
    </div>
  );
}

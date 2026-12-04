import { ScientificSources } from "@/components/scientific-sources";
import type { Metadata } from "next";

import { CalculationWalkthrough } from "@/components/calculation-walkthrough";
import { OrbitalElementsTool } from "@/components/orbital-elements-tool";

export const metadata: Metadata = { title: "Orbital Elements" };

export default function OrbitalElementsPage() {
  return (
    <div className="page-shell mission-page orbital-page">
      <header className="tool-intro">
        <div>
          <p className="eyebrow">01 / State & geometry</p>
          <h1>Orbital elements</h1>
          <p className="lead">Turn state vectors into orbit geometry. Explore the elements, inspect the invariants, and follow the mathematics.</p>
        </div>
        <div className="model-card">
          <span>MODEL SCOPE</span>
          <dl><div><dt>Dynamics</dt><dd>Point-mass two-body</dd></div><div><dt>Input frame</dt><dd>Central-body inertial</dd></div><div><dt>Distance</dt><dd>km</dd></div><div><dt>Velocity</dt><dd>km/s</dd></div><div><dt>Internal angles</dt><dd>radians</dd></div><div><dt>Conics</dt><dd>Elliptic · parabolic · hyperbolic</dd></div></dl>
        </div>
      </header>
      <OrbitalElementsTool />
      <section className="methodology section">
        <div className="section-heading"><div><p className="eyebrow">Methodology</p><h2>From vectors to orbit geometry.</h2></div><p>Classical elements describe the instantaneous two-body conic. They do not include perturbations or guarantee future ephemeris accuracy.</p></div>
        <div className="method-grid">
          <article><span>01</span><h3>Angular momentum</h3><p>The orbit normal comes from h = r × v. Its direction defines inclination and the line of nodes; its magnitude defines semi-latus rectum.</p><div className="equation">h = r × v<br />p = h² / μ</div></article>
          <article><span>02</span><h3>Eccentricity</h3><p>The eccentricity vector points toward periapsis. Its magnitude classifies circular, elliptic, parabolic, and hyperbolic motion.</p><div className="equation">e = ((v² − μ/r)r − (r·v)v) / μ</div></article>
          <article><span>03</span><h3>Orientation angles</h3><p>Inclination, right ascension of the ascending node, and argument of periapsis orient the perifocal conic inside the supplied inertial frame.</p></article>
          <article><span>04</span><h3>Position on the conic</h3><p>True anomaly measures the current position from periapsis in the direction of motion. The radius follows the polar conic equation.</p><div className="equation">r = p / (1 + e cos ν)</div></article>
          <article><span>05</span><h3>Reverse conversion</h3><p>The state is first formed in perifocal coordinates, then rotated by Ω, i, and ω into the central-body-centered inertial frame.</p></article>
          <article><span>06</span><h3>Singular cases</h3><p>When circularity or equatorial geometry makes classical angles undefined, the tool uses explicit zero-angle conventions and substitutes argument of latitude, longitude of periapsis, or true longitude.</p></article>
        </div>
        <div className="limitations panel"><h3>Assumptions & limitations</h3><p>The input position and velocity must share one central-body-centered inertial Cartesian frame and one epoch. The model assumes a point-mass central body and an osculating two-body conic. It excludes J2, drag, third bodies, thrust, body-fixed frames, and uncertainty. Conics with |e − 1| ≤ 10⁻⁸ use the parabolic convention and have no reported finite semi-major axis. Finite-a input excludes this band. Circular classification uses e &lt; 10⁻¹⁰.</p></div>
        <CalculationWalkthrough
          title="Orbital elements calculation step by step"
          intro="The forward calculation turns one Cartesian state into six classical elements. The reverse calculation reconstructs the same state by building it in the orbital plane and rotating it into the supplied inertial frame."
          symbols={[
            { symbol: "r, v", meaning: "Position vector (km) and velocity vector (km/s) at one common epoch" },
            { symbol: "μ", meaning: "Central-body gravitational parameter (km³/s²)" },
            { symbol: "h", meaning: "Specific angular-momentum vector, normal to the orbital plane (km²/s)" },
            { symbol: "n", meaning: "Node vector pointing toward the ascending node" },
            { symbol: "e", meaning: "Eccentricity vector; its magnitude is the scalar eccentricity" },
            { symbol: "a, p", meaning: "Semi-major axis and semi-latus rectum (km)" },
            { symbol: "i, Ω, ω, ν", meaning: "Inclination, RAAN, argument of periapsis, and true anomaly" },
          ]}
          steps={[
            {
              title: "Check the state and compute magnitudes",
              explanation: "Confirm that r and v contain three finite components, use the same inertial frame and epoch, and that μ is positive. Their magnitudes are needed by every later equation.",
              equation: "r = |r| = √(r · r)\nv = |v| = √(v · v)",
              result: "The spacecraft’s instantaneous distance and speed.",
            },
            {
              title: "Find the orbital-plane normal",
              explanation: "The cross product of position and velocity produces specific angular momentum. Because h is perpendicular to both r and v, it identifies the orientation of the orbital plane.",
              equation: "h = r × v\np = |h|² / μ",
              result: "The plane normal h and semi-latus rectum p.",
            },
            {
              title: "Locate the line of nodes",
              explanation: "Cross the inertial +Z unit vector k with h. The resulting node vector lies in the reference XY plane and points toward the ascending node, where the orbit crosses from negative to positive Z.",
              equation: "n = k × h    where k = [0, 0, 1]",
              result: "The reference direction needed to measure RAAN and argument of periapsis.",
            },
            {
              title: "Calculate the eccentricity vector",
              explanation: "The eccentricity vector lies in the orbital plane and points from the focus toward periapsis. Its magnitude determines the conic shape.",
              equation: "e = ((v² − μ/r)r − (r · v)v) / μ\ne = |e|",
              result: "Periapsis direction and classification: circular, elliptic, parabolic, or hyperbolic.",
            },
            {
              title: "Calculate orbital energy and semi-major axis",
              explanation: "Specific mechanical energy combines kinetic and gravitational potential energy. Elliptic energy is negative, parabolic energy is zero, and hyperbolic energy is positive.",
              equation: "ε = v²/2 − μ/r\na = −μ/(2ε)    when ε ≠ 0",
              result: "The conic’s energy and size. An exactly parabolic orbit has no finite semi-major axis.",
            },
            {
              title: "Determine the three orientation angles",
              explanation: "Inclination is measured from +Z to h. RAAN is measured in the reference XY plane from +X to n. Argument of periapsis is measured in the orbital plane from n to e. Signed atan2-style relations preserve the correct quadrant.",
              equation: "i = atan2(√(hx² + hy²), hz)\nΩ = atan2(ny, nx)\nω = signed angle from n to e about h",
              result: "The complete orientation of the orbital plane and periapsis direction.",
            },
            {
              title: "Locate the spacecraft with true anomaly",
              explanation: "True anomaly is the signed angle from the eccentricity vector to the current position, measured about h in the direction of motion. The polar conic equation must reproduce the current radius.",
              equation: "ν = signed angle from e to r about h\nr = p / (1 + e cos ν)",
              result: "The spacecraft’s instantaneous location on the osculating conic.",
            },
            {
              title: "Derive useful orbit properties",
              explanation: "Once p, e, a, and μ are known, apsis radii and the elliptic period follow directly. Apoapsis and period do not exist for open conics.",
              equation: "rp = p/(1 + e)\nra = p/(1 − e)    for e < 1\nT = 2π√(a³/μ)    for a > 0",
              result: "Periapsis, apoapsis, period, surface-intersection status, and plot limits.",
            },
            {
              title: "Reverse the conversion in perifocal coordinates",
              explanation: "For COE-to-state conversion, first construct position and velocity in the perifocal PQW frame. In this frame, P points toward periapsis and W is parallel to h.",
              equation: "rPQW = p/(1 + e cos ν) [cos ν, sin ν, 0]\nvPQW = √(μ/p) [−sin ν, e + cos ν, 0]",
              result: "A simple state expressed directly in the orbital plane.",
            },
            {
              title: "Rotate PQW into the inertial frame",
              explanation: "Apply the RAAN, inclination, and argument-of-periapsis rotations to both vectors. Using the same rotation for position and velocity preserves the orbital geometry.",
              equation: "Q = R₃(Ω) R₁(i) R₃(ω)\nr = Q rPQW    v = Q vPQW",
              result: "The Cartesian state in the user-supplied central-body inertial axes.",
            },
            {
              title: "Handle singular cases explicitly",
              explanation: "Circular or equatorial orbits make some classical angles physically undefined. The tool sets undefined angles to zero and stores the remaining observable longitude as argument of latitude, longitude of periapsis, or true longitude.",
              result: "Deterministic, repeatable elements instead of unstable angles caused by floating-point noise.",
            },
          ]}
        />
        <ScientificSources />
      </section>
    </div>
  );
}

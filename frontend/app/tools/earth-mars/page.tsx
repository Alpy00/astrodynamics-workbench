import { ScientificSources } from "@/components/scientific-sources";
import type { Metadata } from "next";

import { CalculationWalkthrough } from "@/components/calculation-walkthrough";
import { MissionDesigner } from "@/components/mission-designer";

export const metadata: Metadata = { title: "Earth–Mars Mission Designer" };

export default function EarthMarsPage() {
  return (
    <div className="page-shell mission-page">
      <header className="tool-intro">
        <div>
          <p className="eyebrow">02 / Interplanetary trajectories</p>
          <h1>Earth–Mars transfers</h1>
          <p className="lead">Search launch windows, compare zero-revolution Lambert transfers, and inspect a selected heliocentric trajectory.</p>
        </div>
        <div className="model-card">
          <span>MODEL SCOPE</span>
          <dl><div><dt>Departure</dt><dd>Earth</dd></div><div><dt>Arrival</dt><dd>Mars</dd></div><div><dt>Central body</dt><dd>Sun</dd></div><div><dt>Frame</dt><dd>Heliocentric · ICRS axes</dd></div><div><dt>Ephemeris</dt><dd>Astropy built-in</dd></div><div><dt>Lambert branch</dt><dd>M = 0 · prograde · low path</dd></div></dl>
        </div>
      </header>
      <MissionDesigner />
      <section className="methodology section" id="methodology">
        <div className="section-heading"><div><p className="eyebrow">Methodology</p><h2>What the analysis computes.</h2></div><p>The model is useful for preliminary design and learning. It is not a high-fidelity operational navigation product.</p></div>
        <div className="method-grid">
          <article><span>01</span><h3>Heliocentric ephemeris</h3><p>Earth and Mars barycentric ICRS states are evaluated by Astropy at each TDB instant. The Sun state is subtracted, producing a Sun-centered inertial origin while retaining ICRS-parallel axes.</p></article>
          <article><span>02</span><h3>Lambert’s problem</h3><p>Given departure position r₁, arrival position r₂, flight time Δt, and solar μ, the Izzo solver finds transfer velocities v₁ and v₂ for the zero-revolution, prograde, low-path branch.</p></article>
          <article><span>03</span><h3>Departure energy</h3><p>Departure hyperbolic excess is the transfer velocity relative to Earth. Characteristic energy is its squared magnitude.</p><div className="equation">v∞,dep = ‖v₁ − vEarth‖<br />C3 = v²∞,dep</div></article>
          <article><span>04</span><h3>Arrival conditions</h3><p>Arrival hyperbolic excess is the difference between transfer and Mars heliocentric velocities at the common arrival epoch.</p><div className="equation">v∞,arr = ‖v₂ − vMars‖</div></article>
          <article><span>05</span><h3>Porkchop plot</h3><p>Every departure-date/flight-time cell becomes one candidate. Arrival date equals departure date plus time of flight. Low-energy islands reveal favorable launch opportunities; high values can be masked without deleting results.</p></article>
          <article><span>06</span><h3>Trajectory sampling</h3><p>The spacecraft state is propagated under solar point-mass gravity with numerical integration. Earth and Mars tracks come from ephemeris samples over the same interval.</p></article>
        </div>
        <div className="limitations panel"><h3>Assumptions & limitations</h3><p>Point-mass solar gravity for the transfer arc; no planetary sphere-of-influence modeling, launch-site rotation, parking-orbit injection, finite burns, perturbations, navigation uncertainty, or differential correction. Astropy’s built-in ephemeris is deterministic and convenient but lower fidelity than a selected JPL SPK kernel. Dates enter as UTC civil midnights and are evaluated at the corresponding TDB instants. Mars uses the approximate PLAN94 ephemeris: differences from JPL Horizons can reach tens of thousands of kilometres. Numerical endpoint closure measures solver consistency, not physical position accuracy. Departure and arrival dates are limited to 1972–2099. Future UTC conversion uses the installed leap-second table.</p></div>
        <CalculationWalkthrough
          title="Earth to Mars calculation step by step"
          intro="Follow one cell of the porkchop plot from a departure date and flight time to its C3 and arrival velocity. The full search repeats these same steps for every grid cell."
          symbols={[
            { symbol: "rE, vE", meaning: "Earth heliocentric position (km) and velocity (km/s) at departure" },
            { symbol: "rM, vM", meaning: "Mars heliocentric position (km) and velocity (km/s) at arrival" },
            { symbol: "v₁, v₂", meaning: "Lambert transfer velocity at departure and arrival (km/s)" },
            { symbol: "Δt", meaning: "Selected time of flight (s internally; days in the interface)" },
            { symbol: "μ☉", meaning: "Solar gravitational parameter (km³/s²)" },
            { symbol: "v∞", meaning: "Planet-relative hyperbolic-excess speed (km/s)" },
            { symbol: "C3", meaning: "Characteristic energy at departure (km²/s²)" },
          ]}
          steps={[
            {
              title: "Choose one departure and arrival epoch",
              explanation: "Select a departure date and a time of flight. The arrival civil date is their sum. Lambert flight time is the difference between the two TDB instants, including known leap seconds. Civil UTC dates are converted to the corresponding TDB instants because planetary ephemerides and dynamical calculations require a continuous astronomical time scale.",
              equation: "arrival civil date = departure civil date + TOF days\nΔt = tarrival,TDB − tdeparture,TDB",
              result: "Two precise epochs at which the planetary states must be evaluated.",
            },
            {
              title: "Obtain Earth, Mars, and Sun states",
              explanation: "The ephemeris supplies barycentric position and velocity vectors for each body. Barycentric means that the origin is the Solar System barycenter, not the Sun.",
              result: "Earth and Sun states at departure, plus Mars and Sun states at arrival, all expressed with ICRS-parallel axes.",
            },
            {
              title: "Move the origin to the Sun",
              explanation: "Subtract the Sun state at the same epoch from each planetary state. This changes the origin while keeping the axes parallel. Never subtract states from different epochs.",
              equation: "rE = rE,bary − r☉,bary    vE = vE,bary − v☉,bary\nrM = rM,bary − r☉,bary    vM = vM,bary − v☉,bary",
              result: "Consistent heliocentric boundary states for Earth and Mars.",
            },
            {
              title: "Solve Lambert’s boundary-value problem",
              explanation: "Lambert’s problem asks which initial velocity connects rE at departure to rM at arrival in exactly Δt under solar two-body gravity. The tool selects the zero-revolution, prograde, low-path solution.",
              equation: "Lambert(rE, rM, Δt, μ☉) → (v₁, v₂)",
              result: "The spacecraft heliocentric velocity immediately after departure and immediately before arrival.",
            },
            {
              title: "Calculate departure hyperbolic excess and C3",
              explanation: "Subtract Earth’s heliocentric velocity from the transfer velocity. This vector is the spacecraft velocity relative to Earth after it has escaped Earth’s local gravity. Squaring its magnitude gives C3.",
              equation: "v∞,dep = v₁ − vE\n|v∞,dep| = √(v∞,dep · v∞,dep)\nC3 = |v∞,dep|²",
              result: "A preliminary measure of the launch energy required for that candidate.",
            },
            {
              title: "Calculate the Mars arrival condition",
              explanation: "Subtract Mars’s heliocentric velocity from the transfer arrival velocity. The magnitude controls how energetic the approach is and strongly affects capture or flyby design.",
              equation: "v∞,arr = v₂ − vM\n|v∞,arr| = √(v∞,arr · v∞,arr)",
              result: "The incoming planet-relative speed at Mars before capture or atmospheric effects.",
            },
            {
              title: "Repeat the calculation across the search grid",
              explanation: "The same boundary-state, Lambert, and metric calculation is repeated for every departure-date and time-of-flight pair. A failed Lambert solution becomes an empty cell instead of stopping the search.",
              result: "Rectangular arrays of C3, departure v∞, and arrival v∞ for the porkchop plot.",
            },
            {
              title: "Rank and inspect a candidate",
              explanation: "Candidates are ranked by the selected metric. For a chosen cell, the spacecraft is numerically propagated from (rE, v₁) under solar point-mass gravity and plotted with sampled Earth and Mars ephemerides.",
              equation: "r¨ = −μ☉ r / |r|³",
              result: "A trajectory sketch and an independent endpoint check for the selected transfer.",
            },
          ]}
        />
        <ScientificSources />
      </section>
    </div>
  );
}

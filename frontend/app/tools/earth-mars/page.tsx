import { CalculationWalkthrough } from "@/components/calculation-walkthrough";
import { Equation, MathText } from "@/components/math";
import { MissionDesigner } from "@/components/mission-designer";
import { ScientificSources } from "@/components/scientific-sources";
import { ModulePage } from "@/components/module-page";
import { moduleMetadata } from "@/lib/labs";
import { tex } from "@/lib/tex";

export const metadata = moduleMetadata("/tools/earth-mars");

export default function EarthMarsPage() {
  return (
    <ModulePage path="/tools/earth-mars" className="" deeper={<>
        <p className="deeper-lead">Search launch windows, compare zero-revolution Lambert transfers, and inspect a selected heliocentric trajectory. The model is useful for preliminary design and learning. It is not a high-fidelity operational navigation product.</p>
        <section><h3>The model at a glance</h3><dl className="glance"><div><dt>Departure</dt><dd>Earth</dd></div><div><dt>Arrival</dt><dd>Mars</dd></div><div><dt>Central body</dt><dd>Sun</dd></div><div><dt>Frame</dt><dd>Heliocentric · ICRS axes</dd></div><div><dt>Ephemeris</dt><dd>Astropy built-in</dd></div><div><dt>Lambert branch</dt><dd>M = 0 · prograde · low path</dd></div></dl></section>
        <section><h3>Key ideas</h3><div className="method-grid">
          <article><h4>Heliocentric ephemeris</h4><p>Earth and Mars barycentric ICRS states are evaluated by Astropy at each TDB instant. The Sun state is subtracted, producing a Sun-centered inertial origin while retaining ICRS-parallel axes.</p></article>
          <article><h4>Lambert’s problem</h4><p><MathText>{tex`Given departure position $\bm{r}_1$, arrival position $\bm{r}_2$, flight time $\Delta t$, and solar $\mu$, the Izzo solver finds transfer velocities $\bm{v}_1$ and $\bm{v}_2$ for the zero-revolution, prograde, low-path branch.`}</MathText></p></article>
          <article><h4>Departure energy</h4><p>Departure hyperbolic excess is the transfer velocity relative to Earth. Characteristic energy is its squared magnitude.</p><Equation lines={[tex`v_{\infty,\text{dep}} = \left|\bm{v}_1 - \bm{v}_E\right|`, tex`C_3 = v_{\infty,\text{dep}}^2`]} /></article>
          <article><h4>Arrival conditions</h4><p>Arrival hyperbolic excess is the difference between transfer and Mars heliocentric velocities at the common arrival epoch.</p><Equation lines={[tex`v_{\infty,\text{arr}} = \left|\bm{v}_2 - \bm{v}_M\right|`]} /></article>
          <article><h4>Porkchop plot</h4><p>Every departure-date/flight-time cell becomes one candidate. Arrival date equals departure date plus time of flight. Low-energy islands reveal favorable launch opportunities; high values can be masked without deleting results.</p></article>
          <article><h4>Trajectory sampling</h4><p>The spacecraft state is propagated under solar point-mass gravity with numerical integration. Earth and Mars tracks come from ephemeris samples over the same interval.</p></article>
        </div></section>
        <CalculationWalkthrough
          intro={tex`Follow one cell of the porkchop plot from a departure date and flight time to its $C_3$ and arrival velocity. The full search repeats these same steps for every grid cell.`}
          symbols={[
            { symbol: tex`$\bm{r}_E$, $\bm{v}_E$`, meaning: "Earth heliocentric position (km) and velocity (km/s) at departure" },
            { symbol: tex`$\bm{r}_M$, $\bm{v}_M$`, meaning: "Mars heliocentric position (km) and velocity (km/s) at arrival" },
            { symbol: tex`$\bm{v}_1$, $\bm{v}_2$`, meaning: "Lambert transfer velocity at departure and arrival (km/s)" },
            { symbol: tex`$\Delta t$`, meaning: "Selected time of flight (s internally; days in the interface)" },
            { symbol: tex`$\mu_\odot$`, meaning: "Solar gravitational parameter (km³/s²)" },
            { symbol: tex`$v_\infty$`, meaning: "Planet-relative hyperbolic-excess speed (km/s)" },
            { symbol: tex`$C_3$`, meaning: "Characteristic energy at departure (km²/s²)" },
          ]}
          steps={[
            {
              title: "Choose one departure and arrival epoch",
              explanation: "Select a departure date and a time of flight. The arrival civil date is their sum. Lambert flight time is the difference between the two TDB instants, including known leap seconds. Civil UTC dates are converted to the corresponding TDB instants because planetary ephemerides and dynamical calculations require a continuous astronomical time scale.",
              equation: [tex`\text{arrival date} = \text{departure date} + \text{time of flight}`, tex`\Delta t = t_{\text{arr, TDB}} - t_{\text{dep, TDB}}`],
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
              equation: [tex`\bm{r}_E = \bm{r}_{E,\text{bary}} - \bm{r}_{\odot,\text{bary}}`, tex`\bm{v}_E = \bm{v}_{E,\text{bary}} - \bm{v}_{\odot,\text{bary}}`, tex`\bm{r}_M = \bm{r}_{M,\text{bary}} - \bm{r}_{\odot,\text{bary}}`, tex`\bm{v}_M = \bm{v}_{M,\text{bary}} - \bm{v}_{\odot,\text{bary}}`],
              result: "Consistent heliocentric boundary states for Earth and Mars.",
            },
            {
              title: "Solve Lambert’s boundary-value problem",
              explanation: tex`Lambert’s problem asks which initial velocity connects $\bm{r}_E$ at departure to $\bm{r}_M$ at arrival in exactly $\Delta t$ under solar two-body gravity. The tool selects the zero-revolution, prograde, low-path solution.`,
              equation: [tex`\text{Lambert}(\bm{r}_E,\ \bm{r}_M,\ \Delta t,\ \mu_\odot) \to (\bm{v}_1,\ \bm{v}_2)`],
              result: "The spacecraft heliocentric velocity immediately after departure and immediately before arrival.",
            },
            {
              title: "Calculate departure hyperbolic excess and C3",
              explanation: tex`Subtract Earth’s heliocentric velocity from the transfer velocity. This vector is the spacecraft velocity relative to Earth after it has escaped Earth’s local gravity. Squaring its magnitude gives $C_3$.`,
              equation: [tex`\bm{v}_{\infty,\text{dep}} = \bm{v}_1 - \bm{v}_E`, tex`|\bm{v}_{\infty,\text{dep}}| = \sqrt{\bm{v}_{\infty,\text{dep}}\cdot\bm{v}_{\infty,\text{dep}}}`, tex`C_3 = |\bm{v}_{\infty,\text{dep}}|^2`],
              result: "A preliminary measure of the launch energy required for that candidate.",
            },
            {
              title: "Calculate the Mars arrival condition",
              explanation: "Subtract Mars’s heliocentric velocity from the transfer arrival velocity. The magnitude controls how energetic the approach is and strongly affects capture or flyby design.",
              equation: [tex`\bm{v}_{\infty,\text{arr}} = \bm{v}_2 - \bm{v}_M`, tex`|\bm{v}_{\infty,\text{arr}}| = \sqrt{\bm{v}_{\infty,\text{arr}}\cdot\bm{v}_{\infty,\text{arr}}}`],
              result: "The incoming planet-relative speed at Mars before capture or atmospheric effects.",
            },
            {
              title: "Repeat the calculation across the search grid",
              explanation: "The same boundary-state, Lambert, and metric calculation is repeated for every departure-date and time-of-flight pair. A failed Lambert solution becomes an empty cell instead of stopping the search.",
              result: tex`Rectangular arrays of $C_3$, departure $v_\infty$, and arrival $v_\infty$ for the porkchop plot.`,
            },
            {
              title: "Rank and inspect a candidate",
              explanation: tex`Candidates are ranked by the selected metric. For a chosen cell, the spacecraft is numerically propagated from $(\bm{r}_E, \bm{v}_1)$ under solar point-mass gravity and plotted with sampled Earth and Mars ephemerides.`,
              equation: [tex`\ddot{\bm{r}} = -\frac{\mu_\odot\,\bm{r}}{|\bm{r}|^3}`],
              result: "A trajectory sketch and an independent endpoint check for the selected transfer.",
            },
          ]}
        />
        <section><h3>What the model leaves out</h3><p>Point-mass solar gravity for the transfer arc; no planetary sphere-of-influence modeling, launch-site rotation, parking-orbit injection, finite burns, perturbations, navigation uncertainty, or differential correction. Astropy’s built-in ephemeris is deterministic and convenient but lower fidelity than a selected JPL SPK kernel. Dates enter as UTC civil midnights and are evaluated at the corresponding TDB instants. Mars uses the approximate PLAN94 ephemeris: differences from JPL Horizons can reach tens of thousands of kilometres. Numerical endpoint closure measures solver consistency, not physical position accuracy. Departure and arrival dates are limited to 1972–2099. Future UTC conversion uses the installed leap-second table.</p></section>
        <ScientificSources />
      </>}>
      <MissionDesigner />
    </ModulePage>
  );
}

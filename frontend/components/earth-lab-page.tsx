import { EarthLab } from "@/components/earth-lab";
import { CalculationWalkthrough } from "@/components/calculation-walkthrough";
import { Sources } from "@/components/lab-page";
import { ModulePage } from "@/components/module-page";
import type { EarthLabKind } from "@/lib/earth-labs";

const content = {
  propagation: {
    subtitle: "Follow an orbit through time. Compare numerical integration with Kepler, then inspect the error and conserved quantities.",
    scope: [["Dynamics", "Point-mass Earth"], ["Reference", "Elliptic Kepler solution"], ["Integrator", "Adaptive DOP853"], ["Duration", "Up to 7 days"]],
    intro: "One initial orbit, two independent ways to advance it. The comparison measures numerical agreement within the two-body model.",
    steps: [
      { title: "Define the initial ellipse", explanation: "Add the WGS84 equatorial radius to the radial apsis altitudes. Inclination, RAAN, periapsis argument, and true anomaly orient the initial state in the fixed mean equator/equinox of the UTC epoch.", equation: "rp = R + hp;  ra = R + ha\na = (rp + ra)/2;  e = (ra − rp)/(ra + rp)", result: "A consistent initial position and velocity in km and km/s." },
      { title: "Advance mean anomaly", explanation: "Convert the initial true anomaly to eccentric anomaly and mean anomaly. Mean anomaly then grows uniformly with elapsed SI time.", equation: "n = √(μ/a³)\nM(t) = M₀ + nt;  M₀ = E₀ − e sin E₀", result: "The reference orbital phase at each requested time." },
      { title: "Solve Kepler’s equation", explanation: "Newton iteration solves for eccentric anomaly at each time without integrating the trajectory. Perifocal positions and velocities are rotated into the initial inertial axes.", equation: "E − e sin E = M\nrPQW = [a(cos E − e), a√(1−e²) sin E, 0]", result: "An independent two-body reference trajectory." },
      { title: "Integrate the equations of motion", explanation: "DOP853 advances the same initial state with adaptive steps. The selected relative tolerance controls local error estimation; plot samples control display resolution independently.", equation: "dr/dt = v\ndv/dt = −μr / |r|³", result: "A numerical trajectory sampled at the same elapsed times as the reference." },
      { title: "Inspect agreement and invariants", explanation: "Compare positions as vectors. Check the relative changes in specific energy and angular-momentum magnitude. A tighter tolerance may cease to change the result once roundoff or the step-size cap dominates.", equation: "error(t) = |rnumerical − rKepler|\nε = |v|²/2 − μ/|r|;  h = r × v", result: "Position error and conservation diagnostics, without implying accuracy for unmodelled forces." },
    ],
  },
  perturbations: {
    subtitle: "See how Earth’s shape, atmospheric drag, and the Sun and Moon change an orbit. Switch forces independently and compare with Kepler.",
    scope: [["Gravity", "Central + optional J₂"], ["Atmosphere", "Illustrative exponential"], ["Third bodies", "Optional Sun / Moon"], ["Duration", "Up to 7 days"]],
    intro: "The selected forces act on the same initial orbit as the Kepler reference. Their separation represents a difference between physical models.",
    steps: [
      { title: "Keep a common initial state", explanation: "Every comparison starts with identical positions, velocities, epochs, and fixed mean-of-epoch axes. Turning every perturbation off recovers the propagation laboratory’s two-body dynamics.", equation: "a = acentral + aJ₂ + adrag + aMoon + aSun", result: "A controlled experiment in which each force can be isolated." },
      { title: "Add Earth’s quadrupole gravity", explanation: "The unnormalized WGS84 J₂ coefficient describes the leading oblateness term. The symmetry pole is the fixed initial mean pole. The first-order average nodal rate is a useful benchmark; short-period oscillations remain in the integrated elements.", equation: "dΩ/dt ≈ −(3/2) J₂ n [R / (a(1−e²))]² cos i", result: "Nodal precession and changing osculating elements. RAAN remains undefined for equatorial orbits." },
      { title: "Add a transparent drag model", explanation: "The atmosphere co-rotates about the initial mean pole. Relative velocity is converted from km/s to m/s before applying SI density and area-to-mass inputs. The resulting acceleration is converted back to km/s². Density parameters are illustrative and do not predict space weather.", equation: "ρ(h) = ρ₄₀₀ exp[−(h−400)/H]\naD = −½ ρ (Cd A/m) |vrel| vrel", result: "Sensitivity to atmospheric density and spacecraft ballistic properties. Integration ends at 120 km radial altitude." },
      { title: "Include differential third-body gravity", explanation: "Both Earth and the spacecraft accelerate toward the third body. Subtract Earth’s acceleration to obtain the geocentric disturbance. Approximate built-in Sun/Moon ephemerides are interpolated at intervals no longer than 30 minutes.", equation: "aB = μB [(rB−r)/|rB−r|³ − rB/|rB|³]", result: "Lunar and solar tidal accelerations expressed in the same fixed inertial axes." },
      { title: "Interpret the departure from Kepler", explanation: "The plotted separation includes the effects just added, so it is not an integration-error estimate. Two-body energy and total angular-momentum magnitude need not remain constant. The fitted RAAN trend requires at least two reference periods and includes all selected forces.", equation: "separation(t) = |rselected forces − rKepler|", result: "A force-model comparison with explicit assumptions, rather than an operational orbit forecast." },
    ],
  },
};
const PATHS = { propagation: "/tools/orbit-propagation", perturbations: "/tools/perturbations" };
const SOURCES = [
  ["NGA WGS84", "https://earth-info.nga.mil/?action=wgs84&dir=wgs84"],
  ["MIT gravitational perturbations", "https://ocw.mit.edu/courses/16-346-astrodynamics-fall-2008/resources/lec_30/"],
  ["ERFA Earth orientation", "https://github.com/liberfa/erfa/blob/master/src/c2t06a.c"],
  ["ERFA mean-of-epoch axes", "https://github.com/liberfa/erfa/blob/master/src/pmat06.c"],
  ["Astropy time scales", "https://docs.astropy.org/en/stable/time/index.html#time-deltas"],
  ["SciPy DOP853", "https://docs.scipy.org/doc/scipy/reference/generated/scipy.integrate.solve_ivp.html"],
] as const;

export function EarthLabPage({ kind }: { kind: EarthLabKind }) {
  const item = content[kind];
  return (
    <ModulePage path={PATHS[kind]} className="earth-page" deeper={<>
      <p className="deeper-lead">{item.subtitle}</p>
      <section><h3>The model at a glance</h3><dl className="glance">{item.scope.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl></section>
      <CalculationWalkthrough intro={item.intro} steps={item.steps} symbols={[
        { symbol: "r, v, t", meaning: "Position (km), velocity (km/s), elapsed SI time (s)" },
        { symbol: "μ, R", meaning: "Earth GM: 398600.4418 km³/s²; WGS84 equatorial radius: 6378.137 km" },
        { symbol: "a, e, i, Ω", meaning: "Semi-major axis (km), eccentricity, inclination, right ascension of the ascending node" },
        { symbol: "M, E, ν", meaning: "Mean, eccentric, and true anomalies; radians in the scientific core" },
        { symbol: "UTC / TT / UT1", meaning: "Civil time / uniform dynamical time / Earth-rotation time" },
      ]}/>
      <Sources items={SOURCES} />
    </>}>
      <EarthLab key={kind} kind={kind} />
    </ModulePage>
  );
}

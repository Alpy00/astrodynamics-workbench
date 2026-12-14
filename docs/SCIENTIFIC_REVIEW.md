# Scientific review

## Mars 2033 rehearsal

Reviewed on 2026-12-14. The example assumes 600 kg dry, 1,200 kg propellant,
335 s specific impulse, 300 km circular parking and capture orbits and a launcher
cap of 8 km²/s² for the injected mass. These are editable teaching assumptions.

### Dynamics and mass accounting

- At UTC midnight, evaluate Sun-centred, ICRS-parallel states in TDB. Solve a zero-revolution prograde low-path Lambert arc. Subtract each planet's velocity from the transfer velocity at the same epoch. C₃ is the squared magnitude of that difference at Earth.
- At periapsis, conservation of specific orbital energy gives vₚ² = v∞² + 2μ/r. The circular speed is √(μ/r). Tangential injection or capture therefore costs vₚ − √(μ/r), in km/s. See [NASA orbital mechanics](https://science.nasa.gov/learn/basics-of-space-flight/chapter4-1/).
- Earth uses the existing WGS84 equatorial radius 6,378.137 km and μ = 398,600.4418 km³/s². Mars uses [mean radius 3,389.5 km](https://ssd.jpl.nasa.gov/planets/phys_par.html) and [NAIF BODY499_GM](https://naif.jpl.nasa.gov/pub/naif/generic_kernels/pck/gm_de440.tpc) = 42,828.37362069909 km³/s². Each r is the corresponding radius plus altitude.
- The launcher supplies the Earth impulse. With no cruise consumption, the spacecraft arrives at wet mass m₀. The [ideal rocket equation](https://www1.grc.nasa.gov/beginners-guide-to-aeronautics/ideal-rocket-equation/) gives available Δv = vₑ ln(m₀/m dry), with vₑ = 0.00980665 km/s² × Isp. Capture requires m₀(1 − exp(−Δv/vₑ)) kg. In an infeasible case this is demand at the specified incoming mass. Changing the load also changes m₀ and may change the assumed launcher capability.
- The flyby ends at encounter and has no capture burn. The model assumes freely aligned impulsive burns, an unperturbed solar coast and instantaneous endpoint patches. Launch ascent, finite sphere-of-influence travel, aiming, deflection, correction reserves, atmospheric effects and landing are outside scope.

### Independent checks

The tests recompute all 11 delayed arrival dates with Gooding 1990 as a second Lambert algorithm. They compare departure C₃ and arrival v∞ with Izzo, integrate the states with DOP853, check final position within 0.2 km and velocity within 10⁻⁷ km/s, and bound relative specific energy and angular momentum drift at 10⁻⁸. They also invert the ideal rocket equation, check periapsis energies, test leap-second timing and retain the original full-grid regression. Numerical closure measures consistency within the model.

A separate check uses the geometric states in [horizons_mars2033.csv](../backend/tests/horizons_mars2033.csv), retrieved on 2026-12-14 from [JPL Horizons](https://ssd-api.jpl.nasa.gov/doc/horizons.html). To reproduce, request VECTORS, table 2, CENTER=500@10, REF_SYSTEM=ICRF, REF_PLANE=FRAME, VEC_CORR=NONE, OUT_UNITS=KM-S, TIME_TYPE=UT at midnight. Use Earth 399 (DE441) on 26 April and 6 May 2033, and Mars 499 (mar099) daily from 26 January to 5 February 2034. The Sun origin uses DE441. The fixture runs offline in tests. The application continues to use Astropy's built-in ephemeris.

| Departure UTC | Arrival UTC | App C₃ (km²/s²) | Horizons states + Gooding C₃ (km²/s²) | Both limits |
| --- | --- | ---: | ---: | --- |
| 26 Apr 2033 | 26 Jan 2034 | 7.74991 | 7.75124 | Pass |
| 6 May 2033 | 26 Jan 2034 | 28.03310 | 27.65179 | Fail |
| 6 May 2033 | 31 Jan 2034 | 7.97335 | 7.97286 | Pass |
| 6 May 2033 | 1 Feb 2034 | 7.97518 | 7.97539 | Pass |

Both sets of states give the same pass/fail decisions for the nominal plan and each delayed arrival. The difference in C₃ depends strongly on the geometry. For 1 February the app gives v∞ at Mars of 4.36228 km/s and a capture impulse of 3.09260 km/s. With Horizons states these become 4.36235 and 3.09265 km/s. This is an ephemeris sensitivity check under the same two-body assumptions. It does not validate operational targeting.

## Original review — 2026-09-05

Scope: the six implemented educational laboratories. This review does not certify flight use.

## Corrections

- Lambert duration is now the difference between UTC endpoints converted to TDB, including known leap seconds. Planet tracks and spacecraft integration use the same TDB sample epochs.
- Mission departure and arrival are constrained to 1972–2099: modern UTC within the ERFA EPV00 supported accuracy era. Future UTC relies on the installed leap-second table.
- An unavailable ephemeris epoch marks affected grid cells as failed without discarding healthy cells.
- Cached ephemeris vectors have immutable backing buffers.
- Propagation rejects malformed/nonfinite state vectors, elapsed times and gravitational parameters before integration.
- Near-equatorial inclination uses atan2(|n|, h_z), preserving information near 0 and 180 degrees.
- Finite plane-change costs use a cancellation-resistant half-angle formula.
- Combined maneuver optimization explicitly compares both endpoint solutions.
- Burn-direction labels resolve the actual velocity difference relative to pre-burn velocity and angular momentum, including anti-normal components.
- Bi-elliptic intermediate radii must be finite and positive. Close but distinct circular radii remain valid.
- Mission summaries and ranked tables both follow the requested optimization metric.
- Results retain their submitted body, and changed inputs show a stale-result notice. Animation state resets with the complete result.

## Independent checks

- Analytic circular quarter-orbit Lambert solution: μ=398600.4418 km³/s², r=7000 km; v=7.546053290107541 km/s, Δt=1457.1291594215038 s.
- 7000→42164 km Hohmann: Δv≈3.77072723 km/s, coast≈5.3273 h.
- 7000→7000.01 km Hohmann: Δv=5.39003229072e-6 km/s; small results remain nonzero in the UI.
- 2016-12-01→2017-01-01: 2678401.0008483073 elapsed TDB seconds, rather than 31×86400 seconds.
- Existing 2033 full-grid reference is retained without weakening its tolerance.

A read-only comparison with JPL Horizons used Sun-centered geometric ICRF vectors, KM-S, no aberration correction, target 399 at 2033-04-26 UTC midnight and target 499 at 2034-01-26 UTC midnight. Those endpoints give C3≈7.7512353 km²/s² and arrival v∞≈4.3763804 km/s. At these specific epochs the built-in Earth position differs by about 2.94 km and Mars by about 22,426 km. These are epoch-specific comparisons, not global accuracy guarantees.

## Model limits

Astropy built-in Mars uses approximate PLAN94, not a selected JPL SPK kernel. Numerical trajectory closure measures solver consistency and must not be confused with ephemeris accuracy. Transfer C3 is departure v∞ squared; it is not parking-orbit injection Δv. Classical-element classification treats |e−1|≤1e-8 as parabolic and e<1e-10 as circular. COE and maneuver animations are geometric and are labelled accordingly. Hohmann/bi-elliptic models use circular endpoint orbits and instantaneous burns; no drag, J2, third bodies, finite thrust or uncertainty are included.

## Primary sources

- [JPL NAIF osculating elements](https://naif.jpl.nasa.gov/pub/naif/toolkit_docs/C/cspice/oscelt_c.html)
- [JPL gravitational parameters](https://ssd.jpl.nasa.gov/astro_par.html)
- [JPL planetary dimensions](https://ssd.jpl.nasa.gov/planets/phys_par.html)
- [JPL satellite parameters](https://ssd.jpl.nasa.gov/sats/phys_par/)
- [IAU 2015 nominal solar radius, Resolution B3](https://www.iau.org/static/resolutions/IAU2015_English.pdf)
- [NASA trajectory metrics](https://trajbrowser.arc.nasa.gov/user_guide.php)
- [NASA finite maneuver vector geometry, §6.5](https://ntrs.nasa.gov/api/citations/19880020470/downloads/19880020470.pdf)
- [Astropy time arithmetic](https://docs.astropy.org/en/stable/time/index.html#time-deltas)
- [ERFA EPV00 accuracy interval](https://github.com/liberfa/erfa/blob/master/src/epv00.c)
- [ERFA PLAN94 accuracy](https://github.com/liberfa/erfa/blob/master/src/plan94.c)
- [JPL Horizons conventions](https://ssd.jpl.nasa.gov/horizons/manual.html)


## Earth-orbit laboratory extension

The new independent elliptic Kepler solution agrees with DOP853 for inclined eccentric orbits;
tests also cover circular quarter-period states and closure up to e=0.94. J₂ acceleration is
checked against a finite-difference gradient of its potential, and J₂-only propagation conserves
full potential energy and axial angular momentum. Fitted 48-hour prograde and retrograde node
rates agree within 2% of the first-order secular estimate (which omits short-period/higher-order
terms). Equatorial RAAN is null rather than a spurious numeric measurement.

Drag checks explicitly convert km/s to m/s and m/s² to km/s² and verify zero relative motion
produces zero drag. The illustrative atmosphere is ρ₄₀₀ exp[−(h−400)/H], with default
ρ₄₀₀=4×10⁻¹² kg/m³, H=60 km, Cd A/m=0.022 m²/kg. These defaults are illustrative inputs,
not observed densities or calibrated forecasts. A terminal event ends propagation at 120 km
radial altitude without modelling reentry. Lunar/solar acceleration subtracts Earth’s own
acceleration; tests cover the zero-offset and linear tidal limits and interpolation midpoints.

Ground tests verify WGS84 station radii, local overhead/horizon/below-horizon geometry, frame
and geodetic round trips, and nearly fixed longitude for a sidereal-period equatorial orbit.
Access-window boundaries meet the elevation mask independently of plot resolution. A grazing
window shorter than five seconds is retained even when the display grid has no sample inside it.
UTC outputs are verified across the 2016 leap second. Future dates use the installed leap table.

Ground-track fidelity is explicitly limited by UT1≈UTC, zero polar motion, an unperturbed Kepler
trajectory, and omission of terrain/refraction/light time/link budgets. Numerical root precision
is not a claim of operational timing accuracy. Initial radial apsis altitudes and output WGS84
geodetic heights are different quantities and are labelled separately.

### Additional primary sources

- [NGA WGS84 definition](https://earth-info.nga.mil/?action=wgs84&dir=wgs84)
- [MIT gravitational perturbations](https://ocw.mit.edu/courses/16-346-astrodynamics-fall-2008/resources/lec_30/)
- [ERFA mean-of-date rotation](https://github.com/liberfa/erfa/blob/master/src/pmat06.c)
- [ERFA celestial-to-terrestrial rotation](https://github.com/liberfa/erfa/blob/master/src/c2t06a.c)
- [SciPy DOP853 and event handling](https://docs.scipy.org/doc/scipy/reference/generated/scipy.integrate.solve_ivp.html)
- [Natural Earth public-domain terms](https://www.naturalearthdata.com/about/terms-of-use/)

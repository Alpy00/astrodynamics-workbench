# Mission design and operations laboratories (1.0.0)

Version 1.0.0 adds five laboratories and two studies inside existing ones. Each follows the project
rules: the science lives in `backend/src/astrodynamics`, one thin FastAPI route validates and calls it,
and the page only draws the result. Units are km, km/s and SI seconds inside the models unless a section
says otherwise; outputs name their units.

| Laboratory | Module | Route | Tests |
| --- | --- | --- | --- |
| Lunar landing | `lunar_landing.py` | `POST /api/v1/lunar-landing/plan` | `test_lunar_landing.py` |
| Moon mission budget | `lunar_mission.py` | `POST /api/v1/lunar-mission/plan` | `test_lunar_mission.py` |
| Collision avoidance | `conjunction.py` | `POST /api/v1/conjunction/assess` | `test_conjunction.py` |
| Orbit determination | `orbit_determination.py` | `POST /api/v1/orbit-determination/fit` | `test_orbit_determination.py` |
| Lifetime and disposal | `orbit_lifetime.py` | `POST /api/v1/orbit-lifetime/plan` | `test_orbit_lifetime.py` |
| Departure window (in Earth–Moon transfers) | `lunar_transfer.scan_direct_departures` | `POST /api/v1/lunar-transfer/scan` | `test_lunar_transfer.py` |
| Station keeping (in Earth–Moon orbits) | `station_keeping.py` | `POST /api/v1/cislunar/station-keeping` | `test_station_keeping.py` |

## Lunar landing

- **Frame:** Moon-centred inertial axes in the descent plane. The Moon is a uniform, non-rotating sphere
  (μ = 4902.800066 km³/s², R = 1737.4 km).
- **Phases:** an impulsive DOI burn from the circular orbit to a 15 km perilune and a coast to PDI. Braking
  uses closed-loop energy-optimal guidance (D'Souza 1997) with a linear acceleration profile, limited
  by thrust and throttle and integrated with a 400-step RK4. The search over flight time and range keeps
  the solution with the most propellant left. The cost has several shallow dips, so the six best places of a coarse
  grid are each refined. A constant-speed terminal descent follows.
- **Lowest thrust:** the engine never works below its minimum throttle. When the burning lander gets lighter than that thrust, it
  slows down below the planned speed. A lander that would stop and climb again before the ground has no answer: the page names the
  lowest thrust and the weight at the gate.
- **Altitude error:** guidance sees the true altitude plus a constant bias. A −5 km bias reproduces
  the HAKUTO-R Mission 1 failure: the lander hovered until its propellant ran out, then fell.
- **Site light:** Sun and Earth elevation over ±15 days from Astropy's ephemeris and the IAU Moon
  orientation.
- **Default (Apollo 11 site, 1000 kg, 3000 N, Isp 320 s):**
  - DOI 19.5 m/s, braking 1779 m/s over 451 s and 406 km, terminal 108 m/s.
  - Total about 1.91 km/s, close to the about 2.05 km/s reconstructed for Apollo (Wilhite et al. 2008).
- **Checks:** DOI against Hohmann, the guidance law in closed form, the rocket equation, convergence
  with four times as many steps, the coast against `solve_ivp`, every altitude-error outcome, and the last metres at the lowest
  thrust against `solve_ivp`.

## Moon mission budget

- Runs the direct transfer (TLI, C3, LOI) and the guided landing (DOI, descent) for one vehicle.
- Allowances: correction burns, hover time (lunar gravity × time) and a percentage Δv margin.
- **Stage model:** inert mass = fixed dry mass + tank fraction × propellant. A stage has the
  closed-form propellant `m_p = (R − 1)(P + D) / (1 − (R − 1) f)` with `R = exp(Δv / I_sp g₀)`.
  It is infeasible when `(R − 1) f ≥ 1`.
- **Two stages:** the lander is sized first and becomes the payload of a carrier stage, which is
  dropped in lunar orbit.
- **Closing the loop:** the landing depends on lander mass through thrust-to-weight. It is re-run
  until the descent Δv changes by less than 1 m/s.
- **Launcher capacity:** a user input. No launcher performance is assumed.
- **Default:** 100 kg payload, 300 kg lander dry mass, tank fraction 0.10, Isp 320 s.
  - 1211 kg at TLI and 2945 m/s after TLI, including a 138 m/s margin.
  - The 2500 kg capacity allows up to 526 kg of payload.
- **Checks:** the rocket equation for each stage, mass bookkeeping between burns and in the breakdown,
  linear payload sensitivity and its capacity inversion, and carrier separation before DOI.

## Collision avoidance

The close-up view draws each satellite's 3σ position cloud in the primary's own axes. Relative motion is a straight
line over those few seconds.

- **Encounter:** two circular orbits at the same altitude cross at the line of their planes; the secondary is
  offset by the requested radial and cross-track miss. The time of closest approach (TCA) is found by 10 s
  screening and Brent's method on the range rate.
- **Uncertainty:** RTN 1σ position errors as in a Conjunction Data Message, rotated to inertial axes and
  summed. Projected onto the plane normal to the relative velocity.
- **Probability:** 2-D Gaussian integral over the hard-body circle. The circle is cut into strips across the long
  axis of the cloud. Each strip is exact, and Gauss–Legendre adds them up. This stays right when the position
  errors are much smaller than the satellites. It is compared with Chan's series.
- **Dilution:** Pc for covariance scaled by k² and Alfano's maximum. The range of k, 0.05 to 20, grows until the
  maximum lies inside it.
- **Avoidance:** the Kepler state-transition matrix maps an along-track or radial burn at each lead
  time to the miss at TCA. Bracketing and bisection give the smallest burn below the threshold, rounded
  up to 0.1 mm/s. Exact two-body propagation then re-finds the same encounter and its Pc.
- **Default:** 134 m miss at 7.38 km/s, Pc 2.6 × 10⁻³ (Chan 2.5 × 10⁻³). A 7.6 mm/s along-track burn
  12 h before TCA moves the miss to 750 m and brings Pc below 10⁻⁴.
- **Checks:** encounter geometry and TCA recovery, the isotropic closed form, Monte Carlo with 4 million
  pairs of satellites moved by their own errors in three dimensions (4 %), monotonic dilution, minimality of the burn, linear vs exact miss, and direct propagation.

## Orbit determination

The page is called **Satellite tracking** since 2026-12-25. It also shows how the uncertainty shrinks with each pass
and grows between them: the measurement information collected so far, plus the first guess as a prior, is
carried to every moment with the transition matrix.

- **Stations:** approximate public coordinates of eight real sites:
  - Kiruna, Svalbard, Usuda, Canberra, Madrid, Goldstone, Hartebeesthoek and Santiago.
  - They are rotated with IAU 2006/2000A (UT1 ≈ UTC, no polar motion).
- **Measurements:** two-way range and range rate above an elevation mask, simulated from the truth with
  Gaussian noise from a fixed seed. They are labelled as simulated. There is no light time,
  atmosphere or bias.
- **Estimator:** batch weighted least squares for the epoch state, with partials chained through the Kepler
  transition matrix.
  - Columns are scaled, and the solver is Levenberg–Marquardt.
  - The arc grows pass by pass, so a first guess several km off converges.
  - The covariance `(HᵀWH)⁻¹` is carried forward with the transition matrix.
- **Model error:** the truth can include J2 while the estimator does not. The residual RMS then grows by
  orders of magnitude and the error leaves its covariance.
- **Default (500 × 520 km polar orbit, Kiruna + Svalbard, 24 h):** 476 measurements, weighted RMS 0.91,
  epoch error 0.1 m.
- **Checks:** partials against finite differences, station rotation round trip and speed, fit within 4σ,
  normalized error over eight seeds, the J2 signature, and that range-only is less certain.

## Lifetime and disposal

- **Atmosphere:** the Vallado (2013) piecewise exponential table, times one solar-activity factor.
  The curves for quiet, average and active Sun always use the same three factors.
  The table was checked against SatelliteToolbox's constants.
- **Dynamics:** Gauss's equations for a and e with drag along −v.
  - They are averaged over one orbit with 48-point Gauss–Legendre quadrature in eccentric anomaly.
  - The averaged equations are integrated with LSODA until the perigee falls below 120 km.
- **Rules:** FCC five-year rule (FCC 22-74, satellites launched after 29 September 2024) and the IADC
  25-year guideline.
- **Disposal:** a tangential burn at apogee lowers the perigee. Brent's method finds the highest perigee
  that still meets the rule, which gives the smallest burn. A direct re-entry (50 km perigee) is shown
  for comparison.
- **Default (150 kg, 1 m², C_D 2.2, 550 km circular):** about 8 years, so the FCC rule fails. A
  14.8 m/s burn to a 496 km perigee brings re-entry inside 5 years.
- **Checks:** the table values and monotonic density, the circular closed form, the averaged rate against
  five revolutions of direct Cartesian integration (2 %), the apogee burn against vis-viva, and the
  trends with density and altitude.

## Departure window

Each date in the span is a full direct-transfer solve with the lab's other inputs, up to 16 dates.
A date without a solution is listed with its reason; the scan continues. For March 2027 the total
changes by about 20 m/s over the month. TLI is cheapest when the Moon is near perigee, LOI near
apogee, and the cheapest total comes when the Moon is far.

## Station keeping

- **Control law:** Floquet-mode targeting in the CR3BP. Once per revolution, at the apolune crossing of
  the x–z plane, a minimum-norm burn removes the component of the estimated deviation along the left
  eigenvector of the monodromy matrix for its unstable multiplier.
- **Errors:** navigation errors (position and velocity, 1σ) and burn errors (magnitude and pointing).
  The Monte Carlo uses a fixed seed. A trial fails beyond 5000 km, and the remaining trials continue.
  Lost trials are counted apart and do not enter the average cost.
- **Default (9:2 NRHO, 1 km / 1 cm/s navigation, 2 % and 1° execution, 40 trials, 10 revolutions):**
  about 2 cm/s per revolution, 1.2 m/s per year. In the CR3BP this is the same order as published
  ephemeris-model estimates.
- **Checks:** the left eigenvector, cancellation and minimum norm, almost no Δv with perfect knowledge,
  ten times the error giving ten times the Δv, and failures reported without aborting for an L1 halo
  that grows about 1400-fold per revolution.

## Sources

- D'Souza, C. *An optimal guidance law for planetary landing*, AIAA 1997-3709.
- Wilhite, A. et al. *Lunar module descent mission design*, AIAA 2008-6939.
- Chan, F. K. *Spacecraft Collision Probability*, AIAA 2008.
- Alfano, S. *Relating position uncertainty to maximum conjunction probability*, J. Astronaut. Sci. 53 (2005).
- NASA *Conjunction Assessment and Collision Avoidance Best Practices Handbook*, 2026.
- Tapley, Schutz and Born, *Statistical Orbit Determination*, Elsevier 2004.
- Vallado, D. *Fundamentals of Astrodynamics and Applications*, 4th ed., 2013 (Table 8-4).
- FCC Second Report and Order 22-74 (2022).

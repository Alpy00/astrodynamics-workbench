# Advanced laboratories — 2026-12-16

Six laboratories were added in v0.6.0. Every request field has a default, so an empty JSON object
returns the example shown in the interface. Responses repeat the reference frame and the model limits.
Units are km, km/s, s and kg unless a field name says otherwise.

| Route under `/api/v1` | Module | Question |
| --- | --- | --- |
| `missions/earth-venus-mars/search` | `gravity_assist.py` | When is a Venus flyby worth it? |
| `missions/earth-mars/low-thrust` | `low_thrust.py` | When should an ion engine thrust? |
| `missions/mars-arrival/plan` | `mars_arrival.py` | Where to aim, and how to slow down? |
| `missions/mars-arrival/dispersion` | `dispersion.py` | How many imperfect launches still arrive? |
| `rendezvous/plan` | `rendezvous.py` | Which two burns reach a hold point safely? |
| `eclipse-power/analyze` | `eclipse_power.py` | Does the battery last through the shadow? |

## Venus gravity assist

Two zero-revolution prograde Lambert arcs meet at Venus. Each half of the flyby hyperbola turns the
path by `asin(1 / (1 + rp v∞² / μ))`. One bracketed root gives the shared periapsis. An ideal tangential
burn there matches unequal speeds. Passes below the altitude limit are rejected and counted. Costs run
from a 300 km circular Earth orbit to a 400 km circular Mars orbit. A failed cell never stops the search.

Default window, July 2029 to December 2030: leave on 31 January 2030, pass Venus on 13 July 2030 at
1,642 km, and reach Mars on 13 February 2031 for 7.66 km/s. Passing Venus raises the speed around the Sun by
5.11 km/s. The cheapest direct flight in the window leaves on 23 December 2030, takes 280 days and costs 6.22 km/s.
The Venus route therefore adds a launch opportunity here. It does not give the lowest cost.

Direct flights of 120 to 900 days and less than one lap are searched for every departure date. On the date of the
Venus launch the best of them costs 15.10 km/s and takes 740 days. That figure shows only that the date is poor for
flying direct. It is not a saving, so the page does not present it as one.

| Launch window | By way of Venus | Best direct | Direct on the same date | Speed gained at Venus |
|---|---|---|---|---|
| 2028 | 7.97 km/s | 5.86 km/s | 15.93 km/s | 3.54 km/s |
| 2030 | 7.66 km/s | 6.22 km/s | 15.10 km/s | 5.11 km/s |
| 2034 | 7.79 km/s | 5.74 km/s | 12.34 km/s | 2.30 km/s |

One window holds several separate cheap valleys. The search improves the six best grid cells that lie apart to whole days, then
tries every day within 12 days of the best one. The dates and costs changed on 2027-01-01, when only one cell had been improved
before.

## Low-thrust transfer

A Sims-Flanagan transcription places one bounded impulse in the middle of each segment. Forward and
backward halves meet at a match point. SLSQP minimizes the summed impulse with analytic derivatives and
a smoothing term that is reduced in three stages. Arrival matches Mars's position and velocity, so the
budget excludes a capture spiral. Thrust and specific impulse stay constant with solar distance.
The result is a local optimum. The response says whether the optimizer converged.

## Mars arrival

The B-plane axis T is parallel to Mars's equator (IAU 2009 pole at J2000) and `R = S × T`. The aim size is
`|B| = rp √(1 + 2μ / (rp v∞²))`. Inclination follows `cos i = cos δ cos θ`, so inclinations below the approach
declination are refused with the reachable range. Aerobraking integrates drag over each ellipse with an
exponential, non-rotating atmosphere, then lowers apoapsis while trims hold periapsis. Density at 110 km is
an input because real density changes strongly between passes. Heat flux is `½ ρ v³`, an upper bound.

The default plan uses 3.09 km/s with the engine alone and 1.96 km/s with 362 drag passes over 113 days.
Trim burns and reserves are not included.

## Delivery accuracy

Every sample has an independent Gaussian launch error, imperfect tracking and imperfect burns. The whole
transfer is propagated nonlinearly with solar gravity. Two corrections target the planned position at the
planned arrival time. The final miss is projected on the nominal B-plane and converted to periapsis
altitude. The seed makes a run repeatable. Error sizes are user assumptions, not mission statistics.

With the default errors and 1,000 samples, 0% reach the 400 ± 50 km corridor without correction, 2.2% after one
correction and 77.5% after two. Burn error is the main driver. Reducing it from 1% to 0.2% brings every
sample in this run inside the corridor.

## Orbital rendezvous

The target flies a circular orbit. Axes are x away from Earth, y along the velocity and z along the orbit
normal. The Clohessy-Wiltshire solution estimates the first burn. Differential correction then moves the
exact two-body arrival point to within 1 mm of the hold point. For the default 15 km approach the
linear solution alone would miss by 418 m, more than the 200 m keep-out radius. Clearances use the
exact path at plotted samples and cover one orbit after a missed second burn. The transfer-time scan
uses the linear estimate.

## Eclipse and power

Apparent discs of Earth and the Sun give a continuous visible fraction through penumbra and umbra. Shadow
boundaries are refined to 10 ms. Array output uses the solar distance, and either Sun-tracking panels or a
fixed panel facing away from Earth. The battery clips at empty and full, and unmet load is reported.
The yearly survey adds mean J₂ nodal precession, a circular mean orbit and a cylindrical shadow. Earth is
spherical, and refraction, temperature and ageing are omitted.

## Checks

`backend/tests/test_advanced_labs.py` includes these independent checks:

- The universal-variable propagator against DOP853 for closed and open conics, plus a symplectic check of its transition matrix.
- A ballistic flyby against one hyperbola, and leg endpoints against the ephemerides.
- A complete low-thrust replay with DOP853 arriving within 500 km and 0.1 m/s of Mars, and analytic against finite-difference derivatives.
- B-plane targets flown to the requested periapsis and inclination, and drag quadrature against a numerically integrated pass.
- Zero errors landing on the aim point, shrinking delivery after each correction, and repeatable seeds.
- The rendezvous matrix against its differential equation, quadratic growth of its error, and the corrected burn flown with DOP853.
- Eclipse length against the cylindrical formula, and a battery energy balance.

The 2033 Earth–Mars reference test is unchanged.

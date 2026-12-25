# Earth–Moon transfer laboratory — 2026-12-19

`POST /api/v1/lunar-transfer/design` designs one transfer from a circular parking orbit to a circular
lunar orbit. Send `"kind": "direct"` for a transfer of a few days or `"kind": "low-energy"` for a
Sun-assisted ballistic transfer of several months. The page asks for both with the same inputs and
compares them.

| Module | Role |
| --- | --- |
| `lunar_transfer.py` | Four-body dynamics, departure and arrival geometry, survey, Newton correction, sampled output |
| `frontend/components/labs/lunar-transfer.tsx` | Form, three views of the routes, comparison table, distance chart |

## Request

| Field | Meaning | Limits | Default |
| --- | --- | --- | --- |
| `departure_utc` | TLI epoch, ISO 8601 with a timezone | 1972–2099 | 2027-01-15T00:00:00Z |
| `kind` | `direct` or `low-energy` | | `direct` |
| `parking_altitude_km` | Circular parking-orbit altitude | 160–2000 | 200 |
| `parking_inclination_deg` | Parking-orbit inclination to Earth's true equator of date | 2–178 | 28.5 |
| `lunar_altitude_km` | Circular lunar-orbit altitude | 20–5000 | 100 |
| `lunar_inclination_deg` | Lunar-orbit inclination to the Moon's IAU equator | 10–170 | 90 |
| `direct_days` | Direct flight time, TLI to perilune (ignored for `low-energy`) | 2.5–6.5 | 4.5 |
| `spacecraft_mass_kg`, `isp_s` | Mass before LOI and the LOI engine's specific impulse | 10–100,000; 50–500 | 1000; 320 |

A failed search returns HTTP 422 with the reason. That is not an error in the request: no transfer
was found for that date and geometry.

## Model

- **Origin, axes, time:** Earth's centre, ICRS-parallel axes, km, km/s and TDB seconds after TLI.
- **Forces:** point-mass Earth, Moon and Sun, with the indirect terms of a geocentric frame. Moon and
  Sun positions come from Astropy's built-in ephemeris (ERFA `moon98`, `epv00`) through cubic splines
  sampled every 3 hours; the spline differs from the ephemeris by under 5 m for the Moon and 50 m for the Sun.
  Earth's oblateness, the Moon's gravity field, radiation pressure and relativity are left out.
- **Departure:** one impulsive TLI burn along the velocity of the circular parking orbit, so the
  burn point is perigee. The parking orbit's node and inclination are measured from Earth's true equator and
  equinox of date (`erfa.pnm06a`, IAU 2006/2000A). Unknowns: node Ω, burn point u and speed v₀.
- **Arrival:** one impulsive LOI burn at perilune to the circular speed √(μ☾/r). Inclination is measured from the Moon's IAU pole
  (Archinal et al. 2011). The range stops 10° short of the lunar equator. Close to the
  equator the approach asymptote cannot reach the target inclination, and the problem is not smooth.
- **Propellant:** m_prop = m₀(1 − exp(−Δv / (Isp g₀))), g₀ = 9.80665 m/s².

## Search and correction

1. **Survey.** A grid of Ω and u in 10° steps, with v₀ from a two-body time-of-flight estimate
   (direct) or from C3 between −0.8 and −0.5 km²/s² (low-energy). The grid is integrated
   with a vectorised Dormand–Prince 5(4) scheme, each trajectory with its own step (rtol 1e-9). Trajectories that come
   within 40,000 km of the Moon are read as Moon-centred conics.
2. **Ranking.** Direct candidates are ordered by how far they miss the target radius, inclination and time.
   Low-energy candidates are ordered by their perilune speed if their Moon-centred energy were kept
   down to the target radius. That speed sets the LOI cost and stays almost constant along a family.
3. **Newton correction.** The nominal trajectory and three perturbed trajectories are integrated with
   shared DOP853 steps (rtol 1e-12) up to the nominal perilune. Finite differences give the Jacobian.
   The direct case solves three conditions (radius, inclination, time). The low-energy case solves
   two (radius, inclination) with the least-norm step. Steps are clipped and halved until the
   residual falls. If plain Newton stalls, the targets are approached in stages.
4. **Choice.** Up to three distinct solutions are kept and the one with the lowest LOI is returned. The others are
   listed as alternatives. Tolerances: 50 m in radius, 0.001° in inclination, 5 s in time.

## Response

`tli`, `arrival` and `loi` blocks (Δv, C3, perilune speed, Moon-centred energy, propellant). It also gives
`perilune_change_km_per_mm_s`, the TLI state `state_icrs_km_km_s` at full precision, `trajectory`
(J2000-ecliptic inertial and Sun–Earth rotating samples with the Moon's path), `arrival_view` (the last
12,000 km in perilune axes), `solver` statistics, `alternatives`, `frame` and `notices`.

## Checks

`backend/tests/test_lunar_transfer.py` checks the following:

- The acceleration against the existing third-body formula.
- Departure states.
- Periapsis against a two-body integration.
- The spline against Astropy.
- A forward and backward round trip within 0.5 m.
- Survey results against the corrected flight.
- Both transfers re-propagated from the returned state with an independent RK45 integrator:
  - direct within 0.5 km and 60 s;
  - low-energy within 5 km and 600 s, because that path is about 4,000 times more sensitive.

Direct results fall inside published ranges: TLI about 3.1 km/s, C3 about −2 km²/s² and LOI about
0.8–0.9 km/s for a 100 km orbit. Low-energy results fall inside them too: flight times of 2.5 to 4 months, aphelion about
1.5 million km and an LOI saving of 0.1–0.25 km/s. Parker & Anderson (2014) and Belbruno & Miller
(1993) give these ranges.

## Run time and limits

A direct design takes about 2 s; a low-energy design 8–18 s, cached for repeated requests. The grid is
coarse, so a finer search may find a cheaper low-energy transfer. No launch window, trajectory
correction manoeuvres or navigation errors are modelled, and the Moon's gravity field would change a
low orbit after arrival. Results are for learning and preliminary study.

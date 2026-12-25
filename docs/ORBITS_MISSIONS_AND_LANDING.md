# Orbit gallery, mission replay and landing simulator

Internal units are km, km/s, s and rad. All three modules run in `backend/src/astrodynamics`; the web
pages only draw the results.

## Orbit gallery (`orbit_gallery.py`)

Sixteen orbits, each computed on request:

- **Around the Earth** – space station, Sun-synchronous, navigation, geostationary, geostationary
  transfer, Molniya, Tundra, quasi-zenith and a 2:1 lunar resonance.
- **Around the Moon** – low mapping orbit, frozen orbit, near-rectilinear halo, distant retrograde.
- **Between the two** – L2 halo, Arenstorf's figure of eight, an orbit near the L4 point.

Earth orbits use point-mass gravity with averaged first-order J₂ rates. Sizes of the repeating orbits
are solved so that the ground path closes with that drift included. Lunar orbits add the Earth's tidal
pull, with the Moon on a circle of 384,400 km. The other orbits are periodic solutions of the circular
restricted three-body problem.

Checks: published NRHO period, critical inclination 63.43°, the Sun-synchronous condition, closed
ground paths, a frozen lunar orbit against its unfrozen neighbour, and closure of every periodic orbit.

## Mission replay (`mission_replay.py`, `mission_stories.py`, `coasting.py`, `apollo_11.py`)

Seventeen real missions of twelve agencies and companies are flown again and compared with tracked paths or
published numbers. The method, every result and every source are in [REAL_MISSIONS.md](REAL_MISSIONS.md).

## Landing simulator (`landing_simulator.py`)

The lander moves in one vertical plane over a round, non-rotating Moon. The state is downrange distance,
height, two speeds, tilt, mass and time. Gravity, the curvature term, thrust along the body axis and
falling mass are integrated with a fourth-order Runge–Kutta method, and touchdown is found inside the last step.

- `prepare` returns the start, lander, ground and a complete autopilot landing as an example.
- `step` advances the state by up to 10 s with the player's throttle and turn command, or with the
  autopilot (energy-optimal guidance to a gate, then a gentler final rule).
- The browser asks for short stretches ahead of its clock and interpolates between 0.1 s samples. The
  server keeps no state.
- A landing is safe below 3 m/s vertical, 1.2 m/s sideways, 10° lean and 10° slope. Up to 1.8 times a limit
  counts as damage.

The ground, the pad and both landers are invented; masses and engines are typical values.
Checks: free fall and energy, the rocket equation, step-size independence, and autopilot landings
from all starts with both landers.

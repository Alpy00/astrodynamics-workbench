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

## Mission replay (`mission_replay.py`, `coasting.py`, `apollo_11.py`)

Tracked states come from NASA/JPL Horizons and are stored in `data/flown_trajectories.json`
(`scripts/fetch_flown_trajectories.py`). Nothing is downloaded while the program runs.

**Flights near the Moon.** Each stretch starts from the tracked state right after an engine burn. The
Earth, Moon and Sun act as point masses, and the Earth's J₂ is included. The distance to the tracked
path is the test.

| Flight | Typical miss | Largest miss | Largest distance shown |
| --- | --- | --- | --- |
| Artemis I | 17 km | 247 km | |
| Artemis II | 9 km | 173 km | 413,144 km |
| CAPSTONE | 23 km | 1,324 km | about 1.5 million km |

**Apollo 11.** Horizons has no path for this flight, so it starts from the rounded numbers in NASA
SP-4029. Changing the injection speed by 4.9 m/s (of 10,835 m/s) makes the path meet the published
course correction and arrival height. Rows marked "Used" fix the flight; the others are tests:

| Test | Published | Computed |
| --- | --- | --- |
| Speed at the Moon | 8,250 ft/s | 8,253.5 ft/s |
| Burn that sends the crew home | 3,279 ft/s | 3,273.5 ft/s |
| Speed at the top of the atmosphere | 36,194.4 ft/s | 36,195.1 ft/s |

**Tours of the planets.** Only the encounter dates go in. Each leg is a Lambert arc around the Sun. The
bend at each planet gives the flyby distance, which is compared with the tracked one:

| Flyby | From the bend | Tracked |
| --- | --- | --- |
| Voyager 2, Jupiter | 694,978 km | 721,375 km |
| Voyager 2, Saturn | 156,605 km | 160,691 km |
| Voyager 2, Uranus | 107,552 km | 107,154 km |
| Voyager 1, Jupiter | 338,954 km | 348,436 km |

The Voyager 2 path stays within about 0.08% of its distance from the Sun, and Perseverance within 0.05%.

Left out: sunlight pressure, thruster puffs, finite burns, the uneven gravity of the Moon and, in the
tours, the pull of other planets during a leg.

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

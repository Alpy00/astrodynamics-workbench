# Launch from the Moon

`/tools/lunar-ascent` plans a launch from any point on the Moon into a round orbit. The science is in
`backend/src/astrodynamics/lunar_ascent.py`, the route is `POST /api/v1/lunar-ascent/plan`.

## The flight

1. **Rise.** Straight up for a few seconds.
2. **Climb.** Constant thrust. The tangent of the steering angle changes linearly with time. Five numbers
   (two for pitch, two for yaw, and the burn time) are solved so that the engine stops at the chosen height, in
   the launch plane, at the speed of an ellipse that touches the target height.
3. **Coast** for half a lap to the highest point. A short burn there makes the orbit round.
4. **Turn**, only when needed: a burn where the two planes cross changes the tilt.

The launch direction comes from the site and the target tilt. Without a turn the tilt
lies between the latitude of the site and 180° minus that latitude. If a ship already waits in orbit, its plane is fixed in space and the Moon
turns below it, so the site lies in that plane twice in 27.3 days. The page can wait for that moment or
launch at once and show the price.

## Inputs

| Field | Default | Unit |
| --- | --- | --- |
| `latitude_deg`, `longitude_deg` | 0.674, 23.473 (Apollo 11) | degrees |
| `launch_utc` | 2028-03-10 12:00 | UTC |
| `orbit_altitude_km`, `inclination_deg`, `heading` | 100, 90, north | km, degrees |
| `waiting_ship`, `node_longitude_deg`, `wait_for_plane` | off, 0, on | degrees |
| `insertion_altitude_km`, `rise_s` | 18, 10 | km, s |
| `mass_kg`, `propellant_kg`, `thrust_n`, `isp_s` | 4960, 2350, 15,570, 311 | kg, kg, N, s |

With these API defaults: 1,867 m/s in total, 442 s of climbing, 2,271 kg of propellant used and 79 kg left.

## Axes and limits

Moon-centred inertial axes that match the Moon's mean-Earth/polar axes at lift-off. The Moon is a smooth
sphere of 1737.4 km with point-mass gravity, and turns at its sidereal rate. Left out: mountains, mascons, the
Earth's pull, engine start-up, reserves and docking. Burns after the climb are instantaneous. The steering law
is near-optimal, not a proven minimum.

## Checks (`tests/test_lunar_ascent.py`)

| Check | Reference | Tolerance |
| --- | --- | --- |
| Apollo ascent: 6,055.7 ft/s and 4,966.7 lb | NASA TN D-6846 | 0.5% |
| Apollo ascent: 438 s | NASA TN D-6846 | 1.5% |
| The engine stops at the asked height, speed and plane | Direct integration | 0.1 m; 1 mm/s |
| Speed gained + gravity loss + steering loss = speed change of the engine | Bookkeeping | 0.5 m/s |
| Final orbit is round and closes after one lap | Geometry | 1 m |
| Tilt change | 2 v sin(i/2) | 0.01 m/s |

Also tested: an empty tank ends in a fall, a small shortage ends in an oval orbit, and the waiting ship's
plane passes over the site twice a month.

## Sources

- Bennett, *Apollo Experience Report: Mission Planning for Lunar Module Descent and Ascent*,
  [NASA TN D-6846 (1972)](https://ntrs.nasa.gov/citations/19720018205).
- Moon map: NASA Scientific Visualization Studio, [CGI Moon Kit](https://svs.gsfc.nasa.gov/4720), from Lunar
  Reconnaissance Orbiter images. Reduced to 4096×2048 pixels, with the contrast raised so that craters stay
  visible on small globes.

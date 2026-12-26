# Launch to orbit

`/tools/launch-to-orbit` asks why a rocket does not fly straight up. It launches the same rocket twice with a different lean.
The science is in `backend/src/astrodynamics/launch.py`, the route is `POST /api/v1/launch/analyze`.

## The flight

1. Straight up until the lean begins, 10 s after lift-off in the example.
2. For ten seconds the rocket leans over by the chosen angle.
3. From then on it points along its own motion through the air, and gravity bends the path. This is a gravity turn.
4. The empty lower stage is dropped. The upper stage goes on until the rocket is as fast as a circular orbit at its height
   needs, or until it is empty. Then it coasts on a Kepler orbit.

Motion is in one plane over a spherical Earth, straight east. The ground and the air move with the turning Earth. The air is
`air.py`, the drag coefficient is one constant. The lower engines gain thrust as the air gets thinner.

The page adds up where the speed goes: gravity, air and steering. The parts add up to the speed that is missing.

## Results

The education rocket has the published masses and thrusts of Falcon 9 Block 5, flown without landing its lower stage, and
carries 15 t from 28.5° north:

| Lean | Result |
| --- | --- |
| 2.5° | Orbit from 259 to 384 km, with 9 t of propellant left |
| 0° | Climbs to 4,738 km and falls back 3,055 km west of the site |

Only leans from 2.4° to 2.6° reach a safe orbit. A real rocket corrects its path all the way up and is far less sensitive.

## Left out

Steering after the lean, throttling, wind, lift, limits on the load, and the peak of the drag near the speed of sound. This is
a lesson about the path, not a payload calculator.

## Checks (`tests/test_launch.py`)

| Check | Reference | Tolerance |
| --- | --- | --- |
| No gravity and no air | Rocket equation | 1 in a million |
| Empty stage dropped once | Rocket equation by hand | Rounding |
| Speed losses add up | Speed over the ground | 1 m/s |
| Half the step | The same height and speed | 50 m, 0.2 m/s |
| First stage of Apollo 11: height, speed and distance at cutoff | NASA SP-4029 | 10% |
| Apollo 11: highest pressure of the air and its time | NASA SP-4029 | 15%, 8 s |
| Speed of the ground at the equator and at 60° | 465.1 and 232.6 m/s | 0.2 m/s |

For Apollo 11 the lean is chosen so that the direction at cutoff agrees. The other numbers follow from it.

## Sources

- [NASA SP-4029, Apollo by the Numbers](https://www.nasa.gov/wp-content/uploads/static/history/SP-4029/Apollo_11d_Ascent_Phase.htm).
- [Falcon 9 Block 5](https://en.wikipedia.org/wiki/Falcon_9_Block_5) and
  [Merlin engine](https://en.wikipedia.org/wiki/SpaceX_Merlin): numbers of the education rocket.
- [U.S. Standard Atmosphere, 1976](https://ntrs.nasa.gov/citations/19770009539).

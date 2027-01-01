# Earth observation

`/tools/earth-observation` asks when a satellite can photograph a place, how sharp the picture is and when it reaches the
ground. The science is in `backend/src/astrodynamics/earth_observation.py` and `store.py`, the route is
`POST /api/v1/earth-observation/analyze`.

## What is calculated

1. **The orbit.** Circular and Sun-synchronous: the bulge of the Earth turns it once a year, so the satellite always passes at
   the same solar time. The tilt follows from the height. Only the steady effect of J₂ is used, without drag.
2. **The chances.** A pass counts when the satellite can look at the place within its side look and stands at least
   10° above its horizon. The picture is taken at the
   moment when it must turn least, and only if the Sun is at least 15° high.
3. **The detail.** One pixel covers `p d / f`, and the mirror blurs by `1.22 λ d / D`. Seen at an angle both grow by
   `1 / sin(elevation)`. The larger one counts.
4. **The way home.** Pictures of the place and of others go into a memory. Stations empty it, oldest first. A picture that finds
   the memory full is lost.

## One calculation for memories and batteries (`store.py`)

A store holds between zero and its capacity. Time is cut into pieces with constant rates, so the moment of "full" or "empty" is
exact. The books always close: made = delivered + change in the store + wasted on the way in + lost. The station's battery in
Rescue in Orbit uses the same code.

## Results

Istanbul, 510 km, half past ten, a mirror of 35 cm and 30 days from 1 June 2027:

| Change | Pictures | Longest wait | Slowest picture |
| --- | --- | --- | --- |
| None: 30° to the side, stations in Istanbul and Svalbard | 10 | 5.0 days | 2.9 h |
| 45° to the side | 15 | 4.0 days | 2.9 h |
| 560 km high | 0 | 30 days | |
| Only the station in Istanbul | 10 | 5.0 days | 60 h |

At 560 km the satellite flies almost exactly 15 laps a day and misses the same places for weeks. With one station the camera
makes 1,003 Gbit a day while the radio can send 354. Two thirds of all data are lost.

## Left out

Clouds, haze, the time to turn (see Pointing), movement during the exposure, and burns that hold the orbit.

## Checks (`tests/test_earth_observation.py`, `tests/test_store.py`)

| Check | Reference |
| --- | --- |
| Twice the focal length | Half the pixel |
| 1 m from 500 km | A mirror of 33.6 cm |
| Path over the ground | The established ground-track code |
| Crossing time over a season | The real Sun, within its 17 minutes |
| Data | Made = delivered + stored + lost |
| Study of the best height | The full calculation |

## Sources

- Vallado, [Fundamentals of Astrodynamics and Applications](https://celestrak.org/software/vallado-sw.php): Sun-synchronous
  orbits.
- [Angular resolution and the Rayleigh limit](https://en.wikipedia.org/wiki/Angular_resolution).
- [ERFA](https://github.com/liberfa/erfa): the Sun and the rotation of the Earth.

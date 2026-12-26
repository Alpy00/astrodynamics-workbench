# Asteroid deflection

`/tools/asteroid-deflection` asks how early an asteroid must be pushed. The asteroid and its orbit are invented, and the page
says so. The science is in `backend/src/astrodynamics/asteroid_deflection.py`, the route is
`POST /api/v1/asteroid-deflection/analyze`.

## What is calculated

1. **An orbit that hits.** It has the size, shape and tilt that the reader gives and passes through the position of the
   Earth on the chosen day. The Earth comes from the built-in ephemeris (ERFA).
2. **One push along the path**, some time earlier. Before and after it the asteroid follows a two-body orbit around the Sun.
3. **The passage.** Near the Earth the approach is a straight line, and the target plane stands at a right angle to it. The
   Earth's gravity bends the path: `b² = r² + 2 μ r / v²`. A push must therefore move the asteroid by more than the radius
   of the Earth, 10,932 km in the example.
4. **A spacecraft that hits it** gives it `β` times its own momentum. The factor `β` is larger than 1 because the thrown-out
   rock pushes too.
5. **When to push.** The same push is tried from a few weeks to many years ahead.

Axes are Sun-centred and parallel to the J2000 ecliptic. The target plane uses S along the approach, T parallel to the
ecliptic and R = S × T.

## Results

An asteroid of 160 m on an orbit of 1.35 au, eccentricity 0.32 and tilt 6°, due on 15 June 2045:

| Push | Shift on the target plane | Result |
| --- | --- | --- |
| 1 cm/s, one year ahead | 1,054 km | Still hits |
| 1 cm/s, five years ahead | 5,870 km | Still hits, 1.9 cm/s would be enough |
| 1.2 cm/s, eight years ahead | 13,210 km | Misses the ground by 2,027 km |

The shift does not grow evenly. A push near the point closest to the Sun helps most.

## Left out

The pull of the planets and the Moon before the encounter, the uncertainty of every real forecast, a push that takes months,
and later returns of the asteroid.

## Checks (`tests/test_asteroid_deflection.py`)

| Check | Reference | Tolerance |
| --- | --- | --- |
| DART: −2.70 ± 0.10 mm/s along the orbit of Dimorphos with β = 3.61 | Cheng et al. | 0.10 mm/s |
| No push | The first orbit | Rounding |
| Size, shape and tilt of the invented orbit | The inputs | 0.01° in the tilt |
| Offset on the target plane | Direct search for the closest approach | 0.001% |
| The smallest push that is enough | Touches the ground | 0.2% |
| Twice the push | Twice the shift | 0.1% |

## Sources

- Cheng et al., [Momentum transfer from the DART mission kinetic impact](https://doi.org/10.1038/s41586-023-05878-z), Nature
  (2023).
- Thomas et al., [Orbital period change of Dimorphos](https://arxiv.org/abs/2303.02077), Nature (2023).
- Real asteroids and their risk: [JPL CNEOS](https://cneos.jpl.nasa.gov/).

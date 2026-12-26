# Constellations

`/tools/constellations` asks how to arrange the same number of satellites so that a place is left alone for the shortest
time. The science is in `backend/src/astrodynamics/constellation.py`, the route is `POST /api/v1/constellations/analyze`.

## The pattern

All satellites fly on circles of one height and one tilt. `T` satellites share `P` planes equally, and the planes are
spread evenly around the Earth. The shift `F` moves every plane `F` steps ahead of the one before, where a step is a lap
divided by `T`. This is the usual notation `tilt: T/P/F` of J. G. Walker. Only the remainder of `F` after division by `P`
matters, so `T` satellites have as many arrangements as the divisors of `T` add up to: 28 for 12 satellites, 195 for 72.

## What is calculated

1. **The timeline of the chosen place.** Every rise and set of every satellite is solved to about 0.01 s with the same
   `windows_above` as Ground stations. The windows are then counted: at least one, two, three or four at once.
2. **Every arrangement of the same satellites.** Height, tilt and place stay as they are. Rises and sets come from samples
   with an interpolated crossing, good to about a second.
3. **The world map.** The longest silence at the centre of every 5° cell, by the same method.
4. **The closest approach.** Two circles of one size cross at two points. With the angle β between the planes and one
   satellite Δ ahead of the other at the crossing, the least distance is `2a · |sin(Δ/2)| · cos(β/2)`.
5. **The widest hole.** The largest circle on the Earth with no satellite above it, over a whole lap. It depends on the
   pattern and the tilt only. The height from which no place is ever alone follows from it, on a round Earth.

An arrangement in which two satellites pass within 50 km is marked and never recommended. The page keeps the reader's own
number of planes when it comes within 5% of the best, so that only the shift changes.

## Inputs

| Field | Default | Unit |
| --- | --- | --- |
| `planes`, `per_plane`, `phase_steps` | 6, 2, 1 (the page starts with 5) | whole numbers, up to 72 satellites |
| `altitude_km`, `inclination_deg` | 1200, 53 | km, degrees |
| `spread_deg`, `first_node_deg` | 360, 0 | degrees |
| `duration_days`, `epoch_utc` | 1, 2026-12-26 | days (up to 3), UTC |
| `place` | required, one place with its lowest angle | degrees, km |

Axes are the mean equator and equinox of the start time, held still. The Earth turns in them by its rotation angle. Places
lie on the WGS84 ellipsoid.

## Results with the defaults

Istanbul, lowest angle 10°, one day, 1200 km and 53°. All rows use twelve satellites:

| Arrangement | Longest silence | In view | Closest two |
| --- | --- | --- | --- |
| 6 planes of 2, shift 5 | 38.6 min | 36% | 1,008 km |
| 6 planes of 2, shift 1 | 10.2 min | 69% | 2,613 km |
| 6 planes of 2, shift 0 | 19.8 min | 69% | 0 km, they meet |
| 1 plane of 12 | 11.9 h | 50% | 3,923 km |

In 12 of the 28 arrangements two satellites meet.

## Left out

- The bulge of the Earth. It turns all planes by the same amount, so the pattern stays.
- Drift within the slots and the burns against it.
- Hills, bending in the air and signal strength.
- Patterns with several heights or tilts, and elliptical orbits.
- Neighbouring cells on one latitude differ only because the study is short.

## Checks (`tests/test_constellation.py`)

| Check | Reference | Tolerance |
| --- | --- | --- |
| One satellite over one place | Ground stations | 0.02 s |
| All 28 arrangements | Solved rises and sets | 1 s |
| World map at five cells, lowest angle 0°, 10° and 40° | Solved rises and sets | 2 s |
| Closest approach | Plain search in steps of 0.05° | 8 km |
| Widest hole | Plain search over 20,000 points | 1° |
| No gap anywhere just above the height for full cover, gaps well below it | World map | 1% above, 15% below |
| Iridium: 6 planes of 11 need 784 km | 780 km in the ns manual | 6 km |
| Forty satellites `42°: 40/40/30` never leave Seoul alone above 15° | Jeon and Park | Exact |
| Distances of neighbours in that group point to one orbit size | Jeon and Park | 0.02 km |
| Scene and points below the satellites | Ground-track code | see the test |

Five satellites can leave no gap on the whole Earth and four on circles cannot. The code finds this by search, and it agrees
with the result usually credited to Walker. His report and Ballard's paper could not be opened while this was written, so no
number from their tables is used as a check.

## Sources

- Jeon and Park, *Communication constellation design of minimum number of satellites* (2025 version),
  [arXiv:2410.03354](https://arxiv.org/abs/2410.03354): the group over Seoul.
- [The ns manual](https://www.isi.edu/websites/nsnam/ns/doc/node199.html): height, tilt, spacing and lowest angle of Iridium.
- [ESA Navipedia, Galileo architecture](https://gssc.esa.int/navipedia/index.php/Galileo_Architecture): the Galileo example.
- Further reading, not used as a check: Walker, RAE TR 77044 (1977),
  [report](https://apps.dtic.mil/sti/tr/pdf/ADA044593.pdf); Ballard, *Rosette constellations of Earth satellites* (1980),
  [doi:10.1109/TAES.1980.308932](https://doi.org/10.1109/TAES.1980.308932).

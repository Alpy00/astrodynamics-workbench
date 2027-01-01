# Sun, Earth and Moon laboratory — 2026-12-19

`POST /api/v1/sun-earth-moon/analyze` returns where the Sun, Earth and Moon are, how Earth and the
Moon are turned, and how they are lit, sampled evenly across a UTC window. The page keeps a clock
(live, time-lapse or a chosen date) and asks for a new window before the clock leaves the current one.

| Module | Role |
| --- | --- |
| `sun_earth_moon.py` | Ephemeris reads, ecliptic rotation, Earth and Moon orientation, lighting, overhead points, lunar phases |
| `frontend/components/labs/sun-earth-moon.tsx` | Clock, window requests, blending between samples, five views |
| `frontend/lib/globe.ts` | Paints textured globes and the night mask from the supplied matrices |

## Request

| Field | Meaning | Limits |
| --- | --- | --- |
| `start_utc`, `end_utc` | ISO 8601 times with a timezone | 1972–2099; end after start by at most 200 days |
| `samples` | Evenly spaced instants, both ends included | 2–401 |

## Model

- **Time:** UTC input, converted by Astropy to TDB for the ephemeris and TT for precession–nutation.
- **Positions:** Astropy built-in ephemeris: ERFA `epv00` for Earth and the Sun, ERFA `moon98` for the
  Moon. Geometric positions, without light time or aberration.
- **Axes:** J2000 mean ecliptic and equinox: ICRS rotated about x by ε₀ = 84381.406″ (IAU 2006). The
  20 mas frame bias is ignored. Geocentric positions start at Earth's centre, heliocentric at the Sun's.
- **Earth orientation:** `erfa.c2i06a` (IAU 2006/2000A) for the pole and `erfa.era00` for the spin,
  with UT1 taken as UTC and no polar motion. Body → ecliptic = R₁(ε₀) · C2Iᵀ · Rz(θ).
- **Moon orientation:** IAU WGCCRE 2009 mean-Earth/polar-axis model (Archinal et al. 2011, table 2)
  with all 13 periodic arguments. Body → ICRF = R₃(−90°−α₀) R₁(−90°+δ₀) R₃(−W).
- **Lighting:** phase angle φ between Earth and the Sun as seen from the Moon; lit fraction
  k = (1 + cos φ)/2.
- **Overhead points:** the latitude and longitude of the geocentric Sun or Moon direction in Earth's
  body frame. The latitude equals the body's declination.
- **Libration:** the latitude and longitude of the Earth direction in the Moon's body frame.
- **Principal phases:** the instants when the Moon's ecliptic longitude exceeds the Sun's by 0°, 90°,
  180° or 270°. A half-day scan brackets each event, then three vectorized Newton steps refine it.

## Response

Per sample: geocentric Moon and Sun, heliocentric Earth and Moon (km); for Earth and the Moon a pole
matrix and an unwrapped rotation angle (body → ecliptic = pole_matrix · Rz(angle)); distances;
lit fraction, phase angle, elongation and phase name; overhead points and libration (degrees).
Once per window: every principal phase from 32 days before to 32 days after, the Moon's path from
15 days before to 15 days after (6-hour steps), Earth's path from 184 days before to 184 days after
(2-day steps), radii and the astronomical unit.

## Interface

- **Earth:** the globe lit by the Sun, ecliptic north up, the camera following the Sun.
- **Earth and Moon:** the Moon's path 14 days either side, bodies 10× larger unless *True scale*.
- **Around the Sun:** Earth's orbit half a year either side with the equinox and solstice points.
- **Moon from Earth:** north up, east left, as in the sky; a cross marks the mean centre (0°, 0°).
- **Day and night:** the Blue Marble map with night shading and the overhead points.

The page blends API samples for smooth motion: positions by direction and length, angles along the
shorter arc. Windows span 2 days in real time and up to 150 days at 1 day/s, with at most 0.4 days
between samples. Surface maps: NASA Blue Marble (cloud-free Earth, 2048×1024, and Blue Marble Next Generation of
July 2004 at 5400×2700 for strongly magnified views) and the NASA LRO LROC
colour mosaic from the CGI Moon Kit (4096×2048, with a 2048×1024 copy for small globes), both public domain.
The contrast of the Moon map is raised, so its brightness is not a measurement. On a large Earth, slopes are shaded from a
height map (see [EARTH_LABS.md](EARTH_LABS.md)); the mountains themselves are not raised here.

## Checks

`backend/tests/test_sun_earth_moon.py` (22 tests):

| Check | Reference | Result |
| --- | --- | --- |
| Sub-solar point, three epochs incl. the 2024 March equinox and June solstice | JPL Horizons, Earth seen from the Sun, corrected for light time and geodetic latitude | within 0.0001° |
| Moon lit fraction, three epochs | JPL Horizons | within 0.01 percentage points |
| Lunar libration (sub-Earth point), three epochs | JPL Horizons | within 0.007° |
| Earth–Moon distance | JPL Horizons, with the Moon taken at the moment its light left | within 4 km |
| Perihelion and aphelion 2024 | Published distances | within 1 km |
| Nine principal phases, Sep–Nov 2024 | Almanac times | within 2 minutes |
| Earth's tilt to the J2000 ecliptic | ε₀ plus nutation in obliquity (`erfa.nut06a`) | within 0.0002° |
| Sidereal day | 360.98561° per UT1 day | exact |
| Rotation matrices | Orthonormal, determinant 1, body ↔ ecliptic round trip | 1e-12 |
| Heliocentric Moon = heliocentric Earth + geocentric Moon | Consistency | within 2 km (rounding) |
| Validation and route | Missing timezone, wrong order, too long, sample limits, year range | 422 |

## Limits

- The Moon's position comes from a shortened lunar theory. ERFA states a typical error of 4 km in distance and
  6 arcseconds in ecliptic longitude, and up to 11 km and 32 arcseconds at worst. A bundled JPL kernel would bring this to metres.
- UT1 is taken as UTC (up to 0.9 s, about 0.4 km at the equator) and polar motion is ignored.
- Bodies are spheres with Earth's equatorial and the Moon's mean radius; the maps have no clouds,
  terrain or city lights.
- Overhead points are geocentric. The Moon's parallax shifts where it appears overhead by up to 1°.

# Earth laboratory contracts — 2026-09-05

## Routes

| Laboratory | Page | POST endpoint |
|---|---|---|
| Orbit propagation | `/tools/orbit-propagation` | `/api/v1/propagation/analyze` |
| Perturbations | `/tools/perturbations` | `/api/v1/perturbations/analyze` |
| Ground tracks & visibility | `/tools/ground-tracks` | `/api/v1/ground-tracks/analyze` |

All requests are JSON; unsupported fields and invalid domains return HTTP 422 with `detail`.
The Next.js proxy permits these three endpoints alongside the original five calculation routes.
A missing calculation service produces a clear HTTP 503 response.

## Common input

| Field | Default | Units / domain |
|---|---:|---|
| `perigee_altitude_km` | 400 | km above equatorial reference radius; 150–100000 |
| `apogee_altitude_km` | 600 | same; must be >= perigee |
| `inclination_deg` | 51.6 | degrees; 0–180 |
| `raan_deg` | 40 | degrees; −360–360 |
| `argument_of_periapsis_deg` | 20 | degrees; −360–360 |
| `true_anomaly_deg` | 0 | degrees; −360–360 |
| `epoch_utc` | `2026-09-05T00:00:00Z` | timezone required; study within 1972–2099 UTC |
| `duration_hours` | 24 API; 6 propagation UI; 12 ground | 0.1–168 hours; ground max 72 |
| `samples` | 721 | integer 121–1441; display sampling only |

Earth GM is 398600.4418 km³/s², equatorial radius 6378.137 km, and unnormalized J₂
1.082629821313×10⁻³. Altitude inputs are radial and do not use an ellipsoidal station-height
convention. Initial element axes are Earth's mean equator/equinox of the initial epoch, held
fixed. Internal angles are radians. Elapsed dynamics are SI seconds; epoch arithmetic advances TT.
UTC conversions use the installed leap-second table, including for future inputs.

Example propagation request:

```json
{
  "perigee_altitude_km": 400,
  "apogee_altitude_km": 600,
  "inclination_deg": 51.6,
  "duration_hours": 6,
  "samples": 721,
  "epoch_utc": "2026-09-05T00:00:00Z",
  "relative_tolerance": 1e-10
}
```

## Propagation and perturbation outputs

Both return `elapsed_s`, `positions_km`, `velocities_km_s`, `reference_positions_km`,
`position_difference_km`, relative energy/angular-momentum histories, maxima, `period_s`,
`stopped_at_altitude_floor`, `epoch_utc`, `frame`, and `notices`.

`history` includes radius/radial altitude, speed, two-body specific energy, angular-momentum
magnitude, osculating semi-major axis/eccentricity/inclination, and unwrapped RAAN. Equatorial RAAN
is null. `period_s` is always the initial Kepler reference period. The independent reference
solves elliptic Kepler's equation without time stepping; the numerical trajectory uses DOP853.
Propagation accepts `relative_tolerance` in [1e-12, 1e-6], default 1e-10. Absolute tolerance is
relative tolerance × 0.01 in the numerical state units; max step is min(120 s, reference period/40).

Perturbation flags: `j2=true`, `drag=false`, `moon=false`, `sun=false`. They are independently
selectable; all off recovers two-body propagation. Drag adds:

- `cd_area_mass_m2_kg`: Cd A/m, default 0.022 m²/kg, >0 and <=10.
- `density_at_400_kg_m3`: illustrative reference density, default 4e-12 kg/m³, >0 and <=1e-9.
- `scale_height_km`: default 60 km; 10–200 km.

Density is exponential with radial altitude. The atmosphere rotates with 7.292115e-5 rad/s about
the fixed initial mean pole. SI drag acceleration is converted back to km/s². Sun/Moon geocentric
vectors use offline approximate Astropy ephemerides and <=30-minute cubic interpolation; Newtonian
differential gravity includes direct and indirect terms. Relativity is omitted. Integration stops
at 120 km radial altitude; this is not a reentry simulation.

`predicted_j2_node_rate_deg_day` is a first-order average estimate from the initial orbit, present
only with J₂ and a defined node. `measured_node_rate_deg_day` is the linear fit to osculating RAAN
when at least two reference periods are present, including effects from all selected forces.
A force-model separation from Kepler is physical model disagreement, not numerical integration error.

## Ground station input and outputs

- `station_latitude_deg`: WGS84 geodetic latitude, default 41°, −90–90.
- `station_longitude_deg`: east-positive longitude, default 29°, −180–180.
- `station_altitude_km`: ellipsoidal height, default 0 km, −0.5–10 km.
- `minimum_elevation_deg`: geometric elevation mask, default 10°, 0–89.

Only two-body trajectories are used. ERFA `pmat06` and `c2t06a` transform fixed mean-of-epoch
positions through GCRS into ITRS with IAU 2006/2000A conventions. UT1≈UTC; polar motion is zero.
No online orientation service is required. Refraction, terrain, light time and radio-link margins
are excluded.

Output arrays: `elapsed_s`, WGS84 `longitude_deg`, `latitude_deg`, geodetic `altitude_km`,
`elevation_deg`, north-referenced `azimuth_deg` (east positive), `range_km`, and `visible`.
At exact zenith/nadir azimuth is geometrically undefined; the ENU atan2 convention returns a
representative value and it should not be interpreted as a stable bearing there.

`passes` returns UTC start/end/peak, elapsed start/end seconds, duration, peak elevation, range at
peak, and `clipped_start`/`clipped_end`. `total_access_s` sums durations within the study interval.
The event grid is independent of display samples with steps <=min(20 s, period/360). Local maxima
are refined before bracketed elevation root finding; roots use 0.005 s absolute numerical tolerance.
The tolerance does not remove Earth-orientation approximations or promise physical timing accuracy.

The equirectangular map uses local Natural Earth 1:110m land outlines, rounded to 0.001° for display:
[original dataset](https://github.com/nvkelso/natural-earth-vector/blob/master/geojson/ne_110m_land.geojson),
[public-domain terms](https://www.naturalearthdata.com/about/terms-of-use/).
The map is context for the returned scientific coordinates, not a terrain or navigation product.

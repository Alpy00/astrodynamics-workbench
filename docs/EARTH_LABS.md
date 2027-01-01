# Earth laboratory contracts

The eight modules under **Around the Earth** answer one question each:

| Module | Page | Question | Science |
|---|---|---|---|
| Satellite passes | `/tools/ground-tracks` | When does a satellite pass over you, and can you see it? | `satellite_passes.py`, `sgp4.py` |
| Ground stations | `/tools/ground-stations` | How long is your satellite out of reach? | `ground_network.py`, `windows.py` |
| Link budget | `/tools/link-budget` | Does the data really get through? | `link_budget.py`, `rain.py`, `horizon.py`, `windows.py` |
| Eclipse & power | `/tools/eclipse-power` | Which solar panel and battery does the satellite need? | `eclipse_power.py` |
| Docking | `/tools/rendezvous` | How does a ship reach a station, step by step? | `docking.py` |
| Satellite tracking | `/tools/orbit-determination` | How well do we know where a satellite is? | `orbit_determination.py` |
| Collision avoidance | `/tools/conjunction` | Must this satellite move? | `conjunction.py` |
| Lifetime & disposal | `/tools/orbit-lifetime` | When does it fall, and does it follow the rules? | `orbit_lifetime.py` |

The last three are described in [MISSION_OPERATIONS_LABS.md](MISSION_OPERATIONS_LABS.md).

## Satellite passes — `POST /api/v1/ground-tracks/passes`

- **Orbit data:** public mean elements from [CelesTrak](https://celestrak.org/) for six satellites: the
  International Space Station, Tiangong, Hubble, Landsat 9, Sentinel-2A and NOAA-20. The server sends only the catalogue
  number and reuses each answer for two hours. This is the only calculation that needs the internet. **My own
  satellite** works offline.
- **Motion:** SGP4, near-Earth branch only (periods under 225 minutes). Elements older than 30 days are refused.
- **Your place:** a city list or your own coordinates. The first city comes from the computer's time zone.
  Nothing is looked up or sent.
- **Visible by eye:** the satellite is in sunlight, the Sun is at least 6° below your horizon and the satellite
  is above the chosen height. Brightness, clouds, hills and refraction are left out.
- **Checks:** the published SGP4 test case of satellite 00005 (1 mm), and azimuth, elevation and range of the
  Space Station from Greenwich against JPL Horizons (0.01°, 2 km).

## Ground stations — `POST /api/v1/ground-network/analyze`

Input: the common orbit fields below without `samples`, `duration_hours` up to 72, and 1 to 6 `stations` with `name`,
`latitude_deg`, `longitude_deg`, `altitude_km` (default 0) and `minimum_elevation_deg` (default 10).

- Passes come from the single-station search of `ground_tracks.py`: a grid of at most 20 s, then refined peaks and roots.
- `networks` holds the joint result for every combination of the stations, listed by their positions in the input:
  joined windows, total access (s), availability (0–1), overlap (s) and the longest gap.
- `longest_gap.open` is true when the gap touches the start or the end of the study.
- What a station adds is the total with all stations minus the total without it.
- `circle` is the ground line on which the satellite stands exactly at the lowest angle. It uses a round Earth and the
  mean height, and is null when the height changes by more than 200 km.
- `track.position_km` uses the Earth-fixed axes of the start time, held still. `earth_angle_deg` turns the Earth since then.

`POST /api/v1/ground-network/sites` adds one imaginary station to 5° cells over the whole Earth and to named
`candidates` (at most 80). It samples every 30 s, so a silence is known to about one step. `stations` may be empty here.

Checks: a worked hour with two stations, empty, full, touching, nested and repeated windows, one station against the
older endpoint, more stations never making the silence longer, and the map against the exact search.

Not included: signal strength (see Link budget), weather and hills (both in Link budget), bending of the signal in the air, and one antenna serving two satellites.
The orbit is two-body, so times drift from those of a real satellite within days.

## Link budget — `POST /api/v1/link-budget/analyze`

Input: the fields of Ground stations and one radio, the same at every station. The lowest angle must be at least 5°.

| Field | Default | Meaning |
|---|---:|---|
| `frequency_ghz` | 2.25 | Radio frequency |
| `transmitter_power_w` | 0.5 | Radio power, not electrical power |
| `satellite_antenna_gain_dbi` | 6 | Gain in the middle of the beam |
| `dish_diameter_m`, `dish_efficiency` | 1.2, 0.55 | Dish on the ground. It must be at least one wavelength wide |
| `system_noise_k` | 150 | Noise temperature of receiver, sky and ground together |
| `zenith_loss_db` | 0.1 | Loss in clear air straight up. It grows with 1 / sin(elevation) |
| `other_losses_db` | 3 | Cables, polarization and the rest |
| `data_rate_bps` | 5,000,000 | Useful data rate |
| `required_ebn0_db` | 4.5 | Energy per bit the receiver needs |
| `required_margin_db` | 3 | Margin that must remain before data counts |

- Margin = EIRP − spreading loss − air loss − other losses + dish gain − 10 log₁₀(k T) − 10 log₁₀(rate) − needed Eb/N₀.
- Passes are those of Ground stations. The moments at which the margin crosses the wanted value are solved, not sampled.
- Data counts only while the margin is large enough. Seconds shared by two stations count once.
- `rates` holds the speed that works all the time, the best single speed, the highest speed, and the data of a radio that
  follows the signal without steps. `needs` holds the dish or power for a full pass. Both are null without a pass.
- `far_places` puts the same radio straight overhead at other distances.

Checks: free-space loss of 92.45 dB at 1 km and 1 GHz; twice the distance costs 6.02 dB; twice the power brings
3.01 dB; 1 Mbit/s for 100 s carries 100 Mbit; the advice is run again and holds; a second station at the same place adds
nothing. The formulas also reproduce the Voyager 2 link of 1 January 1996 (8415 MHz, 7.273 billion km, 70 m dish) in
table 5-3 of [JPL's Voyager Telecommunications](https://descanso.jpl.nasa.gov/DPSummary/Descanso4--Voyager_new.pdf):
spreading loss within 0.02 dB, received power and signal-to-noise density within 0.1 dB. That check takes the antenna
gains, noise temperature and small losses from the table. It does not test how they are estimated.

### Real conditions

All of these are off by default and leave the results above unchanged.

| Field | Default | Meaning |
|---|---:|---|
| `hills` | false | Read the skyline of every station from a height map |
| `stations[].rain_mm_h` | 0 | Rain at this station, 0 to 200 mm/h |
| `antenna_aim` | `station` | `station` follows the station, `down` always looks straight down |
| `aiming_error_deg` | 0 | Extra angle beside the target, counted at its worst |
| `bandwidth_mhz` | null | Width of the radio channel. Null has no limit |
| `coding` | null | One of the 28 DVB-S2 codings, such as `8PSK 2/3`. It replaces the next field and `required_ebn0_db` |
| `bits_per_symbol` | 1 | Useful bits per symbol for a coding set by hand |

- **Hills:** heights every 60 m out to 12 km and every 200 m out to 90 km, along 720 directions. The antenna stands 10 m
  above the ground, and the Earth counts with 4/3 of its radius. `skyline.angles_deg` holds one angle per degree from north
  over east. `clear_windows` are the parts of a pass above the skyline, and `hidden_s` is the lost time.
- **Rain:** specific attenuation of ITU-R P.838-3 and the path of P.618-13, circular polarization, rain height from the
  latitude. Noise grows by 275 K × (1 − 10^(−loss/10)). The method ends at 55 GHz.
- **Antenna:** 3 (ψ/ψb)² dB down to a plateau of −20 dB, then falling to 0 dBi, after ITU-R S.672-4. ψb follows from the
  gain at 55% efficiency.
- **Channel:** symbol rate = width / 1.25. `radio.sent_bps` is the speed really used, and `radio.asked_bps` the wanted one.
  `codings` holds the data of every coding that fills the channel, and of a radio that switches between them.
- **Cost of each part:** `effects` starts from a perfect day and adds hills, antenna, rain and channel in this order. Another
  order would share the loss differently.

Checks: four published values of P.838 within 0.01% and twelve published examples of P.618 within 0.2%; every coding below
the limit of Shannon; hidden time plus visible time equals the old contact time; the edge of a hidden part lies on the
skyline; Mont Blanc, the Matterhorn and the Hafelekar stand in the right direction and within 1.5° of the angle that
follows from their published heights; every PNG filter; no internet request for a listed town.

### Land around a station — `POST /api/v1/terrain/land`

Input: `latitude_deg` and `longitude_deg`. The answer holds `half_width_km` (14) and `heights_m`, 161 rows from north to
south with 161 values each from west to east, in metres above sea level. `null` is sea. Points are 175 m apart.

- Listed towns come with the program. Any other place needs a few map squares from the internet, up to 84° north and south.
- The picture is true to scale. Its colours follow the height and are not a photograph.
- "At the dish" stands 10 m above the ground, like the antenna, and lowers the nearest 500 m, which the calculation leaves out.
  The dashed line is the calculated skyline. It can lie a little higher than the picture, because it uses a finer map and
  reaches 90 km.
- The map does not mark water. Points below sea level count as sea, except in dry basins and polders. Lakes look flat.
- The map has no heights at McMurdo.

Checks: the square has its corners in the right places; an invented wall stands in the right column; the highest point around
Zermatt lies at Monte Rosa within 500 m; sea, polders and the Dead Sea are told apart.

The height map is [Terrain Tiles](https://registry.opendata.aws/terrain-tiles/), accessed on 26 December 2026. It joins data
of many agencies: 3DEP, GMTED2010 and SRTM courtesy of the U.S. Geological Survey; ETOPO1 from U.S. NOAA; EU-DEM produced
using Copernicus data and information funded by the European Union; ArcticDEM from DigitalGlobe imagery under NSF awards
1043681, 1559691 and 1542736; © Commonwealth of Australia (Geoscience Australia) 2017; © offene Daten Österreichs, Digitales
Geländemodell Österreich; © Kartverket; © Environment Agency 2015; LINZ, Crown copyright 2011; INEGI, Continental relief 2016;
and data under the Open Government Licence of Canada. See the
[full list](https://github.com/tilezen/joerd/blob/master/docs/attribution.md).

Not included: clouds, snow, houses close to the dish, interference, radio licences and one antenna serving two satellites.
The default radio is an example, not a real satellite.

## Docking — `POST /api/v1/rendezvous/docking`

- **Phases:** catch up on a lower orbit, two-burn climb to a hold point, half-orbit hop, then a straight
  final approach from behind or from below. Each phase reports its speed change.
- **What if the engine stops?** The ship drifts for one orbit from the end of each phase, and the closest
  distance to the station is reported.
- **Model:** exact two-body motion up to the last few hundred metres. The final line uses the
  Clohessy–Wiltshire equations for its thrust. Drag, J₂, plume limits and navigation errors are left out.
- **Pictures:** the Space Station, Tiangong and Hubble have simple solid models with their real main sizes. They are not
  CAD copies, and the ports are placed for the picture.
- **Default:** 13.6 m/s and 6.6 hours from a lower orbit to contact at 0.1 m/s.
- **Checks:** burns against vis-viva, arrival at the hold point, a continuous path to the port, speed as the
  derivative of distance, and a warning when the ship drifts into the station.

The two-burn study from 0.6.0 stays available at `POST /api/v1/rendezvous/plan`.

## Eclipse & power: sizes

The answer now includes the smallest panel and battery that keep the load running. The panel is scaled until
charging in sunlight, after losses, equals use in the dark over whole laps. The battery then covers the
largest dip without passing the chosen depth of discharge (40% by default). A study shorter than one lap is sized over a whole
lap. There is no margin for ageing.

# Propagation, perturbations and station access — 2026-09-05

## Routes

| Laboratory | Page | POST endpoint |
|---|---|---|
| Orbit propagation | `/tools/orbit-propagation` | `/api/v1/propagation/analyze` |
| Perturbations | `/tools/perturbations` | `/api/v1/perturbations/analyze` |
| Ground tracks & station access | API only since 2026-12-25 | `/api/v1/ground-tracks/analyze` |

All requests are JSON; unsupported fields and invalid domains return HTTP 422 with `detail`.
The Next.js proxy forwards only the listed calculation routes.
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

Maps use the bundled NASA Blue Marble picture. Strongly magnified globes and the on-board view use the finer Blue
Marble Next Generation picture of July 2004 (5400×2700). They give context for the returned coordinates and are not a
navigation product.

Mountains on the globes come from Terrain Tiles, in cells of about 10 km. "Mountains" in the scene sets their scale: true,
up to 12 times higher (the default) or up to 30 times higher. Slopes are always shaded 14 times steeper than they are. The
paths, distances and the size of the Earth stay true to scale.

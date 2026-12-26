# Lunar relay

`/tools/lunar-relay` asks whether a team on the Moon can reach the Earth through relay satellites, also when one of them
breaks. The science is in `backend/src/astrodynamics/lunar_relay.py`, the route is `POST /api/v1/lunar-relay/analyze`.

## How a message travels

1. **Team to relay.** The relay stands above the team's lowest angle. With the radio check it is also close enough for
   the wanted data speed.
2. **Relay to Earth.** The line from the relay to a station passes beside the Moon, and the relay stands above the
   station's lowest angle. This leg is taken to be strong enough whenever a station sees the relay.

A relay helps only while its own two legs work at the same moment. Relays do not talk to each other and do not store data.
Two relays that work together count once.

Every silent moment gets one cause, the first that stops the message on its way: no relay above the team, relay too far
away, the Moon in the way, or no station that sees the Moon. The four add up to all of the silence.

The answer holds every combination of working relays, so switching one off needs no new calculation. It also repeats the
result with each station closed. The least contact and the longest silence after one breakdown are searched separately,
because they can come from different relays. The direct view between team and station is a result of its own.

## Orbits

All relays have the same height, tilt and argument of perilune. They are spread over one orbit (`even`), follow each other
(`behind`), or each have a plane of their own (`planes`). The tilt is measured from the plane of the Moon's path around the
Earth, as is usual for frozen lunar orbits, and not from the Moon's equator. The two lie 6.7° apart.

The relays feel a point-mass Moon and the pull of the Earth, integrated together with DOP853 for up to 28 days, one lunar
month, and at most 130 laps. A design that falls down to the Moon ends with a message that names the day.

## Inputs

| Field | Default | Unit |
| --- | --- | --- |
| `site_latitude_deg`, `site_longitude_deg` | −89.5, −137 (south pole ridge) | degrees |
| `site_minimum_elevation_deg` | 5 | degrees |
| `relays`, `layout`, `apart_deg` | 3, `even`, 30 (used by `behind`) | mean anomaly in degrees |
| `perilune_altitude_km`, `apolune_altitude_km` | 879.2, 8728.8 | km |
| `inclination_deg`, `argument_of_perilune_deg`, `node_deg`, `first_anomaly_deg` | 56.2, 90, 0, 0 | degrees |
| `start_utc`, `duration_days` | 2027-01-01, 28 | UTC, days |
| `stations` | required, 1 to 6 | degrees, km |
| `radio` | none: being in view is enough | see below |

`radio` holds the data rate wanted (300 kbit/s), the team's EIRP (21.5 dBW), the relay's G/T (−10.13 dB/K), the frequency
(2.245 GHz), the needed Eb/N0 (4.5 dB) and the margin (3 dB). EIRP and G/T are those of a small lander and of Lunar
Pathfinder in SSTL's service guide. Together they give one distance at which the link just works.

This is a careful estimate. With the default orbit these numbers give 860 kbit/s when a relay is closest to the team and
237 kbit/s when it is farthest. SSTL expects up to 1966 kbit/s for the same lander through Lunar Pathfinder. The G/T here is
the guaranteed value at the edge of the beam, 3 dB below its best, and the Eb/N0 suits a convolutional code, while the relay
also offers LDPC codes, which need less.

## Results with the defaults

Istanbul, Los Angeles and Sydney, 28 days from 2027-01-01:

| Design | Contact | Longest silence | After the worst breakdown |
| --- | --- | --- | --- |
| Three relays | 95.4% | 3.8 h | 95.3% |
| Two relays | 95.3% | 3.8 h | 72% |
| One relay | 72% | 5.6 h | 0% |
| Three relays, only Istanbul | 39% | 19.1 h | 39% |
| Three relays, farthest point over the north | 12% | 8.3 h | 8% |
| No relay, direct view | 17% | | |

The Earth side is the limit: some station sees the Moon 96% of the time.

## Left out

Hills on the Moon, the lumpy gravity of the Moon, the pull of the Sun, the 1.3 s the signal needs, repositioning after a
breakdown, and stations that are busy or closed. The place on the Moon uses the IAU mean-Earth/polar-axis frame, stations use
WGS84.

## Checks (`tests/test_lunar_relay.py`)

| Check | Reference | Tolerance |
| --- | --- | --- |
| One relay sees only the team, another only the Earth: no contact | By hand | Exact |
| Two relays at once count once; the causes add up to the silence | By hand; bookkeeping | Exact; 0.01 s |
| Lunar Pathfinder, south pole: silence of 2.53 h on average, 2.58 h at most | SSTL guide V004 | 0.12 h; 0.18 h |
| Lunar Pathfinder, Schrödinger basin: 2.68 h and 2.83 h | SSTL guide V004 | 0.12 h; 0.18 h |
| Lunar Pathfinder, north pole: 10.42 h and 10.50 h | SSTL guide V004 | 0.12 h; 0.18 h |
| Passes shorter than 90 s are found | Plain scan every 20 s | 20 s |
| Height of the Earth above the site | `lunar_landing.site_light` | 0.001° |
| Turning stations | ERFA `c2t06a` | 20 m |
| The frozen orbit keeps its shape for 28 days | e stays between 0.58 and 0.63 | |

The guide gives neither a start date nor a lowest angle for these cases. The model uses 0° and 2027-01-01.

## Sources

- Surrey Satellite Technology Ltd,
  [Lunar Pathfinder Service Guide V004 (2023)](https://www.sstl.co.uk/getmedia/edaaa697-405c-458d-8394-97f83130d54a/Lunar-Pathfinder-Service-Guide-V2-2.pdf):
  orbit, radio and down times.
- Ely, *Stable Constellations of Frozen Elliptical Inclined Lunar Orbits* (2005),
  [doi:10.1007/BF03546355](https://doi.org/10.1007/BF03546355): source named by the Orbit gallery for its frozen orbit,
  which is the default here.

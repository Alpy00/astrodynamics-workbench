# Real missions: sources, method and results

**Mission replay** flies seventeen real missions again. The science is in
`backend/src/astrodynamics/mission_replay.py`, the dates and texts are in `mission_stories.py`, and the
data are in `data/flown_trajectories.json` and `data/published_flights.json`. Nothing is downloaded while
the program runs. Units are km, km/s and UTC; paths use J2000 ecliptic axes.

## Four ways to test a flight

| Kind | Missions | What goes in | What is tested |
| --- | --- | --- | --- |
| Flight near the Moon | Artemis I and II, CAPSTONE, Chandrayaan-3, Danuri | The tracked state right after each engine burn | Distance to the tracked path until the next burn |
| Tour of the planets | Voyager 1 and 2, Cassini–Huygens, Rosetta, Perseverance, Hope, Tianwen-1 | Dates of the encounters, and place and date of the large burns | Path, flyby distances and burn sizes |
| One state or a long push | Starman's Roadster, Hayabusa2 | One tracked state; the tracked path | Position years later; the total push of the ion engine |
| Published numbers only | Apollo 11, HAKUTO-R, IM-1 Odysseus | A few numbers from the mission's own reports | All the other published numbers |

Flights near the Moon use the Earth, Moon and Sun as point masses, plus the Earth's J₂. Tours use Lambert
arcs around the Sun. Left out: sunlight pressure, small thruster firings, the length of a burn, the uneven
gravity of the Moon and, in tours, the pull of other planets during a leg.

Tracked states come from [NASA/JPL Horizons](https://ssd.jpl.nasa.gov/horizons/) through
`scripts/fetch_flown_trajectories.py`. Give the script mission names to renew only those.

## Flights near the Moon

| Flight | Typical miss | Largest miss | Farthest from the Earth's centre |
| --- | --- | --- | --- |
| Artemis I | 17 km | 247 km | 438,589 km |
| Artemis II | 9 km | 173 km | 413,144 km |
| CAPSTONE | 23 km | 1,324 km | 1,538,683 km |
| Chandrayaan-3 | 7 km | 1,234 km | 376,752 km |
| Danuri | 157 km | 50,569 km | 1,548,473 km |

Danuri's largest miss comes just before it passes the Moon at the end of its last long coast. A pass
near the Moon magnifies every small error made before it.

The tracking files of Artemis I and II stop before the ships reach the air. The program continues alone
to 121.92 km (400,000 ft). It arrives after 61.3 minutes for Artemis I (NASA: 61.4) and 39.6 minutes for
Artemis II (NASA: 39.2).

## Tours of the planets

| Flight | Typical miss, share of the distance from the Sun |
| --- | --- |
| Voyager 2 | 0.08% |
| Voyager 1 | 0.29% |
| Perseverance | 0.05% |
| Hope | 0.07% |
| Tianwen-1 | 0.01% |
| Rosetta | 0.02% |
| Cassini–Huygens | 0.33% |

The bend at each planet tells how close the ship must have passed. Distances are from the planet's centre:

| Flyby | From the bend | Tracked |
| --- | --- | --- |
| Voyager 2, Jupiter | 694,978 km | 721,375 km |
| Voyager 2, Saturn | 156,605 km | 160,691 km |
| Voyager 2, Uranus | 107,552 km | 107,154 km |
| Voyager 1, Jupiter | 338,954 km | 348,436 km |
| Rosetta, Earth 2005 | 8,469 km | 8,332 km |
| Rosetta, Mars 2007 | 3,640 km | 3,646 km |
| Rosetta, Earth 2007 | 11,697 km | 11,678 km |
| Rosetta, Earth 2009 | 8,850 km | 8,859 km |
| Cassini, Venus 1998 | 6,376 km | 6,336 km |
| Cassini, Venus 1999 | 6,611 km | 6,655 km |
| Cassini, Earth 1999 | 7,005 km | 7,549 km |
| Cassini, Jupiter 2000 | 11.08 million km | 9.79 million km |

Where two legs meet at a burn, the jump in speed is the size of the burn. The tracked value is the jump
left in the tracked path once gravity is taken out:

| Burn | From the legs | Tracked path | Published |
| --- | --- | --- | --- |
| Cassini, December 1998 | 452 m/s | 450 m/s | 449.97 m/s (NASA) |
| Rosetta, January 2011 | 789 m/s | 788 m/s | about 780 m/s (ESA) |
| Rosetta, May 2004 | 138 m/s | 153 m/s | |
| Rosetta, summer 2014 | 682 m/s | 775 m/s | |
| Tianwen-1, October 2020 | 312 m/s | 312 m/s | |

Rosetta braked in 2014 with ten burns between May and August. The program joins them into one,
so its number is too small.

## One state, or a long push

- **Starman's Roadster.** The calculation starts from one tracked state in March 2018, when the car had
  left the Earth's pull. Over ten years the typical miss is 0.95% of the distance from the Sun. One lap takes
  557 days. Our path passes Mars at 7.1 million km in October 2020; JPL's forecast says 7.4 million.
  Telescopes last saw the car in March 2018, so the "tracked" path after that is a forecast too.
- **Hayabusa2.** The program takes the pull of the Sun out of the tracked path and leaves out the days near
  the Earth. What is left is the ion engine and the small pull of the planets. On the way out this gives 1,021 m/s (JAXA: 1,015 m/s). Out and back together give
  about 1,319 m/s (published by the project's engineers: about 1,300 m/s). Without the engine the probe
  would have missed Ryugu by 35 million km.

## Published numbers only

These missions have no public tracking file. The page says so, and marks each number as "used" or "test".

| Mission | Test | Published | Computed |
| --- | --- | --- | --- |
| Apollo 11 | Speed at the Moon | 8,250 ft/s | 8,250.7 ft/s |
| Apollo 11 | Burn that sends the crew home | 3,279 ft/s | 3,268.1 ft/s |
| Apollo 11 | Speed at the top of the atmosphere | 36,194.4 ft/s | 36,195.0 ft/s |
| Apollo 11 | Tilt of the path at the Moon | 178.75° | 175.7° |
| HAKUTO-R | Days from the Earth to the Moon | 99.7 | 101.9 |
| HAKUTO-R | Farthest from the Earth's centre | 1,376,000 km | 1,470,848 km |
| IM-1 Odysseus | Braking at the Moon | 800 m/s | 814 m/s |

- **Apollo 11** starts from the rounded numbers in NASA SP-4029. A change of 1.0 m/s in the injection
  speed makes the path meet the published course correction and arrival height. The ship arrives before its
  lowest point over the Moon, as it did in 1969. The plane at the Moon is 3° away
  from the published one, and the page says so.
- **HAKUTO-R** is a low-energy path that the program finds for the published launch time and lunar orbit.
  It is like the real path but not the same: it takes 2.2 days longer and reaches 7% farther out.
- **IM-1** is solved for the published separation time, arrival day and arrival height. Only the day of arrival
  was published, so 14:00 UTC is an assumption.

`solve_published` finds the start states of the last two. They are stored in `published_flights.json`,
and a test solves them again.

## Sources

| Mission | Sources |
| --- | --- |
| Apollo 11 | [NASA SP-4029, Apollo by the Numbers](https://history.nasa.gov/SP-4029/Apollo_18-24_Translunar_Injection.htm) |
| Artemis I | Horizons −1023; [NASA splashdown report](https://www.nasa.gov/blogs/missions/2022/12/11/artemis-i-flight-day-26-orion-splashes-down-concluding-historic-artemis-i-mission/) |
| Artemis II | Horizons −1024; [NASA, flight day 10](https://www.nasa.gov/blogs/missions/2026/04/10/artemis-ii-flight-day-10-crew-sets-for-final-burn-splashdown/) |
| CAPSTONE | Horizons −1176; [NASA mission page](https://www.nasa.gov/smallspacecraft/capstone/) |
| Chandrayaan-3 | Horizons −169; [ISRO mission page](https://www.isro.gov.in/Chandrayaan3.html) |
| Danuri | Horizons −155 |
| HAKUTO-R | ispace: [after launch](https://www.ispace-inc.com/2022/12/12/ispace-hakuto-r-mission-1-lander-status/), [into lunar orbit](https://www.ispace-inc.com/2023/03/21/ispace-completes-success-7-of-mission-1-milestones/), [ready to land](https://www.ispace-inc.com/2023/04/14/ispace-completes-success-8-of-the-mission-1-milestones/); [Space.com, farthest point](https://www.space.com/ispace-hakuto-r-moon-lander-distance-record) |
| IM-1 Odysseus | [NASA](https://www.nasa.gov/blogs/artemis/2024/02/21/intuitive-machines-nasa-science-progress-toward-moon-landing/); [Spaceflight Now](https://spaceflightnow.com/2024/02/21/intuitive-machines-moon-lander-odysseus-reaches-lunar-orbit/); [AmericaSpace](https://www.americaspace.com/2024/02/21/im-1-enters-lunar-orbit-targets-first-u-s-soft-lunar-landing-since-apollo-17-tomorrow/) |
| Perseverance | Horizons −168 |
| Hope | Horizons −62; [Spaceflight Now](https://spaceflightnow.com/2021/02/09/arab-worlds-first-interplanetary-spacecraft-safely-arrives-at-mars/) |
| Tianwen-1 | Horizons −9901491; [CNSA through the State Council](https://english.www.gov.cn/statecouncil/ministries/202102/10/content_WS6023e037c6d0719374af8bbc.html); [Daniel Estévez](https://destevez.net/2020/10/tianwen-1-dsm-final-trajectory/) |
| Voyager 1 and 2 | Horizons −31 and −32; [NASA mission page](https://science.nasa.gov/mission/voyager/) |
| Cassini–Huygens | Horizons −82; [NASA event report](https://science.nasa.gov/missions/cassini/significant-event-report-for-week-ending-1241998/); [ESA](https://sci.esa.int/web/cassini-huygens/-/12007-cassini-huygens-deep-space-manoeuvre-completed) |
| Rosetta | Horizons −226; ESA: [arrival at the comet](https://www.esa.int/Enabling_Support/Operations/How_Rosetta_arrives_at_a_comet), [status report 150](https://sci.esa.int/web/rosetta/-/48767-rosetta-status-report-no-150) |
| Hayabusa2 | Horizons −37; [JAXA, ion engine work completed](https://www.hayabusa2.jaxa.jp/topics/20180604_e); [IAC-21 abstract with the totals](https://p.iafastro.directory/iac/paper/id/65840/abstract-pdf/IAC-21,C4,5,13,x65840.brief.pdf) |
| Starman's Roadster | Horizons −143205 |

**Tianwen-1's path is unofficial.** China published no path. Horizons holds one that volunteers worked out
from radio and telescope observations. The mission page says so.

# Challenges

A challenge gives a module a goal, a few fixed rules and limits that decide whether it is met. The page shows every
condition with its number, its limit and the number of the try before, and it lists what the reader changed in between.

The judging is in `backend/src/astrodynamics/challenges.py`. It uses the results of the modules and adds no equation of its
own, except for the view of the Earth in `polar_descent.py`. The limits are rules of a game, not requirements of a
mission. Each one was set after a search had shown that it can be met and that the easy answers fail.
`backend/tests/test_challenges.py` repeats these searches.

## Connect the Moon

On `/tools/lunar-relay?challenge`, with `challenge: true` in `POST /api/v1/lunar-relay/analyze`.

- **Fixed:** the team at 89.5° south, 137° west; 28 days from 1 January 2027; lowest angles of 5° on the Moon and 10° on
  the Earth; no radio check.
- **Goal:** contact for at least 99% of the time after the worst breakdown of one relay, no silence longer than one hour
  after it, and at most six relays and stations together.
- **Why it works:** a single relay reached at most 90% on the orbits tried, so two relays cannot survive a breakdown. The
  best single station sees the Moon for 44% of the time and the best pair in the list for 87%, so two stations cannot
  reach 99% either. Three and three is the smallest answer found. 181 groups of three stations from the list see the Moon
  for at least 99% of the time. Istanbul, Los Angeles and Sydney are not one of them: they reach 95.3%.
- **One answer:** three relays on the default orbit with Istanbul, Bogotá and Sydney, 99.99% and four minutes.

Orbits with laps shorter than about 5.2 hours are refused, because the calculation follows at most 130 laps.

## Save the Mars mission

On `/mission-builder?challenge`, with `challenge: true` in `POST /api/v1/missions/earth-mars/plan`.

- **Fixed:** launch on 26 May 2033, 30 days late; C₃ of at most 12 km²/s² from 300 km; an engine with 335 s; a circular
  orbit 300 km above Mars.
- **Goal:** a spacecraft of at least 680 kg without fuel, within 1,800 kg at launch, and enough fuel to stop.
- **Why it works:** later arrivals need less launch energy but more fuel. The planned day, 26 January 2034, needs
  12.44 km²/s². Only arrivals from 31 January to 6 February meet both limits. The day with the least launch energy,
  10 February, leaves only 671 kg for the spacecraft.
- **One answer:** arrive on 2 February with 685 kg of spacecraft and 1,115 kg of fuel.

## Land near Shackleton

On `/tools/landing-simulator?challenge`, with `POST /api/v1/landing-simulator/shackleton` for the month and
`…/shackleton/step` for the flight.

- **Fixed:** the site at 89.5° south, 137° west, and the start from orbit, 446 km away and 15 km up. The autopilot may fly
  until 500 m above the ground.
- **Goal:** a safe touchdown within 500 m of the goal, no second without a view of the Earth, and the last 500 m by hand.
- **The view of the Earth:** the centre of the Earth must stand at least 1° above the horizon, so that practically its whole
  disc is in view. The horizon drops by `arccos(R / (R + h))`, 7.5° at 15 km. The Earth comes from the same ephemeris and the same
  Moon-fixed frame as in Sun, Earth and Moon. At the site it agrees with the Lunar landing module to 0.001°.
- **Why it works:** in the four weeks from 1 January 2027 the Earth is high enough at the site from the evening
  of 11 January to the evening of 22 January, 39% of the time. From the near side it is in view for the whole descent on these days. From the far side the Moon
  itself hides it at the start, on every day.
- **It can be flown:** a pilot with simple rules, coarse controls and two decisions per second lands the robot lander within
  the limits. In trials outside the test suite, pilots with half a second to a second of delay came down 35 to 170 m from the
  goal, some of them too hard. The crew lander forgave more.

The seconds without a view travel with every step, like the state of the lander, so the server stores nothing.

## Rescue in Orbit

On `/tools/rendezvous?challenge`, with `challenge: true` in `POST /api/v1/rendezvous/docking`. The breakdown is invented.

- **Fixed:** a station at 420 km, a start 4,000 km behind it, a 12-ton capsule with an engine of 300 s, contact at 10 cm/s. The
  battery of the station holds 40 kWh and starts at 38. The station needs 6 kW all the time and gets 5 kW in sunlight.
- **Goal:** dock before less than 5% is left, use at most 170 kg of fuel, have the last 10 minutes in daylight, and drift past
  the station after an engine failure at three of the four stops.
- **One clock:** the flight comes from the Docking calculation and the battery from `store.py`, both from the start of the
  chase. The shadow uses the position of the station at every step. After docking the ship feeds the station with 9 kW.
- **Why it works:** a lower orbit catches up sooner but costs more fuel. Starting 20 km below leaves the battery empty, 100 km
  below burns too much. Between 56 and 73 km only 64 to 67 km meet everything from behind, and 64 to
  66 km from below, where waiting at the last stop costs fuel too. At 62 km battery
  and fuel are fine, but the ship arrives in the dark.
- **One answer:** 65 km below, from behind, with the last stop at 500 m. 12% of the battery is left, and the flight takes 163 kg of fuel.

## Limits

- The Moon is a smooth ball in the Shackleton challenge. The hills around the real crater would hide the Earth more often.
- Every place on Earth can listen during the landing. Which station sees the Moon is the question of Lunar relay.
- The numbers of tries and the last two results live in memory and are gone when the page closes.

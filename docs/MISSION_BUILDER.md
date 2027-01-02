# Mission Builder

`/mission-builder` holds three missions: **Watch a city**, **Talk to the Moon** and **Fly to Mars**. In the first two the reader
writes requirements, copies a design, changes one thing and sees which requirement breaks and why. The Mars mission is
described in [SCIENTIFIC_REVIEW.md](SCIENTIFIC_REVIEW.md#mars-2033-rehearsal).

The science is in `backend/src/astrodynamics/mission_design.py`. It adds no physics of its own. It feeds the other modules
into each other:

| Mission | Modules behind it |
| --- | --- |
| Watch a city | Link budget → Earth observation with its memory → Spacecraft budget |
| Talk to the Moon | Lunar relay with its stations and the reach of the team's radio → silences → data per day |

## Requirements

Every requirement has a goal, a result, a margin and a state. The margin is counted so that a positive number is good.

- **Met:** there is a result, and it reaches the goal.
- **Not met:** there is a result, and it misses the goal. A picture that never arrives is also "not met".
- **Could not be evaluated:** the calculation gave no result, or the study ends before the answer is known. This never counts as
  met, and the design does not work.

A wait or a silence that touches the edge of the 30 days is only a lower bound. It can prove that a goal is missed, but not that
it is reached. Pictures still on board after 30 days are followed for another 30 days. One that is still there on day 60 makes
the arrival a lower bound too. Without any picture in 30 days, or without a station, the wait is never over: "not met".

A failed calculation takes only its own requirements with it. A relay that falls onto the Moon leaves the four contact
requirements open, while the number of relays is still judged. An empty goal is left out of the table.

| Watch a city | Ready goal | | Talk to the Moon | Ready goal |
| --- | --- | --- | --- | --- |
| Longest wait for a new picture | 6 days | | Time in contact | at least 90% |
| Smallest detail in every picture | 1.5 m | | Longest silence | 5 h |
| Slowest picture to reach the ground | 3 h | | Longest silence with one relay broken | 8 h |
| Mass at launch | 200 kg | | Data sent home per day | at least 20 Gbit |
| | | | Relays to build and launch | 3 |

The goals are examples for learning. They are not requirements of a real mission.

## Radio

- **Watch:** the satellite sends at the speed that closes the link at the lowest usable elevation, with a loss for imperfect
  aiming of the antenna. Half the antenna gives a quarter of the speed. Above 100,000 Mbit/s the model stops: the satellite sends
  at that speed everywhere, in the pictures, the memory and the mass, and the page says so. The power of the transmitter that the
  reader chose always counts in full.
- **Contact:** antenna, transmitter and speed of the team give a longest distance. A relay farther away does not hear the team.

## Changing one thing

A copy keeps the answer of its original until an input changes. Then every number is shown as "Out of date" until the design is
calculated again. **What the change does** compares a design with the one it was copied from and lists the numbers in between,
from the input to the requirement.

Halving the antenna of the ready satellite lowers the speed from 485 to 122 Mbit/s. The camera makes 945 Gbit a day, the radio
can send only 525, so pictures queue up and the slowest one needs 37.7 hours. Wait, detail and mass stay as they were.

## Find the best

The search tries every combination in a small, fixed range and opens the best one as a new design.

| Mission | Range | Order |
| --- | --- | --- |
| Watch | 294 designs: 450 to 700 km, mirrors 0.2 to 0.6 m, antennas 0.1 to 0.5 m | Most requirements met, then the lightest |
| Contact | 120 designs: 1 to 4 relays, antennas 0.1 to 0.5 m, 100 to 1,000 kbit/s | Most requirements met, then fewest relays and smallest antenna |

With the ready goals 32 and 14 of them do everything. The best satellite weighs 136 kg instead of 164. For the Moon two relays
are enough. An answer belongs to the goals it was searched for: when a goal, the place or the design it started from changes, it
goes away. If nothing meets all goals, the page says so and opens the closest design. "Best" always means the best one tried.

## The file

**Save to a file** writes a JSON file on the reader's computer. The server stores nothing, and there are no accounts.

```json
{ "format": "trajectarium-mission", "version": 1, "mission": "watch", "name": "Watch Istanbul", "saved": "2026-12-26",
  "goals": {}, "place": {}, "designs": [{ "name": "Design A", "copied_from": null, "inputs": {}, "stations": [], "results": [] }] }
```

Units are part of the names, as in the API. When a file is opened, every design is calculated again and compared with the saved
results. The page says whether all numbers are the same. A file of another kind, a newer version or a broken file is refused with
a reason, and the mission on the screen stays as it is.

An empty number has no word in JSON. So a mission with an empty input in any design, or without a place, is not saved. The page
names every gap, also in the designs that are not open.

**Report** is a page with the table, the reasons, all inputs and the limits of the model. The browser prints it or saves it as PDF.

## API

`POST /api/v1/mission-design/watch`, `/watch/best`, `/contact` and `/contact/best`. All four take `goals` (leave one out or send
`null` to skip it), `design` with every field, `place` and `stations`.

## Left out

- Everything that the modules leave out: clouds, weather, hills on the Moon, and costs.
- Watch: turning from picture to picture is not simulated. The wheels are sized for it.
- Contact: relays are not weighed, and the way to the Moon is not planned.

## Checks (`tests/test_mission_design.py`)

| Check | Reference |
| --- | --- |
| States, margins and open results | By hand, also with `NaN` and infinity |
| Watch and contact | The same numbers as the modules behind them |
| Half the antenna | A quarter of the speed, and only the way home breaks |
| Failed calculation | Only its own requirements stay open |
| Goals at the edge: 0 pictures, no station, a picture still on board on day 60 | Never "met" |
| A very strong transmitter | One speed in pictures, memory and mass |
| Search | The design it opens, calculated on its own, has the same results. For the satellite, no lighter neighbour in the range works |
| No internet | The same numbers in a process that may not open a connection |

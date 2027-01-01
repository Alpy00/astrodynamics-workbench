"""Dates, distances and short texts of the real missions in ``mission_replay``.

Times are UTC. Distances are km from the centre of the planet at closest approach, taken from the
mission pages of JPL Horizons and from the tracked paths themselves. A stop called "burn" is a
large engine burn between planets; its place comes from the tracked path, and its number is the
speed change (m/s) left in that path once the pull of the Sun and the planets is taken out.
``docs/REAL_MISSIONS.md`` lists the source of every entry.
"""

FLIGHTS = {
    "artemis-1": {
        "begin": ("Tracking begins", "Orion is on its way to the Moon, without a crew."),
        "burns": [
            ("First course correction", "The main engine fires for the first time in space."),
            (
                "Engine burn at the Moon",
                "Firing low over the far side uses the Moon's pull to bend the path outward.",
            ),
            ("Small correction", "A few metres per second to line up the next burn."),
            (
                "Into the distant orbit",
                "Orion joins a wide orbit that circles the Moon backwards and is very steady.",
            ),
            ("Trim burn", "A small burn while waiting far from the Moon."),
            ("Leaving the distant orbit", "The engine fires to fall back toward the Moon."),
            ("Engine burn for home", "A second low pass over the Moon aims Orion at the Earth."),
            ("Last correction", "Final aim at the narrow entry corridor."),
        ],
        "end": ("Last tracked point", "From here to the air the path is ours alone."),
        "entry_utc": "2022-12-11T17:20:14Z",
        "entry": ("Top of the atmosphere", "Splashdown followed at 17:40 UTC."),
    },
    "artemis-2": {
        "begin": ("High Earth orbit", "Four astronauts test Orion while still close to home."),
        "burns": [
            ("Orbit adjustment", "Small burns shape the orbit before leaving the Earth."),
            ("Leaving the Earth", "One long burn puts the crew on a loop around the Moon."),
            ("Course correction", "A tiny burn fine-tunes the pass behind the Moon."),
            ("Return correction", "Half a metre per second, enough to move the landing point."),
            ("Return correction", "More fine tuning on the way home."),
            ("Last correction", "Final aim at the entry corridor."),
        ],
        "end": ("Last tracked point", "From here to the air the path is ours alone."),
        "entry_utc": "2026-04-10T23:53:00Z",
        "entry": ("Top of the atmosphere", "Splashdown followed at 00:07 UTC."),
    },
    "capstone": {
        "begin": ("On its own", "The small probe has just left its carrier stage."),
        "burns": [
            ("First correction", "The first firing of its own engine."),
            ("Second correction", "A fine adjustment of the long outward path."),
            ("Third correction", "Far from home a small push changes the arrival a lot."),
            ("Fourth correction", "A trim on the way back toward the Moon."),
            ("Fifth correction", "The last aim before arrival."),
            (
                "Into the looping orbit",
                "It enters the stretched orbit chosen for the Gateway station.",
            ),
            ("Clean-up burn", "A small burn settles the orbit."),
        ],
        "end": ("In orbit", "CAPSTONE keeps circling over the Moon's poles."),
    },
    "chandrayaan-3": {
        "begin": ("Tracking begins", "The rocket has left it in a stretched orbit of the Earth."),
        "burns": [
            ("First raise", "A push at the lowest point lifts the highest point."),
            ("Lift the low point", "This one is done far out, to keep clear of the air."),
            ("Third raise", "Each lap reaches farther out than the last."),
            ("Fourth raise", "The laps now take about a day."),
            ("Fifth raise", "The highest point is a third of the way to the Moon."),
            (
                "Leaving for the Moon",
                "The last push at the low point stretches the orbit that far.",
            ),
            ("Into lunar orbit", "Braking at the closest point keeps the ship there."),
            ("Orbit made smaller", "More braking brings the ship closer, step by step."),
        ],
        "end": ("In lunar orbit", "The lander touched down at 12:32 UTC on 23 August 2023."),
    },
    "danuri": {
        "begin": ("On its way", "The rocket aimed Danuri toward the Sun, not at the Moon."),
        "burns": [
            ("First correction", "A few metres per second, three days after launch."),
            ("Second correction", "A small push far out changes the arrival a lot."),
            ("Into lunar orbit", "The first of several braking burns catches the Moon."),
        ],
        "end": ("In lunar orbit", "More burns then lowered it to 100 km above the ground."),
    },
}

TOURS = {
    "voyager-2": {
        "stops": [
            ("earth", "1977-08-20T14:29:00Z", None),
            ("jupiter", "1979-07-09T22:30:00Z", 721_375),
            ("saturn", "1981-08-26T03:25:00Z", 160_691),
            ("uranus", "1986-01-24T18:00:00Z", 107_154),
            ("neptune", "1989-08-25T03:55:00Z", 29_317),
        ],
        "texts": [
            ("Launch", "Voyager 2 leaves the Earth."),
            ("Jupiter flyby", "Jupiter throws the probe on toward Saturn."),
            ("Saturn flyby", "Saturn bends the path toward Uranus."),
            ("Uranus flyby", "The first and still only visit to Uranus."),
            ("Neptune flyby", "The first and still only visit to Neptune."),
        ],
    },
    "voyager-1": {
        "stops": [
            ("earth", "1977-09-05T12:56:00Z", None),
            ("jupiter", "1979-03-05T12:05:00Z", 348_436),
            ("saturn", "1980-11-12T23:45:00Z", 184_039),
        ],
        "texts": [
            ("Launch", "Voyager 1 leaves 16 days after its twin, on a faster path."),
            ("Jupiter flyby", "It passes Jupiter four months ahead of Voyager 2."),
            ("Saturn flyby", "Saturn turns it upward, out of the plane of the planets."),
        ],
    },
    "perseverance": {
        "stops": [
            ("earth", "2020-07-30T11:50:00Z", None),
            ("mars", "2021-02-18T20:44:00Z", None),
        ],
        "texts": [
            ("Launch", "The rover leaves the Earth inside its cruise stage."),
            ("Landing on Mars", "The rover touches down in Jezero crater."),
        ],
    },
    "hope": {
        "stops": [
            ("earth", "2020-07-19T21:58:14Z", None),
            ("mars", "2021-02-09T15:54:46Z", None),
        ],
        "texts": [
            ("Launch", "A Japanese rocket sends the probe off from Tanegashima."),
            ("Arrival at Mars", "A braking burn of 27 minutes puts Hope into orbit."),
        ],
    },
    "tianwen-1": {
        "stops": [
            ("earth", "2020-07-23T04:41:00Z", None),
            ("burn", "2020-10-09T15:00:00Z", 312.3),
            ("mars", "2021-02-10T11:52:00Z", None),
        ],
        "texts": [
            ("Launch", "Orbiter, lander and rover leave together on one rocket."),
            ("Big burn in deep space", "It tilts the path into the plane where Mars moves."),
            ("Arrival at Mars", "China's first orbit around another planet."),
        ],
        "notices": [
            "No official path was published. Horizons holds one that volunteers worked out from "
            "radio and telescope observations; it calls the file unofficial.",
        ],
    },
    "rosetta": {
        "stops": [
            ("earth", "2004-03-02T07:17:51Z", None),
            ("burn", "2004-05-10T20:00:00Z", 152.8),
            ("earth", "2005-03-04T22:09:00Z", 8_332),
            ("burn", "2006-09-29T02:00:00Z", 31.7),
            ("mars", "2007-02-25T01:57:00Z", 3_646),
            ("earth", "2007-11-13T20:57:00Z", 11_678),
            ("burn", "2009-03-18T12:00:00Z", 7.0),
            ("earth", "2009-11-13T07:45:40Z", 8_859),
            ("burn", "2011-01-21T00:00:00Z", 788.1),
            ("burn", "2014-06-04T00:00:00Z", 774.5),
            ("comet 67P", "2014-08-06T09:06:00Z", None),
        ],
        "texts": [
            ("Launch", "No rocket could send it straight to the comet."),
            ("First big burn", "It sets up the meeting with the Earth a year after launch."),
            ("First Earth flyby", "The Earth throws it outward, toward Mars."),
            ("Course correction", "It lines up a very low pass over Mars."),
            ("Mars flyby", "Only 250 km above the ground. It slows down here on purpose."),
            ("Second Earth flyby", "Another free push from the planet it left behind."),
            ("Course correction", "A small push before the last flyby."),
            ("Third Earth flyby", "The last throw reaches out as far as Jupiter's orbit."),
            ("Large burns far from the Sun", "Several burns in a week match the comet's path."),
            ("Braking for the comet", "Ten burns over three months, joined into one here."),
            ("At the comet", "The first spacecraft ever to travel along with a comet."),
        ],
        "sights": [
            ("2008-09-05T18:38:00Z", "Past asteroid Steins", "A visit 800 km away, on the way."),
            ("2010-07-10T15:45:00Z", "Past asteroid Lutetia", "A second visit, at 3,200 km."),
        ],
    },
    "cassini": {
        "stops": [
            ("earth", "1997-10-15T08:43:00Z", None),
            ("venus", "1998-04-26T13:45:00Z", 6_336),
            ("burn", "1998-12-03T06:00:00Z", 450.2),
            ("venus", "1999-06-24T20:30:00Z", 6_655),
            ("earth", "1999-08-18T03:28:00Z", 7_549),
            ("jupiter", "2000-12-30T10:05:00Z", 9_794_458),
            ("saturn", "2004-07-01T02:48:00Z", None),
        ],
        "texts": [
            ("Launch", "Almost six tonnes. It starts inward, toward Venus."),
            ("First Venus flyby", "The first of two free pushes from Venus."),
            ("Big burn in deep space", "It lowers the path so that it meets Venus again."),
            ("Second Venus flyby", "Next stop: the Earth, only eight weeks later."),
            ("Earth flyby", "Now it is fast enough for the outer planets."),
            ("Jupiter flyby", "A distant pass, but the giant planet still adds speed."),
            ("Arrival at Saturn", "It stayed for 13 years. Huygens landed on the moon Titan."),
        ],
    },
}

# Flights that need a full state to start from.
ROADSTER = {
    "launch_utc": "2018-02-06T20:45:00Z",
    "end_utc": "2028-02-06T00:00:00Z",
    "mars_utc": "2020-10-07T06:28:00Z",
}
HAYABUSA2 = {
    "events": [
        ("2014-12-05T00:00:00Z", "On its way", "Launched on 3 December 2014 from Tanegashima."),
        ("2015-12-03T10:08:00Z", "Earth flyby", "The Earth tilts its path toward the asteroid."),
        (
            "2016-03-22T00:00:00Z",
            "First long push",
            "The ion engine runs for months. Until now it only made short pushes.",
        ),
        (
            "2016-11-22T00:00:00Z",
            "Second long push",
            "Five months of pushing as softly as a coin weighs.",
        ),
        ("2018-01-10T00:00:00Z", "Third long push", "It closes in on the asteroid."),
        ("2018-06-03T06:00:00Z", "Ion engine off", "Small thrusters do the last three weeks."),
        ("2018-06-27T00:35:00Z", "At Ryugu", "It stays 17 months and collects samples twice."),
        ("2019-11-13T01:05:00Z", "Heading home", "The ion engine starts again."),
        ("2020-12-03T00:00:00Z", "Almost home", "The capsule landed in Australia two days later."),
    ],
    "flyby_utc": "2015-12-03T10:08:00Z",
    "flyby_distance_km": 9_520,
    "engine_off_utc": "2018-06-03T06:00:00Z",
    "arrival_utc": "2018-06-27T00:35:00Z",
    "departure_utc": "2019-11-13T01:05:00Z",
}

# No tracking file exists for these two. What the companies and NASA published is listed here,
# and the replay works out the rest. ``checks`` are never used as input.
PUBLISHED = {
    "hakuto-r": {
        "kind": "low-energy",
        "departure_utc": "2022-12-11T08:25:00Z",  # 07:38 launch, separation 47 minutes later
        "arrival_utc": "2023-03-21T01:24:00Z",
        "low_km": 100.0,
        "high_km": 6000.0,
        "inclination_deg": 90.0,
        "checks": {"farthest_km": 1_376_000.0},
        "texts": [
            ("Leaving the Earth", "Released by its rocket, 47 minutes after launch."),
            ("Farthest point", "The Sun's pull lifts the path here, free of charge."),
            ("Into lunar orbit", "The main engine brakes into an orbit of 100 by 6,000 km."),
            (
                "Around the Moon",
                "The landing attempt on 25 April 2023 failed in its last minutes.",
            ),
        ],
    },
    "im-1": {
        "kind": "direct",
        "departure_utc": "2024-02-15T06:53:00Z",  # 06:05 launch, separation 48 minutes later
        "arrival_utc": "2024-02-21T14:00:00Z",  # only "the morning of 21 February" was published
        "low_km": 92.0,
        "high_km": 92.0,
        "inclination_deg": 85.0,
        "checks": {"capture_m_s": 800.0},
        "texts": [
            ("Leaving the Earth", "Released by its rocket, 48 minutes after launch."),
            ("Farthest point", "The Moon catches up with the slow ship out here."),
            ("Into lunar orbit", "The methane engine brakes for 408 seconds."),
            (
                "Around the Moon",
                "It landed on 22 February 2024, broke a leg and tipped over, but kept working.",
            ),
        ],
    },
}

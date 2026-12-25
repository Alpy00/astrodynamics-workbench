"""Real missions flown again through our own equations and compared with where they really went.

Two kinds of mission are covered.

* Flights near the Earth and the Moon. Between two engine burns only gravity acts, so each stretch
  is integrated from the tracked state right after a burn with point-mass Earth, Moon and Sun and
  the Earth's equatorial bulge (J2).
  The distance between our path and the tracked one is reported along the way. Apollo 11 has no
  tracking file; it starts from NASA's published numbers instead (see ``apollo_11``).
* Tours of the planets. Each leg between two real encounter dates is a Lambert arc around the Sun,
  so nothing but the dates goes in. The tracked path, the flyby distance implied by the bend at
  each planet, and the speed gained there are the checks.

Tracked states: NASA/JPL Horizons, stored by ``scripts/fetch_flown_trajectories.py``. Lengths are
km, speeds km/s, elapsed time days of TDB. Output axes are J2000 ecliptic. The turning view keeps
the Moon on the +X axis and the Moon's orbit in the X-Y plane.
"""

import json
from copy import deepcopy
from functools import lru_cache
from pathlib import Path

import numpy as np
from astropy.time import Time, TimeDelta
from scipy.interpolate import CubicSpline

from astrodynamics import apollo_11 as apollo
from astrodynamics.coasting import coast
from astrodynamics.constants import AU_KM, DAY_S, SUN_MU_KM3_S2
from astrodynamics.ephemeris import get_heliocentric_state
from astrodynamics.exceptions import ValidationError
from astrodynamics.kepler import propagate_universal
from astrodynamics.lambert import solve_zero_revolution_lambert
from astrodynamics.lunar_transfer import _Ephemeris
from astrodynamics.sun_earth_moon import ICRS_TO_ECLIPTIC, MOON_RADIUS_KM

DATA = Path(__file__).parent / "data"
# Planet-system gravitational parameters, km^3/s^2 (JPL DE440).
SYSTEM_MU = {
    "jupiter": 126_712_764.1,
    "saturn": 37_940_584.8418,
    "uranus": 5_794_556.4,
    "neptune": 6_836_527.10058,
}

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
        "end": ("Almost home", "Splashdown followed at 17:40 UTC on 11 December 2022."),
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
        "end": ("Almost home", "Entry began at 23:53 UTC; splashdown was at 00:07 UTC."),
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
}
MISSIONS = ("apollo-11", *FLIGHTS, *TOURS)


@lru_cache(maxsize=1)
def _flown():
    return json.loads((DATA / "flown_trajectories.json").read_text())


@lru_cache(maxsize=1)
def _apollo_solution():
    return json.loads((DATA / "apollo_11_solution.json").read_text())


def _julian(value):
    return Time(value, format="jd", scale="tdb")


def _utc(time):
    return time.utc.strftime("%Y-%m-%d %H:%M UTC")


def _round(values, digits):
    return np.round(values, digits).tolist()


class _Flight:
    """Geocentric ICRS arcs joined into one path, sampled more finely close to the Moon or Earth."""

    def __init__(self, ephemeris, limits=(5.0, 7200.0), fineness=0.05):
        self.ephemeris, self.limits, self.fineness = ephemeris, limits, fineness
        self.times, self.states = [], []

    def arc(self, state, start, end, minimum=None):
        """Integrate one engine-off stretch, store its samples and return the dense path."""
        path = coast(self.ephemeris, state, start, end)
        self.sample(path, start, end, minimum)
        return path

    def sample(self, path, start, end, minimum=None):
        """Step by a fixed share of the time scale r/v of the nearer body."""
        low, high = minimum or self.limits[0], self.limits[1]
        t, times = start, []
        while t < end:
            times.append(t)
            state = path(t)
            moon, moon_velocity = self.ephemeris.moon_state(t)
            scale = min(
                np.linalg.norm(state[:3]) / np.linalg.norm(state[3:]),
                np.linalg.norm(state[:3] - moon) / np.linalg.norm(state[3:] - moon_velocity),
            )
            t += float(np.clip(self.fineness * scale, low, high))
        times.append(end)
        self.times.extend(times)
        self.states.extend(path(t) for t in times)

    def result(self):
        """Paths in the three views, with distances and speeds."""
        t, states = np.array(self.times), np.array(self.states)
        moon, moon_velocity = self.ephemeris.moon_state(t)
        rows = ICRS_TO_ECLIPTIC.T
        craft = states[:, :3] @ rows
        moon_path = moon @ rows
        x = moon / np.linalg.norm(moon, axis=1, keepdims=True)
        z = np.cross(moon, moon_velocity)
        z /= np.linalg.norm(z, axis=1, keepdims=True)
        axes = np.stack([x, np.cross(z, x), z], axis=1)
        turning = np.einsum("nij,nj->ni", axes, states[:, :3])
        near = np.einsum("nij,nj->ni", axes, states[:, :3] - moon)
        return {
            "days": _round(t / DAY_S, 5),
            "craft_km": _round(craft, 0),
            "moon_km": _round(moon_path, 0),
            "turning_km": _round(turning, 0),
            "moon_turning_km": _round(np.linalg.norm(moon, axis=1), 0),
            "near_moon_km": _round(near, 0),
            "earth_distance_km": _round(np.linalg.norm(states[:, :3], axis=1), 0),
            "moon_distance_km": _round(np.linalg.norm(states[:, :3] - moon, axis=1), 0),
            "speed_km_s": _round(np.linalg.norm(states[:, 3:], axis=1), 4),
        }


class _TrackedMoon(_Ephemeris):
    """The Moon from stored JPL positions; the Sun from the built-in ephemeris."""

    def __init__(self, epoch, last_day, rows):
        super().__init__(epoch, last_day)
        rows = np.array(rows)
        self.moon = CubicSpline((rows[:, 0] - epoch.jd) * DAY_S, rows[:, 1:], axis=0)

    def bodies(self, seconds):
        return np.concatenate([self.moon(seconds), self.spline(seconds)[..., 3:]], axis=-1)

    def moon_state(self, seconds):
        return self.moon(seconds), self.moon(seconds, 1)


def _join(ephemeris, before, after, start, end):
    """Treat a burn as one instant: where the path before it and the path after it come closest.

    Returns that time, the state after it, and the speed change in km/s.
    """
    forward = coast(ephemeris, before, start, end)
    backward = coast(ephemeris, after, end, start)
    grid = np.linspace(start, end, 241)
    gap = np.linalg.norm(forward(grid)[:3] - backward(grid)[:3], axis=0)
    t = float(grid[np.argmin(gap)])
    return t, backward(t), float(np.linalg.norm(backward(t)[3:] - forward(t)[3:]))


def _index(days, day):
    return int(np.argmin(np.abs(np.asarray(days) - day)))


def _close_passes(result, limit_km):
    """Lowest points over the Moon, one per approach that comes within ``limit_km``."""
    distance, days = np.asarray(result["moon_distance_km"]), np.asarray(result["days"])
    dips = np.flatnonzero((distance[1:-1] < distance[:-2]) & (distance[1:-1] <= distance[2:])) + 1
    passes = []
    for i in (int(i) for i in dips if distance[i] < limit_km):
        # A burn near the low point leaves two dips a few minutes apart: keep the lower one.
        if passes and days[i] - days[passes[-1]] < 0.5:
            passes[-1] = min(passes[-1], i, key=lambda k: distance[k])
        else:
            passes.append(i)
    return [
        {
            "index": i,
            "day": result["days"][i],
            "altitude_km": round(float(distance[i] - MOON_RADIUS_KM), 1),
        }
        for i in passes
    ]


def _event(result, start, day, name, text, speed_change=None):
    return {
        "index": _index(result["days"], day),
        "day": round(day, 5),
        "utc": _utc(start + TimeDelta(day, format="jd")),
        "name": name,
        "text": text,
        "speed_change_m_s": speed_change,
    }


def _replay_flight(name):
    flown, story = _flown()["flights"][name], FLIGHTS[name]
    zero = flown["start"][0]
    seconds = lambda jd: (jd - zero) * DAY_S  # noqa: E731
    total = seconds(flown["end_jd"])
    flight = _Flight(_TrackedMoon(_julian(zero), total / DAY_S + 1, flown["moon"]))
    joins = [(burn, text) for burn, text in zip(flown["burns"], story["burns"], strict=True)]
    joins += [(step, None) for step in flown["small_steps"]]
    joins.sort(key=lambda item: item[0]["before"][0])
    checks = np.array(flown["checks"])
    check_times = seconds(checks[:, 0])
    deviation, coasts, burns = [], [], []
    start, state, measured_from = 0.0, np.array(flown["start"][1:]), 0.0
    for step, text in [*joins, (None, None)]:
        if step is None:
            end = resume = total
        else:
            end, resume = seconds(step["before"][0]), seconds(step["after"][0])
            moment, following, change = _join(
                flight.ephemeris,
                np.array(step["before"][1:]),
                np.array(step["after"][1:]),
                end,
                resume,
            )
        path = flight.arc(state, start, total if step is None else moment)
        for t, row in zip(check_times, checks, strict=True):
            if measured_from <= t <= end:
                deviation.append((t / DAY_S, float(np.linalg.norm(path(t)[:3] - row[1:]))))
        if step is None:
            break
        miss = float(np.linalg.norm(path(end)[:3] - np.array(step["before"][1:4])))
        deviation.append((end / DAY_S, miss))
        coasts.append({"days": (end - start) / DAY_S, "miss_km": miss})
        if text is not None:
            burns.append((moment / DAY_S, change * 1000, text))
        start, state, measured_from = moment, following, resume
    deviation.sort()
    result = flight.result()
    epoch = _julian(zero)
    events = [_event(result, epoch, 0.0, *story["begin"])]
    events += [_event(result, epoch, day, *text, round(size, 1)) for day, size, text in burns]
    passes = _close_passes(result, 12_000.0)
    if name != "capstone":
        for item in passes:
            events.append(
                _event(
                    result,
                    epoch,
                    item["day"],
                    "Closest to the Moon",
                    f"{item['altitude_km']:,.0f} km above the surface on our path.",
                )
            )
    events.append(_event(result, epoch, total / DAY_S, *story["end"]))
    events.sort(key=lambda item: item["day"])
    misses = np.array([miss for _, miss in deviation])
    longest = max(coasts, key=lambda item: item["days"]) if coasts else None
    return {
        **result,
        "kind": "moon",
        "start_utc": epoch.utc.isot + "Z",
        "events": events,
        "passes": passes,
        "deviation": {
            "days": _round([day for day, _ in deviation], 4),
            "km": _round(misses, 3),
        },
        "flown_km": _round(checks[:, 1:] @ ICRS_TO_ECLIPTIC.T, 0),
        "table": [],
        "summary": {
            "duration_days": total / DAY_S,
            "farthest_from_earth_km": float(max(result["earth_distance_km"])),
            "typical_miss_km": float(np.median(misses)),
            "largest_miss_km": float(misses.max()),
            "longest_coast_days": longest["days"] if longest else None,
            "longest_coast_miss_km": longest["miss_km"] if longest else None,
        },
        "notices": [
            "Each engine-off stretch starts from the tracked state right after a burn; from there "
            "only our gravity model moves the spacecraft.",
            "Burns are treated as sudden. Their size is the speed change left in the tracking data "
            "after gravity is removed.",
            "Sunlight pressure, thruster puffs and the uneven gravity of the Moon and the Earth "
            "are not modelled; they cause most of the difference.",
            *(
                [
                    f"The path also restarts at {len(flown['small_steps'])} smaller steps in the "
                    "tracking file: tiny corrections or joins between data files."
                ]
                if flown["small_steps"]
                else []
            ),
        ],
    }


def _row(label, published, computed, unit, digits, used=False):
    return {
        "label": label,
        "published": published,
        "computed": round(computed, digits),
        "unit": unit,
        "used_as_input": used,
    }


def _replay_apollo():
    solution, a = _apollo_solution(), apollo
    start, before, after, arrival = a.outbound(solution["adjustment_m_s"])
    normal, radius = np.array(solution["normal"]), solution["orbit_radius_km"]
    flight = _Flight(a.ephemeris())
    evasive, midcourse = a.EVASIVE - a.TLI, a.MIDCOURSE - a.TLI
    perilune, home = solution["perilune_s"], a.RETURN_BURN - a.TLI
    first = flight.arc(start, 0.0, evasive)
    flight.arc(a._evade(first(evasive)), evasive, midcourse)
    flight.arc(after, midcourse, perilune)

    def orbiting(t):
        return a.lunar_state(t, normal, a.lunar_angle(solution, t), radius)

    flight.sample(orbiting, perilune, home, minimum=240.0)
    leave = a.lunar_state(
        home, normal, solution["return_angle_rad"], radius, solution["return_burn_km_s"]
    )
    last = flight.arc(leave, home, a.ENTRY - a.TLI)
    result = flight.result()
    epoch = a.epoch().tdb
    r, v = a.moon_relative(a.ORBIT_INSERTION - a.TLI, arrival)
    moon_height = float((np.linalg.norm(r) - MOON_RADIUS_KM) / a.NAUTICAL_MILE_KM)
    moon_speed = float(np.linalg.norm(v) / a.FOOT_KM)
    published = a.PUBLISHED

    def at(moment, state=None):
        t = moment - a.TLI
        return a.altitude_and_speed(t, first(t) if state is None else state)

    separation, docking, evading = at(a.SEPARATION), at(a.DOCKING), at(a.EVASIVE - 1.28)
    correcting = at(a.MIDCOURSE, before)
    late = at(a.LAST_CORRECTION, last(a.LAST_CORRECTION - a.TLI))
    entry_speed = float(np.linalg.norm(last(a.ENTRY - a.TLI)[3:]) / a.FOOT_KM)
    nautical, feet = "nautical miles", "ft/s"
    table = [
        _row("Height at separation", published["separation"][0], separation[0], nautical, 1),
        _row("Speed at separation", published["separation"][1], separation[1], feet, 1),
        _row("Height at docking", published["docking"][0], docking[0], nautical, 1),
        _row("Speed at docking", published["docking"][1], docking[1], feet, 1),
        _row("Height at evasive burn", published["evasive"][0], evading[0], nautical, 1),
        _row("Speed at evasive burn", published["evasive"][1], evading[1], feet, 1),
        _row(
            "Height at midcourse burn", published["midcourse"][0], correcting[0], nautical, 1, True
        ),
        _row("Speed at midcourse burn", published["midcourse"][1], correcting[1], feet, 1, True),
        _row(
            "Height over the Moon on arrival",
            published["arrival"][0],
            moon_height,
            nautical,
            1,
            True,
        ),
        _row("Speed at the Moon on arrival", published["arrival"][1], moon_speed, feet, 1),
        _row(
            "Burn that sends the crew home",
            published["return_ft_s"],
            solution["return_burn_km_s"] / a.FOOT_KM,
            feet,
            1,
        ),
        _row("Height at last correction", published["last_correction"][0], late[0], nautical, 1),
        _row("Speed at last correction", published["last_correction"][1], late[1], feet, 1),
        _row("Speed at the top of the atmosphere", published["entry_ft_s"], entry_speed, feet, 1),
    ]
    foot = a.FOOT_KM * 1000
    story = [
        (0.0, "Leaving Earth orbit", "The Saturn V's third stage has just sent the crew moonward.",
         None),
        (a.DOCKING - a.TLI, "Docking with the lander",
         "Columbia turns around and pulls Eagle out of the rocket stage.", None),
        (midcourse, "Course correction", "The only correction needed on the way out.",
         published["midcourse_ft_s"] * foot),
        (perilune, "Into lunar orbit", "The engine fires behind the Moon, out of radio contact.",
         2917.5 * foot),
        (a.LANDING - a.TLI, "The Eagle has landed",
         "Armstrong and Aldrin are on the surface; Collins keeps circling above.", None),
        (a.LIFTOFF - a.TLI, "Lift-off from the Moon", "After 21 hours and 36 minutes there.", None),
        (a.LUNAR_DOCKING - a.TLI, "Together again", "Eagle docks with Columbia.", None),
        (home, "Heading home", "The engine fires once more behind the Moon.",
         solution["return_burn_km_s"] * 1000),
        (a.ENTRY - a.TLI, "Top of the atmosphere",
         "Splashdown followed 15 minutes later in the Pacific.", None),
    ]  # fmt: skip
    events = [
        _event(result, epoch, t / DAY_S, name, text, None if size is None else round(size, 1))
        for t, name, text, size in story
    ]
    return {
        **result,
        "kind": "moon",
        "start_utc": epoch.utc.isot + "Z",
        "events": events,
        "passes": [],
        "deviation": None,
        "flown_km": [],
        "table": table,
        "summary": {
            "duration_days": a.END_S / DAY_S,
            "farthest_from_earth_km": float(max(result["earth_distance_km"])),
            "injection_change_m_s": float(np.linalg.norm(solution["adjustment_m_s"][:3])),
            "injection_speed_m_s": float(np.linalg.norm(start[3:]) * 1000),
            "lunar_orbit_altitude_km": radius - MOON_RADIUS_KM,
        },
        "notices": [
            "The flight starts from NASA's published state after the third-stage burn. A small "
            "change to its speed makes the rounded numbers fit together.",
            "Rows marked as input were used to fit the path. The others were not, so they are "
            "real tests.",
            "The lunar orbit is drawn as a circle near 60 nautical miles; the landing itself is "
            "in the landing simulator.",
        ],
    }


def implied_flyby_radius(incoming, outgoing, mu):
    """Closest distance (km) of the hyperbola that turns ``incoming`` into ``outgoing``.

    Uses the mean of the two speeds relative to the planet: rp = mu/v² (1/sin(δ/2) - 1).
    """
    speed = (np.linalg.norm(incoming) + np.linalg.norm(outgoing)) / 2
    cosine = incoming @ outgoing / np.linalg.norm(incoming) / np.linalg.norm(outgoing)
    half = np.arccos(np.clip(cosine, -1, 1)) / 2
    return float(mu / speed**2 * (1 / np.sin(half) - 1)), float(np.degrees(2 * half))


def _replay_tour(name):
    tour = TOURS[name]
    stops = tour["stops"]
    times = [Time(stop[1][:-1], scale="utc").tdb for stop in stops]
    planets = [get_heliocentric_state(body, utc) for body, utc, _ in stops]
    zero = times[0]
    marks = [float((time - zero).to_value("day")) for time in times]
    days, points, speeds, legs = [], [], [], []
    for i in range(len(stops) - 1):
        a, b = planets[i], planets[i + 1]
        seconds = (marks[i + 1] - marks[i]) * DAY_S
        arc = solve_zero_revolution_lambert(SUN_MU_KM3_S2, a.position_km, b.position_km, seconds)
        count = max(121, int(900 * (marks[i + 1] - marks[i]) / marks[-1]))
        grid = np.linspace(0, seconds, count)
        start = np.r_[a.position_km, arc.departure_velocity_km_s]
        states = propagate_universal(np.repeat(start[None], count, 0), grid, SUN_MU_KM3_S2)
        days.extend(marks[i] + grid / DAY_S)
        points.extend(states[:, :3])
        speeds.extend(np.linalg.norm(states[:, 3:], axis=1))
        legs.append((arc, start))
    days, points = np.array(days), np.array(points)
    rows = ICRS_TO_ECLIPTIC.T
    flybys = []
    for i in range(1, len(stops) - 1):
        body, _, real = stops[i]
        planet = planets[i].velocity_km_s
        incoming = legs[i - 1][0].arrival_velocity_km_s - planet
        outgoing = legs[i][0].departure_velocity_km_s - planet
        radius, bend = implied_flyby_radius(incoming, outgoing, SYSTEM_MU[body])
        before = np.linalg.norm(incoming + planet)
        after = np.linalg.norm(outgoing + planet)
        flybys.append(
            {
                "body": body,
                "relative_in_km_s": float(np.linalg.norm(incoming)),
                "relative_out_km_s": float(np.linalg.norm(outgoing)),
                "sun_speed_before_km_s": float(before),
                "sun_speed_after_km_s": float(after),
                "bend_deg": bend,
                "implied_distance_km": radius,
                "tracked_distance_km": real,
            }
        )
    tracked = np.array(_flown()["tours"][name])
    tracked_days = tracked[:, 0] - zero.jd
    inside = (tracked_days >= 0) & (tracked_days <= marks[-1])
    tracked, tracked_days = tracked[inside], tracked_days[inside]
    miss = []
    for day, row in zip(tracked_days, tracked, strict=True):
        leg = int(np.searchsorted(marks, day, side="right")) - 1
        leg = min(leg, len(legs) - 1)
        state = propagate_universal(legs[leg][1], (day - marks[leg]) * DAY_S, SUN_MU_KM3_S2)[0]
        miss.append(float(np.linalg.norm(state[:3] - row[1:])))
    result = {"days": _round(days, 3)}
    bodies = {}
    grid = np.linspace(0, marks[-1], 361)
    for body in dict.fromkeys(stop[0] for stop in stops):
        epochs = zero + TimeDelta(grid, format="jd", scale="tdb")
        path = np.array(
            [get_heliocentric_state(body, t.utc.isot + "Z").position_km for t in epochs]
        )
        # Planet positions on the spacecraft's own clock, so both can be drawn from one index.
        path = np.column_stack([np.interp(days, grid, column) for column in (path @ rows).T])
        bodies[body] = _round(path / AU_KM, 4)
    events = [
        _event(result, zero, mark, *text) for mark, text in zip(marks, tour["texts"], strict=True)
    ]
    # Two samples share each flyby instant; the event sits on the outgoing one.
    distance = np.linalg.norm(points, axis=1)
    miss = np.array(miss)
    return {
        "days": result["days"],
        "kind": "tour",
        "start_utc": zero.utc.isot + "Z",
        "craft_au": _round(points @ rows / AU_KM, 4),
        "bodies_au": bodies,
        "sun_distance_au": _round(distance / AU_KM, 4),
        "speed_km_s": _round(speeds, 3),
        "events": events,
        "flybys": flybys,
        "flown_au": _round(tracked[:, 1:] @ rows / AU_KM, 4),
        "deviation": {"days": _round(tracked_days, 2), "km": _round(miss, 0)},
        "summary": {
            "duration_days": marks[-1],
            "typical_miss_km": float(np.median(miss)),
            "largest_miss_km": float(miss.max()),
            "typical_miss_percent": float(
                np.median(miss / np.linalg.norm(tracked[:, 1:], axis=1)) * 100
            ),
        },
        "notices": [
            "Only the dates of the encounters go in. Each leg is the one path around the Sun that "
            "connects the two planets in exactly that time.",
            "Planets are treated as points and each flyby as an instant bend. Course corrections "
            "and the pull of other planets are not modelled.",
        ]
        + (
            ["JPL's file for Voyager 2 before August 1989 is a design-type path, not tracking."]
            if name == "voyager-2"
            else []
        ),
    }


@lru_cache(maxsize=len(MISSIONS))
def _cached(mission):
    if mission == "apollo-11":
        return _replay_apollo()
    return _replay_flight(mission) if mission in FLIGHTS else _replay_tour(mission)


def replay_mission(mission: str = "artemis-2") -> dict:
    """Path, events and comparison with the real flight for one of ``MISSIONS``."""
    if mission not in MISSIONS:
        raise ValidationError(f"Unknown mission {mission!r}. Choose one of {', '.join(MISSIONS)}.")
    result = deepcopy(_cached(mission))
    result["mission"] = mission
    result["frame"] = (
        "Sun-centered, J2000 ecliptic axes; astronomical units."
        if result["kind"] == "tour"
        else "Earth-centered, J2000 ecliptic axes; km. The turning view keeps the Moon on the "
        "+X axis with its orbit in the X-Y plane."
    )
    return result

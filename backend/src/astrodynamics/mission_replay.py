"""Real missions flown again through our own equations and compared with where they really went.

Two kinds of mission are covered.

* Flights near the Earth and the Moon. Between two engine burns only gravity acts, so each stretch
  is integrated from the tracked state right after a burn with point-mass Earth, Moon and Sun and
  the Earth's equatorial bulge (J2).
  The distance between our path and the tracked one is reported along the way. Apollo 11 has no
  tracking file; it starts from NASA's published numbers instead (see ``apollo_11``).
  Two company landers have no tracking file either: their path is solved from the published
  launch and arrival, and the published numbers that were not used are the checks.
* Tours of the planets. Each leg between two real encounter dates is a Lambert arc around the Sun,
  so nothing but the dates goes in, plus the place of any large engine burn between planets. The
  tracked path, the flyby distance implied by the bend at each planet, and the speed gained there
  are the checks. The car launched by SpaceX coasts from one state. Hayabusa2 thrusts for months,
  so its path is the tracked one; our part is the push of its engine and the path without it.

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
from scipy.interpolate import CubicHermiteSpline, CubicSpline
from scipy.optimize import brentq

from astrodynamics import apollo_11 as apollo
from astrodynamics.coasting import coast
from astrodynamics.constants import AU_KM, DAY_S, SUN_MU_KM3_S2
from astrodynamics.earth_labs import EARTH_RADIUS, MOON_MU
from astrodynamics.ephemeris import get_heliocentric_state
from astrodynamics.exceptions import ValidationError
from astrodynamics.kepler import propagate_universal
from astrodynamics.lambert import solve_zero_revolution_lambert
from astrodynamics.lunar_transfer import TransferDesign, _Ephemeris, design_lunar_transfer
from astrodynamics.mission_stories import FLIGHTS, HAYABUSA2, PUBLISHED, ROADSTER, TOURS
from astrodynamics.sun_earth_moon import ICRS_TO_ECLIPTIC, MOON_RADIUS_KM

DATA = Path(__file__).parent / "data"
# Planet-system gravitational parameters, km^3/s^2 (JPL DE440). A low pass over the Earth feels the
# Earth alone, so the Moon is left out there.
SYSTEM_MU = {
    "venus": 324_858.592,
    "earth": 398_600.435507,
    "mars": 42_828.375816,
    "jupiter": 126_712_764.1,
    "saturn": 37_940_584.8418,
    "uranus": 5_794_556.4,
    "neptune": 6_836_527.10058,
}

ENTRY_HEIGHT_KM = 121.92
MISSIONS = ("apollo-11", *FLIGHTS, *PUBLISHED, *TOURS, "roadster", "hayabusa2")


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

    def arc(self, state, start, end, minimum=None, after=0.0):
        """Integrate one engine-off stretch, store its samples and return the dense path.

        ``after`` seconds are integrated past the end without being stored.
        """
        path = coast(self.ephemeris, state, start, end + after)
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


def _entry_time(path, start, end):
    """Time (s) at which a falling path meets the top of the atmosphere, 400,000 feet up."""
    top = EARTH_RADIUS + ENTRY_HEIGHT_KM
    return brentq(lambda t: np.linalg.norm(path(t)[:3]) - top, start, _lowest(path, start, end))


def _lowest(path, start, end):
    times = np.linspace(start, end, 600)
    return times[int(np.argmin([np.linalg.norm(path(t)[:3]) for t in times]))]


def _replay_flight(name):
    flown, story = _flown()["flights"][name], FLIGHTS[name]
    zero = flown["start"][0]
    seconds = lambda jd: (jd - zero) * DAY_S  # noqa: E731
    total = seconds(flown["end_jd"])
    # Many laps close to the Earth need no finer drawing than a slow flight.
    fineness = 0.09 if name == "chandrayaan-3" else 0.05
    ephemeris = _TrackedMoon(_julian(zero), total / DAY_S + 1, flown["moon"])
    flight = _Flight(ephemeris, fineness=fineness)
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
        path = flight.arc(state, start, total if step is None else moment, after=0.2 * DAY_S)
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
    entry, table = None, []
    if "entry" in story:
        # The tracking stops a little before the air. Gravity alone carries the ship on.
        entry = _entry_time(path, total, total + 0.2 * DAY_S)
        flight.sample(path, total, entry)
        real = _tdb(story["entry_utc"])
        table.append(
            _row(
                "Minutes from the last tracked point to the air",
                round(float((real - _julian(zero)).to_value("sec") - total) / 60, 1),
                (entry - total) / 60,
                "minutes",
                1,
            )
        )
    result = flight.result()
    epoch = _julian(zero)
    events = [_event(result, epoch, 0.0, *story["begin"])]
    events += [_event(result, epoch, day, *text, round(size, 1)) for day, size, text in burns]
    passes = _close_passes(result, 12_000.0)
    if name in ("artemis-1", "artemis-2"):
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
    if entry is not None:
        events.append(_event(result, epoch, entry / DAY_S, *story["entry"]))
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
        "table": table,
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
            "Our path reaches the Moon in a plane about 3° away from the published one.",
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


def _tdb(utc):
    return Time(utc.rstrip("Z"), scale="utc").tdb


def _table(rows):
    """Heliocentric ICRF position spline (km) against TDB Julian date."""
    rows = np.array(rows)
    return CubicSpline(rows[:, 0], rows[:, 1:4], axis=0)


def _place(body, time):
    """Heliocentric ICRS position (km) and velocity (km/s) of a planet, comet or asteroid."""
    small = _flown()["small_bodies"]
    if body in small:
        path = _table(small[body])
        return path(time.jd), path(time.jd, 1) / DAY_S
    state = get_heliocentric_state(body, time.utc.isot + "Z")
    return state.position_km, state.velocity_km_s


def _body_paths(bodies, zero, days):
    """Ecliptic positions (au) of ``bodies`` on the spacecraft's own clock (days after ``zero``)."""
    span = days[-1]
    # Enough points for a smooth ring: one lap of the fastest planet gets at least 60.
    grid = np.linspace(0, span, max(361, int(span / 4)))
    epochs = zero + TimeDelta(grid, format="jd", scale="tdb")
    paths = {}
    for body in bodies:
        path = np.array([_place(body, epoch)[0] for epoch in epochs]) @ ICRS_TO_ECLIPTIC.T
        paths[body] = _round(
            np.column_stack([np.interp(days, grid, column) for column in path.T]) / AU_KM, 4
        )
    return paths


def _tour_result(zero, days, points, speeds, bodies, events, flybys, summary, notices, **more):
    """The common answer of every flight around the Sun. ``events``: (day, name, text, size)."""
    result = {"days": _round(days, 3)}
    listed = [_event(result, zero, *event) for event in sorted(events, key=lambda item: item[0])]
    return {
        "days": result["days"],
        "kind": "tour",
        "start_utc": zero.utc.isot + "Z",
        "craft_au": _round(points @ ICRS_TO_ECLIPTIC.T / AU_KM, 4),
        "bodies_au": _body_paths(bodies, zero, days),
        "sun_distance_au": _round(np.linalg.norm(points, axis=1) / AU_KM, 4),
        "speed_km_s": _round(speeds, 3),
        "events": listed,
        "flybys": flybys,
        "flown_au": [],
        "deviation": None,
        "without_engine_au": None,
        "engine": None,
        "engine_burns": [],
        "summary": {"duration_days": float(days[-1]), **summary},
        "notices": notices,
        **more,
    }


def _compare(tracked, zero, last_day, position):
    """Tracked rows against ``position(day)`` in km: the comparison part of the answer."""
    tracked = np.array(tracked)
    days = tracked[:, 0] - zero.jd
    inside = (days >= 0) & (days <= last_day)
    days, places = days[inside], tracked[inside, 1:4]
    miss = np.array(
        [np.linalg.norm(position(day) - row) for day, row in zip(days, places, strict=True)]
    )
    share = miss / np.linalg.norm(places, axis=1) * 100
    return {
        "flown_au": _round(places @ ICRS_TO_ECLIPTIC.T / AU_KM, 4),
        "deviation": {"days": _round(days, 2), "km": _round(miss, 0)},
    }, {
        "typical_miss_km": float(np.median(miss)),
        "largest_miss_km": float(miss.max()),
        "typical_miss_percent": float(np.median(share)),
    }


# Three ion engines give at most 28 mN to about 600 kg: 4 m/s in a day.
ION_LIMIT_M_S_DAY = 4.5


def _kepler(state, seconds):
    return propagate_universal(state, seconds, SUN_MU_KM3_S2)


def _replay_tour(name):
    tour, burn_places = TOURS[name], iter(_flown()["burn_places"].get(name, []))
    stops = tour["stops"]
    times = [_tdb(stop[1]) for stop in stops]
    zero = times[0]
    marks = [float((time - zero).to_value("day")) for time in times]
    places = [
        (np.array(next(burn_places)[1:]), None) if body == "burn" else _place(body, time)
        for (body, _, _), time in zip(stops, times, strict=True)
    ]
    days, points, speeds, legs = [], [], [], []
    for i in range(len(stops) - 1):
        seconds = (marks[i + 1] - marks[i]) * DAY_S
        arc = solve_zero_revolution_lambert(SUN_MU_KM3_S2, places[i][0], places[i + 1][0], seconds)
        count = max(121, int(900 * (marks[i + 1] - marks[i]) / marks[-1]))
        grid = np.linspace(0, seconds, count)
        start = np.r_[places[i][0], arc.departure_velocity_km_s]
        states = _kepler(np.repeat(start[None], count, 0), grid)
        days.extend(marks[i] + grid / DAY_S)
        points.extend(states[:, :3])
        speeds.extend(np.linalg.norm(states[:, 3:], axis=1))
        legs.append((arc, start))
    flybys, engine_burns, sizes = [], [], [None] * len(stops)
    for i in range(1, len(stops) - 1):
        body, utc, real = stops[i]
        before, after = legs[i - 1][0].arrival_velocity_km_s, legs[i][0].departure_velocity_km_s
        if body == "burn":
            sizes[i] = round(float(np.linalg.norm(after - before)) * 1000, 1)
            engine_burns.append({"utc": utc[:10], "computed_m_s": sizes[i], "tracked_m_s": real})
            continue
        incoming, outgoing = before - places[i][1], after - places[i][1]
        radius, bend = implied_flyby_radius(incoming, outgoing, SYSTEM_MU[body])
        flybys.append(
            {
                "body": body,
                "utc": utc[:10],
                "relative_in_km_s": float(np.linalg.norm(incoming)),
                "relative_out_km_s": float(np.linalg.norm(outgoing)),
                "sun_speed_before_km_s": float(np.linalg.norm(before)),
                "sun_speed_after_km_s": float(np.linalg.norm(after)),
                "bend_deg": bend,
                "implied_distance_km": radius,
                "tracked_distance_km": real,
            }
        )

    def position(day):
        leg = min(int(np.searchsorted(marks, day, side="right")) - 1, len(legs) - 1)
        return _kepler(legs[leg][1], (day - marks[leg]) * DAY_S)[0, :3]

    compared, misses = _compare(_flown()["tours"][name], zero, marks[-1], position)
    events = [
        (mark, *text, size) for mark, text, size in zip(marks, tour["texts"], sizes, strict=True)
    ]
    events += [
        (float((_tdb(utc) - zero).to_value("day")), title, text, None)
        for utc, title, text in tour.get("sights", ())
    ]
    burns = sum(size is not None for size in sizes)
    notices = [
        "Only the dates of the encounters go in. Each leg is the one path around the Sun that "
        "connects its two ends in exactly that time.",
        "Planets are treated as points and each flyby as an instant bend. Small course "
        "corrections and the pull of other planets are not modelled.",
        *(
            [
                f"The path is also tied to the tracked place at {burns} engine "
                f"burn{'s' if burns > 1 else ''} between planets. The size of a burn is the jump "
                "in speed between the two legs that meet there."
            ]
            if burns
            else []
        ),
        *tour.get("notices", ()),
    ]
    bodies = dict.fromkeys(stop[0] for stop in stops if stop[0] != "burn")
    days, points = np.array(days), np.array(points)
    return _tour_result(
        zero,
        days,
        points,
        speeds,
        bodies,
        events,
        flybys,
        misses,
        notices,
        engine_burns=engine_burns,
        **compared,
    )


def _replay_roadster():
    """The car that flew on the first Falcon Heavy: one tracked state, then only the Sun."""
    story, row = ROADSTER, _flown()["states"]["roadster"][0]
    zero, state = _julian(_flown()["tours"]["roadster"][0][0]), np.array(row[1:])
    # The state is from a month after launch, when the Earth's pull no longer matters. The days
    # before it are the same path run backwards.
    known = row[0] - zero.jd
    last = float((_tdb(story["end_utc"]) - zero).to_value("day"))
    days = np.linspace(0, last, 1500)
    states = _kepler(np.repeat(state[None], len(days), 0), (days - known) * DAY_S)
    distance = np.linalg.norm(states[:, :3], axis=1)
    peaks = np.flatnonzero((distance[1:-1] > distance[:-2]) & (distance[1:-1] > distance[2:])) + 1
    lows = np.flatnonzero((distance[1:-1] < distance[:-2]) & (distance[1:-1] < distance[2:])) + 1
    mars = _tdb(story["mars_utc"])
    at_mars = float((mars - zero).to_value("day"))
    gap = np.linalg.norm(_kepler(state, (at_mars - known) * DAY_S)[0, :3] - _place("mars", mars)[0])
    lap = float(np.mean(np.diff(days[peaks])))
    events = [
        (0.0, "Leaving the Earth", "Tracking starts 27 hours after the launch.", None),
        (float(days[peaks[0]]), "Farthest from the Sun", "Beyond the orbit of Mars.", None),
        (float(days[lows[0]]), "First lap done", f"One lap takes {lap:.0f} days.", None),
        (
            at_mars,
            "Passing Mars",
            f"{gap / 1e6:.1f} million km away on our path. JPL's forecast says 7.4 million.",
            None,
        ),
        (last, "Ten years after launch", "It has not been seen since March 2018.", None),
    ]
    compared, misses = _compare(
        _flown()["tours"]["roadster"],
        zero,
        last,
        lambda day: _kepler(state, (day - known) * DAY_S)[0, :3],
    )
    misses["lap_days"] = lap
    return _tour_result(
        zero,
        days,
        states[:, :3],
        np.linalg.norm(states[:, 3:], axis=1),
        ("earth", "mars"),
        events,
        [],
        misses,
        [
            "The path is built from one state in JPL's solution, a month after launch. Only the "
            "Sun's pull acts. The planets and sunlight are left out.",
            "JPL's own path is a forecast too. It rests on 374 telescope measurements from the "
            "first six weeks.",
        ],
        **compared,
    )


def _replay_hayabusa2():
    """A flight with an ion engine: tracked path, the push of the engine, the path without it."""
    story, rows = HAYABUSA2, np.array(_flown()["states"]["hayabusa2"])
    zero = _julian(rows[0, 0])
    marks = rows[:, 0] - zero.jd

    def day(utc):
        return float((_tdb(utc) - zero).to_value("day"))

    path = CubicHermiteSpline(marks * DAY_S, rows[:, 1:4], rows[:, 4:], axis=0)
    flyby, off, arrival, departure = (
        day(story[key]) for key in ("flyby_utc", "engine_off_utc", "arrival_utc", "departure_utc")
    )
    # The speed that the Sun's pull cannot explain, step by step. Left out are the days close to
    # the Earth, the weeks at the asteroid, pushes that sunlight could give, and jumps that are
    # stronger than the engine: those are seams between two tracking files.
    coasted = _kepler(rows[:-1, 1:], np.diff(marks) * DAY_S)
    push = np.linalg.norm(rows[1:, 4:] - coasted[:, 3:], axis=1) * 1000
    middle = (marks[1:] + marks[:-1]) / 2
    near = (np.abs(middle - flyby) < 24) | (middle < 16)
    at_ryugu = (middle > off) & (middle < departure)
    step = np.diff(marks)
    push[near | at_ryugu | (push < 0.1 * step) | (push > ION_LIMIT_M_S_DAY * step)] = 0
    total = np.r_[0, np.cumsum(push)]
    days = np.unique(np.r_[np.linspace(0, marks[-1], 1300), flyby, arrival, departure])
    points, velocity = path(days * DAY_S), path(days * DAY_S, 1)
    # Each time the engine-off path starts again: after launch, after the Earth, leaving Ryugu.
    ghost = points.copy()
    restarts = [(16.0, flyby - 4), (flyby + 24, arrival), (departure, marks[-1])]
    missed = []
    for start, end in restarts:
        begin = int(np.searchsorted(marks, start))
        state = rows[begin, 1:]
        inside = (days >= marks[begin]) & (days <= end)
        seconds = (days[inside] - marks[begin]) * DAY_S
        ghost[inside] = _kepler(np.repeat(state[None], len(seconds), 0), seconds)[:, :3]
        missed.append(float(np.linalg.norm(ghost[inside][-1] - points[inside][-1])))
    out = float(np.interp(arrival, marks, total))
    events = [(day(utc), name, text, None) for utc, name, text in story["events"]]
    return _tour_result(
        zero,
        days,
        points,
        np.linalg.norm(velocity, axis=1),
        ("earth", "ryugu"),
        events,
        [],
        {
            "outward_push_m_s": out,
            "return_push_m_s": float(total[-1] - out),
            "published_outward_push_m_s": 1015.0,
            "missed_ryugu_km": missed[1],
            "missed_earth_km": missed[2],
            "flyby_distance_km": story["flyby_distance_km"],
        },
        [
            "The ion engine works for months, so the path itself comes from the tracking data.",
            "The push is the change of speed in every four days that the Sun's pull does not "
            "explain. Left out are the days close to the Earth, the weeks at the asteroid, pushes "
            "that sunlight could cause, and jumps stronger than the engine.",
            "The path without the engine starts at three moments: two weeks after launch, three "
            "weeks after the Earth flyby and when leaving the asteroid.",
        ],
        without_engine_au=_round(ghost @ ICRS_TO_ECLIPTIC.T / AU_KM, 4),
        engine={"days": _round(marks, 2), "total_m_s": _round(total, 2)},
    )


def solve_published(name):
    """Start state (km, km/s) and flight time (days) for one of ``PUBLISHED``.

    The search takes several seconds, so the answers are stored in
    ``data/published_flights.json``. A test repeats the shorter of the two searches.
    """
    story = PUBLISHED[name]
    direct = story["kind"] == "direct"
    real = _tdb(story["arrival_utc"]) - _tdb(story["departure_utc"])
    plan = design_lunar_transfer(
        TransferDesign(
            departure_utc=story["departure_utc"],
            parking_altitude_km=200.0,
            parking_inclination_deg=28.5,
            lunar_altitude_km=story["low_km"],
            lunar_inclination_deg=story["inclination_deg"],
            direct_days=float(real.to_value("day")) if direct else 4.5,
        ),
        story["kind"],
    )
    state = [float(value) for value in plan["tli"]["state_icrs_km_km_s"]]
    return {"state": state, "flight_days": float(plan["flight_days"])}


@lru_cache(maxsize=1)
def _published_solutions():
    return json.loads((DATA / "published_flights.json").read_text())


def _replay_published(name):
    """A lander without a tracking file: our own path from the published dates and orbits."""
    story, solution = PUBLISHED[name], _published_solutions()[name]
    leaving, arriving = _tdb(story["departure_utc"]), _tdb(story["arrival_utc"])
    real_days = float((arriving - leaving).to_value("day"))
    direct = story["kind"] == "direct"
    flight_days = solution["flight_days"]
    arrival = flight_days * DAY_S
    after = 1.0 * DAY_S
    flight = _Flight(_Ephemeris(leaving, flight_days + 3))
    # The transfer solver leaves out the Earth's bulge, so the same model flies the path here.
    path = coast(flight.ephemeris, solution["state"], 0.0, arrival, bulge=False)
    flight.sample(path, 0.0, arrival)
    moon, moon_velocity = flight.ephemeris.moon_state(arrival)
    r, v = path(arrival)[:3] - moon, path(arrival)[3:] - moon_velocity
    low = np.linalg.norm(r)
    high = MOON_RADIUS_KM + story["high_km"]
    slow = np.sqrt(MOON_MU * (2 / low - 2 / (low + high)))
    capture = float(np.linalg.norm(v) - slow) * 1000
    orbiting = np.r_[r + moon, v / np.linalg.norm(v) * slow + moon_velocity]
    flight.arc(orbiting, arrival, arrival + after, minimum=240.0)
    result = flight.result()
    far = int(np.argmax(result["earth_distance_km"]))
    farthest = result["earth_distance_km"][far]
    table = [
        _row("Days from the Earth to the Moon", round(real_days, 1), flight_days, "days", 1, direct)
    ]
    if "farthest_km" in story["checks"]:
        table.append(
            _row("Farthest from the Earth", story["checks"]["farthest_km"], farthest, "km", 0)
        )
    if "capture_m_s" in story["checks"]:
        table.append(_row("Braking at the Moon", story["checks"]["capture_m_s"], capture, "m/s", 0))
    table.append(_row("Lowest height over the Moon", story["low_km"],
                      low - MOON_RADIUS_KM, "km", 0, True))  # fmt: skip
    moments = [0.0, result["days"][far], arrival / DAY_S, (arrival + after) / DAY_S]
    events = [
        _event(result, leaving, moment, *text, round(capture, 1) if i == 2 else None)
        for i, (moment, text) in enumerate(zip(moments, story["texts"], strict=True))
    ]
    return {
        **result,
        "kind": "moon",
        "start_utc": leaving.utc.isot + "Z",
        "events": events,
        "passes": [],
        "deviation": None,
        "flown_km": None,
        "table": table,
        "summary": {
            "duration_days": flight_days,
            "real_duration_days": real_days,
            "farthest_from_earth_km": float(farthest),
            "capture_m_s": capture,
        },
        "notices": [
            "No tracking file was published. This is our own path that fits the published dates "
            "and orbit heights, not a record of the real one.",
            (
                "The launch date and the two orbits go in. The program found the arrival date and "
                "the farthest distance by itself. The real lander also made small corrections."
                if not direct
                else "Only the day of arrival was published, so 14:00 UTC is our assumption."
            ),
            f"The tilt of the first lunar orbit was not published; {story['inclination_deg']:.0f}° "
            "is our assumption.",
        ],
    }


@lru_cache(maxsize=len(MISSIONS))
def _cached(mission):
    special = {
        "apollo-11": _replay_apollo,
        "roadster": _replay_roadster,
        "hayabusa2": _replay_hayabusa2,
    }
    if mission in special:
        return special[mission]()
    if mission in PUBLISHED:
        return _replay_published(mission)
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

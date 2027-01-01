"""Earth-Venus-Mars patched-conic search with a powered Venus periapsis.

Heliocentric legs are zero-revolution Lambert arcs between planet centres in
Sun-centred ICRS-parallel axes (km, km/s). UTC midnights map to TDB instants.
Venus turns the planet-relative velocity instantly in the heliocentric picture;
an ideal tangential impulse at the shared periapsis matches both asymptotes.
"""

from dataclasses import asdict, dataclass
from datetime import date, timedelta

import numpy as np
from scipy.optimize import brentq

from astrodynamics.bodies import MARS, VENUS
from astrodynamics.constants import DAY_S, MARS_MU_KM3_S2, SUN_MU_KM3_S2, VENUS_MU_KM3_S2
from astrodynamics.earth_labs import EARTH_MU, EARTH_RADIUS
from astrodynamics.ephemeris import date_to_utc_iso, get_heliocentric_state, tdb_elapsed_seconds
from astrodynamics.exceptions import AstrodynamicsError, LambertSolutionError, ValidationError
from astrodynamics.frames import HELIOCENTRIC_ICRS
from astrodynamics.kepler import propagate_universal
from astrodynamics.lambert import solve_zero_revolution_lambert
from astrodynamics.mission import _tangential_burn
from astrodynamics.trajectory import sample_planets
from astrodynamics.validation import validate_mission_epochs

REFINED_CELLS = 6  # grid cells improved to whole days; the cheapest of them is the answer
CLOSE_DAYS = 12  # around the answer every whole day within this reach is tried
PARKING_ALTITUDE_KM = 300.0
CAPTURE_ALTITUDE_KM = 400.0
MAXIMUM_LEG_SOLUTIONS = 12_000


@dataclass(frozen=True, slots=True)
class FlybySolution:
    """Hyperbola joining two asymptotes at one periapsis; km, km/s and degrees."""

    periapsis_radius_km: float
    turn_angle_deg: float
    delta_v_km_s: float


@dataclass(frozen=True)
class AssistCandidate:
    departure_date: str
    flyby_date: str
    arrival_date: str
    leg_1_days: int
    leg_2_days: int
    c3_km2_s2: float
    departure_v_inf_km_s: float
    flyby_v_inf_in_km_s: float
    flyby_v_inf_out_km_s: float
    flyby_altitude_km: float
    flyby_turn_deg: float
    flyby_delta_v_km_s: float
    arrival_v_inf_km_s: float
    injection_delta_v_km_s: float
    capture_delta_v_km_s: float
    total_delta_v_km_s: float


def solve_powered_flyby(v_in, v_out, mu: float, minimum_radius_km: float) -> FlybySolution | None:
    """Return the shared-periapsis flyby, or None when it must pass below the limit.

    Each half-hyperbola turns by asin(1 / (1 + rp v^2 / mu)). The required turn
    decreases monotonically with rp, so one bracketed root is sufficient.
    """
    speed_in, speed_out = float(np.linalg.norm(v_in)), float(np.linalg.norm(v_out))
    if speed_in == 0 or speed_out == 0:
        return None
    turn = float(
        np.arctan2(np.linalg.norm(np.cross(v_in, v_out)), np.dot(v_in, v_out))
    )  # well conditioned for nearly parallel asymptotes

    def excess(radius):
        return (
            np.arcsin(1 / (1 + radius * speed_in**2 / mu))
            + np.arcsin(1 / (1 + radius * speed_out**2 / mu))
            - turn
        )

    far = 1e9
    if excess(minimum_radius_km) < 0 or excess(far) > 0:
        return None
    radius = float(brentq(excess, minimum_radius_km, far, xtol=1e-6, rtol=1e-13))
    delta_v = abs(np.sqrt(speed_out**2 + 2 * mu / radius) - np.sqrt(speed_in**2 + 2 * mu / radius))
    return FlybySolution(radius, float(np.degrees(turn)), float(delta_v))


def _leg(origin: str, target: str, start: date, days: int):
    a = get_heliocentric_state(origin, date_to_utc_iso(start))
    end = start + timedelta(days=days)
    b = get_heliocentric_state(target, date_to_utc_iso(end))
    duration = tdb_elapsed_seconds(start, end)
    solution = solve_zero_revolution_lambert(SUN_MU_KM3_S2, a.position_km, b.position_km, duration)
    return (
        solution,
        solution.departure_velocity_km_s - a.velocity_km_s,
        solution.arrival_velocity_km_s - b.velocity_km_s,
    )


class _Search:
    """Request-local leg cache. A failed or infeasible leg is stored as None.

    A leg holds its Lambert solution, both speeds relative to the planets (km/s), and the burn at
    its own end of the trip: leaving the Earth orbit or entering the Mars orbit (km/s).
    """

    def __init__(self, minimum_altitude_km: float):
        self.minimum_radius = VENUS.mean_radius_km + minimum_altitude_km
        self.legs: dict = {}
        self.evaluated = 0
        self.rejected = 0

    def leg(self, origin, target, start, days):
        key = (origin, start, days, target)
        if key not in self.legs:
            try:
                solution, leaving, arriving = _leg(origin, target, start, days)
                burn = (
                    _tangential_burn(
                        float(np.linalg.norm(leaving)), EARTH_RADIUS + PARKING_ALTITUDE_KM, EARTH_MU
                    )
                    if origin == "earth"
                    else _tangential_burn(
                        float(np.linalg.norm(arriving)),
                        MARS.mean_radius_km + CAPTURE_ALTITUDE_KM,
                        MARS_MU_KM3_S2,
                    )
                )
                self.legs[key] = solution, leaving, arriving, burn
            except AstrodynamicsError:
                self.legs[key] = None
        return self.legs[key]

    def candidate(
        self, start: date, first: int, second: int, below: float = float("inf")
    ) -> AssistCandidate | None:
        """One trip, or None when it is impossible or cannot cost less than ``below`` km/s."""
        self.evaluated += 1
        flyby_date = start + timedelta(days=first)
        one = self.leg("earth", "venus", start, first)
        if one and one[3] >= below:
            return None
        two = self.leg("venus", "mars", flyby_date, second)
        if one and two and one[3] + two[3] >= below:
            return None
        flyby = (
            solve_powered_flyby(one[2], two[1], VENUS_MU_KM3_S2, self.minimum_radius)
            if one and two
            else None
        )
        if flyby is None:
            self.rejected += 1
            return None
        departure, arrival = (float(np.linalg.norm(v)) for v in (one[1], two[2]))
        injection, capture = one[3], two[3]
        return AssistCandidate(
            departure_date=start.isoformat(),
            flyby_date=flyby_date.isoformat(),
            arrival_date=(flyby_date + timedelta(days=second)).isoformat(),
            leg_1_days=first,
            leg_2_days=second,
            c3_km2_s2=departure**2,
            departure_v_inf_km_s=departure,
            flyby_v_inf_in_km_s=float(np.linalg.norm(one[2])),
            flyby_v_inf_out_km_s=float(np.linalg.norm(two[1])),
            flyby_altitude_km=flyby.periapsis_radius_km - VENUS.mean_radius_km,
            flyby_turn_deg=flyby.turn_angle_deg,
            flyby_delta_v_km_s=flyby.delta_v_km_s,
            arrival_v_inf_km_s=arrival,
            injection_delta_v_km_s=injection,
            capture_delta_v_km_s=capture,
            total_delta_v_km_s=injection + flyby.delta_v_km_s + capture,
        )


def _refine(search: _Search, best: AssistCandidate, limits) -> AssistCandidate:
    """Improve one grid cell by whole-day moves inside the same window."""
    step = 8
    while step:
        better = _best_near(search, best, limits, (-step, 0, step))
        if better is best:
            step //= 2
        best = better
    return best


def _best_near(search: _Search, best: AssistCandidate, limits, moves) -> AssistCandidate:
    """The cheapest of ``best`` and every shift of its three dates by ``moves`` (days)."""
    start = date.fromisoformat(best.departure_date)
    first, second = best.leg_1_days, best.leg_2_days
    for a in moves:
        for b in moves:
            for c in moves:
                trial = (start + timedelta(days=a), first + b, second + c)
                if not all(
                    low <= value <= high for value, (low, high) in zip(trial, limits, strict=True)
                ):
                    continue
                option = search.candidate(*trial, below=best.total_delta_v_km_s)
                if option and option.total_delta_v_km_s < best.total_delta_v_km_s - 1e-12:
                    best = option
    return best


def _starting_points(found: list[AssistCandidate], step_days: int) -> list[AssistCandidate]:
    """The cheapest grid cells that lie apart from each other, best first.

    One window holds several separate dips, and the deepest need not hold the best grid cell.
    """

    def place(item):
        return (
            date.fromisoformat(item.departure_date).toordinal(),
            item.leg_1_days,
            item.leg_2_days,
        )

    apart = max(3 * step_days, 21)
    chosen: list[AssistCandidate] = []
    for option in sorted(found, key=lambda item: item.total_delta_v_km_s):
        here = place(option)
        if all(
            max(abs(a - b) for a, b in zip(here, place(other), strict=True)) > apart
            for other in chosen
        ):
            chosen.append(option)
            if len(chosen) == REFINED_CELLS:
                break
    return chosen


# Flight times of the direct comparison, days. On a poor date a very long way round is the
# cheapest direct flight, so stopping early would flatter the route through Venus.
DIRECT_DAYS = (*range(120, 421, 10), *range(440, 901, 20))


def _direct_options(search: _Search, starts: list[date]) -> list[dict]:
    """Cheapest direct zero-revolution transfer of 120 to 900 days for every departure date."""
    options = []
    for departure in starts:
        best = None
        for days in DIRECT_DAYS:
            leg = search.leg("earth", "mars", departure, days)
            if leg is None:
                continue
            v_dep, v_arr = (float(np.linalg.norm(v)) for v in leg[1:3])
            injection = _tangential_burn(v_dep, EARTH_RADIUS + PARKING_ALTITUDE_KM, EARTH_MU)
            capture = _tangential_burn(
                v_arr, MARS.mean_radius_km + CAPTURE_ALTITUDE_KM, MARS_MU_KM3_S2
            )
            if best is None or injection + capture < best["total_delta_v_km_s"]:
                best = {
                    "departure_date": departure.isoformat(),
                    "arrival_date": (departure + timedelta(days=days)).isoformat(),
                    "tof_days": days,
                    "c3_km2_s2": v_dep**2,
                    "injection_delta_v_km_s": injection,
                    "capture_delta_v_km_s": capture,
                    "total_delta_v_km_s": injection + capture,
                }
        if best:
            options.append(best)
    return options


def flyby_path(v_in, v_out, radius: float, mu: float, extent: float, samples: int = 61):
    """Planet-centred hyperbola in its own plane; periapsis on +X, motion toward +Y (km)."""

    def half(speed, sign):
        e = 1 + radius * speed**2 / mu
        p = radius * (1 + e)
        limit = np.arccos(np.clip((p / extent - 1) / e, -1 / e + 1e-9, 1))
        nu = np.linspace(0, limit, samples) * sign
        r = p / (1 + e * np.cos(nu))
        return np.column_stack((r * np.cos(nu), r * np.sin(nu)))

    before = half(float(np.linalg.norm(v_in)), -1)[::-1]
    after = half(float(np.linalg.norm(v_out)), 1)
    return np.vstack((before, after[1:])).tolist()


def _sample(search: _Search, best: AssistCandidate, samples: int):
    start = date.fromisoformat(best.departure_date)
    middle = date.fromisoformat(best.flyby_date)
    end = date.fromisoformat(best.arrival_date)
    first = search.leg("earth", "venus", start, best.leg_1_days)[0]
    second = search.leg("venus", "mars", middle, best.leg_2_days)[0]
    t1 = tdb_elapsed_seconds(start, middle)
    total = t1 + tdb_elapsed_seconds(middle, end)
    # Keep the encounter itself on the display grid so the bend is drawn at Venus.
    flyby_index = max(2, min(samples - 3, round((samples - 1) * t1 / total)))
    times = np.r_[
        np.linspace(0, t1, flyby_index + 1), np.linspace(t1, total, samples - flyby_index)[1:]
    ]
    earth = get_heliocentric_state("earth", date_to_utc_iso(start))
    venus = get_heliocentric_state("venus", date_to_utc_iso(middle))
    state_1 = np.r_[earth.position_km, first.departure_velocity_km_s]
    state_2 = np.r_[venus.position_km, second.departure_velocity_km_s]
    before = times[: flyby_index + 1]
    after = times[flyby_index + 1 :] - t1
    states = np.vstack(
        (
            propagate_universal(np.tile(state_1, (len(before), 1)), before, SUN_MU_KM3_S2),
            propagate_universal(np.tile(state_2, (len(after), 1)), after, SUN_MU_KM3_S2),
        )
    )
    stamps, planets = sample_planets(start, times, ("earth", "venus", "mars"))
    return times, states, flyby_index, stamps, planets


def search_gravity_assist(
    departure_start: date,
    departure_end: date,
    leg_1_days: tuple[int, int],
    leg_2_days: tuple[int, int],
    step_days: int = 10,
    minimum_altitude_km: float = 300.0,
    samples: int = 361,
) -> dict:
    """Search an Earth-Venus-Mars window and compare it with the direct transfer.

    Cost is the ideal 300 km circular-orbit injection, the Venus periapsis
    impulse and capture into a 400 km circular Mars orbit (km/s). Infeasible
    cells are counted and skipped. The best grid cells are refined to whole days.
    """
    if departure_end < departure_start or (departure_end - departure_start).days > 800:
        raise ValidationError("Choose an ordered departure window of at most 800 days.")
    for low, high in (leg_1_days, leg_2_days):
        if not 40 <= low <= high <= 700:
            raise ValidationError("Each leg must last between 40 and 700 days, in order.")
    if not 2 <= step_days <= 30:
        raise ValidationError("Search step must be between 2 and 30 days.")
    if not 100 <= minimum_altitude_km <= 50_000:
        raise ValidationError("Minimum Venus altitude must be between 100 and 50000 km.")
    validate_mission_epochs(departure_start, leg_1_days[0] + leg_2_days[0])
    validate_mission_epochs(departure_end, leg_1_days[1] + leg_2_days[1])
    starts = [
        departure_start + timedelta(days=n)
        for n in range(0, (departure_end - departure_start).days + 1, step_days)
    ]
    firsts = range(leg_1_days[0], leg_1_days[1] + 1, step_days)
    seconds = range(leg_2_days[0], leg_2_days[1] + 1, step_days)
    flybys = {start + timedelta(days=n) for start in starts for n in firsts}
    solves = len(starts) * len(firsts) + len(flybys) * len(seconds)
    combinations = len(starts) * len(firsts) * len(seconds)
    if solves > MAXIMUM_LEG_SOLUTIONS or combinations > 60_000:
        raise ValidationError("Search is too large. Use a wider step or a shorter window.")

    search = _Search(minimum_altitude_km)
    found = [
        option
        for start in starts
        for first in firsts
        for second in seconds
        if (option := search.candidate(start, first, second))
    ]
    evaluated, rejected = search.evaluated, search.rejected
    if not found:
        raise LambertSolutionError(
            "No Venus flyby stays above the altitude limit. Widen the dates or leg durations."
        )
    limits = ((departure_start, departure_end), leg_1_days, leg_2_days)
    best = min(
        (_refine(search, option, limits) for option in _starting_points(found, step_days)),
        key=lambda item: item.total_delta_v_km_s,
    )
    # Several narrow dips can lie within days of each other, so the last step leaves none out.
    while (
        better := _best_near(search, best, limits, range(-CLOSE_DAYS, CLOSE_DAYS + 1))
    ) is not best:
        best = better
    by_start: dict[str, AssistCandidate] = {}
    for option in found:
        held = by_start.get(option.departure_date)
        if held is None or option.total_delta_v_km_s < held.total_delta_v_km_s:
            by_start[option.departure_date] = option
    times, states, flyby_index, stamps, planets = _sample(search, best, samples)
    start = date.fromisoformat(best.departure_date)
    first = search.leg("earth", "venus", start, best.leg_1_days)
    second = search.leg("venus", "mars", date.fromisoformat(best.flyby_date), best.leg_2_days)
    direct = _direct_options(search, starts)
    same_day = _direct_options(search, [start])
    before, after = (
        float(np.linalg.norm(velocity))
        for velocity in (first[0].arrival_velocity_km_s, second[0].departure_velocity_km_s)
    )
    return {
        "best": asdict(best),
        "by_departure": [asdict(option) for _, option in sorted(by_start.items())],
        "direct_by_departure": direct,
        "direct": min(direct, key=lambda item: item["total_delta_v_km_s"], default=None),
        "direct_same_day": same_day[0] if same_day else None,
        "evaluated_count": evaluated,
        "rejected_count": rejected,
        "epochs_utc": stamps,
        "elapsed_days": (times / DAY_S).tolist(),
        "flyby_index": flyby_index,
        "spacecraft_km": states[:, :3].tolist(),
        "speed_km_s": np.linalg.norm(states[:, 3:], axis=1).tolist(),
        "sun_distance_km": np.linalg.norm(states[:, :3], axis=1).tolist(),
        "planets_km": planets,
        "heliocentric_speed_before_km_s": before,
        "heliocentric_speed_after_km_s": after,
        "heliocentric_speed_gain_km_s": after - before,
        "flyby_path_km": flyby_path(
            first[2],
            second[1],
            best.flyby_altitude_km + VENUS.mean_radius_km,
            VENUS_MU_KM3_S2,
            max(8 * VENUS.mean_radius_km, 4 * (best.flyby_altitude_km + VENUS.mean_radius_km)),
        ),
        "venus_radius_km": VENUS.mean_radius_km,
        "frame": HELIOCENTRIC_ICRS,
        "notices": [
            "Zero-revolution, prograde, low-path Lambert legs meet at planet centres.",
            "Venus's gravity acts as an instantaneous turn plus an ideal periapsis impulse.",
            "Δv starts in a 300 km circular Earth orbit and ends in a 400 km circular Mars orbit.",
            "The direct comparison searches 120 to 900 day flights of less than one lap.",
            "Approximate built-in ephemerides. No navigation corrections or reserves.",
        ],
    }

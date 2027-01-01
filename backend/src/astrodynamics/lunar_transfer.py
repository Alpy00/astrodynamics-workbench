"""Earth-to-Moon transfers: a fast direct transfer and a low-energy ballistic lunar transfer.

Model
-----
* Origin and axes: Earth's centre with ICRS-parallel axes (a Newtonian GCRS). Positions are km,
  velocities km/s and elapsed time is TDB seconds after the trans-lunar injection (TLI) epoch.
* Forces: point-mass Earth, Moon and Sun. Moon and Sun positions come from the Astropy built-in
  ephemeris (moon98 and epv00) through cubic splines sampled every three hours. Earth's
  oblateness, solar radiation pressure and relativity are not modelled.
* Departure: one impulsive, tangential TLI burn at the perigee of a circular parking orbit, in
  the parking-orbit plane. Parking-orbit inclination and node are measured from Earth's true
  equator and equinox of date (IAU 2006/2000A, ``erfa.pnm06a``).
* Arrival: one impulsive lunar orbit insertion (LOI) burn at perilune that leaves the spacecraft
  on a circular orbit. Lunar inclination is measured from the Moon's IAU equator
  (Archinal et al. 2011).

Both transfer types are designed the same way. A grid of TLI states is integrated to find
trajectories that pass the Moon, then each candidate is corrected with Newton's method. The
Jacobian comes from finite differences of trajectories integrated together, so that every
member of a set shares the same steps. A direct transfer must reach perilune a set time after
TLI: three conditions for three unknowns (parking-orbit node, TLI position on the parking orbit
and TLI speed). A low-energy transfer leaves its arrival time free; the least-norm Newton step
solves its two conditions in the same three unknowns. Its trajectory climbs to about four times
the Moon's distance, where the Sun's tide raises perigee to the lunar orbit.
"""

from copy import deepcopy
from dataclasses import dataclass, replace
from functools import lru_cache

import erfa
import numpy as np
from astropy.time import Time, TimeDelta
from scipy.integrate import RK45, solve_ivp
from scipy.interpolate import CubicSpline
from scipy.optimize import brentq

from astrodynamics.constants import DAY_S, STANDARD_GRAVITY_KM_S2, SUN_MU_KM3_S2
from astrodynamics.earth_labs import EARTH_MU, MOON_MU, parse_epoch
from astrodynamics.exceptions import (
    AstrodynamicsError,
    TransferNotFoundError,
    ValidationError,
)
from astrodynamics.sun_earth_moon import (
    EARTH_EQUATORIAL_RADIUS_KM,
    ICRS_TO_ECLIPTIC,
    MOON_RADIUS_KM,
    barycentric_km,
    days,
    moon_pole_and_meridian,
)

KINDS = ("direct", "low-energy")
EPHEMERIS_STEP_DAYS = 0.125
APPROACH_KM = 40_000.0
PERILUNE_REGION_KM = 60_000.0
ESCAPE_KM = 3_000_000.0
DIRECT_DAYS = (2.5, 6.5)
DIRECT_C3_OFFSETS = (-0.12, 0.0, 0.12)
LOW_ENERGY_DAYS = (40.0, 140.0)
LOW_ENERGY_C3 = (-0.80, -0.70, -0.60, -0.50)
GRID_STEP_DEG = 10.0
# An arrival asymptote lies near the Moon's orbital plane, up to 6.7 degrees from the lunar
# equator, and an orbit plane must contain it; inclinations nearer the equator are often out of
# reach without a plane change. At 0 and 180 degrees inclination is also not a smooth condition.
LUNAR_INCLINATION_DEG = (10.0, 170.0)
MAX_ATTEMPTS = {"direct": 10, "low-energy": 10}
MAX_SOLUTIONS = 3
MAX_EVALUATIONS = 24
CANDIDATE_EVALUATIONS = 48
STAGE_RADIUS_KM = 8000.0
STAGE_INCLINATION_DEG = 20.0
STALL_EVALUATIONS = 10
SEARCH_RTOL = 1e-9
SEARCH_ATOL = 1e-6
FLIGHT_RTOL = 1e-12
FLIGHT_ATOL = 1e-9
DIFFERENCE_STEPS = np.array([1e-7, 1e-7, 1e-8])
MAX_STEP = np.array([0.05, 0.05, 0.005])
# A condition is met when its residual is inside this limit: perilune radius km, lunar
# inclination deg and perilune time s.
TOLERANCE = {"radius": 0.05, "inclination": 0.001, "time": 5.0}
TRAJECTORY_SAMPLES = 361
ARRIVAL_SAMPLES = 121
ARRIVAL_VIEW_KM = 12_000.0
RING_SAMPLES = 97
SCAN_MAX_DATES = 16


@dataclass(frozen=True)
class TransferDesign:
    """TLI epoch (ISO 8601 with a timezone, 1972-2099), parking and lunar orbits, spacecraft.

    Altitudes are km above a 6378.137 km Earth and a 1737.4 km Moon; angles are degrees;
    ``direct_days`` is the TLI-to-perilune time of the direct transfer; mass is the spacecraft
    mass after TLI in kg; ``isp_s`` is the specific impulse of the LOI engine in s.
    """

    departure_utc: str
    parking_altitude_km: float = 200.0
    parking_inclination_deg: float = 28.5
    lunar_altitude_km: float = 100.0
    lunar_inclination_deg: float = 90.0
    direct_days: float = 4.5
    spacecraft_mass_kg: float = 1000.0
    isp_s: float = 320.0

    def validate(self) -> Time:
        for label, value, low, high in (
            ("Parking-orbit altitude (km)", self.parking_altitude_km, 160, 2000),
            ("Parking-orbit inclination (deg)", self.parking_inclination_deg, 2, 178),
            ("Lunar-orbit altitude (km)", self.lunar_altitude_km, 20, 5000),
            ("Lunar-orbit inclination (deg)", self.lunar_inclination_deg, *LUNAR_INCLINATION_DEG),
            ("Direct flight time (days)", self.direct_days, *DIRECT_DAYS),
            ("Spacecraft mass (kg)", self.spacecraft_mass_kg, 10, 100_000),
            ("Specific impulse (s)", self.isp_s, 50, 500),
        ):
            if not np.isfinite(value) or not low <= value <= high:
                raise ValidationError(f"{label} must be between {low:g} and {high:g}.")
        return parse_epoch(self.departure_utc).tdb


def acceleration(position, moon, sun):
    """Geocentric acceleration in km/s² from point-mass Earth, Moon and Sun.

    ``position`` is (..., 3) km; ``moon`` and ``sun`` are geocentric body positions in km that
    broadcast against it. The Moon and Sun terms are direct minus indirect (Earth's own
    acceleration toward each body), because the origin is Earth's accelerating centre.
    """

    def pull(offset, mu):
        return mu * offset / np.linalg.norm(offset, axis=-1, keepdims=True) ** 3

    return (
        -pull(position, EARTH_MU)
        + pull(moon - position, MOON_MU)
        - pull(moon, MOON_MU)
        + pull(sun - position, SUN_MU_KM3_S2)
        - pull(sun, SUN_MU_KM3_S2)
    )


def body_equator_axes(pole) -> np.ndarray:
    """Rows: node of a body's equator on the ICRS equator (IAU convention), then Y, then pole."""
    pole = np.asarray(pole, dtype=float)
    x = np.cross([0.0, 0.0, 1.0], pole)
    x /= np.linalg.norm(x)
    return np.vstack((x, np.cross(pole, x), pole))


def earth_true_of_date_axes(time: Time) -> np.ndarray:
    """Rows: Earth's true equinox, Y and celestial intermediate pole of date, in ICRS axes."""
    tt = time.tt
    return erfa.pnm06a(tt.jd1, tt.jd2)


def moon_pole(time: Time) -> np.ndarray:
    """Unit vector of the Moon's IAU north pole in ICRS axes."""
    alpha, delta, _ = moon_pole_and_meridian(time)
    alpha, delta = np.radians(alpha[0]), np.radians(delta[0])
    return np.array([np.cos(delta) * np.cos(alpha), np.cos(delta) * np.sin(alpha), np.sin(delta)])


def orbit_point(axes, node, latitude_argument, inclination, radius, speed):
    """(n, 6) position and velocity where the flight-path angle is zero.

    Angles are rad and measured in the frame whose rows are ``axes``: node is the right
    ascension of the ascending node and ``latitude_argument`` the angle from that node along the
    orbit. Velocity is perpendicular to the radius, prograde for inclinations below 90°.
    """
    node, latitude, speed = np.broadcast_arrays(
        np.atleast_1d(node), np.atleast_1d(latitude_argument), np.atleast_1d(speed)
    )
    co, so, cu, su = np.cos(node), np.sin(node), np.cos(latitude), np.sin(latitude)
    ci, si = np.cos(inclination), np.sin(inclination)
    radial = np.stack([co * cu - so * su * ci, so * cu + co * su * ci, su * si], axis=-1)
    along = np.stack([-co * su - so * cu * ci, -so * su + co * cu * ci, cu * si], axis=-1)
    return np.concatenate([radius * radial @ axes, speed[:, None] * (along @ axes)], axis=1)


def periapsis(relative_position, relative_velocity, mu):
    """Osculating periapsis radius (km) and signed time to periapsis (s) of (n, 3) states.

    The time is positive before periapsis and negative after it. Elliptic and hyperbolic
    conics are handled; exactly parabolic states are outside the domain of the search.
    """
    r = np.linalg.norm(relative_position, axis=-1)
    v2 = np.sum(relative_velocity**2, axis=-1)
    radial = np.sum(relative_position * relative_velocity, axis=-1)
    a = 1 / (2 / r - v2 / mu)
    e_vector = (
        (v2 - mu / r)[..., None] * relative_position - radial[..., None] * relative_velocity
    ) / mu
    e = np.linalg.norm(e_vector, axis=-1)
    size = np.abs(a)
    with np.errstate(invalid="ignore", divide="ignore"):
        elliptic = np.arctan2(radial / np.sqrt(mu * size), 1 - r / a)
        mean_elliptic = elliptic - e * np.sin(elliptic)
        hyperbolic = np.arcsinh(radial / (e * np.sqrt(mu * size)))
        mean_hyperbolic = e * np.sinh(hyperbolic) - hyperbolic
    mean = np.where(a > 0, mean_elliptic, mean_hyperbolic)
    return a * (1 - e), -mean / np.sqrt(mu / size**3)


def inclination_deg(relative_position, relative_velocity, pole):
    """Angle in degrees between the orbit normal and ``pole``."""
    normal = np.cross(relative_position, relative_velocity)
    cosine = normal @ pole / np.linalg.norm(normal, axis=-1)
    return np.degrees(np.arccos(np.clip(cosine, -1, 1)))


def direct_c3_estimate(parking_radius_km, moon_distance_km, flight_s):
    """Two-body C3 (km²/s²) that climbs from perigee to the Moon's distance in ``flight_s``."""

    def climb_time(c3):
        if abs(c3) < 1e-9:
            c3 = 1e-9
        a = -EARTH_MU / c3
        e = 1 - parking_radius_km / a
        if a > 0 and a * (1 + e) <= moon_distance_km:
            return np.inf
        state_r = np.array([[moon_distance_km, 0.0, 0.0]])
        # Speed and radial speed at the Moon's distance on that conic.
        speed = np.sqrt(c3 + 2 * EARTH_MU / moon_distance_km)
        angular = np.sqrt(EARTH_MU * a * (1 - e**2)) / moon_distance_km
        radial = np.sqrt(max(speed**2 - angular**2, 0.0))
        state_v = np.array([[radial, angular, 0.0]])
        return -periapsis(state_r, state_v, EARTH_MU)[1][0]

    return brentq(lambda c3: min(climb_time(c3), 1e8) - flight_s, -2.6, 8.0, xtol=1e-10)


class _Ephemeris:
    """Geocentric Moon and Sun positions (km) as cubic splines of TDB s after ``epoch``."""

    def __init__(self, epoch: Time, last_day: float):
        offsets = np.arange(-1.0, last_day + 1.0 + 1e-9, EPHEMERIS_STEP_DAYS)
        times = epoch + days(offsets)
        earth = barycentric_km("earth", times)
        bodies = np.hstack(
            [barycentric_km("moon", times) - earth, barycentric_km("sun", times) - earth]
        )
        self.epoch = epoch
        self.spline = CubicSpline(offsets * DAY_S, bodies, axis=0)

    def bodies(self, seconds):
        return self.spline(seconds)

    def moon_state(self, seconds):
        return self.spline(seconds)[..., :3], self.spline(seconds, 1)[..., :3]

    def time(self, seconds) -> Time:
        return self.epoch + days(np.asarray(seconds) / DAY_S)


def _derivative(ephemeris, t, y):
    bodies = ephemeris.bodies(t)
    return np.concatenate(
        [y[:, 3:], acceleration(y[:, :3], bodies[..., :3], bodies[..., 3:])], axis=1
    )


def survey(ephemeris, states, first_s, last_s, pole):
    """Integrate many TLI states, each with its own adaptive Dormand-Prince 5(4) steps.

    Returns (n, 4): osculating perilune radius (km), lunar inclination (deg), predicted
    perilune time (s) and Moon-centred two-body energy (km²/s²) at each trajectory's first
    approach inside ``APPROACH_KM`` after ``first_s``. Rows are NaN when a trajectory hits
    Earth or the Moon, escapes or never approaches.
    """
    count = len(states)
    y = np.array(states, dtype=float)
    t = np.zeros(count)
    step = np.full(count, 20.0)
    slope = _derivative(ephemeris, t, y)
    found = np.full((count, 4), np.nan)
    alive = np.arange(count)
    stages = np.empty((7, count, 6))
    while alive.size:
        ya, ta = y[alive], t[alive]
        ha = np.minimum(step[alive], last_s - ta)
        k = stages[:, : alive.size]
        k[0] = slope[alive]
        for s in range(1, 6):
            increment = np.tensordot(RK45.A[s, :s], k[:s], axes=1)
            k[s] = _derivative(ephemeris, ta + RK45.C[s] * ha, ya + ha[:, None] * increment)
        trial = ya + ha[:, None] * np.tensordot(RK45.B, k[:6], axes=1)
        k[6] = _derivative(ephemeris, ta + ha, trial)
        error = ha[:, None] * np.tensordot(RK45.E, k, axes=1)
        scale = SEARCH_ATOL + SEARCH_RTOL * np.maximum(np.abs(ya), np.abs(trial))
        norm = np.sqrt(np.mean((error / scale) ** 2, axis=1))
        accepted = norm < 1
        factor = np.clip(0.9 * np.maximum(norm, 1e-12) ** -0.2, 0.2, 10.0)
        step[alive] = ha * np.where(accepted, factor, np.minimum(factor, 0.9))
        moved = alive[accepted]
        y[moved], t[moved], slope[moved] = trial[accepted], (ta + ha)[accepted], k[6][accepted]

        moon, moon_velocity = ephemeris.moon_state(t[moved])
        dr, dv = y[moved, :3] - moon, y[moved, 3:] - moon_velocity
        lunar = np.linalg.norm(dr, axis=1)
        earth = np.linalg.norm(y[moved, :3], axis=1)
        arrived = (lunar < APPROACH_KM) & (np.sum(dr * dv, axis=1) < 0) & (t[moved] >= first_s)
        if arrived.any():
            dr, dv = dr[arrived], dv[arrived]
            radius, to_perilune = periapsis(dr, dv, MOON_MU)
            energy = np.sum(dv**2, axis=1) / 2 - MOON_MU / np.linalg.norm(dr, axis=1)
            found[moved[arrived]] = np.column_stack(
                [
                    radius,
                    inclination_deg(dr, dv, pole),
                    t[moved][arrived] + to_perilune,
                    energy,
                ]
            )
        finished = (
            arrived
            | (earth < EARTH_EQUATORIAL_RADIUS_KM)
            | (earth > ESCAPE_KM)
            | (lunar < MOON_RADIUS_KM)
            | (t[moved] >= last_s)
        )
        stuck = alive[step[alive] < 1e-3]
        alive = np.setdiff1d(alive, np.concatenate([moved[finished], stuck]))
    return found


def _flight(ephemeris, states, first_s, last_s, dense=False):
    """Integrate stacked states with shared DOP853 steps until the first one's perilune."""
    count = len(states)

    def rhs(t, flat):
        return _derivative(ephemeris, t, flat.reshape(count, 6)).ravel()

    def perilune(t, flat):
        if t < first_s:
            return -1.0
        moon, moon_velocity = ephemeris.moon_state(t)
        dr = flat[:3] - moon
        if dr @ dr > PERILUNE_REGION_KM**2:
            return -1.0
        return float(dr @ (flat[3:6] - moon_velocity))

    def impact(t, flat):
        moon, _ = ephemeris.moon_state(t)
        return min(
            np.linalg.norm(flat[:3]) - EARTH_EQUATORIAL_RADIUS_KM,
            np.linalg.norm(flat[:3] - moon) - 0.2 * MOON_RADIUS_KM,
        )

    perilune.terminal = True
    perilune.direction = 1
    impact.terminal = True
    impact.direction = -1
    return solve_ivp(
        rhs,
        (0.0, last_s),
        np.ravel(states),
        method="DOP853",
        rtol=FLIGHT_RTOL,
        atol=FLIGHT_ATOL,
        events=(perilune, impact),
        dense_output=dense,
    )


@dataclass(frozen=True)
class _Problem:
    ephemeris: _Ephemeris
    axes: np.ndarray
    parking_radius: float
    parking_inclination: float
    lunar_radius: float
    lunar_inclination_deg: float
    first_s: float
    last_s: float
    flight_s: float | None

    def states(self, x):
        x = np.atleast_2d(x)
        return orbit_point(
            self.axes, x[:, 0], x[:, 1], self.parking_inclination, self.parking_radius, x[:, 2]
        )


def _evaluate(problem: _Problem, x, targets, dense=False):
    """Scaled residuals and Jacobian of ``targets`` at ``x``; None without a perilune.

    Every condition is read from the osculating Moon-centred conic at the nominal trajectory's
    perilune time, so the three neighbouring trajectories need no events of their own.
    """
    trial = x + np.vstack([np.zeros(3), np.diag(DIFFERENCE_STEPS)])
    solution = _flight(
        problem.ephemeris, problem.states(trial), problem.first_s, problem.last_s, dense
    )
    if solution.status != 1 or not solution.t_events[0].size:
        return None
    t = solution.t_events[0][0]
    states = solution.y_events[0][0].reshape(4, 6)
    moon, moon_velocity = problem.ephemeris.moon_state(t)
    dr, dv = states[:, :3] - moon, states[:, 3:] - moon_velocity
    if abs(dr[0] @ dv[0]) > 1e-6 * np.linalg.norm(dr[0]) * np.linalg.norm(dv[0]):
        return None
    pole = moon_pole(problem.ephemeris.time(t))
    radius, to_perilune = periapsis(dr, dv, MOON_MU)
    energy = np.sum(dv**2, axis=1) / 2 - MOON_MU / np.linalg.norm(dr, axis=1)
    values = {
        "radius": radius,
        "inclination": inclination_deg(dr, dv, pole),
        "time": t + to_perilune,
        "speed": np.sqrt(2 * (energy + MOON_MU / radius)),
    }
    table = np.column_stack(
        [(values[name] - goal) / TOLERANCE[name] for name, goal in targets.items()]
    )
    return {
        "residual": table[0],
        "jacobian": (table[1:] - table[0]).T / DIFFERENCE_STEPS,
        "t": t,
        "relative": (dr[0], dv[0]),
        "pole": pole,
        "speed": float(values["speed"][0]),
        "solution": solution,
        "radius_per_speed": float((radius[3] - radius[0]) / DIFFERENCE_STEPS[2]),
    }


def _correct(problem: _Problem, x, targets, budget):
    """Damped Newton iteration; returns (x or None, evaluation, evaluations used).

    The least-norm step is used, so a system with fewer conditions than unknowns moves to the
    nearest point of its solution family.
    """
    current = _evaluate(problem, x, targets)
    used = 1
    first = np.inf if current is None else np.linalg.norm(current["residual"])
    while current is not None and used < budget:
        if np.max(np.abs(current["residual"])) < 1:
            return x, current, used
        if used >= STALL_EVALUATIONS and np.linalg.norm(current["residual"]) > 0.1 * first:
            break
        step = -np.linalg.lstsq(current["jacobian"], current["residual"], rcond=None)[0]
        step *= min(1.0, np.min(MAX_STEP / np.maximum(np.abs(step), 1e-300)))
        norm = np.linalg.norm(current["residual"])
        while used < budget:
            candidate = _evaluate(problem, x + step, targets)
            used += 1
            if candidate is not None and np.linalg.norm(candidate["residual"]) < norm:
                x, current = x + step, candidate
                break
            step /= 2
    if current is not None and np.max(np.abs(current["residual"])) < 1:
        return x, current, used
    return None, None, used


def _converge(problem: _Problem, x, estimate, targets):
    """Correct a survey candidate onto ``targets`` through evenly spaced intermediate goals.

    ``estimate`` is the survey's (perilune radius, inclination, perilune time). Moving the goal
    a few thousand km or about 20 degrees at a time keeps each Newton solve inside its basin;
    returns (x or None, evaluation, evaluations used).
    """
    start = dict(zip(("radius", "inclination", "time"), estimate, strict=False))
    stages = int(
        np.ceil(
            max(
                1.0,
                abs(start["radius"] - targets["radius"]) / STAGE_RADIUS_KM,
                abs(start["inclination"] - targets["inclination"]) / STAGE_INCLINATION_DEG,
            )
        )
    )
    used, evaluation = 0, None
    for stage in range(1, stages + 1):
        share = stage / stages
        goal = {
            name: start[name] + (target - start[name]) * share for name, target in targets.items()
        }
        budget = min(MAX_EVALUATIONS, CANDIDATE_EVALUATIONS - used)
        x, evaluation, spent = _correct(problem, x, goal, budget)
        used += spent
        if x is None:
            return None, None, used
    return x, evaluation, used


def _problem(design: TransferDesign, kind: str, epoch: Time) -> _Problem:
    last_day = design.direct_days + 1.5 if kind == "direct" else LOW_ENERGY_DAYS[1]
    first_day = 0.5 if kind == "direct" else LOW_ENERGY_DAYS[0]
    return _Problem(
        ephemeris=_Ephemeris(epoch, last_day),
        axes=earth_true_of_date_axes(epoch),
        parking_radius=EARTH_EQUATORIAL_RADIUS_KM + design.parking_altitude_km,
        parking_inclination=np.radians(design.parking_inclination_deg),
        lunar_radius=MOON_RADIUS_KM + design.lunar_altitude_km,
        lunar_inclination_deg=design.lunar_inclination_deg,
        first_s=first_day * DAY_S,
        last_s=last_day * DAY_S,
        flight_s=design.direct_days * DAY_S if kind == "direct" else None,
    )


def _candidates(problem: _Problem, kind: str):
    """Grid of (node, TLI argument of latitude, TLI speed), ordered by closeness to the target."""
    radius = problem.parking_radius
    if kind == "direct":
        moon, _ = problem.ephemeris.moon_state(problem.flight_s)
        guess = direct_c3_estimate(radius, np.linalg.norm(moon), problem.flight_s)
        c3 = guess + np.array(DIRECT_C3_OFFSETS)
    else:
        c3 = np.array(LOW_ENERGY_C3)
    angles = np.radians(np.arange(0.0, 360.0, GRID_STEP_DEG))
    grid = (
        np.array(np.meshgrid(angles, angles, np.sqrt(c3 + 2 * EARTH_MU / radius), indexing="ij"))
        .reshape(3, -1)
        .T
    )
    middle = problem.ephemeris.time(0.5 * (problem.first_s + problem.last_s))
    found = survey(
        problem.ephemeris, problem.states(grid), problem.first_s, problem.last_s, moon_pole(middle)
    )
    if problem.flight_s is not None:
        score = (
            ((found[:, 0] - problem.lunar_radius) / 5000) ** 2
            + ((found[:, 1] - problem.lunar_inclination_deg) / 20) ** 2
            + ((found[:, 2] - problem.flight_s) / (0.1 * problem.flight_s)) ** 2
        )
    else:
        # A low-energy family keeps nearly the same Moon-centred energy while Newton moves
        # perilune, so the slowest predicted arrivals at the target radius are tried first.
        with np.errstate(invalid="ignore"):
            score = np.sqrt(2 * (found[:, 3] + MOON_MU / problem.lunar_radius))
    usable = np.isfinite(score)
    order = np.flatnonzero(usable)[np.argsort(score[usable])]
    return grid[order], found[order], len(grid), int(usable.sum())


def _samples(problem: _Problem, solution, t_end):
    times = np.linspace(0.0, t_end, TRAJECTORY_SAMPLES)
    positions = solution.sol(times)[:3].T
    bodies = problem.ephemeris.bodies(times)
    to_ecliptic = ICRS_TO_ECLIPTIC.T
    inertial, moon, sun = (
        positions @ to_ecliptic,
        bodies[:, :3] @ to_ecliptic,
        bodies[:, 3:] @ to_ecliptic,
    )
    # Sun-Earth rotating axes: x from the Sun through Earth, z ecliptic north, y = z cross x.
    x_axis = -sun * [1, 1, 0]
    x_axis /= np.linalg.norm(x_axis, axis=1, keepdims=True)
    y_axis = np.column_stack([-x_axis[:, 1], x_axis[:, 0], np.zeros(len(times))])

    def rotate(vectors):
        return np.column_stack(
            [np.sum(vectors * x_axis, 1), np.sum(vectors * y_axis, 1), vectors[:, 2]]
        )

    dense_times = np.linspace(0.0, t_end, 4001)
    farthest = np.max(np.linalg.norm(solution.sol(dense_times)[:3], axis=0))
    return {
        "days": _round(times / DAY_S, 4),
        "inertial_km": _round(inertial, 1),
        "rotating_km": _round(rotate(inertial), 1),
        "moon_inertial_km": _round(moon, 1),
        "moon_rotating_km": _round(rotate(moon), 1),
        "sun_direction_inertial": _round(sun[0] / np.linalg.norm(sun[0]), 6),
    }, float(farthest)


def _arrival_view(problem: _Problem, solution, t_end, dr, dv):
    """Approach inside ``ARRIVAL_VIEW_KM`` of the Moon and the final orbit, in perilune axes (km).

    x points to perilune, y along the perilune velocity and z along the orbit normal.
    """
    axes = np.vstack([dr / np.linalg.norm(dr), dv / np.linalg.norm(dv)])
    axes = np.vstack([axes, np.cross(axes[0], axes[1])])
    search = np.linspace(t_end - min(1.5 * DAY_S, 0.5 * t_end), t_end, 1501)
    moon, _ = problem.ephemeris.moon_state(search)
    distance = np.linalg.norm(solution.sol(search)[:3].T - moon, axis=1)
    outside = np.flatnonzero(distance > ARRIVAL_VIEW_KM)
    start = search[outside[-1]] if outside.size else search[0]
    times = np.linspace(start, t_end, ARRIVAL_SAMPLES)
    moon, _ = problem.ephemeris.moon_state(times)
    relative = solution.sol(times)[:3].T - moon
    angles = np.linspace(0, 2 * np.pi, RING_SAMPLES)
    radius = np.linalg.norm(dr)
    return {
        "approach_km": _round(relative @ axes.T, 1),
        "orbit_km": _round(np.column_stack([radius * np.cos(angles), radius * np.sin(angles)]), 1),
        "hours_shown": round((t_end - start) / 3600, 2),
    }


def _round(values, digits):
    return np.round(np.asarray(values, dtype=float), digits).tolist()


def _iso(time: Time) -> str:
    return time.utc.isot[:19] + "Z"


def _summary(problem: _Problem, design: TransferDesign, x, evaluation):
    parking_speed = np.sqrt(EARTH_MU / problem.parking_radius)
    tli_speed = float(x[2])
    dr, dv = evaluation["relative"]
    perilune_radius = float(np.linalg.norm(dr))
    perilune_speed = float(np.linalg.norm(dv))
    circular_speed = np.sqrt(MOON_MU / perilune_radius)
    loi = perilune_speed - circular_speed
    propellant = design.spacecraft_mass_kg * (
        1 - np.exp(-loi / (design.isp_s * STANDARD_GRAVITY_KM_S2))
    )
    eccentricity = perilune_radius * perilune_speed**2 / MOON_MU - 1
    excess = perilune_speed**2 - 2 * MOON_MU / perilune_radius
    return {
        "departure_utc": _iso(problem.ephemeris.epoch),
        "arrival_utc": _iso(problem.ephemeris.time(evaluation["t"])),
        "flight_days": round(evaluation["t"] / DAY_S, 4),
        "tli": {
            "delta_v_km_s": round(tli_speed - parking_speed, 5),
            "c3_km2_s2": round(tli_speed**2 - 2 * EARTH_MU / problem.parking_radius, 5),
            "parking_speed_km_s": round(parking_speed, 5),
            "perigee_speed_km_s": round(tli_speed, 6),
            "node_deg": round(float(np.degrees(x[0]) % 360), 6),
            "latitude_argument_deg": round(float(np.degrees(x[1]) % 360), 6),
            # Full-precision TLI state for re-propagation: a low-energy arrival moves by
            # hundreds of km per mm/s of TLI speed.
            "state_icrs_km_km_s": [round(float(v), 9) for v in problem.states(x)[0]],
            "inclination_deg": design.parking_inclination_deg,
        },
        "arrival": {
            "perilune_altitude_km": round(perilune_radius - MOON_RADIUS_KM, 3),
            "inclination_deg": round(
                float(inclination_deg(dr[None], dv[None], evaluation["pole"])[0]), 4
            ),
            "perilune_speed_km_s": round(perilune_speed, 5),
            "circular_speed_km_s": round(circular_speed, 5),
            "eccentricity": round(eccentricity, 5),
            "v_infinity_km_s": round(np.sqrt(excess), 5) if excess > 0 else None,
            "captured": bool(excess <= 0),
        },
        "loi": {
            "delta_v_km_s": round(loi, 5),
            "propellant_kg": round(propellant, 2),
            "mass_after_kg": round(design.spacecraft_mass_kg - propellant, 2),
        },
        "perilune_change_km_per_mm_s": round(abs(evaluation["radius_per_speed"]) * 1e-6, 4),
    }


def _solve(design: TransferDesign, kind: str):
    epoch = design.validate()
    problem = _problem(design, kind, epoch)
    candidates, estimates, surveyed, reached = _candidates(problem, kind)
    targets = {"radius": problem.lunar_radius, "inclination": problem.lunar_inclination_deg}
    if problem.flight_s is not None:
        targets["time"] = problem.flight_s
    solutions, attempts, evaluations = [], 0, 0
    for start, estimate in zip(
        candidates[: MAX_ATTEMPTS[kind]], estimates[: MAX_ATTEMPTS[kind]], strict=True
    ):
        attempts += 1
        # Plain Newton first: it lands on the family member nearest the candidate. Staged
        # goals rescue candidates whose perilune or inclination starts far from the target.
        x, evaluation, used = _correct(problem, start.copy(), targets, MAX_EVALUATIONS)
        evaluations += used
        if x is None:
            x, evaluation, used = _converge(problem, start.copy(), estimate, targets)
            evaluations += used
        if x is None or evaluation["t"] < problem.first_s:
            continue
        if any(np.allclose(x % (2 * np.pi), s[0] % (2 * np.pi), atol=1e-4) for s in solutions):
            continue
        solutions.append((x, evaluation))
        if len(solutions) == MAX_SOLUTIONS:
            break
    if not solutions:
        raise TransferNotFoundError(
            f"No {kind} transfer met every target for this departure; try another date, "
            "parking-orbit inclination or lunar orbit."
        )
    summaries = [_summary(problem, design, x, evaluation) for x, evaluation in solutions]
    best = int(np.argmin([s["loi"]["delta_v_km_s"] for s in summaries]))
    final = _evaluate(problem, solutions[best][0], targets, dense=True)
    trajectory, farthest = _samples(problem, final["solution"], final["t"])
    result = summaries[best]
    result.update(
        {
            "kind": kind,
            "max_distance_km": round(farthest, 1),
            "trajectory": trajectory,
            "arrival_view": _arrival_view(
                problem, final["solution"], final["t"], *final["relative"]
            ),
            "solver": {
                "surveyed": surveyed,
                "reached_moon": reached,
                "attempts": attempts,
                "solutions": len(solutions),
                "evaluations": evaluations,
                "alternatives": [
                    {
                        "flight_days": s["flight_days"],
                        "loi_delta_v_km_s": s["loi"]["delta_v_km_s"],
                        "tli_delta_v_km_s": s["tli"]["delta_v_km_s"],
                    }
                    for i, s in enumerate(summaries)
                    if i != best
                ],
            },
        }
    )
    return result


@lru_cache(maxsize=16)
def _cached(design: TransferDesign, kind: str):
    return _solve(design, kind)


def design_lunar_transfer(design: TransferDesign, kind: str = "direct") -> dict:
    """Design a direct or low-energy transfer from the parking orbit to the lunar orbit.

    Returns the lowest-LOI solution found: TLI and LOI burns, LOI propellant from the rocket
    equation, the trajectory in J2000 ecliptic and Sun-Earth rotating axes (km, Earth at the
    origin), the final approach in perilune axes and the solver's search statistics.
    """
    if kind not in KINDS:
        raise ValidationError(f"Transfer kind must be one of {', '.join(KINDS)}.")
    result = deepcopy(_cached(design, kind))
    result["frame"] = (
        "Earth-centred; J2000 ecliptic axes and Sun-Earth rotating axes (x from the Sun "
        "through Earth); TDB"
    )
    result["notices"] = [
        "Point-mass Earth, Moon and Sun; Moon and Sun from the Astropy built-in ephemeris "
        "(Moon typically good to 6 km, at worst to 32 km).",
        "Impulsive TLI and LOI burns. Trajectory correction manoeuvres, launch-vehicle "
        "limits and navigation errors are not modelled.",
        "Parking-orbit angles use Earth's true equator and equinox of date; lunar inclination "
        "uses the Moon's IAU equator.",
    ]
    return result


def scan_direct_departures(
    design: TransferDesign, span_days: float = 28.0, step_days: float = 2.0
) -> dict:
    """Solve the direct transfer for departures every ``step_days`` over ``span_days``.

    Each date is an independent solve with the design's targets; a date without a solution
    is reported with its reason and does not stop the scan. Speeds km/s, C3 km²/s², the
    Moon's distance from Earth at arrival in km.
    """
    if not (np.isfinite(span_days) and np.isfinite(step_days)):
        raise ValidationError("Scan span and step must be finite numbers.")
    if not 1 <= span_days <= 60 or not 0.25 <= step_days <= 10:
        raise ValidationError("Scan span must be 1-60 days and the step 0.25-10 days.")
    count = int(np.floor(span_days / step_days + 1e-9)) + 1
    if count > SCAN_MAX_DATES:
        raise ValidationError(
            f"A scan covers at most {SCAN_MAX_DATES} dates; use a longer step or shorter span."
        )
    design.validate()
    start = parse_epoch(design.departure_utc)
    if (start + TimeDelta(span_days, format="jd")).utc.ymdhms.year > 2099:
        raise ValidationError("The scan must end before 2100.")
    rows = []
    for k in range(count):
        iso = (start + TimeDelta(k * step_days, format="jd")).utc.isot[:19] + "Z"
        try:
            result = _cached(replace(design, departure_utc=iso), "direct")
        except AstrodynamicsError as error:
            rows.append({"departure_utc": iso, "solved": False, "reason": str(error)})
            continue
        moon = np.array(result["trajectory"]["moon_inertial_km"][-1])
        tli, loi = result["tli"]["delta_v_km_s"], result["loi"]["delta_v_km_s"]
        rows.append(
            {
                "departure_utc": iso,
                "solved": True,
                "arrival_utc": result["arrival_utc"],
                "flight_days": result["flight_days"],
                "tli_delta_v_km_s": tli,
                "loi_delta_v_km_s": loi,
                "total_delta_v_km_s": round(tli + loi, 5),
                "c3_km2_s2": result["tli"]["c3_km2_s2"],
                "loi_propellant_kg": result["loi"]["propellant_kg"],
                "moon_distance_km": round(float(np.linalg.norm(moon)), 1),
            }
        )
    solved = [i for i, row in enumerate(rows) if row["solved"]]
    if not solved:
        raise TransferNotFoundError(
            "No direct transfer was found on any date of the scan; change the parking orbit "
            "or the lunar orbit."
        )
    best = min(solved, key=lambda i: rows[i]["total_delta_v_km_s"])
    return {
        "dates": rows,
        "best_index": best,
        "span_days": span_days,
        "step_days": step_days,
        "frame": "Earth-centred ICRS for the solves; TDB evaluation",
        "notices": [
            "Each date is a separate direct-transfer solve with the same flight time, parking "
            "orbit and lunar orbit; launch-site timing is not modelled.",
            "Point-mass Earth, Moon and Sun with the Astropy built-in ephemeris.",
        ],
    }

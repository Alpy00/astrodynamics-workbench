"""Remarkable orbits around the Earth and the Moon, each computed from its defining condition.

Three models are used, and every result names its own:

* Earth orbits: point-mass Earth plus J2, integrated with DOP853. The lunar-resonant orbit also
  feels the Moon on a circular orbit.
* Moon orbits: point-mass Moon plus the Earth on a circular orbit.
* Three-body orbits: the circular restricted three-body problem of ``cr3bp``.

Outputs are km, days and degrees. Paths come in two views: axes that keep their direction in space
("inertial") and axes that turn with the Earth, with the Moon, or with the Earth-Moon line
("rotating"). Longitudes are measured from an arbitrary prime meridian unless stated, because the
shape of an orbit does not depend on the date.
"""

from copy import deepcopy
from dataclasses import dataclass, replace
from functools import lru_cache

import numpy as np
from scipy.integrate import solve_ivp
from scipy.optimize import brentq

from astrodynamics import cr3bp
from astrodynamics.earth_labs import EARTH_J2, EARTH_MU, EARTH_RADIUS, MOON_MU, j2_acceleration
from astrodynamics.exceptions import PropagationError, ValidationError
from astrodynamics.kepler import propagate_elliptic_elements
from astrodynamics.orbital_elements import cartesian_state_to_elements

EARTH_SPIN_RAD_S = 7.2921150e-5
SIDEREAL_DAY_S = 2 * np.pi / EARTH_SPIN_RAD_S
TROPICAL_YEAR_DAYS = 365.2422
MOON_RADIUS_KM = cr3bp.MOON_RADIUS_KM
MOON_DISTANCE_KM = cr3bp.EARTH_MOON_DISTANCE_KM
MOON_RATE_RAD_S = 1 / cr3bp.TIME_UNIT_S
SIDEREAL_MONTH_DAYS = 2 * np.pi * cr3bp.TIME_UNIT_S / 86400
CRITICAL_INCLINATION_DEG = float(np.degrees(np.arccos(1 / np.sqrt(5))))
SAMPLES = 1201

# Arenstorf's figure-of-eight orbit: x offset from the Moon and speed for mu = 0.012277471.
_ARENSTORF = (0.012277471, 0.994, -2.00158510637908, 17.06521656015796)
# Rounded members of the southern L2 halo family (x, z, vy) that the correction starts from.
_HALO_STARTS = {
    "near-rectilinear": ((1.022, -0.1821, -0.1033), cr3bp.NRHO_9_2_PERIOD_DAYS),
    "l2-halo": ((1.1539, -0.1387, -0.2151), 14.0),
}


@dataclass(frozen=True)
class Shape:
    """Classical elements (km, degrees) of an orbit about ``centre`` and how long to follow it."""

    centre: str
    a_km: float
    e: float
    inclination_deg: float
    argument_deg: float = 0.0
    node_deg: float = 0.0
    anomaly_deg: float = 0.0
    days: float = 1.0
    moon: bool = False


def secular_rates(a_km, e, inclination_deg):
    """First-order J2 drift of the node and of the perigee direction in degrees per day."""
    n = np.sqrt(EARTH_MU / a_km**3)
    factor = 0.75 * EARTH_J2 * n * (EARTH_RADIUS / (a_km * (1 - e**2))) ** 2
    cosine = np.cos(np.radians(inclination_deg))
    return tuple(
        float(np.degrees(rate) * 86400)
        for rate in (-2 * factor * cosine, factor * (5 * cosine**2 - 1))
    )


def sun_synchronous_inclination(a_km, e=0.0):
    """Inclination (deg) whose J2 node drift follows the mean Sun, 360 degrees per year."""
    target = 360 / TROPICAL_YEAR_DAYS
    polar = secular_rates(a_km, e, 180.0)[0]
    if polar < target:
        raise ValidationError("No Sun-synchronous orbit exists at this altitude.")
    return float(np.degrees(np.arccos(-target / polar)))


def period_days(a_km, mu=EARTH_MU):
    return float(2 * np.pi * np.sqrt(a_km**3 / mu) / 86400)


def semi_major_axis(period_s, mu=EARTH_MU):
    """Kepler's third law, km."""
    return float((mu * (period_s / (2 * np.pi)) ** 2) ** (1 / 3))


def _elliptic(perigee_km, apogee_km):
    low, high = EARTH_RADIUS + perigee_km, EARTH_RADIUS + apogee_km
    return (low + high) / 2, (high - low) / (high + low)


@lru_cache(maxsize=1)
def shapes():
    """The two-body starting shapes, each derived from the condition that makes it special."""
    molniya, tundra = semi_major_axis(SIDEREAL_DAY_S / 2), semi_major_axis(SIDEREAL_DAY_S)
    transfer = _elliptic(250, tundra - EARTH_RADIUS)
    resonant = semi_major_axis(SIDEREAL_MONTH_DAYS * 86400 / 2, EARTH_MU)
    critical = CRITICAL_INCLINATION_DEG
    designs = {
        "station": Shape("earth", EARTH_RADIUS + 415, 0.0, 51.64),
        "sun-synchronous": Shape(
            "earth", EARTH_RADIUS + 700, 0.0, sun_synchronous_inclination(EARTH_RADIUS + 700)
        ),
        "transfer": Shape("earth", *transfer, 27.0, 180.0, days=period_days(transfer[0])),
        # Starts at apogee, a quarter turn from the Moon, which is what keeps the resonance stable.
        "lunar-resonant": Shape(
            "earth", resonant, 0.55, 37.0, 0.0, 270.0, 180.0, days=SIDEREAL_MONTH_DAYS, moon=True
        ),
        "low-polar": Shape("moon", MOON_RADIUS_KM + 50, 0.0, 90.0, days=1.0, moon=True),
        # Ely's published relay orbit. The averaged Earth tide balances exactly at
        # cos² i = 3/5 (1 - e²), 51.7°; at 56.2° the low point swings but never reaches the Moon.
        "frozen": Shape("moon", 6541.4, 0.6, 56.2, 90.0, days=3.0, moon=True),
    }
    repeating = {
        "navigation": Shape("earth", molniya, 0.0, 55.0),
        "geostationary": Shape("earth", tundra, 0.0, 0.0),
        "molniya": Shape("earth", molniya, 0.737, critical, 270.0),
        "tundra": Shape("earth", tundra, 0.2684, critical, 270.0),
        "quasi-zenith": Shape("earth", tundra, 0.075, 41.0, 270.0),
    }
    return designs | {name: repeat_daily(shape) for name, shape in repeating.items()}


def repeat_daily(shape):
    """Adjust the size so that the orbit closes over the turning Earth after one day.

    The bulge turns the orbit plane slowly and changes the period a little. The day used here is
    one turn of the Earth relative to that plane, and the size is solved so that the integrated
    position, seen from the ground, returns to where it began.
    """
    node = np.radians(secular_rates(shape.a_km, shape.e, shape.inclination_deg)[0]) / 86400
    if shape.inclination_deg == 0:
        node = 0.0  # The node of an equatorial orbit has no meaning.
    days = 2 * np.pi / (EARTH_SPIN_RAD_S - node) / 86400

    def mean_longitude(position, velocity):
        """Mean anomaly plus perigee and node directions, rad: grows evenly along any orbit."""
        item = cartesian_state_to_elements(position, velocity, EARTH_MU)
        e, true = item.eccentricity, item.true_anomaly_rad
        eccentric = 2 * np.arctan(np.sqrt((1 - e) / (1 + e)) * np.tan(true / 2))
        mean = eccentric - e * np.sin(eccentric)
        return mean + item.argument_of_periapsis_rad + item.raan_rad

    def ahead(a_km):
        trial = replace(shape, a_km=a_km, days=days)
        times, r, v = propagate_shape(trial, samples=2)
        moved = mean_longitude(r[1], v[1]) - mean_longitude(r[0], v[0])
        return float((moved - EARTH_SPIN_RAD_S * times[1] + np.pi) % (2 * np.pi) - np.pi)

    a_km = brentq(ahead, shape.a_km - 250, shape.a_km + 250, xtol=1e-6)
    return replace(shape, a_km=float(a_km), days=float(days))


THREE_BODY = ("near-rectilinear", "l2-halo", "distant-retrograde", "figure-eight", "triangular")
REPEATING = {"navigation", "geostationary", "molniya", "tundra", "quasi-zenith"}
ADJUSTABLE = {"sun-synchronous", "molniya", "tundra", "quasi-zenith", "station"}


def _body_position(centre, t):
    """The other body, km, seen from ``centre`` on a circular orbit in the reference plane."""
    angle = MOON_RATE_RAD_S * t + (np.pi if centre == "moon" else 0.0)
    return MOON_DISTANCE_KM * np.array([np.cos(angle), np.sin(angle), 0.0])


def propagate_shape(shape: Shape, days=None, samples=SAMPLES):
    """Integrate a shape numerically. Returns times (s), positions (km) and velocities (km/s)."""
    mu = EARTH_MU if shape.centre == "earth" else MOON_MU
    other = MOON_MU if shape.centre == "earth" else EARTH_MU
    angles = np.radians(
        [shape.inclination_deg, shape.node_deg, shape.argument_deg, shape.anomaly_deg]
    )
    start = propagate_elliptic_elements(shape.a_km, shape.e, *angles, np.zeros(1), mu)
    y0 = np.r_[start.positions_km[0], start.velocities_km_s[0]]

    def derivative(t, y):
        r = y[:3]
        total = -mu * r / np.linalg.norm(r) ** 3
        if shape.centre == "earth":
            total = total + j2_acceleration(r)
        if shape.moon:
            body = _body_position(shape.centre, t)
            offset = body - r
            total = total + other * (
                offset / np.linalg.norm(offset) ** 3 - body / np.linalg.norm(body) ** 3
            )
        return np.r_[y[3:], total]

    end = (days or shape.days) * 86400
    times = np.linspace(0, end, samples)
    solution = solve_ivp(
        derivative, (0, end), y0, method="DOP853", rtol=1e-10, atol=1e-8, t_eval=times
    )
    if solution.status < 0:
        raise PropagationError(f"Orbit propagation failed: {solution.message}")
    return times, solution.y[:3].T, solution.y[3:].T


def turn(positions, angles):
    """Components in axes that have turned by ``angles`` (rad) about +Z."""
    c, s = np.cos(angles), np.sin(angles)
    x, y, z = np.asarray(positions).T
    return np.column_stack((c * x + s * y, -s * x + c * y, z))


def geographic(rotating):
    """Geocentric latitude and longitude in degrees."""
    x, y, z = np.asarray(rotating).T
    return (
        np.degrees(np.arctan2(z, np.hypot(x, y))),
        np.degrees(np.arctan2(y, x)),
    )


def distant_retrograde_orbit(radius_km=70_000.0, mu=cr3bp.MU):
    """Planar CR3BP orbit that circles the Moon backwards, crossing the x-axis ``radius_km``
    on the Earth side. The perpendicular crossing speed is found by Newton correction."""
    x = 1 - mu - radius_km / MOON_DISTANCE_KM
    guess = 1.6 * np.sqrt(mu / (radius_km / MOON_DISTANCE_KM)) + radius_km / MOON_DISTANCE_KM
    free, fixed = (4,), np.array([x, 0, 0, 0, guess, 0.0])
    p = cr3bp._correct(np.array([guess]), free, fixed, mu)
    return cr3bp.periodic_orbit(cr3bp._state(p, free, fixed), mu)


def halo_orbit(guess, period_days, mu=cr3bp.MU):
    """Southern L2 halo orbit with the wanted period, corrected from a nearby (x, z, vy)."""
    free = (0, 2, 4)
    period = float(cr3bp.from_days(period_days))
    p = cr3bp._correct(np.array(guess), free, np.zeros(6), mu, period=period)
    return cr3bp.periodic_orbit(cr3bp._state(p, free, np.zeros(6)), mu)


def figure_eight_orbit(mu=cr3bp.MU, steps=6):
    """Arenstorf's Earth-Moon loop orbit, carried from his mass ratio to ``mu``.

    The orbit is symmetric about the x-axis, so it closes when the crossing half a period later is
    also perpendicular. Returns (state, period), non-dimensional.
    """
    mu0, x0, speed, period = _ARENSTORF
    offset = x0 - (1 - mu0)

    def crossing(state, ratio, near):
        solution = cr3bp.propagate(state, near * 1.04, mu=ratio, events=[_x_axis])
        times, states = solution.t_events[0], solution.y_events[0]
        index = int(np.argmin(np.abs(times - near)))
        return times[index], states[index]

    half = period / 2
    for ratio in np.linspace(mu0, mu, steps):
        x = 1 - ratio + offset
        for _ in range(30):
            t, final = crossing(np.array([x, 0, 0, 0, speed, 0.0]), ratio, half)
            miss = final[3]
            if abs(miss) < 1e-9:
                break
            h = 1e-9
            _, shifted = crossing(np.array([x, 0, 0, 0, speed + h, 0.0]), ratio, half)
            change = -miss * h / (shifted[3] - miss)
            speed += float(np.clip(change, -2e-4, 2e-4))
            half = t
        else:
            raise PropagationError("The figure-of-eight orbit did not close.")
        half = t
    return np.array([1 - mu + offset, 0, 0, 0, speed, 0.0]), float(2 * half)


def _x_axis(_t, y, _mu):
    return y[1]


def _three_body(key):
    """State, duration and period (non-dimensional), and stability of a CR3BP entry."""
    if key in _HALO_STARTS:
        orbit = halo_orbit(*_HALO_STARTS[key])
    elif key == "distant-retrograde":
        orbit = distant_retrograde_orbit()
    elif key == "figure-eight":
        state, period = figure_eight_orbit()
        return state, period, period, None
    else:
        start = np.r_[cr3bp.libration_points()[3], np.zeros(3)] + [0.03, 0, 0, 0, 0, 0]
        return start, cr3bp.from_days(200.0), None, None
    return np.array(orbit.state), orbit.period, orbit.period, orbit.largest_multiplier


def _path(points, digits=1):
    return np.round(points, digits).tolist()


def _explore_three_body(key):
    state, duration, period, growth = _three_body(key)
    solution = cr3bp.propagate(state, duration, samples=SAMPLES)
    around_earth = key in ("figure-eight", "triangular")
    origin = np.array([-cr3bp.MU if around_earth else 1 - cr3bp.MU, 0, 0])
    rotating = cr3bp.to_km(solution.y[:3].T - origin)
    # Going back to fixed axes turns the picture by minus the angle of the Earth-Moon line.
    fixed = turn(rotating, -solution.t)
    moon = cr3bp.to_km(np.array([1 - cr3bp.MU, 0, 0]) - origin)
    earth = cr3bp.to_km(np.array([-cr3bp.MU, 0, 0]) - origin)
    count = SAMPLES
    other = moon if around_earth else earth
    radius = np.linalg.norm(rotating, axis=1)
    to_moon = np.linalg.norm(rotating - moon, axis=1)
    velocity = solution.y[3:].T
    spin = np.column_stack((-solution.y[1], solution.y[0], np.zeros(count)))
    # Speed relative to the central body, in fixed axes.
    centre_speed = np.cross([0, 0, 1.0], origin)
    speed = cr3bp.to_km_s(np.linalg.norm(velocity + spin - centre_speed, axis=1))
    return {
        "centre": "earth" if around_earth else "moon",
        # Near side of the Moon from +X in the fixed axes; always 180° in the turning ones.
        "moon_turn_deg": None if around_earth else _path(np.degrees(solution.t + np.pi), 2),
        "days": np.round(cr3bp.to_days(solution.t), 5).tolist(),
        "inertial": _path(fixed),
        "rotating": _path(rotating),
        "other_body": {
            "name": "Moon" if around_earth else "Earth",
            "inertial": _path(turn(np.repeat(other[None], count, axis=0), -solution.t), 0),
            "rotating": _path(other[None], 0)[0],
        },
        "ground": None,
        "facts": {
            "period_days": None if period is None else float(cr3bp.to_days(period)),
            "lowest_altitude_km": float(to_moon.min() - MOON_RADIUS_KM)
            if not around_earth
            else float(radius.min() - EARTH_RADIUS),
            "highest_altitude_km": float(to_moon.max() - MOON_RADIUS_KM)
            if not around_earth
            else float(radius.max() - EARTH_RADIUS),
            "closest_to_moon_km": float(to_moon.min() - MOON_RADIUS_KM),
            "slowest_km_s": float(speed.min()),
            "fastest_km_s": float(speed.max()),
            "inclination_deg": None,
            "eccentricity": None,
            "node_drift_deg_day": None,
            "perigee_drift_deg_day": None,
            "error_growth": growth,
            "closure_km": None
            if period is None
            else float(np.linalg.norm(rotating[-1] - rotating[0])),
        },
        "model": "Circular restricted three-body problem: the Earth and the Moon circle each "
        "other at 384400 km and both pull on the spacecraft.",
    }


def _real_period(key, shape, mu):
    """Kepler's period, or the day shared by whole turns for the orbits that repeat daily."""
    period = period_days(shape.a_km, mu)
    return shape.days / round(shape.days / period) if key in REPEATING else period


def _explore_shape(key, shape: Shape):
    times, positions, velocities = propagate_shape(shape)
    earth = shape.centre == "earth"
    rate = EARTH_SPIN_RAD_S if earth else MOON_RATE_RAD_S
    with_moon_line = key == "lunar-resonant"
    rotating = turn(positions, (MOON_RATE_RAD_S if with_moon_line else rate) * times)
    # The Moon keeps one face, longitude zero, toward the Earth, which starts on -X here.
    facing = rate * times + (0.0 if earth else np.pi)
    latitude, longitude = geographic(turn(positions, facing))
    body = EARTH_RADIUS if earth else MOON_RADIUS_KM
    radius = np.linalg.norm(positions, axis=1)
    speed = np.linalg.norm(velocities, axis=1)
    mu = EARTH_MU if earth else MOON_MU
    node, perigee = (
        secular_rates(shape.a_km, shape.e, shape.inclination_deg) if earth else (None, None)
    )
    show_other = with_moon_line
    bodies = np.array([_body_position(shape.centre, t) for t in times]) if show_other else None
    return {
        "centre": shape.centre,
        "moon_turn_deg": None if earth else _path(np.degrees(facing), 2),
        "days": np.round(times / 86400, 5).tolist(),
        "inertial": _path(positions),
        "rotating": _path(rotating),
        "other_body": {
            "name": "Moon",
            "inertial": _path(bodies, 0),
            "rotating": [round(MOON_DISTANCE_KM), 0, 0],
        }
        if show_other
        else None,
        "ground": {
            "latitude_deg": np.round(latitude, 3).tolist(),
            "longitude_deg": np.round(longitude, 3).tolist(),
        },
        "facts": {
            "period_days": _real_period(key, shape, mu),
            "lowest_altitude_km": float(radius.min() - body),
            "highest_altitude_km": float(radius.max() - body),
            "closest_to_moon_km": float(
                np.linalg.norm(positions - bodies, axis=1).min() - MOON_RADIUS_KM
            )
            if show_other
            else None,
            "slowest_km_s": float(speed.min()),
            "fastest_km_s": float(speed.max()),
            "inclination_deg": float(shape.inclination_deg),
            "eccentricity": float(shape.e),
            "node_drift_deg_day": node,
            "perigee_drift_deg_day": perigee,
            "error_growth": None,
            "closure_km": None,
        },
        "model": (
            "Point-mass Earth with its equatorial bulge (J2)"
            + (", plus the Moon on a circular orbit." if shape.moon else ".")
        )
        if earth
        else "Point-mass Moon plus the Earth's gravity, with the Earth on a circular orbit.",
    }


def drift_study(shape: Shape, days, samples=241):
    """Stretch, periapsis direction and lowest altitude over a long flight, up to any impact."""
    mu = EARTH_MU if shape.centre == "earth" else MOON_MU
    body = EARTH_RADIUS if shape.centre == "earth" else MOON_RADIUS_KM
    times, positions, velocities = propagate_shape(shape, days, samples)
    elements = [
        cartesian_state_to_elements(r, v, mu) for r, v in zip(positions, velocities, strict=True)
    ]
    e = np.array([item.eccentricity for item in elements])
    a = np.array([item.semi_major_axis_km for item in elements])
    argument = np.degrees(np.unwrap([item.argument_of_periapsis_rad for item in elements]))
    lowest = a * (1 - e) - body
    below = np.flatnonzero(lowest <= 0)
    count = int(below[0]) + 1 if below.size else samples
    return {
        "days": np.round(times[:count] / 86400, 3).tolist(),
        "eccentricity": np.round(e[:count], 5).tolist(),
        "argument_deg": np.round(argument[:count], 3).tolist(),
        "lowest_altitude_km": np.round(lowest[:count], 2).tolist(),
        "impact_day": float(times[below[0]] / 86400) if below.size else None,
    }


@lru_cache(maxsize=48)
def _cached(key: str, inclination_deg: float | None):
    if key in THREE_BODY:
        result = _explore_three_body(key)
        result["drift"] = None
        result["reference_inclination_deg"] = None
        return result
    shape = shapes()[key]
    designed = shape.inclination_deg
    if inclination_deg is not None:
        shape = replace(shape, inclination_deg=inclination_deg)
    result = _explore_shape(key, shape)
    if key == "frozen":
        # The same size, stretch and tilt. Only the direction of the low point differs.
        other = replace(shape, argument_deg=45.0)
        result["drift"] = drift_study(shape, 120.0) | {"ordinary": drift_study(other, 120.0)}
    else:
        result["drift"] = _secular_drift(shape) if key in ADJUSTABLE else None
    result["reference_inclination_deg"] = designed if key in ADJUSTABLE else None
    return result


def _secular_drift(shape: Shape, days=365):
    """Node and perigee directions over a year from the first-order J2 rates."""
    node, perigee = secular_rates(shape.a_km, shape.e, shape.inclination_deg)
    grid = np.linspace(0, days, 74)
    return {
        "days": grid.tolist(),
        "node_deg": np.round(node * grid, 3).tolist(),
        "sun_deg": np.round(360 / TROPICAL_YEAR_DAYS * grid, 3).tolist(),
        "argument_deg": np.round(shape.argument_deg + perigee * grid, 3).tolist(),
    }


def orbit_names():
    return (*shapes(), *THREE_BODY)


def explore_orbit(orbit: str = "molniya", inclination_deg: float | None = None) -> dict:
    """Paths, ground track, facts and long-term drift of one gallery orbit.

    ``inclination_deg`` replaces the designed tilt of the adjustable Earth orbits, to show what
    the special value does.
    """
    if orbit not in orbit_names():
        raise ValidationError(f"Unknown orbit {orbit!r}. Choose one of {', '.join(orbit_names())}.")
    if inclination_deg is not None:
        if orbit not in ADJUSTABLE:
            raise ValidationError("The tilt of this orbit cannot be changed.")
        if not np.isfinite(inclination_deg) or not 0 <= inclination_deg <= 180:
            raise ValidationError("Inclination must be between 0 and 180 degrees.")
    result = deepcopy(_cached(orbit, inclination_deg))
    centre = "Earth" if result["centre"] == "earth" else "Moon"
    result["orbit"] = orbit
    result["frame"] = (
        f"{centre}-centered. Fixed view: axes that keep their direction in space, Z along the "
        "reference pole. Turning view: axes that rotate with the body or with the Earth-Moon line."
    )
    result["notices"] = [
        result["model"],
        "Longitudes start from an arbitrary meridian; the shape is what matters, not the date.",
        "Drag, sunlight pressure and higher gravity terms are not included.",
    ]
    return result

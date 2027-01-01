"""Powered flight over a round Moon, computed in short pieces so that a person can fly it.

The simulator keeps no memory: every call takes a complete state and the pilot's controls and
returns the next stretch of flight. The motion is in one vertical plane.

    r'' = u²/r - μ/r² + (T/m) cos φ        u' = -u w/r + (T/m) sin φ        m' = -T/(Isp g0)

r is the distance from the Moon's centre, u the horizontal and w the vertical speed, φ the tilt of
the thrust axis from the local vertical (positive forward) and T the engine thrust. Integration
uses fixed fourth-order Runge-Kutta steps in km, km/s, s and kg. Values that cross the interface
are in metres and degrees, as their names say; distances along the ground are measured at the
reference radius of 1737.4 km from the middle of the landing site.

The ground is invented, not a real place: gentle waves and a few craters with a level site.
"""

import math
from dataclasses import asdict, dataclass
from functools import lru_cache

import numpy as np

from astrodynamics.constants import STANDARD_GRAVITY_KM_S2
from astrodynamics.earth_labs import MOON_MU
from astrodynamics.exceptions import ValidationError
from astrodynamics.lunar_landing import LandingDesign, descent_orbit, guidance_acceleration
from astrodynamics.sun_earth_moon import MOON_RADIUS_KM

STEP_S = 0.02
RECORD_S = 0.1
MAX_SECONDS = 10.0
TURN_RATE_DEG_S = 12.0
SITE_HALF_WIDTH_M = 30.0
SAFE_VERTICAL_M_S = 3.0
SAFE_HORIZONTAL_M_S = 1.2
SAFE_TILT_DEG = 10.0
SAFE_SLOPE_DEG = 10.0
# The braking law aims at this point and speed beside the site; a gentler law takes over there.
GATE_KM = (-0.055, 0.095)
GATE_SPEED_KM_S = (0.006, -0.006)
CEILING_M = 40_000.0
GUIDANCE_PERIOD_S = 0.5
# Craters: centre (m), rim radius (m), depth (m).
CRATERS = (
    (-2300.0, 150.0, 26.0),
    (-1180.0, 70.0, 11.0),
    (-560.0, 110.0, 17.0),
    (-190.0, 38.0, 6.0),
    (160.0, 52.0, 8.0),
    (640.0, 130.0, 21.0),
    (1500.0, 90.0, 14.0),
)


@dataclass(frozen=True)
class Vehicle:
    """Lander: masses in kg, thrust in N, lowest steady throttle, specific impulse in s."""

    dry_mass_kg: float
    full_mass_kg: float
    max_thrust_n: float
    min_throttle: float
    isp_s: float


VEHICLES = {
    "robotic": Vehicle(450.0, 1000.0, 3000.0, 0.1, 320.0),
    "crewed": Vehicle(7000.0, 15_000.0, 45_000.0, 0.1, 311.0),
}


@dataclass(frozen=True)
class FlightState:
    """Place, motion, attitude and mass. Height is that of the feet above the reference radius."""

    downrange_m: float
    height_m: float
    horizontal_m_s: float
    vertical_m_s: float
    tilt_deg: float
    mass_kg: float
    elapsed_s: float = 0.0


# Fuel left at the start as a share of a full tank.
_STARTS = {
    "final": (-420.0, 320.0, 14.0, -9.0, 0.0, 0.16),
    "approach": (-7200.0, 2300.0, 150.0, -42.0, -45.0, 0.38),
    "orbit": (None, 15_000.0, None, 0.0, -90.0, 1.0),
}
ORBIT_START_KM = {"robotic": 446.0, "crewed": 446.0}
SCENARIOS = tuple(_STARTS)


def ground_height_m(x_m):
    """Height of the invented ground above the reference radius, m."""
    x = np.asarray(x_m, dtype=float)
    waves = (
        9.0 * np.sin(x / 210.0 + 0.6)
        + 4.0 * np.sin(x / 67.0 + 2.1)
        + 0.9 * np.sin(x / 17.0 + 0.3)
        + 60.0 * np.sin(x / 5200.0 - 0.4)
    )
    for centre, radius, depth in CRATERS:
        ratio = (x - centre) / radius
        waves = waves - depth * np.exp(-((ratio * 1.25) ** 2) * 1.6)
        waves = waves + 0.32 * depth * np.exp(-(((np.abs(ratio) - 1.0) / 0.28) ** 2))
    # The site itself is level and the ground around it joins it smoothly.
    away = np.clip((np.abs(x) - SITE_HALF_WIDTH_M) / 160.0, 0.0, 1.0)
    return waves * away**2 * (3 - 2 * away)


def ground_slope_deg(x_m):
    """Slope over the four-metre width of the landing legs."""
    return float(np.degrees(np.arctan2(ground_height_m(x_m + 2) - ground_height_m(x_m - 2), 4.0)))


def vehicle_named(name):
    if name not in VEHICLES:
        raise ValidationError(f"Unknown lander {name!r}. Choose one of {', '.join(VEHICLES)}.")
    return VEHICLES[name]


def starting_state(scenario, vehicle_name):
    """Initial state of a scenario. "orbit" starts at the low point of a 100 x 15 km orbit."""
    vehicle = vehicle_named(vehicle_name)
    if scenario not in _STARTS:
        raise ValidationError(f"Unknown scenario {scenario!r}. Choose one of {', '.join(_STARTS)}.")
    x, height, horizontal, vertical, tilt, share = _STARTS[scenario]
    if scenario == "orbit":
        x = -ORBIT_START_KM[vehicle_name] * 1000
        horizontal = descent_orbit(LandingDesign("2026-01-01T00:00:00Z"))[2] * 1000
    mass = vehicle.dry_mass_kg + share * (vehicle.full_mass_kg - vehicle.dry_mass_kg)
    return FlightState(x, height, float(horizontal), vertical, tilt, mass)


def _slopes(r, u, w, m, thrust_kn, tilt, exhaust):
    """Time derivatives of (angle*R, r, u, w, m); km, s, kg, thrust in kg km/s²."""
    push = thrust_kn / m
    return (
        u * MOON_RADIUS_KM / r,
        w,
        -u * w / r + push * math.sin(tilt),
        u * u / r - MOON_MU / (r * r) + push * math.cos(tilt),
        -thrust_kn / exhaust,
    )


def _advance(x, r, u, w, m, thrust, tilt0, tilt1, exhaust, h):
    """One Runge-Kutta step with the tilt changing at a constant rate."""
    middle = (tilt0 + tilt1) / 2
    k1 = _slopes(r, u, w, m, thrust, tilt0, exhaust)

    def at(share, k, angle):
        d = share * h
        return _slopes(
            r + d * k[1], u + d * k[2], w + d * k[3], m + d * k[4], thrust, angle, exhaust
        )

    k2 = at(0.5, k1, middle)
    k3 = at(0.5, k2, middle)
    k4 = at(1.0, k3, tilt1)
    return tuple(
        value + h / 6 * (a + 2 * b + 2 * c + d)
        for value, a, b, c, d in zip((x, r, u, w, m), k1, k2, k3, k4, strict=True)
    )


def _autopilot(state, vehicle):
    """Throttle (0-1) and wanted tilt (deg) from the energy-optimal guidance law.

    The time to go is searched: it is the one that needs the least thrust in total without asking
    for more than 92% of the engine or dipping under the ground. Near the site a gentler law
    centres the lander and lets it sink.
    """
    r = MOON_RADIUS_KM + state.height_m / 1000
    u, w = state.horizontal_m_s / 1000, state.vertical_m_s / 1000
    weight = MOON_MU / r**2 - u * u / r
    limit = vehicle.max_thrust_n / 1000 / state.mass_kg
    clearance = state.height_m - float(ground_height_m(state.downrange_m))
    final_phase = (
        abs(state.downrange_m) < 130 and state.height_m < 140 and abs(state.horizontal_m_s) < 14
    )
    if final_phase:
        # Slide over the site and sink, slower while still far from its middle.
        across = float(np.clip(-0.42 * u - 0.036 * state.downrange_m / 1000, -4.5e-4, 4.5e-4))
        aside = max(0.0, abs(state.downrange_m) - 10) / 40
        sink = min(1.4 + 0.11 * max(clearance - 12, 0), 7.0) / (1 + aside**2)
        up = weight + 0.7 * (-sink / 1000 - w)
    else:
        position = np.array([state.downrange_m, state.height_m]) / 1000
        velocity = np.array([u, w])
        target, final = np.array(GATE_KM), np.array(GATE_SPEED_KM_S)
        go = np.geomspace(2.0, 900.0, 260)
        c0 = guidance_acceleration(position, velocity, target, final, go)
        # The law is linear in time, so the acceleration at arrival fixes the whole profile.
        offset = target - position - velocity * go[:, None]
        c1 = (6 * (final - velocity) * go[:, None] - 12 * offset) / go[:, None] ** 3
        share = np.linspace(0, 1, 9)
        ground_weight = MOON_MU / MOON_RADIUS_KM**2
        tau = go[:, None] * share
        level = c0[:, :1] + c1[:, :1] * tau
        rise = c0[:, 1:] + c1[:, 1:] * tau + weight + (ground_weight - weight) * share
        push = np.hypot(level, rise)
        height = (position[1] + w * tau + c0[:, 1:] * tau**2 / 2 + c1[:, 1:] * tau**3 / 6) * 1000
        # The engine gets relatively stronger as fuel burns off.
        used = np.cumsum(push, axis=1) * go[:, None] / share.size
        strength = limit * np.exp(np.minimum(used / (vehicle.isp_s * STANDARD_GRAVITY_KM_S2), 1.0))
        over = np.maximum(push / (0.92 * strength) - 1, 0).max(axis=1)
        low = np.maximum(3.0 - height[:, 1:-1], 0).max(axis=1)
        cost = push.mean(axis=1) * go * (1 + 40 * over + 0.05 * low)
        best = int(np.argmin(cost))
        across, up = level[best, 0], rise[best, 0]
    up = max(up, 0.0)
    tilt = math.degrees(math.atan2(across, up)) if across or up else 0.0
    if final_phase:
        tilt = float(np.clip(tilt, -20, 20))
    throttle = math.hypot(across, up) / limit
    return float(np.clip(throttle, vehicle.min_throttle, 1.0)), tilt


def _verdict(state, vehicle):
    """Plain outcome of a touchdown."""
    slope = ground_slope_deg(state.downrange_m)
    down, side = -state.vertical_m_s, abs(state.horizontal_m_s)
    lean = abs(state.tilt_deg + slope)
    checks = [
        ("Vertical speed", down, SAFE_VERTICAL_M_S, "m/s", "You came down too fast."),
        ("Sideways speed", side, SAFE_HORIZONTAL_M_S, "m/s", "You were still sliding sideways."),
        ("Lean against the ground", lean, SAFE_TILT_DEG, "°", "The lander was not upright."),
        ("Slope of the ground", abs(slope), SAFE_SLOPE_DEG, "°", "The ground there is too steep."),
    ]
    worst = max(value / limit for _, value, limit, _, _ in checks)
    outcome = "landed" if worst <= 1 else "damaged" if worst <= 1.8 else "crashed"
    return {
        "outcome": outcome,
        "checks": [
            {
                "label": label,
                "value": round(value, 2),
                "limit": limit,
                "unit": unit,
                "passed": value <= limit,
                "advice": advice,
            }
            for label, value, limit, unit, advice in checks
        ],
        "distance_from_site_m": round(abs(state.downrange_m), 1),
        "on_site": abs(state.downrange_m) <= SITE_HALF_WIDTH_M,
        "fuel_left_kg": round(max(state.mass_kg - vehicle.dry_mass_kg, 0.0), 2),
        "elapsed_s": round(state.elapsed_s, 2),
    }


def _validate(state, vehicle, throttle, turn, seconds):
    values = (*asdict(state).values(), throttle, turn, seconds)
    if not all(math.isfinite(value) for value in values):
        raise ValidationError("Simulator inputs must be finite numbers.")
    if not 0 <= throttle <= 1 or not -1 <= turn <= 1:
        raise ValidationError("Throttle must be 0 to 1 and turning -1 to 1.")
    if not 0 < seconds <= MAX_SECONDS:
        raise ValidationError(f"One call covers more than 0 and at most {MAX_SECONDS:g} seconds.")
    if not vehicle.dry_mass_kg <= state.mass_kg <= vehicle.full_mass_kg:
        raise ValidationError("The mass must lie between the empty and the full lander.")
    if (
        abs(state.downrange_m) > 1_000_000
        or not -500 <= state.height_m <= CEILING_M
        or max(abs(state.horizontal_m_s), abs(state.vertical_m_s)) > 3000
    ):
        raise ValidationError("The lander is outside the area the simulator covers.")


def _state(x, r, u, w, m, tilt, elapsed):
    return FlightState(x * 1000, (r - MOON_RADIUS_KM) * 1000, u * 1000, w * 1000, tilt, m, elapsed)


def fly(state: FlightState, vehicle: Vehicle, throttle=0.0, turn=0.0, seconds=0.2, autopilot=False):
    """Fly ``seconds`` ahead. Returns recorded states, throttle used, final state and verdict."""
    _validate(state, vehicle, throttle, turn, seconds)
    exhaust = vehicle.isp_s * STANDARD_GRAVITY_KM_S2
    x, r = state.downrange_m / 1000, MOON_RADIUS_KM + state.height_m / 1000
    u, w = state.horizontal_m_s / 1000, state.vertical_m_s / 1000
    m, tilt, elapsed = state.mass_kg, state.tilt_deg, state.elapsed_s
    steps = max(1, round(seconds / STEP_S))
    h = seconds / steps
    every = max(1, round(RECORD_S / h))
    refresh = max(1, round(GUIDANCE_PERIOD_S / h))
    if turn == 0 and not autopilot:
        wanted = tilt
    track, verdict, status = [], None, "flying"
    if 0 < throttle < vehicle.min_throttle:
        throttle = vehicle.min_throttle
    for i in range(steps):
        now = _state(x, r, u, w, m, tilt, elapsed)
        if i % every == 0:
            track.append((now, throttle if m > vehicle.dry_mass_kg else 0.0))
        if autopilot and i % refresh == 0:
            throttle, wanted = _autopilot(now, vehicle)
        largest = TURN_RATE_DEG_S * h
        change = float(np.clip(wanted - tilt, -largest, largest)) if autopilot else turn * largest
        following = float(np.clip(tilt + change, -120.0, 120.0))
        thrust = throttle * vehicle.max_thrust_n / 1000 if m > vehicle.dry_mass_kg else 0.0
        # The last drop: burn for only part of a step.
        thrust = min(thrust, (m - vehicle.dry_mass_kg) * exhaust / h)
        before = (x, r, u, w, m)
        after = _advance(*before, thrust, math.radians(tilt), math.radians(following), exhaust, h)
        gap0 = (before[1] - MOON_RADIUS_KM) * 1000 - float(ground_height_m(before[0] * 1000))
        gap1 = (after[1] - MOON_RADIUS_KM) * 1000 - float(ground_height_m(after[0] * 1000))
        if gap1 <= 0:
            part = gap0 / (gap0 - gap1) if gap0 > gap1 else 0.0
            part = min(max(part, 0.0), 1.0)
            x, r, u, w, m = (a + part * (b - a) for a, b in zip(before, after, strict=True))
            tilt, elapsed = tilt + part * (following - tilt), elapsed + part * h
            final = _state(x, r, u, w, m, tilt, elapsed)
            verdict = _verdict(final, vehicle)
            status = verdict["outcome"]
            break
        x, r, u, w, m = after
        m = max(m, vehicle.dry_mass_kg)
        tilt, elapsed = following, elapsed + h
        if (r - MOON_RADIUS_KM) * 1000 > CEILING_M:
            status = "away"
            break
    final = _state(x, r, u, w, m, tilt, elapsed)
    track.append((final, throttle if m > vehicle.dry_mass_kg else 0.0))
    return track, final, status, verdict


@lru_cache(maxsize=len(_STARTS) * len(VEHICLES))
def autopilot_flight(scenario, vehicle_name):
    """The whole automatic landing, used as the example to compare with."""
    vehicle = vehicle_named(vehicle_name)
    state = starting_state(scenario, vehicle_name)
    first, status, verdict, track = state, "flying", None, []
    while status == "flying" and state.elapsed_s < 1500:
        part, state, status, verdict = fly(state, vehicle, seconds=MAX_SECONDS, autopilot=True)
        track.extend(item for item, _ in part[:: 5 if scenario != "orbit" else 20])
    track.append(state)
    return {
        "status": status,
        "verdict": verdict,
        "fuel_used_kg": round(first.mass_kg - state.mass_kg, 2),
        "path": {
            "downrange_m": [round(item.downrange_m, 1) for item in track],
            "height_m": [round(item.height_m, 1) for item in track],
        },
    }


def _rounded(state):
    return {name: round(value, 6) for name, value in asdict(state).items()}


def prepare_landing(scenario: str = "final", vehicle: str = "robotic") -> dict:
    """Everything the pilot needs before the first step: start, ground, limits and an example."""
    lander = vehicle_named(vehicle)
    state = starting_state(scenario, vehicle)
    # Fine near the site, and still fine enough for every wave of the ground out to 20 km, so the
    # drawn ground is the ground the ship would touch. Beyond that the ship is kilometres up.
    near = np.arange(-3000.0, 3000.1, 4.0)
    far = np.concatenate(
        [
            np.arange(3012.0, 7000.0, 12.0),
            np.arange(7000.0, 20_000.0, 20.0),
            np.geomspace(20_000.0, 700_000.0, 200),
        ]
    )
    x = np.concatenate([-far[::-1], near, far])
    return {
        "scenario": scenario,
        "vehicle": vehicle,
        "state": _rounded(state),
        "lander": asdict(lander)
        | {
            "fuel_kg": round(state.mass_kg - lander.dry_mass_kg, 3),
            "turn_rate_deg_s": TURN_RATE_DEG_S,
            "surface_gravity_m_s2": round(MOON_MU / MOON_RADIUS_KM**2 * 1000, 4),
        },
        "ground": {
            "downrange_m": np.round(x, 1).tolist(),
            "height_m": np.round(ground_height_m(x), 2).tolist(),
            "site_half_width_m": SITE_HALF_WIDTH_M,
        },
        "limits": {
            "vertical_m_s": SAFE_VERTICAL_M_S,
            "horizontal_m_s": SAFE_HORIZONTAL_M_S,
            "tilt_deg": SAFE_TILT_DEG,
            "slope_deg": SAFE_SLOPE_DEG,
        },
        "example": autopilot_flight(scenario, vehicle),
        "frame": "Vertical plane over a round, non-rotating Moon of radius 1737.4 km.",
        "notices": [
            "The ground is invented. Gravity, fuel use and engine limits follow real equations.",
            "The lander moves in one plane and small jets hold the turning rate you ask for.",
        ],
    }


def step_landing(
    state: FlightState,
    vehicle: str = "robotic",
    throttle: float = 0.0,
    turn: float = 0.0,
    seconds: float = 0.2,
    autopilot: bool = False,
) -> dict:
    """The next short stretch of flight for the given state and controls."""
    lander = vehicle_named(vehicle)
    track, final, status, verdict = fly(state, lander, throttle, turn, seconds, autopilot)
    return {
        "state": _rounded(final),
        "status": status,
        "verdict": verdict,
        "track": [_rounded(item) | {"throttle": round(used, 4)} for item, used in track],
        "fuel_kg": round(max(final.mass_kg - lander.dry_mass_kg, 0.0), 3),
    }

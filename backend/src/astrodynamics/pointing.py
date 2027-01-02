"""Turning a satellite from picture to picture with reaction wheels.

Body and wheels
---------------
A rigid box with uniform mass, plus thin panels to the left and right. One wheel per axis. The
body turns when a wheel is pushed the other way, so the total angular momentum changes only by
torques from outside::

    I * dw/dt = u + d - w x (I * w + h),     dh/dt = -u

``w`` is the turning rate and ``h`` the momentum of the wheels, both in body axes, ``u`` the torque
of the motors on the body and ``d`` a steady torque from outside.

Axes: x forward along the flight, y left, z up. The camera looks along -z. The local axes turn once
per lap about y. Attitudes are quaternions (scalar first) from body to inertial axes.

Plan and control
----------------
* Pictures lie left and right of the path, one after the other. After each picture the planner takes
  the next one it can reach in time, and skips the others.
* Each turn is planned as speeding up, coasting and braking about x, with 85 % of the torque and
  of the free wheel momentum. The rest is left for control.
* Ten times a second the controller reads the attitude, with noise, and corrects error and rate.
  Its command takes effect one step later.
* A command is cut so that no wheel goes past its room before the next one arrives. Since
  ``dh/dt = -u``, a wheel that holds ``h`` allows ``(h - room) / step <= u <= (h + room) / step``.

Units: kg, m, N m, N m s, rad and s inside; degrees where a name says so.
"""

from dataclasses import dataclass, replace
from functools import lru_cache
from math import cos, isfinite, pi, radians, sin, sqrt

import numpy as np

from astrodynamics.earth_labs import EARTH_MU, EARTH_RADIUS
from astrodynamics.exceptions import ValidationError

CONTROL_STEP_S = 0.1
STEPS_PER_CONTROL = 2
USED_SHARE = 0.85  # part of torque and momentum that the plan may use
PICTURE_S = 3.0
ARCSEC = pi / 180 / 3600
STRENGTHS_HZ = (0.01, 0.015, 0.02, 0.03, 0.05, 0.08, 0.12, 0.2, 0.3, 0.5, 0.8, 1.2, 1.8)


@dataclass(frozen=True)
class PointingDesign:
    mass_kg: float = 120.0
    width_m: float = 0.8
    height_m: float = 1.0
    panel_mass_kg: float = 8.0
    panel_span_m: float = 4.0
    wheel_torque_nm: float = 0.2
    wheel_momentum_nms: float = 4.0
    wheel_fill_percent: float = 0.0
    turn_deg: float = 60.0
    interval_s: float = 45.0
    pictures: int = 6
    altitude_km: float = 510.0
    strength_hz: float = 0.08
    damping: float = 0.8
    model_error_percent: float = 5.0
    noise_arcsec: float = 10.0
    outside_torque_nm: float = 1e-4
    error_limit_deg: float = 0.05
    seed: int = 1

    def validate(self) -> None:
        for name, value, low, high in (
            ("Mass (kg)", self.mass_kg, 1, 20_000),
            ("Width (m)", self.width_m, 0.1, 10),
            ("Height (m)", self.height_m, 0.1, 15),
            ("Mass of the panels (kg)", self.panel_mass_kg, 0, 2000),
            ("Span of the panels (m)", self.panel_span_m, 0, 60),
            ("Wheel torque (N m)", self.wheel_torque_nm, 1e-5, 1000),
            ("Wheel momentum (N m s)", self.wheel_momentum_nms, 1e-4, 10_000),
            ("Wheel fill (%)", self.wheel_fill_percent, 0, 95),
            ("Turn (deg)", self.turn_deg, 0.5, 120),
            ("Time between pictures (s)", self.interval_s, 5, 300),
            ("Pictures", self.pictures, 1, 10),
            ("Height of the orbit (km)", self.altitude_km, 200, 2000),
            ("Control strength (Hz)", self.strength_hz, 0.005, 3),
            ("Damping", self.damping, 0.05, 3),
            ("Model error (%)", self.model_error_percent, -40, 40),
            ("Sensor noise (arcsec)", self.noise_arcsec, 0, 3600),
            ("Outside torque (N m)", self.outside_torque_nm, 0, 10),
            ("Allowed error (deg)", self.error_limit_deg, 0.0001, 10),
        ):
            if not isfinite(value) or not low <= value <= high:
                raise ValidationError(f"{name} must be between {low:g} and {high:g}.")
        if self.panel_mass_kg > 0 and self.panel_span_m < self.width_m:
            raise ValidationError("The panels must span more than the width of the body.")
        if self.panel_mass_kg >= self.mass_kg:
            raise ValidationError("The panels are part of the mass and must weigh less than it.")
        if self.interval_s * self.pictures > 1200:
            raise ValidationError("Follow the satellite for at most 20 minutes.")

    @property
    def inertia(self) -> tuple[float, float, float]:
        """Principal moments about x, y and z, kg m^2. The panels are two thin plates."""
        body = self.mass_kg - self.panel_mass_kg
        across, tall = self.width_m**2, self.height_m**2
        ix = iz = 0.0
        if self.panel_mass_kg > 0:
            # Two plates from the edge of the body to the full span, spread along y.
            inner, outer = self.width_m / 2, self.panel_span_m / 2
            ix = iz = self.panel_mass_kg * (inner**2 + inner * outer + outer**2) / 3
        chord = self.panel_mass_kg * across / 12
        return (
            body * (across + tall) / 12 + ix,
            body * (across + tall) / 12 + chord,
            body * (across + across) / 12 + iz + chord,
        )

    @property
    def lap_rate(self) -> float:
        return sqrt(EARTH_MU / (EARTH_RADIUS + self.altitude_km) ** 3)


def turn_time_s(inertia: float, angle_rad: float, torque: float, momentum: float) -> float:
    """Shortest rest-to-rest turn about one axis with these limits."""
    peak = sqrt(angle_rad * torque / inertia)
    if inertia * peak <= momentum:
        return 2 * sqrt(angle_rad * inertia / torque)
    return angle_rad * inertia / momentum + momentum / torque


def wheels_for_turn(inertia: float, angle_rad: float, seconds: float) -> tuple[float, float]:
    """Smallest torque and momentum for a turn without coasting: half speeding up, half braking."""
    return 4 * inertia * angle_rad / seconds**2, 2 * inertia * angle_rad / seconds


@dataclass(frozen=True)
class Turn:
    """Planned angle about x: at rest before ``start_s`` and after ``end_s``."""

    start_s: float
    start_rad: float
    end_rad: float
    acceleration: float
    rate: float

    @property
    def ramp_s(self) -> float:
        return self.rate / self.acceleration

    @property
    def seconds(self) -> float:
        distance = abs(self.end_rad - self.start_rad)
        return distance / self.rate + self.ramp_s if distance > 0 else 0.0

    @property
    def end_s(self) -> float:
        return self.start_s + self.seconds

    def at(self, t: float) -> tuple[float, float, float]:
        """Angle, rate and acceleration at a time."""
        sign = 1.0 if self.end_rad >= self.start_rad else -1.0
        past, total, ramp = t - self.start_s, self.seconds, self.ramp_s
        if past <= 0:
            return self.start_rad, 0.0, 0.0
        if past >= total:
            return self.end_rad, 0.0, 0.0
        if past < ramp:
            a = self.acceleration
            return self.start_rad + sign * a * past**2 / 2, sign * a * past, sign * a
        if past <= total - ramp:
            covered = self.rate * (past - ramp / 2)
            return self.start_rad + sign * covered, sign * self.rate, 0.0
        left, a = total - past, self.acceleration
        return self.end_rad - sign * a * left**2 / 2, sign * a * left, -sign * a


def plan_turn(design: PointingDesign, start_s: float, start: float, end: float) -> Turn:
    inertia = design.inertia[0]
    free = USED_SHARE * design.wheel_momentum_nms * (1 - design.wheel_fill_percent / 100)
    acceleration = USED_SHARE * design.wheel_torque_nm / inertia
    distance = abs(end - start)
    rate = min(sqrt(max(distance, 1e-12) * acceleration), free / inertia)
    return Turn(start_s, start, end, acceleration, rate)


def settling_s(design: PointingDesign) -> float:
    """Time the plan leaves for the last shaking to fade: three time constants.

    With a damping above 1 nothing shakes, but the slower of the two motions creeps back.
    """
    ratio = design.damping
    slowest = ratio if ratio <= 1 else ratio - sqrt(ratio**2 - 1)
    return 3 / (slowest * 2 * pi * design.strength_hz)


def wheels_full_s(design: PointingDesign) -> float | None:
    """Time until the steady outside torque has filled one of the wheels, without turns.

    The body turns once per lap about y. So the momentum of the x and z wheels changes places
    between them and the torque on those axes cancels over a lap. Only the y wheel keeps filling.
    """
    push, full = design.outside_torque_nm / sqrt(3), design.wheel_momentum_nms
    if push <= 0:
        return None
    swing = push / design.lap_rate
    start = design.wheel_fill_percent / 100 * full + swing
    angle = np.linspace(0, 2 * pi, 3601)
    x = -swing + start * np.cos(angle) + swing * np.sin(angle)
    z = swing + start * np.sin(angle) - swing * np.cos(angle)
    over = np.flatnonzero(np.maximum(np.abs(x), np.abs(z)) >= full)
    first = angle[over[0]] / design.lap_rate if len(over) else float("inf")
    return float(min(first, full / push))


def make_plan(design: PointingDesign) -> tuple[list[dict], list[Turn]]:
    """Targets at fixed times, and the turns to those that can be reached."""
    half = radians(design.turn_deg) / 2
    targets = [
        {"time_s": (i + 1) * design.interval_s, "angle_rad": half if i % 2 == 0 else -half}
        for i in range(design.pictures)
    ]
    turns, angle, free = [], 0.0, 0.0
    for target in targets:
        turn = plan_turn(design, free, angle, target["angle_rad"])
        target["needed_s"] = turn.seconds + settling_s(design)
        target["given_s"] = target["time_s"] - PICTURE_S / 2 - free
        target["planned"] = target["needed_s"] <= target["given_s"] + 1e-9
        if target["planned"]:
            turns.append(turn)
            angle, free = target["angle_rad"], target["time_s"] + PICTURE_S / 2
    return targets, turns


def rotate(q, v):
    """Vector from body to inertial axes."""
    w, x, y, z = q
    a, b, c = v
    tx, ty, tz = 2 * (y * c - z * b), 2 * (z * a - x * c), 2 * (x * b - y * a)
    return (
        a + w * tx + y * tz - z * ty,
        b + w * ty + z * tx - x * tz,
        c + w * tz + x * ty - y * tx,
    )


def multiply(p, q):
    a, b, c, d = p
    e, f, g, h = q
    return (
        a * e - b * f - c * g - d * h,
        a * f + b * e + c * h - d * g,
        a * g - b * h + c * e + d * f,
        a * h + b * g - c * f + d * e,
    )


def advance(state, inertia, torque, outside, step: float):
    """One RK4 step of quaternion, body rate and wheel momentum with constant torques (body)."""
    i1, i2, i3 = inertia
    u1, u2, u3 = torque
    o1, o2, o3 = outside

    def slope(s):
        w, x, y, z, a, b, c, h1, h2, h3 = s
        m1, m2, m3 = i1 * a + h1, i2 * b + h2, i3 * c + h3
        return (
            (-x * a - y * b - z * c) / 2,
            (w * a + y * c - z * b) / 2,
            (w * b + z * a - x * c) / 2,
            (w * c + x * b - y * a) / 2,
            (u1 + o1 - (b * m3 - c * m2)) / i1,
            (u2 + o2 - (c * m1 - a * m3)) / i2,
            (u3 + o3 - (a * m2 - b * m1)) / i3,
            -u1,
            -u2,
            -u3,
        )

    k1 = slope(state)
    k2 = slope([v + step / 2 * k for v, k in zip(state, k1, strict=True)])
    k3 = slope([v + step / 2 * k for v, k in zip(state, k2, strict=True)])
    k4 = slope([v + step * k for v, k in zip(state, k3, strict=True)])
    new = [
        v + step / 6 * (a + 2 * b + 2 * c + d)
        for v, a, b, c, d in zip(state, k1, k2, k3, k4, strict=True)
    ]
    size = sqrt(new[0] ** 2 + new[1] ** 2 + new[2] ** 2 + new[3] ** 2)
    return [new[0] / size, new[1] / size, new[2] / size, new[3] / size, *new[4:]]


def _reference(t: float, turns: list[Turn], lap_rate: float):
    """Planned attitude, body rate and its change: the local axes, rolled by the plan."""
    angle = rate = change = 0.0
    for turn in turns:
        if t < turn.start_s:
            break
        angle, rate, change = turn.at(t)
    c, s = cos(angle), sin(angle)
    lap = lap_rate * t / 2
    q = multiply((cos(lap), 0.0, sin(lap), 0.0), (cos(angle / 2), sin(angle / 2), 0.0, 0.0))
    # The lap rate points along local y. In body axes it is (0, c, -s) times the rate.
    omega = (rate, lap_rate * c, -lap_rate * s)
    alpha = (change, -lap_rate * s * rate, -lap_rate * c * rate)
    return q, omega, alpha, angle


def simulate(design: PointingDesign, turns: list[Turn], duration_s: float) -> dict:
    """Fly the plan. All histories are at the control times."""
    true = design.inertia
    known = [value * (1 + design.model_error_percent / 100) for value in true]
    natural = 2 * pi * design.strength_hz
    gain_p = [value * natural**2 for value in known]
    gain_d = [2 * design.damping * natural * value for value in known]
    noise = np.random.default_rng(design.seed).standard_normal(
        (int(duration_s / CONTROL_STEP_S) + 2, 6)
    )
    sigma = design.noise_arcsec * ARCSEC
    # A rate from two noisy angles, smoothed over about one second.
    noise = (noise * np.array([sigma] * 3 + [sigma] * 3)).tolist()
    limit, full = design.wheel_torque_nm, design.wheel_momentum_nms
    push = design.outside_torque_nm / sqrt(3)
    start = design.wheel_fill_percent / 100 * full
    q, omega, _, _ = _reference(0.0, turns, design.lap_rate)
    state = [*q, *omega, start, 0.0, 0.0]
    command = (0.0, 0.0, 0.0)
    count = round(duration_s / CONTROL_STEP_S)
    rows = []
    step = CONTROL_STEP_S / STEPS_PER_CONTROL
    for index in range(count + 1):
        t = index * CONTROL_STEP_S
        q, omega, alpha, planned = _reference(t, turns, design.lap_rate)
        w, x, y, z = q
        off = multiply((w, -x, -y, -z), state[:4])
        sign = 2.0 if off[0] >= 0 else -2.0
        error = [sign * value for value in off[1:]]
        rate = [state[4 + axis] - omega[axis] for axis in range(3)]
        rows.append((t, *state, *error, planned, *command))
        wanted = []
        for axis in range(3):
            seen = error[axis] + noise[index][axis]
            seen_rate = rate[axis] + noise[index][3 + axis]
            value = known[axis] * alpha[axis] - gain_p[axis] * seen - gain_d[axis] * seen_rate
            # Cancel the turning of the wheels' own momentum, which the wheels report.
            j, k = (axis + 1) % 3, (axis + 2) % 3
            value += omega[j] * state[7 + k] - omega[k] * state[7 + j]
            # What the wheel will hold when this command starts, and the room that is left then.
            stored = state[7 + axis] - command[axis] * CONTROL_STEP_S
            lowest = max(-limit, (stored - full) / CONTROL_STEP_S)
            highest = min(limit, (stored + full) / CONTROL_STEP_S)
            wanted.append(max(lowest, min(highest, value)))
        for _ in range(STEPS_PER_CONTROL):
            state = advance(state, true, command, (push, push, push), step)
        command = tuple(wanted)
    data = np.array(rows)
    return {
        "time_s": data[:, 0],
        "quaternion": data[:, 1:5],
        "rate": data[:, 5:8],
        "wheels": data[:, 8:11],
        "error_rad": np.linalg.norm(data[:, 11:14], axis=1),
        "planned_rad": data[:, 14],
        "torque": data[:, 15:18],
    }


def _judge(design: PointingDesign, targets: list[dict], flight: dict) -> list[dict]:
    result = []
    for number, target in enumerate(targets):
        near = np.abs(flight["time_s"] - target["time_s"]) <= PICTURE_S / 2 + 1e-9
        worst = float(np.degrees(flight["error_rad"][near].max()))
        state = "skipped"
        if target["planned"]:
            state = "taken" if worst <= design.error_limit_deg else "blurred"
        result.append(
            {
                "number": number + 1,
                "time_s": round(target["time_s"], 2),
                "angle_deg": round(float(np.degrees(target["angle_rad"])), 3),
                "needed_s": round(target["needed_s"], 2),
                "given_s": round(target["given_s"], 2),
                "error_deg": round(worst, 5) if target["planned"] else None,
                "state": state,
            }
        )
    return result


def _strength_study(design: PointingDesign) -> dict:
    """One turn and a rest with other control strengths: when is the error small for good?"""
    half = radians(design.turn_deg) / 2
    turn = plan_turn(design, 0.0, -half, half)
    duration = min(turn.seconds + 60.0, 400.0)
    ready, remaining = [], []
    for strength in STRENGTHS_HZ:
        other = replace(design, strength_hz=strength)
        flight = simulate(other, [turn], duration)
        error = np.degrees(flight["error_rad"])
        above = np.flatnonzero(error > design.error_limit_deg)
        last = 0.0 if not len(above) else float(flight["time_s"][above[-1]])
        settled = last < duration - 5
        # The error can be small while the turn still goes on. Ready means after the turn.
        ready.append(round(max(last, turn.seconds), 1) if settled else None)
        quiet = flight["time_s"] > duration - 10
        remaining.append(round(float(np.sqrt(np.mean(error[quiet] ** 2))), 5))
    return {
        "strength_hz": list(STRENGTHS_HZ),
        "ready_s": ready,
        "remaining_error_deg": remaining,
        "turn_s": round(turn.seconds, 2),
    }


def _matrix(q) -> list[list[float]]:
    """Body axes as rows, in the axes the quaternion refers to."""
    return [list(rotate(q, axis)) for axis in ((1, 0, 0), (0, 1, 0), (0, 0, 1))]


@lru_cache(maxsize=32)
def analyze_pointing(design: PointingDesign) -> dict:
    """Plan, fly and judge a row of pictures. The result is cached; do not change it."""
    design.validate()
    inertia = design.inertia
    targets, turns = make_plan(design)
    duration = targets[-1]["time_s"] + 5
    flight = simulate(design, turns, duration)
    pictures = _judge(design, targets, flight)

    count = len(flight["time_s"])
    keep = np.unique(np.linspace(0, count - 1, min(count, 601)).round().astype(int))
    poses = []
    for index in keep:
        lap = design.lap_rate * flight["time_s"][index] / 2
        local = multiply((cos(lap), 0.0, -sin(lap), 0.0), flight["quaternion"][index])
        poses.append(np.round(_matrix(local), 5).tolist())

    # Ground points that the camera must see, in the local axes at the moment of the picture.
    radius = EARTH_RADIUS + design.altitude_km
    for picture, target in zip(pictures, targets, strict=True):
        angle = target["angle_rad"]
        reach = radius * cos(angle)
        inside = EARTH_RADIUS**2 - (radius * sin(angle)) ** 2
        if inside < 0:
            raise ValidationError(
                "The camera would look past the edge of the Earth. Use a smaller turn."
            )
        length = reach - sqrt(inside)
        picture["ground_km"] = [
            0.0,
            round(length * sin(angle), 3),
            round(radius - length * cos(angle), 3),
        ]

    angles = np.arange(2, 121, 2.0)
    torque = USED_SHARE * design.wheel_torque_nm
    free = USED_SHARE * design.wheel_momentum_nms * (1 - design.wheel_fill_percent / 100)
    settle = settling_s(design)
    times = [turn_time_s(inertia[0], radians(a), torque, free) for a in angles]
    turn = turn_time_s(inertia[0], radians(design.turn_deg), torque, free)
    peak_rate = min(sqrt(radians(design.turn_deg) * torque / inertia[0]), free / inertia[0])
    need_torque, need_momentum = wheels_for_turn(
        inertia[0],
        radians(design.turn_deg),
        max(design.interval_s - PICTURE_S - settle, 0.1),
    )
    full_s = wheels_full_s(design)
    fill = np.abs(flight["wheels"]).max(axis=1) / design.wheel_momentum_nms * 100
    taken = [item for item in pictures if item["state"] == "taken"]
    return {
        "pictures": pictures,
        "summary": {
            "taken": len(taken),
            "blurred": sum(item["state"] == "blurred" for item in pictures),
            "skipped": sum(item["state"] == "skipped" for item in pictures),
            "turn_s": round(turn, 2),
            "settle_s": round(settle, 2),
            "ready_s": round(turn + settle, 2),
            "given_s": round(design.interval_s - PICTURE_S, 2),
            "peak_rate_deg_s": round(float(np.degrees(peak_rate)), 3),
            "coasts": bool(
                inertia[0] * sqrt(radians(design.turn_deg) * torque / inertia[0]) > free
            ),
            "largest_fill_percent": round(float(fill.max()), 1),
            "torque_needed_nm": round(need_torque / USED_SHARE, 5),
            "momentum_needed_nms": round(
                need_momentum / USED_SHARE / (1 - design.wheel_fill_percent / 100), 4
            ),
            "wheels_full_h": None if full_s is None else round(full_s / 3600, 2),
        },
        "inertia_kg_m2": [round(value, 3) for value in inertia],
        "flight": {
            "time_s": np.round(flight["time_s"][keep], 2).tolist(),
            "pose": poses,
            "angle_deg": np.round(np.degrees(flight["planned_rad"][keep]), 3).tolist(),
            "error_deg": np.round(np.degrees(flight["error_rad"][keep]), 5).tolist(),
            "rate_deg_s": np.round(
                np.degrees(np.linalg.norm(flight["rate"][keep], axis=1)), 4
            ).tolist(),
            "wheel_percent": np.round(
                flight["wheels"][keep] / design.wheel_momentum_nms * 100, 2
            ).tolist(),
            "torque_percent": np.round(
                np.abs(flight["torque"][keep]).max(axis=1) / design.wheel_torque_nm * 100, 1
            ).tolist(),
        },
        "angles": {
            "turn_deg": angles.tolist(),
            "ready_s": [round(value + settle, 2) for value in times],
        },
        "strength": _strength_study(design),
        "lap_rate_rad_s": design.lap_rate,
        "orbit_radius_km": radius,
        "earth_radius_km": EARTH_RADIUS,
        "frame": (
            "Local axes at the satellite: x forward, y left, z up. They turn once per lap. "
            "The dynamics run in inertial axes."
        ),
        "notices": [
            "The satellite is one rigid piece. Real panels bend and swing after a turn.",
            "The body is a box of even density. Give the panels' mass and span to include them.",
            "Sensor noise is random, with a fixed start value, so results repeat.",
            "The torque from outside is one steady number that you choose.",
            "Targets lie at equal times, left and right of the path in turn.",
        ],
    }

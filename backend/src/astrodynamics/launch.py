"""A two-stage rocket from the ground toward orbit, steered only by one small tilt.

Flight
------
1. Straight up until the pitch-over begins.
2. For ten seconds the rocket leans over by the chosen angle.
3. From then on it points along its own motion through the air. Gravity bends the path by itself.
   This is called a gravity turn.
4. The lower stage runs empty and is dropped. After a short pause the upper stage goes on in the
   same way. It stops when the rocket is as fast as a circular orbit at its height needs, or when
   it is empty. Then the rocket coasts on a Kepler orbit.

Model
-----
* Motion in one plane over a spherical Earth, launched straight east. The ground and the air move
  east with ``w = w_Earth·cos(latitude)``. Gravity is that of a point mass.
* Drag ``½·d·v²·C_D·A`` with the standard air of ``air.py`` and one constant drag coefficient.
* The lower engine gains thrust as the air gets thinner: ``T = T_vac - (T_vac - T_sea)·p/p0``.
  Its propellant flow is constant. The upper engine works in vacuum.
* No throttling, no wind, no lift, no limit on the load. Real rockets steer all the way.

Units: km, km/s, s, kg, N and rad inside; m/s, kPa and degrees where a name says so.
"""

from dataclasses import dataclass, field
from functools import lru_cache

import numpy as np

from astrodynamics.air import air_density, air_pressure
from astrodynamics.earth_labs import EARTH_MU, EARTH_OMEGA, EARTH_RADIUS
from astrodynamics.exceptions import ValidationError
from astrodynamics.kepler import propagate_universal

STANDARD_GRAVITY = 9.80665  # m/s²
SEA_LEVEL_PA = 101325.0
LEAN_S = 10.0  # duration of the pitch-over
SEPARATION_S = 4.0  # pause between the stages
STEP_S = 0.25
SAFE_PERIGEE_KM = 150.0  # below this the air brings a rocket down within a day
LAP_PERIGEE_KM = 100.0  # below this the air stops it on the first lap
SCAN_DEG = np.linspace(0, 30, 301)
PEAKS = 4  # hills of the scan that are looked at closely
_GRID_KM = np.arange(0, 150.01, 0.05)
_DENSITY = np.log(air_density(_GRID_KM))
_PRESSURE = air_pressure(_GRID_KM)


@dataclass(frozen=True)
class Stage:
    """Thrust is at sea level for a lower stage with ``isp_sea_s`` and in vacuum otherwise."""

    propellant_kg: float
    dry_kg: float
    thrust_n: float
    isp_vacuum_s: float
    isp_sea_s: float | None = None
    # Some rockets switch off engines early: from this time on only this share pushes.
    reduced_after_s: float | None = None
    reduced_share: float = 1.0

    @property
    def vacuum_thrust_n(self) -> float:
        if self.isp_sea_s is None:
            return self.thrust_n
        return self.thrust_n * self.isp_vacuum_s / self.isp_sea_s

    @property
    def flow_kg_s(self) -> float:
        return self.vacuum_thrust_n / (STANDARD_GRAVITY * self.isp_vacuum_s)

    @property
    def burn_s(self) -> float:
        full = self.propellant_kg / self.flow_kg_s
        if self.reduced_after_s is None or self.reduced_after_s >= full:
            return full
        left = self.propellant_kg - self.flow_kg_s * self.reduced_after_s
        return self.reduced_after_s + left / (self.flow_kg_s * self.reduced_share)

    def used_kg(self, seconds: float) -> float:
        if self.reduced_after_s is None or seconds <= self.reduced_after_s:
            return self.flow_kg_s * seconds
        later = (seconds - self.reduced_after_s) * self.reduced_share
        return self.flow_kg_s * (self.reduced_after_s + later)

    def share(self, seconds: float) -> float:
        late = self.reduced_after_s is not None and seconds > self.reduced_after_s
        return self.reduced_share if late else 1.0


# Masses and thrusts of Falcon 9 Block 5 as published, used without the landing equipment's work.
LOWER = Stage(410_900, 22_200, 7_607_000, 311, 282)
UPPER = Stage(107_500, 4_000, 934_000, 348)


@dataclass(frozen=True)
class LaunchDesign:
    """The rocket, its site, and the lean: when it begins and by how much."""

    lower: Stage = field(default=LOWER)
    upper: Stage = field(default=UPPER)
    payload_kg: float = 15_000.0
    width_m: float = 3.7
    drag_coefficient: float = 0.3
    latitude_deg: float = 28.5
    longitude_deg: float = -80.6
    lean_start_s: float = 10.0
    lean_deg: float = 2.5
    other_deg: float = 0.0

    def validate(self) -> None:
        numbers = [
            self.payload_kg,
            self.width_m,
            self.drag_coefficient,
            self.latitude_deg,
            self.longitude_deg,
            self.lean_start_s,
            self.lean_deg,
            self.other_deg,
        ]
        for stage in (self.lower, self.upper):
            numbers += [stage.propellant_kg, stage.dry_kg, stage.thrust_n, stage.isp_vacuum_s]
        if self.lower.isp_sea_s is not None:
            numbers.append(self.lower.isp_sea_s)
        if not np.all(np.isfinite(numbers)):
            raise ValidationError("Launch inputs must be finite numbers.")
        checks = (
            (0 <= self.payload_kg <= 1e6, "Payload must be 0 to 1000000 kg."),
            (0.2 <= self.width_m <= 20, "Rocket width must be 0.2 to 20 m."),
            (0 <= self.drag_coefficient <= 2, "Drag coefficient must be 0 to 2."),
            (-90 <= self.latitude_deg <= 90, "Latitude must be -90 to 90°."),
            (-180 <= self.longitude_deg <= 180, "Longitude must be -180 to 180°."),
            (3 <= self.lean_start_s <= 60, "The lean must begin 3 to 60 s after lift-off."),
            (
                0 <= self.lean_deg <= 30 and 0 <= self.other_deg <= 30,
                "The lean must be 0 to 30°.",
            ),
        )
        for passed, message in checks:
            if not passed:
                raise ValidationError(message)
        for name, stage in (("lower", self.lower), ("upper", self.upper)):
            if not (
                1 <= stage.propellant_kg <= 1e7
                and 1 <= stage.dry_kg <= 1e6
                and 100 <= stage.thrust_n <= 1e8
                and 100 <= stage.isp_vacuum_s <= 500
                and (stage.isp_sea_s is None or 50 <= stage.isp_sea_s <= stage.isp_vacuum_s)
            ):
                raise ValidationError(
                    f"The {name} stage needs propellant, dry mass, thrust and a specific impulse "
                    "of 100 to 500 s, at sea level not above the vacuum value."
                )
            if not 20 <= stage.burn_s <= 1500:
                raise ValidationError(
                    f"The {name} stage would burn for {stage.burn_s:.0f} s. Give 20 to 1500 s."
                )
        if self.lean_start_s + LEAN_S >= self.lower.burn_s:
            raise ValidationError("The lean must end before the lower stage is empty.")
        ratio = self.lower.thrust_n / (self.mass_kg * STANDARD_GRAVITY)
        if ratio < 1.05:
            raise ValidationError(
                f"The engines push only {ratio:.2f} times the weight. The rocket stays on the pad."
            )
        if ratio > 6:
            raise ValidationError("Thrust must be below 6 times the weight at lift-off.")

    @property
    def mass_kg(self) -> float:
        lower, upper = self.lower, self.upper
        stages = lower.propellant_kg + lower.dry_kg + upper.propellant_kg + upper.dry_kg
        return stages + self.payload_kg

    @property
    def ideal_m_s(self) -> tuple[float, float]:
        """Rocket equation for both stages in vacuum. The empty lower stage is dropped once."""
        lower, upper = self.lower, self.upper
        start = self.mass_kg
        above = upper.propellant_kg + upper.dry_kg + self.payload_kg
        first = lower.isp_vacuum_s * np.log(start / (start - lower.propellant_kg))
        second = upper.isp_vacuum_s * np.log(above / (above - upper.propellant_kg))
        return float(STANDARD_GRAVITY * first), float(STANDARD_GRAVITY * second)


def fly(design: LaunchDesign, leans_deg, *, gravity=True, air=True, spin=True, cutoff=True,
        until_s: float | None = None, step_s: float = STEP_S) -> dict:  # fmt: skip
    """Fly the same rocket with several leans at once, up to engine stop.

    Arrays have the shape (samples, leans). ``angle_rad`` is measured from the launch site at
    lift-off in inertial space, ``up`` and ``east`` are the inertial speeds in km/s. ``budget``
    holds the four integrals in m/s that turn the rocket equation into the speed over the ground.
    """
    leans = np.atleast_1d(np.asarray(leans_deg, dtype=float))
    count = len(leans)
    lower, upper = design.lower, design.upper
    lean = np.radians(leans)
    area = np.pi / 4 * design.width_m**2
    w = EARTH_OMEGA * np.cos(np.radians(design.latitude_deg)) if spin else 0.0
    mu = EARTH_MU if gravity else 0.0
    start_mass = design.mass_kg
    above = upper.propellant_kg + upper.dry_kg + design.payload_kg
    empty = lower.burn_s
    ignition = empty + SEPARATION_S
    end = ignition + upper.burn_s

    def forces(t, y, on, phase):
        r, _, up, east = y[:4]
        height = r - EARTH_RADIUS
        ground = east - w * r
        speed = np.hypot(up, ground)
        safe = np.maximum(speed, 1e-9)
        if phase == "lower":
            mass = start_mass - lower.used_kg(t)
            full = lower.vacuum_thrust_n * lower.share(t)
            loss = (full - lower.thrust_n * lower.share(t)) if lower.isp_sea_s else 0.0
            pressure = np.interp(height, _GRID_KM, _PRESSURE, right=0) if air else 0.0
            thrust = full - loss * pressure / SEA_LEVEL_PA
        elif phase == "coast":
            mass, full, thrust = above, 0.0, np.zeros(count)
        else:
            mass = above - upper.flow_kg_s * (t - ignition)
            full = upper.vacuum_thrust_n * on
            thrust = full
        if t <= design.lean_start_s:
            a, b = np.ones(count), np.zeros(count)
        elif t <= design.lean_start_s + LEAN_S:
            a, b = np.cos(lean), np.sin(lean)
        else:
            a, b = up / safe, ground / safe
        dense = np.where(height < 150, np.exp(np.interp(height, _GRID_KM, _DENSITY)), 0) * air
        dynamic = 0.5 * dense * (speed * 1000) ** 2
        drag = dynamic * design.drag_coefficient * area
        push, brake = thrust / mass / 1000, drag / mass / 1000
        pull = mu / r**2 - (w**2 * r if gravity else 0.0)
        along = (up * a + ground * b) / safe if t > 0 else np.ones(count)
        turn = (east**2 / r, up * east / r) if gravity else (0.0, 0.0)
        return np.stack(
            [
                up,
                east / r,
                push * a - brake * up / safe - mu / r**2 + turn[0],
                push * b - brake * ground / safe - turn[1],
                np.broadcast_to(full / mass, (count,)),
                (full - thrust) / mass * np.ones(count),
                pull * up / safe * 1000,
                brake * 1000,
                push * (1 - along) * 1000,
            ]
        ), dynamic

    y = np.zeros((9, count))
    y[0], y[3] = EARTH_RADIUS, w * EARTH_RADIUS
    marks = [0.0, design.lean_start_s, design.lean_start_s + LEAN_S, empty, ignition, end]
    if until_s is not None:
        marks = [*[mark for mark in marks if mark < until_s], until_s]
    times, rows, squeeze = [0.0], [y], [np.zeros(count)]
    active = np.ones(count, dtype=bool)
    stop = np.full(count, np.nan)
    state = "flying"
    result = np.full(count, state, dtype=object)
    for index in range(1, len(marks)):
        begin, finish = marks[index - 1], marks[index]
        phase = "lower" if finish <= empty + 1e-9 else "coast" if finish <= ignition else "upper"
        steps = max(1, int(np.ceil((finish - begin) / step_s)))
        h = (finish - begin) / steps
        for number in range(steps):
            t = begin + number * h
            # The tiny offsets keep each step inside its own phase.
            one, dynamic = forces(t + 1e-9, y, active, phase)
            two, _ = forces(t + h / 2, y + h / 2 * one, active, phase)
            three, _ = forces(t + h / 2, y + h / 2 * two, active, phase)
            four, _ = forces(t + h - 1e-9, y + h * three, active, phase)
            after = y + h / 6 * (one + 2 * two + 2 * three + four)
            share = np.ones(count)
            if cutoff and phase == "upper":
                was = np.hypot(y[2], y[3]) - np.sqrt(EARTH_MU / y[0])
                now = np.hypot(after[2], after[3]) - np.sqrt(EARTH_MU / after[0])
                reached = active & (now >= 0)
                share = np.where(reached, np.clip(-was / np.where(reached, now - was, 1), 0, 1), 1)
                stop[reached] = (t + share * h)[reached]
                result[reached] = "fast enough"
            y = np.where(active, y + share * (after - y), y)
            crashed = active & (y[0] < EARTH_RADIUS - 1e-6)
            result[crashed], stop[crashed] = "crashed", t + h
            active = active & (result == "flying")
            times.append(t + h)
            rows.append(y)
            squeeze.append(np.where(active, dynamic, 0))
        if not active.any():
            break
    stop = np.where(np.isnan(stop), times[-1], stop)
    result = np.where(result == "flying", "empty", result)
    data = np.stack(rows, axis=1)
    return {
        "time_s": np.array(times),
        "radius_km": data[0],
        "angle_rad": data[1],
        "up": data[2],
        "east": data[3],
        "ideal_m_s": data[4],
        "budget": data[5:],
        "dynamic_pa": np.stack(squeeze),
        "stop_s": stop,
        "end": result,
        "spin_rad_s": w,
        "stage_s": empty,
        "ignition_s": ignition,
    }


def orbit_heights(radius_km, up, east) -> tuple[np.ndarray, np.ndarray]:
    """Lowest and highest point of the Kepler orbit, km above the ground."""
    r, vr, vt = (np.asarray(item, dtype=float) for item in (radius_km, up, east))
    energy = (vr**2 + vt**2) / 2 - EARTH_MU / r
    p = (r * vt) ** 2 / EARTH_MU
    e = np.sqrt(np.maximum(0, 1 + 2 * energy * p / EARTH_MU))
    low = p / (1 + e) - EARTH_RADIUS
    high = np.where(energy < 0, p / np.maximum(1 - e, 1e-12) - EARTH_RADIUS, np.inf)
    return low, high


def _coast(radius, angle, up, east, seconds):
    """Kepler positions in the launch plane after the engines have stopped: radius and angle."""
    c, s = np.cos(angle), np.sin(angle)
    state = np.array(
        [radius * c, radius * s, 0, up * c - east * s, up * s + east * c, 0], dtype=float
    )
    path = propagate_universal(np.tile(state, (len(seconds), 1)), seconds, EARTH_MU)
    bearing = angle + np.unwrap(np.arctan2(path[:, 1], path[:, 0]) - angle)
    speed = np.linalg.norm(path[:, 3:], axis=1)
    return np.hypot(path[:, 0], path[:, 1]), bearing, speed


def _return_time_s(radius, up, east) -> float:
    """Time until the coasting rocket is down again, or at its lowest point inside the air."""
    energy = (up**2 + east**2) / 2 - EARTH_MU / radius
    a = -EARTH_MU / (2 * energy)
    p = (radius * east) ** 2 / EARTH_MU
    e = np.sqrt(max(0.0, 1 - p / a))

    def mean(distance, rising):
        anomaly = np.arccos(np.clip((1 - distance / a) / e, -1, 1))
        value = anomaly - e * np.sin(anomaly)
        return value if rising else 2 * np.pi - value

    seconds = (mean(EARTH_RADIUS, False) - mean(radius, up >= 0)) * np.sqrt(a**3 / EARTH_MU)
    return float(seconds)


def _tell(design: LaunchDesign, flight: dict, index: int, lean: float, clock: np.ndarray) -> dict:
    time, stop = flight["time_s"], float(flight["stop_s"][index])
    last = int(np.searchsorted(time, stop - 1e-9))
    r, angle, up, east = (
        flight[key][: last + 1, index] for key in ("radius_km", "angle_rad", "up", "east")
    )
    w = flight["spin_rad_s"]
    seconds = np.concatenate([time[:last], [stop]])
    end = str(flight["end"][index])
    low, high = (float(item) for item in orbit_heights(r[-1], up[-1], east[-1]))
    if end == "crashed":
        outcome = "crashed"
    elif low >= SAFE_PERIGEE_KM:
        outcome = "orbit"
    else:  # "low" goes round, but the air brings it down within about a day
        outcome = "low" if low >= LAP_PERIGEE_KM else "falls"

    after = np.maximum(clock - stop, 0)
    if outcome == "crashed":
        later_r = np.full(len(clock), EARTH_RADIUS)
        later_angle = angle[-1] + w * after
        later_speed = np.full(len(clock), w * EARTH_RADIUS)
        down = stop
    else:
        down = None
        if outcome == "falls":
            down = stop + _return_time_s(r[-1], up[-1], east[-1])
        flown = after if down is None else np.minimum(after, down - stop)
        later_r, later_angle, later_speed = _coast(r[-1], angle[-1], up[-1], east[-1], flown)
        if down is not None:
            later_angle = later_angle + w * np.maximum(clock - down, 0)
            later_r = np.where(clock >= down, EARTH_RADIUS, later_r)
    burning = clock <= stop
    radius = np.where(burning, np.interp(clock, seconds, r), later_r)
    bearing = np.where(burning, np.interp(clock, seconds, angle), later_angle)
    inertial = np.where(burning, np.interp(clock, seconds, np.hypot(up, east)), later_speed)
    pressure = np.interp(clock, time[: last + 1], flight["dynamic_pa"][: last + 1, index], right=0)
    peak = int(np.argmax(flight["dynamic_pa"][: last + 1, index]))
    over_ground = east - w * r
    ideal = float(flight["ideal_m_s"][last, index])
    engine, gravity, drag, leaning = (float(flight["budget"][k][last, index]) for k in range(4))
    ground_speed = float(np.hypot(up[-1], over_ground[-1]) * 1000)
    staged = int(np.searchsorted(time, flight["stage_s"]))
    staged = min(staged, last)
    left = max(0.0, design.upper.burn_s - max(0.0, stop - flight["ignition_s"]))
    return {
        "lean_deg": round(lean, 3),
        "outcome": outcome,
        "end": end,
        "stop_s": round(stop, 1),
        "stop_height_km": round(float(r[-1] - EARTH_RADIUS), 2),
        "stop_speed_m_s": round(float(np.hypot(up[-1], east[-1]) * 1000), 1),
        "stop_path_deg": round(float(np.degrees(np.arctan2(up[-1], east[-1]))), 3),
        "orbit_speed_m_s": round(float(np.sqrt(EARTH_MU / r[-1]) * 1000), 1),
        "low_km": round(low, 1),
        "high_km": None if not np.isfinite(high) else round(high, 1),
        "top_km": round(float(max(r.max() - EARTH_RADIUS, later_r.max() - EARTH_RADIUS)), 1)
        if outcome == "crashed"
        else (
            None
            if not np.isfinite(high)
            else round(high if up[-1] > 0 else r.max() - EARTH_RADIUS, 1)
        ),
        "down_s": None if down is None else round(float(down), 1),
        "down_distance_km": None
        if down is None
        else round(float((later_angle[-1] - w * clock[-1]) * EARTH_RADIUS), 0)
        if clock[-1] >= down
        else None,
        "stage_height_km": round(float(r[staged] - EARTH_RADIUS), 2),
        "stage_speed_m_s": round(float(np.hypot(up[staged], over_ground[staged]) * 1000), 1),
        "stage_distance_km": round(float((angle[staged] - w * time[staged]) * EARTH_RADIUS), 2),
        "peak_pressure_kpa": round(float(flight["dynamic_pa"][peak, index]) / 1000, 2),
        "peak_pressure_s": round(float(time[peak]), 1),
        "peak_pressure_height_km": round(float(r[peak] - EARTH_RADIUS), 2),
        "propellant_left_kg": round(left * design.upper.flow_kg_s, 0),
        "budget_m_s": {
            "ideal": round(ideal, 1),
            "engine": round(engine, 1),
            "gravity": round(gravity, 1),
            "air": round(drag, 1),
            "lean": round(leaning, 1),
            "ground_speed": round(ground_speed, 1),
        },
        "height_km": np.round(radius - EARTH_RADIUS, 3).tolist(),
        "ground_km": np.round((bearing - w * clock) * EARTH_RADIUS, 3).tolist(),
        "angle_deg": np.round(np.degrees(bearing), 4).tolist(),
        "speed_m_s": np.round(inertial * 1000, 1).tolist(),
        "pressure_kpa": np.round(pressure / 1000, 3).tolist(),
    }


def _low_points(design: LaunchDesign, leans, step_s=0.5) -> tuple[np.ndarray, np.ndarray]:
    flight = fly(design, leans, step_s=step_s)
    r, up, east = (flight[key][-1] for key in ("radius_km", "up", "east"))
    low, _ = orbit_heights(r, up, east)
    return np.where(flight["end"] == "crashed", -EARTH_RADIUS, low), r - EARTH_RADIUS


def _scan_leans(design: LaunchDesign) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Every lean that is allowed, and finer steps around the highest hills: lean, low, height.

    The leans that work can lie within a few hundredths of a degree, between two coarse steps.
    """
    lean = SCAN_DEG
    low, height = _low_points(design, lean)
    for reach in (0.1, 0.012):
        padded = np.concatenate([[-np.inf], low, [-np.inf]])
        hills = np.flatnonzero((low >= padded[:-2]) & (low >= padded[2:]) & (low > -EARTH_RADIUS))
        tops = lean[hills[np.argsort(-low[hills])][:PEAKS]]
        if not len(tops):
            break
        near = np.unique(np.clip(tops[:, None] + np.linspace(-reach, reach, 21), 0, 30))
        near = near[~np.isclose(near[:, None], lean, atol=1e-9).any(axis=1)]
        near_low, near_height = _low_points(design, near)
        order = np.argsort(np.concatenate([lean, near]))
        lean = np.concatenate([lean, near])[order]
        low = np.concatenate([low, near_low])[order]
        height = np.concatenate([height, near_height])[order]
    return lean, low, height


def _window(design: LaunchDesign, lean, low, pick: int) -> list[float] | None:
    """First and last lean (deg) around ``pick`` that reach orbit, to a thousandth of a degree."""
    good = low >= SAFE_PERIGEE_KM
    if not good[pick]:
        return None
    edges = []
    for step in (-1, 1):
        index = pick
        while 0 <= index + step < len(lean) and good[index + step]:
            index += step
        beyond = index + step
        edges.append([lean[index], lean[beyond] if 0 <= beyond < len(lean) else lean[index]])
    for _ in range(3):
        grids = [np.linspace(inside, outside, 11) for inside, outside in edges]
        bad = _low_points(design, np.concatenate(grids))[0] < SAFE_PERIGEE_KM
        for side, (grid, failed) in enumerate(zip(grids, (bad[:11], bad[11:]), strict=True)):
            if failed.any():
                first_bad = max(1, int(np.argmax(failed)))
                edges[side] = [grid[first_bad - 1], grid[first_bad]]
    return [round(float(inside), 3) for inside, _ in edges]


@lru_cache(maxsize=64)
def analyze_launch(design: LaunchDesign) -> dict:
    """Two flights of the same rocket and the leans that reach orbit. Do not change the result."""
    design.validate()
    leans = (design.lean_deg, design.other_deg)
    flight = fly(design, leans)
    burned = float(flight["stop_s"].max())
    short = np.linspace(0, burned + 40, 421)
    first = [_tell(design, flight, index, lean, short) for index, lean in enumerate(leans)]
    # The long view follows both until they are down or have gone round once.
    returns = [item["down_s"] or item["stop_s"] + 5600 for item in first]
    long = np.linspace(0, float(np.clip(max(returns), burned + 600, 86400)), 421)
    later = [_tell(design, flight, index, lean, long) for index, lean in enumerate(leans)]
    for item, far in zip(first, later, strict=True):
        item["down_distance_km"] = far["down_distance_km"]
        item["long"] = {
            key: far[key] for key in ("height_km", "ground_km", "angle_deg", "speed_m_s")
        }

    scan_lean, scan_low, scan_height = _scan_leans(design)
    pick = int(np.argmax(scan_low))
    best_lean = float(scan_lean[pick])
    window = _window(design, scan_lean, scan_low, pick)
    # The chart shows the part around the answer. Larger leans only hit the ground.
    shown = scan_lean <= max(6.0, 2.4 * best_lean, *leans)
    ideal = design.ideal_m_s
    ratio = design.lower.thrust_n / (design.mass_kg * STANDARD_GRAVITY)
    return {
        "times_s": np.round(short, 2).tolist(),
        "long_times_s": np.round(long, 1).tolist(),
        "flights": first,
        "stage_s": round(flight["stage_s"], 1),
        "lean_start_s": design.lean_start_s,
        "lift_off_mass_kg": round(design.mass_kg, 1),
        "thrust_to_weight": round(ratio, 3),
        "ideal_m_s": [round(value, 1) for value in ideal],
        "ground_spin_m_s": round(flight["spin_rad_s"] * EARTH_RADIUS * 1000, 1),
        "scan": {
            "lean_deg": np.round(scan_lean[shown], 3).tolist(),
            "low_km": np.round(scan_low[shown], 1).tolist(),
            "stop_height_km": np.round(scan_height[shown], 1).tolist(),
        },
        "best": {
            "lean_deg": round(best_lean, 3),
            "low_km": round(float(scan_low[pick]), 1),
            "stop_height_km": round(float(scan_height[pick]), 1),
            "window_deg": window,
        },
        "safe_perigee_km": SAFE_PERIGEE_KM,
        "site": [design.latitude_deg, design.longitude_deg],
        "earth_radius_km": EARTH_RADIUS,
        "frame": (
            "One plane through the launch site and the Earth's centre, launched to the east. "
            "Heights are above a sphere of 6378.137 km. Orbit speeds are inertial, ground speeds "
            "are measured against the turning Earth."
        ),
        "notices": [
            "The rocket steers only once and then follows its own motion. Real rockets correct "
            "their path all the way up and are far less sensitive.",
            "Engines run at full power. Real ones throttle down to limit the load.",
            "The drag coefficient is one constant number. In reality it peaks near the speed of "
            "sound.",
            "Masses and thrusts of the example are published values of Falcon 9 Block 5, flown "
            "without landing the lower stage.",
        ],
    }

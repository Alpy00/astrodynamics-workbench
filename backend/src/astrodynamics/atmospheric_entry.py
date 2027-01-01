"""A capsule that comes home through the air, flown at three entry angles.

Model
-----
* Motion in one plane over a spherical Earth of 6378.137 km that does not turn. Speeds are
  therefore speeds through the air. An eastward entry on the turning Earth is up to 0.46 km/s
  slower through the air than its inertial speed.
* Forces: point-mass gravity, drag ``½·d·v²·C_D·A`` (d is the air density) and, if wanted, lift
  that always points up and is a fixed fraction of the drag. The standard air of ``air.py``
  begins to count at 125 km.
* The flight ends 10 km above the ground, where a parachute would be open, or when the capsule
  climbs back through 125 km. In that case it skipped out, and a Kepler arc gives the time until
  it returns.
* Heating is that of the hottest point of the nose. The hot air touching it follows Sutton and
  Graves, ``k·√(d/r)·v³``. Above 9 km/s the glowing air in front of it adds the radiation of
  Tauber and Sutton, ``C·r^a·d^1.22·f(v)``. Their fit covers 10 to 16 km/s and noses of 0.3 to
  3 m. Cooling by a burning heat shield is left out.

Units: km, km/s, s, kg, m² and rad inside. Heating is W/cm², total heat J/cm², deceleration is
in g (9.80665 m/s²) and counts drag and lift together, which is what a passenger feels.
"""

from dataclasses import dataclass
from functools import lru_cache

import numpy as np

from astrodynamics.air import TOP_OF_AIR_KM, air_density
from astrodynamics.earth_labs import EARTH_MU, EARTH_RADIUS
from astrodynamics.exceptions import ValidationError

STANDARD_GRAVITY = 9.80665  # m/s²
ENTRY_HEIGHT_KM = 125.0
PARACHUTE_HEIGHT_KM = 10.0
STEP_S = 0.5  # longest step
STEP_SHARE = 0.1  # of a scale height, or of the speed, that may pass in one step
LONGEST_FLIGHT_S = 3600.0
SCALE_HEIGHT_KM = 7.1  # of the air between 30 and 80 km, for the rule of thumb only
SUTTON_GRAVES = 1.7415e-4  # kg^½/m, Earth
TAUBER_SUTTON = 4.736e4  # W/cm² with density in kg/m³ and r in m
RADIATION_SPEED_M_S = np.array(
    [9000, 9250, 9500, 9750, 10000, 10250, 10500, 10750, 11000, 11500, 12000, 12500, 13000, 13500,
     14000, 14500, 15000, 15500, 16000],
    dtype=float,
)  # fmt: skip
RADIATION_VALUE = np.array(
    [1.5, 4.3, 9.7, 19.5, 35, 55, 81, 115, 151, 238, 359, 495, 660, 850, 1065, 1313, 1550, 1780,
     2040],
)  # fmt: skip
STEFAN_BOLTZMANN = 5.670374419e-8  # W/(m² K⁴)
SKIN_EMISSIVITY = 0.85
STEERED_LIFT = 0.3  # lift over drag of an Apollo-like capsule
SCAN_DEG = np.concatenate([np.arange(0.5, 10, 0.25), np.arange(10, 30.1, 1.0)])
_GRID_KM = np.arange(0, TOP_OF_AIR_KM + 0.01, 0.05)
_GRID_LOG = np.log(air_density(_GRID_KM))


@dataclass(frozen=True)
class EntryDesign:
    """Speed through the air at 125 km, three angles below the horizon, and the capsule."""

    speed_km_s: float = 7.8
    angles_deg: tuple[float, float, float] = (1.5, 4.0, 10.0)
    mass_kg: float = 5500.0
    diameter_m: float = 3.9
    nose_radius_m: float = 4.7
    drag_coefficient: float = 1.3
    lift_to_drag: float = 0.0
    limit_g: float = 12.0

    def validate(self) -> None:
        numbers = (
            self.speed_km_s,
            *self.angles_deg,
            self.mass_kg,
            self.diameter_m,
            self.nose_radius_m,
            self.drag_coefficient,
            self.lift_to_drag,
            self.limit_g,
        )
        if not np.all(np.isfinite(numbers)):
            raise ValidationError("Entry inputs must be finite numbers.")
        checks = (
            (6 <= self.speed_km_s <= 16, "Entry speed must be 6 to 16 km/s."),
            (
                len(self.angles_deg) == 3 and all(0.3 <= item <= 60 for item in self.angles_deg),
                "Give three entry angles between 0.3 and 60° below the horizon.",
            ),
            (1 <= self.mass_kg <= 200_000, "Capsule mass must be 1 to 200000 kg."),
            (0.1 <= self.diameter_m <= 15, "Capsule width must be 0.1 to 15 m."),
            (0.02 <= self.nose_radius_m <= 15, "Nose radius must be 0.02 to 15 m."),
            (0.3 <= self.drag_coefficient <= 2.5, "Drag coefficient must be 0.3 to 2.5."),
            (0 <= self.lift_to_drag <= 1, "Lift over drag must be 0 to 1."),
            (2 <= self.limit_g <= 200, "The load limit must be 2 to 200 g."),
        )
        for passed, message in checks:
            if not passed:
                raise ValidationError(message)
        if not 10 <= self.ballistic_kg_m2 <= 20_000:
            raise ValidationError(
                "Mass over drag area must be 10 to 20000 kg/m². Change the mass or the width."
            )

    @property
    def ballistic_kg_m2(self) -> float:
        area = np.pi / 4 * self.diameter_m**2
        return self.mass_kg / (self.drag_coefficient * area)


def standard_air(height_km):
    """Density kg/m³ by interpolating a fine table of ``air_density``."""
    return np.where(height_km < TOP_OF_AIR_KM, np.exp(np.interp(height_km, _GRID_KM, _GRID_LOG)), 0)


def no_air(height_km):
    return np.zeros_like(height_km)


def fly(speed_km_s, angles_deg, ballistic_kg_m2, lift=0.0, *, air=standard_air, gravity=True,
        step_s=STEP_S) -> dict:  # fmt: skip
    """Fly one capsule at many angles together with fourth-order Runge-Kutta steps.

    All angles share the same steps. A step gets shorter while any capsule falls through the air
    quickly or brakes hard, so that even a heavy and steep entry is followed closely.

    Returns arrays of shape (samples, angles): ``time_s``, ``height_km``, ``angle_rad`` (along the
    ground, from the Earth's centre), ``speed_km_s``, ``path_rad`` (below the horizon is negative)
    and ``load_g``. ``last`` is the final sample of each flight and ``outcome`` is ``down``,
    ``out`` or ``flying``.
    """
    angles = np.atleast_1d(np.asarray(angles_deg, dtype=float))
    count = len(angles)
    mu = EARTH_MU if gravity else 0.0

    def rates(state):
        r, _, v, path = state
        drag = 0.5 * air(r - EARTH_RADIUS) * (v * 1000) ** 2 / ballistic_kg_m2 / 1000
        pull = mu / r**2
        turn = v / r if gravity else 0.0
        return np.stack(
            [
                v * np.sin(path),
                v * np.cos(path) / r,
                -drag - pull * np.sin(path),
                lift * drag / v + (turn - pull / v) * np.cos(path),
            ]
        )

    state = np.stack(
        [
            np.full(count, EARTH_RADIUS + ENTRY_HEIGHT_KM),
            np.zeros(count),
            np.full(count, float(speed_km_s)),
            -np.radians(angles),
        ]
    )
    history = [state]
    active = np.ones(count, dtype=bool)
    last = np.zeros(count, dtype=int)
    outcome = np.full(count, "flying", dtype=object)
    times, index = [0.0], 0
    while times[-1] < LONGEST_FLIGHT_S:
        index += 1
        now = state[:, active]
        one = rates(now)
        quickest = max(np.abs(one[0]).max() / SCALE_HEIGHT_KM, np.abs(one[2] / now[2]).max())
        step = float(np.clip(STEP_SHARE / max(quickest, 1e-9), step_s / 50, step_s))
        # Stop at the height of the parachutes and not somewhere below it, in thicker air.
        above = now[0] - EARTH_RADIUS - PARACHUTE_HEIGHT_KM
        left = (above / np.maximum(-one[0], 1e-6)).min()
        step = min(step, max(float(left), step_s / 500))
        two = rates(now + step / 2 * one)
        three = rates(now + step / 2 * two)
        four = rates(now + step * three)
        state = state.copy()
        state[:, active] = now + step / 6 * (one + 2 * two + 2 * three + four)
        history.append(state)
        times.append(times[-1] + step)
        last[active] = index
        height = state[0] - EARTH_RADIUS
        down = active & (height <= PARACHUTE_HEIGHT_KM)
        out = active & (height >= ENTRY_HEIGHT_KM) & (state[3] > 0)
        outcome[down], outcome[out] = "down", "out"
        active &= ~(down | out)
        if not active.any():
            break
    r, along, speed, path = np.stack(history, axis=1)
    density = air(r - EARTH_RADIUS)
    drag_g = 0.5 * density * (speed * 1000) ** 2 / ballistic_kg_m2 / STANDARD_GRAVITY
    return {
        "time_s": np.array(times),
        "height_km": r - EARTH_RADIUS,
        "angle_rad": along,
        "speed_km_s": speed,
        "path_rad": path,
        "density": density,
        "load_g": drag_g * np.hypot(1, lift),
        "last": last,
        "outcome": outcome,
    }


def contact_heating(density, speed_km_s, nose_radius_m):
    """Sutton-Graves heating of the nose by the hot air that touches it, W/cm²."""
    return SUTTON_GRAVES * np.sqrt(density / nose_radius_m) * (speed_km_s * 1000) ** 3 / 1e4


def glow_heating(density, speed_km_s, nose_radius_m):
    """Tauber-Sutton heating of the nose by glowing air, W/cm². Zero below 9 km/s."""
    speed = np.asarray(speed_km_s) * 1000
    value = np.interp(speed, RADIATION_SPEED_M_S, RADIATION_VALUE, left=0)
    safe = np.maximum(density, 1e-12)
    power = np.minimum(1.072e6 * speed**-1.88 * safe**-0.325, 1)
    return TAUBER_SUTTON * nose_radius_m**power * density**1.22 * value


def rule_of_thumb_g(speed_km_s: float, angle_deg: float) -> float:
    """Highest deceleration of Allen and Eggers: no gravity, straight path, exponential air."""
    speed = speed_km_s * 1000
    drop = 2 * np.e * SCALE_HEIGHT_KM * 1000 * STANDARD_GRAVITY
    return float(speed**2 * np.sin(np.radians(angle_deg)) / drop)


def time_until_return_s(speed_km_s: float, path_rad: float) -> float | None:
    """Kepler time from leaving 125 km to reaching it again. None if the capsule escapes."""
    r = EARTH_RADIUS + ENTRY_HEIGHT_KM
    energy = speed_km_s**2 / 2 - EARTH_MU / r
    if energy >= 0:
        return None
    a = -EARTH_MU / (2 * energy)
    e = np.sqrt(max(0.0, 1 - (r * speed_km_s * np.cos(path_rad)) ** 2 / (EARTH_MU * a)))
    eccentric = np.arccos(np.clip((1 - r / a) / e, -1, 1))
    mean = eccentric - e * np.sin(eccentric)
    return float(2 * (np.pi - mean) * np.sqrt(a**3 / EARTH_MU))


def _peaks(flight):
    """Highest load of every flight, and whether it came down."""
    rows = np.arange(len(flight["time_s"]))[:, None]
    load = np.where(rows <= flight["last"], flight["load_g"], 0)
    return load.max(axis=0), flight["outcome"] != "out"


@lru_cache(maxsize=32)
def _scan(speed_km_s: float, ballistic_kg_m2: float, lift: float) -> dict:
    """The flights at all angles of ``SCAN_DEG``. Do not change the result."""
    return fly(speed_km_s, SCAN_DEG, ballistic_kg_m2, lift)


def corridor(design: EntryDesign, up: float, down: float, refine: int = 2) -> dict:
    """Angles at which the capsule stays in the air and never exceeds the load limit.

    ``up`` is the lift used at the steep edge and ``-down`` that at the shallow edge. For a capsule
    without steering both are the same. Much lift can then split the angles that work into
    separate groups, because a moderately steep capsule is thrown out again. The widest group
    counts. ``steep_edge`` says what lies beyond it: too much ``load``, a ``skip``, or ``none``
    when every steeper angle of the scan works as well.
    """
    b, v = design.ballistic_kg_m2, design.speed_km_s

    def holds(flight):
        return _peaks(flight)[0] <= design.limit_g

    def stays(flight):
        return _peaks(flight)[1]

    def both(flight):
        return holds(flight) & stays(flight)

    def narrow(test, lift, good, bad):
        """Last angle that passes ``test`` between two neighbours of the scan, and the next one."""
        for _ in range(refine):
            grid = np.linspace(good, bad, 11)
            failed = ~test(fly(v, grid, b, lift))
            index = max(1, int(np.argmax(failed)))
            good, bad = grid[index - 1], grid[index]
        return float(good), float(bad)

    if up == down:
        shallow_test = steep_test = both
        works = both(_scan(v, b, up))
    else:
        shallow_test, steep_test = stays, holds
        works = stays(_scan(v, b, down)) & holds(_scan(v, b, up))
    marks = np.flatnonzero(np.diff(np.r_[0, works.astype(int), 0]))
    groups = list(zip(marks[::2], marks[1::2] - 1, strict=True))
    if not groups:
        return dict(shallow_deg=None, steep_deg=0.0, width_deg=0.0, open=False, steep_edge="none")
    first, last = max(groups, key=lambda pair: SCAN_DEG[pair[1]] - SCAN_DEG[pair[0]])
    shallow, steep, edge = None, float(SCAN_DEG[last]), "none"
    if first > 0:
        shallow, _ = narrow(shallow_test, down, SCAN_DEG[first], SCAN_DEG[first - 1])
    if last < len(SCAN_DEG) - 1:
        steep, beyond = narrow(steep_test, up, SCAN_DEG[last], SCAN_DEG[last + 1])
        edge = "load" if up != down or stays(fly(v, [beyond], b, up))[0] else "skip"
    return {
        "shallow_deg": None if shallow is None else round(shallow, 3),
        "steep_deg": round(steep, 3),
        "width_deg": round(steep - (shallow or 0.0), 3),
        "open": True,
        "steep_edge": edge,
    }


def _one_degree_steeper_km(design: EntryDesign) -> float | None:
    """How much shorter the middle flight gets when it comes in one degree steeper, km."""
    angle = design.angles_deg[1]
    flight = fly(design.speed_km_s, [angle, angle + 1], design.ballistic_kg_m2, design.lift_to_drag)
    if angle + 1 > 90 or (flight["outcome"] != "down").any():
        return None
    near, far = flight["angle_rad"][flight["last"], [0, 1]] * EARTH_RADIUS
    return round(float(near - far), 1)


def _describe(design: EntryDesign, flight: dict, index: int, times: np.ndarray) -> dict:
    last = int(flight["last"][index])
    part = slice(0, last + 1)
    column = {
        key: flight[key][part, index]
        for key in ("height_km", "angle_rad", "speed_km_s", "path_rad", "density", "load_g")
    }
    seconds = flight["time_s"][part]
    touch = contact_heating(column["density"], column["speed_km_s"], design.nose_radius_m)
    glow = glow_heating(column["density"], column["speed_km_s"], design.nose_radius_m)
    heat = touch + glow
    hard, hot = int(np.argmax(column["load_g"])), int(np.argmax(heat))
    outcome = str(flight["outcome"][index])

    def at(values, digits):
        return np.round(np.interp(times, seconds, values), digits).tolist()

    return {
        "angle_deg": design.angles_deg[index],
        "outcome": outcome,
        "ends_s": round(float(seconds[-1]), 1),
        "end_speed_km_s": round(float(column["speed_km_s"][-1]), 4),
        "ground_distance_km": round(float(column["angle_rad"][-1] * EARTH_RADIUS), 1),
        "lowest_km": round(float(column["height_km"].min()), 2),
        "peak_load_g": round(float(column["load_g"][hard]), 3),
        "peak_load_height_km": round(float(column["height_km"][hard]), 2),
        "peak_load_s": round(float(seconds[hard]), 1),
        "rule_of_thumb_g": round(rule_of_thumb_g(design.speed_km_s, design.angles_deg[index]), 3),
        "peak_heating_w_cm2": round(float(heat[hot]), 2),
        "peak_heating_height_km": round(float(column["height_km"][hot]), 2),
        "peak_heating_s": round(float(seconds[hot]), 1),
        "peak_glow_w_cm2": round(float(glow.max()), 2),
        "total_heat_j_cm2": round(float(np.trapezoid(heat, seconds)), 1),
        "skin_temperature_k": round(
            float((heat[hot] * 1e4 / (SKIN_EMISSIVITY * STEFAN_BOLTZMANN)) ** 0.25)
        ),
        "seconds_above_limit": round(
            float(np.sum(np.diff(seconds) * (column["load_g"][1:] > design.limit_g))), 1
        ),
        "returns_after_s": time_until_return_s(
            float(column["speed_km_s"][-1]), float(column["path_rad"][-1])
        )
        if outcome == "out"
        else None,
        "height_km": at(column["height_km"], 3),
        "ground_km": at(column["angle_rad"] * EARTH_RADIUS, 2),
        "speed_km_s": at(column["speed_km_s"], 4),
        "load_g": at(column["load_g"], 3),
        "heating_w_cm2": at(heat, 2),
    }


def _nose_scan(design: EntryDesign, flight: dict, index: int) -> dict:
    """Highest heating of one flight for other noses. The path does not depend on the nose."""
    part = slice(0, int(flight["last"][index]) + 1)
    density, speed = flight["density"][part, index], flight["speed_km_s"][part, index]
    radii = np.geomspace(0.1, 10, 41)
    touch = [float(contact_heating(density, speed, radius).max()) for radius in radii]
    glow = [float(glow_heating(density, speed, radius).max()) for radius in radii]
    both = [
        float((contact_heating(density, speed, r) + glow_heating(density, speed, r)).max())
        for r in radii
    ]
    return {
        "radius_m": np.round(radii, 4).tolist(),
        "touch_w_cm2": np.round(touch, 2).tolist(),
        "glow_w_cm2": np.round(glow, 2).tolist(),
        "total_w_cm2": np.round(both, 2).tolist(),
    }


@lru_cache(maxsize=64)
def analyze_entry(design: EntryDesign) -> dict:
    """Three flights, the angles that work, and the effect of the nose. Do not change the result."""
    design.validate()
    b, v, lift = design.ballistic_kg_m2, design.speed_km_s, design.lift_to_drag
    flight = fly(v, design.angles_deg, b, lift)
    end = float(flight["time_s"][flight["last"].max()])
    times = np.linspace(0, end, 401)
    scan = _scan(v, b, lift)
    load, stays = _peaks(scan)
    heat = contact_heating(scan["density"], scan["speed_km_s"], design.nose_radius_m)
    heat = heat + glow_heating(scan["density"], scan["speed_km_s"], design.nose_radius_m)
    heat = np.where(np.arange(len(heat))[:, None] <= scan["last"], heat, 0)
    total = np.trapezoid(heat, scan["time_s"], axis=0)
    reach = scan["angle_rad"][scan["last"], np.arange(len(SCAN_DEG))] * EARTH_RADIUS
    notices = [
        "The air is a dry standard atmosphere without wind or weather.",
        "The Earth does not turn, so the entry speed is the speed through the air.",
        "Lift, if any, always points up. Real crews roll the capsule to steer it.",
        "Heating is an estimate for the hottest point, without cooling by a burning shield.",
        "The flight ends at 10 km, where parachutes take over.",
    ]
    if v > 9 and not 0.3 <= design.nose_radius_m <= 3:
        notices.append(
            "The formula for glowing air was fitted to noses of 0.3 to 3 m. Yours lies outside."
        )
    return {
        "times_s": np.round(times, 2).tolist(),
        "flights": [_describe(design, flight, index, times) for index in range(3)],
        "ballistic_kg_m2": round(b, 1),
        "corridor": corridor(design, lift, lift),
        "steered_corridor": corridor(design, STEERED_LIFT, -STEERED_LIFT),
        "steered_lift": STEERED_LIFT,
        "one_degree_steeper_km": _one_degree_steeper_km(design),
        "scan": {
            "angle_deg": SCAN_DEG.tolist(),
            "peak_load_g": np.round(load, 3).tolist(),
            "stays": stays.tolist(),
            "peak_heating_w_cm2": np.round(heat.max(axis=0), 2).tolist(),
            "total_heat_j_cm2": np.round(total, 1).tolist(),
            "ground_distance_km": np.round(reach, 1).tolist(),
        },
        "nose": _nose_scan(design, flight, 1),
        "entry_height_km": ENTRY_HEIGHT_KM,
        "parachute_height_km": PARACHUTE_HEIGHT_KM,
        "earth_radius_km": EARTH_RADIUS,
        "frame": (
            "One vertical plane over a spherical Earth of 6378.137 km that does not turn. "
            "Heights are above that sphere, distances along its surface."
        ),
        "notices": notices,
    }

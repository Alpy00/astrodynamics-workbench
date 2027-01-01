"""Pushing an imaginary asteroid off its collision course with the Earth.

Scenario
--------
An invented asteroid hits the centre of the Earth's disc on a chosen day. Its orbit has the size
and shape that the reader gives, and passes through the Earth's position on that day. Some time
earlier it receives one push along its path. No real asteroid is described here.

Model
-----
* Before and after the push the asteroid follows a two-body orbit around the Sun. The Earth's
  position and velocity on the day of the hit come from the built-in ephemeris (ERFA). For the
  drawing the Earth is moved along its two-body orbit. The planets pull on nothing else.
* Near the Earth the approach is a straight line in space seen from the Earth. The target plane
  stands at a right angle to it. The distance b from its centre, bent by the Earth's gravity,
  gives the closest approach: ``b² = r² + 2·mu·r/v²``.
* A spacecraft that hits the asteroid gives it ``beta`` times its own momentum, because the
  thrown-out rock pushes too. beta = 1 means that nothing is thrown out.

Axes: Sun-centred, parallel to the J2000 ecliptic (scene) and the target-plane axes S (motion of
the asteroid seen from the Earth), T (parallel to the ecliptic) and R = S x T. Units: km, km/s, s,
kg; days, years of 365.25 days, cm/s and m where a name says so.
"""

from dataclasses import dataclass
from datetime import date, timedelta
from functools import lru_cache

import numpy as np

from astrodynamics.constants import AU_KM, DAY_S, SUN_MU_KM3_S2
from astrodynamics.earth_labs import EARTH_MU, EARTH_RADIUS
from astrodynamics.ephemeris import get_heliocentric_state
from astrodynamics.exceptions import ValidationError
from astrodynamics.kepler import propagate_universal
from astrodynamics.mars_arrival import approach_basis, impact_parameter, periapsis_from_b
from astrodynamics.sun_earth_moon import ICRS_TO_ECLIPTIC

YEAR_S = 365.25 * DAY_S
SPEED_DIFFERENCE_KM_S = 0.1  # smallest speed at the Earth that the straight approach allows
TNT_MEGATON_J = 4.184e15
SHORTEST_WARNING_YEARS = 0.02
FAR_KM = 1e6  # where the Earth's pull starts to count for the time of arrival
STRAIGHT_LINE_LIMIT_KM = 3e6  # beyond this the approach is no longer straight enough


@dataclass(frozen=True)
class DeflectionDesign:
    """The invented orbit, the push, and the spacecraft that may deliver it."""

    impact_date: date = date(2045, 6, 15)
    semi_major_axis_au: float = 1.35
    eccentricity: float = 0.32
    inclination_deg: float = 6.0
    outbound: bool = True
    warning_years: float = 5.0
    method: str = "push"
    speed_change_cm_s: float = 1.0
    diameter_m: float = 160.0
    density_kg_m3: float = 2400.0
    impactor_mass_kg: float = 580.0
    impactor_speed_km_s: float = 6.1
    momentum_factor: float = 3.6
    speed_up: bool = True

    def validate(self) -> None:
        numbers = [
            value
            for name, value in self.__dict__.items()
            if name not in ("impact_date", "method", "outbound", "speed_up")
        ]
        if not np.all(np.isfinite(numbers)):
            raise ValidationError("Deflection inputs must be finite numbers.")
        checks = (
            (2000 <= self.impact_date.year <= 2099, "The hit must fall between 2000 and 2099."),
            (0.55 <= self.semi_major_axis_au <= 5, "Orbit size must be 0.55 to 5 au."),
            (0 <= self.eccentricity <= 0.95, "Orbit stretch must be 0 to 0.95."),
            (0 <= self.inclination_deg <= 90, "Orbit tilt must be 0 to 90°."),
            (
                SHORTEST_WARNING_YEARS <= self.warning_years <= 40,
                "The push must come 0.02 to 40 years before the hit.",
            ),
            (self.method in ("push", "impactor"), "Method must be push or impactor."),
            (0 <= self.speed_change_cm_s <= 1000, "Speed change must be 0 to 1000 cm/s."),
            (1 <= self.diameter_m <= 20_000, "Asteroid width must be 1 to 20000 m."),
            (500 <= self.density_kg_m3 <= 8000, "Density must be 500 to 8000 kg/m³."),
            (0 <= self.impactor_mass_kg <= 1e6, "Spacecraft mass must be 0 to 1000000 kg."),
            (0 <= self.impactor_speed_km_s <= 60, "Hit speed must be 0 to 60 km/s."),
            (1 <= self.momentum_factor <= 10, "Momentum factor must be 1 to 10."),
        )
        for passed, message in checks:
            if not passed:
                raise ValidationError(message)

    @property
    def asteroid_mass_kg(self) -> float:
        return float(np.pi / 6 * self.diameter_m**3 * self.density_kg_m3)

    @property
    def change_cm_s(self) -> float:
        """The speed change that the asteroid really gets, without its sign."""
        if self.method == "push":
            return self.speed_change_cm_s
        momentum = self.impactor_mass_kg * self.impactor_speed_km_s * self.momentum_factor
        return momentum / self.asteroid_mass_kg * 1e5


def impact_velocity_change(impactor_kg, velocity_km_s, asteroid_kg, beta, ejecta_direction):
    """Velocity change of an asteroid hit by a spacecraft, km/s (Cheng et al. 2023, equation 1).

    ``M·dv = m·U + m·(beta - 1)·(E·U)·E``. ``U`` is the velocity of the spacecraft relative to the
    asteroid and ``E`` the direction in which the thrown-out rock flies.
    """
    u = np.asarray(velocity_km_s, dtype=float)
    e = np.asarray(ejecta_direction, dtype=float)
    e = e / np.linalg.norm(e)
    return impactor_kg / asteroid_kg * (u + (beta - 1) * (e @ u) * e)


def _earth(day: date) -> np.ndarray:
    state = get_heliocentric_state("earth", f"{day.isoformat()}T00:00:00Z")
    return np.concatenate(
        [ICRS_TO_ECLIPTIC @ state.position_km, ICRS_TO_ECLIPTIC @ state.velocity_km_s]
    )


def asteroid_at_impact(design: DeflectionDesign, earth: np.ndarray) -> np.ndarray:
    """The asteroid's state at the Earth's centre, leaving out the Earth's own pull."""
    r = float(np.linalg.norm(earth[:3]))
    a, e = design.semi_major_axis_au * AU_KM, design.eccentricity
    near, far = a * (1 - e), a * (1 + e)
    if not near <= r <= far:
        raise ValidationError(
            f"This orbit runs from {near / AU_KM:.2f} to {far / AU_KM:.2f} au from the Sun and "
            f"never meets the Earth at {r / AU_KM:.2f} au. Change its size or stretch."
        )
    speed_squared = SUN_MU_KM3_S2 * (2 / r - 1 / a)
    across = np.sqrt(SUN_MU_KM3_S2 * a * (1 - e**2)) / r
    out = np.sqrt(max(0.0, speed_squared - across**2)) * (1 if design.outbound else -1)
    radial = earth[:3] / r
    ahead = np.cross([0.0, 0.0, 1.0], radial)
    ahead /= np.linalg.norm(ahead)
    north = np.cross(radial, ahead)
    tilt = np.radians(design.inclination_deg)
    velocity = out * radial + across * (np.cos(tilt) * ahead + np.sin(tilt) * north)
    return np.concatenate([earth[:3], velocity])


def target_axes(v_infinity) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Unit S (motion seen from the Earth), T (parallel to the ecliptic) and R = S x T."""
    s = np.asarray(v_infinity, dtype=float)
    s = s / np.linalg.norm(s)
    t = np.cross(s, [0.0, 0.0, 1.0])
    size = np.linalg.norm(t)
    t = t / size if size > 1e-8 else np.array([1.0, 0.0, 0.0])
    return s, t, np.cross(s, t)


def pushed_states(asteroid: np.ndarray, lead_s, change_km_s) -> np.ndarray:
    """States on the day of the hit after a push ``lead_s`` earlier along the path, (n, 6).

    ``change_km_s`` is positive when the push makes the asteroid faster.
    """
    lead = np.atleast_1d(np.asarray(lead_s, dtype=float))
    change = np.broadcast_to(np.asarray(change_km_s, dtype=float), lead.shape)
    before = propagate_universal(np.tile(asteroid, (len(lead), 1)), -lead, SUN_MU_KM3_S2)
    speed = np.linalg.norm(before[:, 3:], axis=1, keepdims=True)
    before[:, 3:] *= 1 + change[:, None] / speed
    return propagate_universal(before, lead, SUN_MU_KM3_S2)


def closest_offsets(states: np.ndarray, earth: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    """Vector from the Earth to the asteroid when they are closest, and how much later that is."""
    delay = np.zeros(len(states))
    for _ in range(4):
        moved = propagate_universal(states, delay, SUN_MU_KM3_S2)
        home = propagate_universal(np.tile(earth, (len(states), 1)), delay, SUN_MU_KM3_S2)
        gap = moved - home
        step = -np.sum(gap[:, :3] * gap[:, 3:], axis=1) / np.sum(gap[:, 3:] ** 2, axis=1)
        delay = delay + np.clip(step, -20 * DAY_S, 20 * DAY_S)
    moved = propagate_universal(states, delay, SUN_MU_KM3_S2)
    home = propagate_universal(np.tile(earth, (len(states), 1)), delay, SUN_MU_KM3_S2)
    return (moved - home)[:, :3], delay


def _hyperbola(time_s, closest_km, speed_km_s) -> tuple[np.ndarray, np.ndarray]:
    """Coordinates toward the closest point and along the motion there, km. Zero time is there."""
    a = EARTH_MU / speed_km_s**2
    e = 1 + closest_km / a
    mean = np.asarray(time_s, dtype=float) * np.sqrt(EARTH_MU / a**3)
    f = np.arcsinh(mean / e)
    for _ in range(60):
        step = (e * np.sinh(f) - f - mean) / (e * np.cosh(f) - 1)
        f = f - step
        if np.max(np.abs(step)) < 1e-13:
            break
    return closest_km - a * (np.cosh(f) - 1), a * np.sqrt(e**2 - 1) * np.sinh(f)


def _fall_time_s(radius_km: float, closest_km: float, speed_km_s: float) -> float:
    """Time from ``radius_km`` to the closest point of the bent path."""
    a = EARTH_MU / speed_km_s**2
    e = 1 + closest_km / a
    f = np.arccosh((radius_km / a + 1) / e)
    return float((e * np.sinh(f) - f) * np.sqrt(a**3 / EARTH_MU))


def _passage(b_vector, delay_s, v_infinity, hours, samples=401) -> dict:
    """Path around the Earth. Zero is when a straight path would be in the middle of the Earth.

    Gravity speeds the asteroid up on its last million kilometres, so it hits a little before zero.
    """
    speed = float(np.linalg.norm(v_infinity))
    b = max(float(np.linalg.norm(b_vector)), 1.0)  # a head-on path is drawn 1 km off centre
    if np.linalg.norm(b_vector) < 1.0:
        b_vector = target_axes(v_infinity)[1]
    closest = float(periapsis_from_b(b, speed, EARTH_MU))
    _, p, q, _ = approach_basis(v_infinity, b_vector, closest, EARTH_MU)
    far = max(FAR_KM, 2 * b)  # a large push can move the path farther out than that
    early = float(np.sqrt(far**2 - b**2) / speed) - _fall_time_s(far, closest, speed)
    clock = np.linspace(-hours, hours, samples) * 3600
    since = clock - delay_s + early
    hit = None
    if closest < EARTH_RADIUS:
        before = _fall_time_s(EARTH_RADIUS, closest, speed)
        hit = delay_s - early - before
        since = np.minimum(since, -before)
    x, y = _hyperbola(since, closest, speed)
    position = x[:, None] * p + y[:, None] * q
    return {"time_s": clock, "position_km": position, "hit_s": hit}


def _needed_change(asteroid, earth, axes, lead_s, sign, limit_km) -> np.ndarray:
    """Smallest push in km/s for each lead time that moves the asteroid by ``limit_km``."""
    trial = np.full(len(lead_s), 1e-6)
    for _ in range(4):
        offsets, _ = closest_offsets(pushed_states(asteroid, lead_s, sign * trial), earth)
        moved = np.hypot(offsets @ axes[1], offsets @ axes[2])
        trial = np.minimum(trial * limit_km / np.maximum(moved, 1e-9), 1.0)
    return trial


@lru_cache(maxsize=64)
def analyze_deflection(design: DeflectionDesign) -> dict:
    """The two orbits, the passage at the Earth and the price of waiting. Do not change it."""
    design.validate()
    earth = _earth(design.impact_date)
    asteroid = asteroid_at_impact(design, earth)
    v_infinity = asteroid[3:] - earth[3:]
    speed = float(np.linalg.norm(v_infinity))
    if speed < SPEED_DIFFERENCE_KM_S:
        raise ValidationError(
            "This orbit is almost the Earth's own. Change its size, stretch or tilt."
        )
    axes = target_axes(v_infinity)
    capture = float(impact_parameter(EARTH_RADIUS, speed, EARTH_MU))
    sign = 1.0 if design.speed_up else -1.0
    change = sign * design.change_cm_s * 1e-5
    lead = design.warning_years * YEAR_S

    def offsets_at(leads, changes):
        states = pushed_states(asteroid, leads, changes)
        gap, delay = closest_offsets(states, earth)
        return gap, delay, np.hypot(gap @ axes[1], gap @ axes[2])

    gap, delay, moved = offsets_at(np.array([lead]), change)
    b_vector = (gap[0] @ axes[1]) * axes[1] + (gap[0] @ axes[2]) * axes[2]
    b = float(moved[0])
    closest = float(periapsis_from_b(b, speed, EARTH_MU))
    other = float(offsets_at(np.array([lead]), -change)[2][0])
    missed = b > capture

    period = float(2 * np.pi * np.sqrt((design.semi_major_axis_au * AU_KM) ** 3 / SUN_MU_KM3_S2))
    longest = max(10.0, 1.25 * design.warning_years)
    years = np.linspace(0.05, longest, 260)
    scan_gap, _, scan = offsets_at(years * YEAR_S, change)
    allowed = np.where(years <= design.warning_years + 1e-9, scan, -1.0)
    best = int(np.argmax(allowed))
    needed = _needed_change(asteroid, earth, axes, years * YEAR_S, sign, capture)
    needed_now = float(
        _needed_change(asteroid, earth, axes, np.array([lead]), sign, capture)[0] * 1e5
    )
    kick = design.impactor_speed_km_s * design.momentum_factor * 1e5 / design.asteroid_mass_kg
    needed_impactor = round(needed_now / kick, 1) if kick > 0 and design.method != "push" else None
    latest = None
    if design.change_cm_s > 0:
        safe = scan > capture
        if safe.any():
            latest = float(years[int(np.argmax(safe))])

    # Heliocentric picture: from the push to the hit, both on the same clock.
    laps = np.linspace(0, lead, 601)
    before = propagate_universal(np.tile(asteroid, (601, 1)), laps - lead, SUN_MU_KM3_S2)
    home = propagate_universal(np.tile(earth, (601, 1)), laps - lead, SUN_MU_KM3_S2)
    ring = np.linspace(0, period, 241)
    path = propagate_universal(np.tile(asteroid, (241, 1)), ring, SUN_MU_KM3_S2)
    year = np.linspace(0, YEAR_S, 241)
    earth_ring = propagate_universal(np.tile(earth, (241, 1)), year, SUN_MU_KM3_S2)

    reach = max(120_000.0, min(6 * max(closest, EARTH_RADIUS), 2e6))
    hours = float(np.clip(reach / speed / 3600 + abs(delay[0]) / 3600, 2, 24 * 20))
    planned = _passage(np.zeros(3), 0.0, v_infinity, hours)
    zero = planned["hit_s"]  # the clock of the page counts from the planned hit
    new = _passage(b_vector, float(delay[0]), v_infinity, hours)
    frame = np.vstack(axes)
    impact_speed = float(np.sqrt(speed**2 + 2 * EARTH_MU / EARTH_RADIUS))
    energy = 0.5 * design.asteroid_mass_kg * (impact_speed * 1000) ** 2 / TNT_MEGATON_J
    notices = [
        "The asteroid and its orbit are invented.",
        "Without a push it would hit the middle of the Earth's disc. A real forecast has an "
        "uncertainty, which is left out here.",
        "Only the Sun moves the asteroid until it is near the Earth. The other planets and the "
        "Moon are left out.",
        "The push happens at once and along the path. A later return of the asteroid is not "
        "checked.",
    ]
    if b > STRAIGHT_LINE_LIMIT_KM:
        notices.append(
            "The asteroid passes so far away that the straight-line approach is only a rough guide."
        )
    return {
        "missed": missed,
        "closest_km": round(closest, 1),
        "closest_height_km": round(closest - EARTH_RADIUS, 1),
        "displacement_km": round(b, 3),
        "capture_km": round(capture, 1),
        "delay_s": round(float(delay[0]), 2),
        "other_direction_km": round(other, 3),
        "change_cm_s": design.change_cm_s,
        "needed_cm_s": round(needed_now, 4),
        "needed_impactor_kg": needed_impactor,
        "best_years": round(float(years[best]), 3) if allowed[best] > b else None,
        "best_displacement_km": round(max(float(allowed[best]), b), 1),
        "latest_years": None if latest is None else round(latest, 3),
        "approach_speed_km_s": round(speed, 3),
        "impact_speed_km_s": round(impact_speed, 3),
        "asteroid_mass_kg": design.asteroid_mass_kg,
        "energy_megatons": round(energy, 3),
        "period_years": round(period / YEAR_S, 4),
        "nearest_sun_au": round(design.semi_major_axis_au * (1 - design.eccentricity), 3),
        "farthest_sun_au": round(design.semi_major_axis_au * (1 + design.eccentricity), 3),
        "push_date": (
            design.impact_date - timedelta(days=design.warning_years * 365.25)
        ).isoformat(),
        "scan": {
            "years": np.round(years, 4).tolist(),
            "displacement_km": np.round(scan, 3).tolist(),
            "t_km": np.round(scan_gap @ axes[1], 2).tolist(),
            "r_km": np.round(scan_gap @ axes[2], 2).tolist(),
            "needed_cm_s": np.round(needed * 1e5, 5).tolist(),
        },
        "plane": {
            "t_km": round(float(b_vector @ axes[1]), 2),
            "r_km": round(float(b_vector @ axes[2]), 2),
        },
        "sun_view": {
            "years_to_hit": np.round((lead - laps) / YEAR_S, 4).tolist(),
            "asteroid_au": np.round(before[:, :3] / AU_KM, 6).tolist(),
            "earth_au": np.round(home[:, :3] / AU_KM, 6).tolist(),
            "asteroid_orbit_au": np.round(path[:, :3] / AU_KM, 5).tolist(),
            "earth_orbit_au": np.round(earth_ring[:, :3] / AU_KM, 5).tolist(),
        },
        "earth_view": {
            "hours": np.round((planned["time_s"] - zero) / 3600, 4).tolist(),
            "planned_km": np.round(planned["position_km"], 1).tolist(),
            "new_km": np.round(new["position_km"], 1).tolist(),
            "new_hit_h": None if new["hit_s"] is None else round((new["hit_s"] - zero) / 3600, 4),
            "axes": np.round(frame, 6).tolist(),
            "sun_direction": np.round(-earth[:3] / np.linalg.norm(earth[:3]), 6).tolist(),
        },
        "earth_radius_km": EARTH_RADIUS,
        "frame": (
            "Orbits: Sun-centred, J2000 ecliptic axes, in au. Passage: Earth-centred, the same "
            "axes, in km. Target plane: at a right angle to the approach seen from the Earth."
        ),
        "notices": notices,
    }

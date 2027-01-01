"""Earth eclipse geometry and a solar-array/battery energy balance.

Conical umbra and penumbra of a spherical Earth (WGS84 equatorial radius), in the
fixed mean equator/equinox axes of the initial epoch. Units km and s; power in W,
energy in Wh. The orbit is unperturbed; only the yearly survey applies mean J2 precession.
"""

from dataclasses import dataclass, replace
from itertools import pairwise

import astropy.units as u
import numpy as np
from astropy.coordinates import get_body_barycentric_posvel
from astropy.time import TimeDelta
from scipy.optimize import brentq

from astrodynamics.bodies import SUN
from astrodynamics.constants import AU_KM, DAY_S, SOLAR_CONSTANT_W_M2
from astrodynamics.earth_labs import (
    EARTH_J2,
    EARTH_MU,
    EARTH_RADIUS,
    FRAME,
    EarthOrbit,
    _body_interpolator,
    epoch_rotation,
    parse_epoch,
)
from astrodynamics.exceptions import ValidationError


@dataclass(frozen=True)
class PowerSystem:
    """Array area m^2, efficiencies 0-1, loads W and battery capacity Wh."""

    array_area_m2: float = 2.0
    array_efficiency: float = 0.28
    sun_tracking: bool = True
    load_w: float = 250.0
    battery_wh: float = 300.0
    charge_efficiency: float = 0.9
    initial_charge_percent: float = 100.0
    depth_limit_percent: float = 40.0

    def validate(self):
        for label, value, low, high in (
            ("Array area (m2)", self.array_area_m2, 0.001, 1000),
            ("Array efficiency", self.array_efficiency, 0.01, 0.5),
            ("Load (W)", self.load_w, 0, 1e6),
            ("Battery (Wh)", self.battery_wh, 1, 1e7),
            ("Charge efficiency", self.charge_efficiency, 0.1, 1),
            ("Initial charge (%)", self.initial_charge_percent, 0, 100),
            ("Deepest discharge (%)", self.depth_limit_percent, 5, 100),
        ):
            if not np.isfinite(value) or not low <= value <= high:
                raise ValidationError(f"{label} must be between {low:g} and {high:g}.")


def shadow_angles(position, sun):
    """Apparent Sun radius, Earth radius and centre separation seen by the spacecraft (rad)."""
    r, s = np.atleast_2d(position), np.atleast_2d(sun)
    to_sun = s - r
    distance = np.linalg.norm(to_sun, axis=1)
    radius = np.linalg.norm(r, axis=1)
    solar = np.arcsin(SUN.mean_radius_km / distance)
    earth = np.arcsin(np.clip(EARTH_RADIUS / radius, 0, 1))
    cross = np.linalg.norm(np.cross(-r, to_sun), axis=1)
    return solar, earth, np.arctan2(cross, np.sum(-r * to_sun, axis=1))


def illumination(position, sun):
    """Visible fraction of the solar disc, from 0 in umbra to 1 in full sunlight."""
    a, b, c = shadow_angles(position, sun)
    light = np.ones(len(a))
    light[c <= b - a] = 0.0
    annular = c <= a - b  # Earth smaller than the Sun and fully inside its disc
    light[annular] = 1 - (b[annular] / a[annular]) ** 2
    partial = (c < a + b) & (c > np.abs(b - a))
    x, y, d = a[partial], b[partial], c[partial]
    along = (d**2 + x**2 - y**2) / (2 * d)
    half = np.sqrt(np.maximum(x**2 - along**2, 0))
    # Planar disc overlap is accurate because the solar radius is only 0.27 degrees.
    hidden = (
        x**2 * np.arccos(np.clip(along / x, -1, 1))
        + y**2 * np.arccos(np.clip((d - along) / y, -1, 1))
        - d * half
    )
    light[partial] = 1 - hidden / (np.pi * x**2)
    return np.clip(light, 0, 1)


def _windows(grid, margin, function):
    """Intervals with negative margin, with boundaries refined to 10 ms."""
    result, start = [], 0.0 if margin[0] < 0 else None
    for (t0, m0), (t1, m1) in pairwise(zip(grid, margin, strict=True)):
        if (m0 < 0) == (m1 < 0):
            continue
        crossing = float(brentq(function, t0, t1, xtol=0.01))
        if m1 < 0:
            start = crossing
        else:
            result.append((start, crossing))
            start = None
    if start is not None:
        result.append((start, float(grid[-1])))
    return result


def size_power(grid, generated, orbit: EarthOrbit, system: PowerSystem) -> dict:
    """Smallest array and battery that keep this load running, over whole orbits.

    The array is scaled until the energy stored in sunlight, after charging losses, equals
    the energy drawn in the dark. The battery then covers the largest dip of the balanced
    charge curve without going deeper than the chosen limit. The balanced stretch repeats, so
    the dip may begin near its end and continue at its start.
    """
    laps = np.floor(grid[-1] / orbit.period_s + 1e-9)
    end = laps * orbit.period_s if laps >= 1 else grid[-1]
    inside = grid <= end + 1e-6
    t, power = grid[inside] / 3600, generated[inside]

    def stored(scale):
        net = power * scale - system.load_w
        flow = np.where(net > 0, net * system.charge_efficiency, net)
        return np.concatenate(([0.0], np.cumsum((flow[1:] + flow[:-1]) / 2 * np.diff(t))))

    if system.load_w <= 0 or power.max() <= 0:
        return {"array_area_m2": None, "battery_wh": None, "depth_limit_percent": None}
    high = 1.0
    while stored(high)[-1] < 0 and high < 1e6:
        high *= 2
    if stored(high)[-1] < 0:
        return {"array_area_m2": None, "battery_wh": None, "depth_limit_percent": None}
    scale = brentq(lambda k: stored(k)[-1], 0, high, xtol=1e-9)
    curve = stored(scale)
    curve = np.concatenate((curve, curve[-1] + curve))
    dip = float(np.max(np.maximum.accumulate(curve) - curve))
    return {
        "array_area_m2": float(scale * system.array_area_m2),
        "battery_wh": dip / (system.depth_limit_percent / 100),
        "depth_limit_percent": system.depth_limit_percent,
    }


def yearly_survey(orbit: EarthOrbit, days: int = 366) -> dict:
    """Daily beta angle and eclipse time per orbit with mean J2 nodal precession.

    The eclipse duration assumes a circular orbit at the mean radius and a
    cylindrical shadow, so it is a planning estimate for eccentric orbits.
    """
    day = np.arange(days, dtype=float)
    epochs = parse_epoch(orbit.epoch_utc).tt + TimeDelta(day * DAY_S, format="sec", scale="tt")
    earth, _ = get_body_barycentric_posvel("earth", epochs, ephemeris="builtin")
    sun, _ = get_body_barycentric_posvel("sun", epochs, ephemeris="builtin")
    direction = (sun.xyz - earth.xyz).to_value(u.km).T @ epoch_rotation(orbit).T
    direction /= np.linalg.norm(direction, axis=1)[:, None]
    inclination = np.radians(orbit.inclination_deg)
    p = orbit.a * (1 - orbit.e**2)
    rate = (
        -1.5
        * EARTH_J2
        * np.sqrt(EARTH_MU / orbit.a**3)
        * (EARTH_RADIUS / p) ** 2
        * np.cos(inclination)
    )
    node = np.radians(orbit.raan_deg) + rate * day * DAY_S
    normal = np.column_stack(
        (
            np.sin(inclination) * np.sin(node),
            -np.sin(inclination) * np.cos(node),
            np.full(days, np.cos(inclination)),
        )
    )
    beta = np.arcsin(np.clip(np.sum(normal * direction, axis=1), -1, 1))
    ratio = np.sqrt(1 - (EARTH_RADIUS / orbit.a) ** 2) / np.maximum(np.cos(beta), 1e-12)
    minutes = np.where(ratio < 1, np.arccos(np.clip(ratio, -1, 1)) / np.pi, 0)
    return {
        "day": day.tolist(),
        "beta_deg": np.degrees(beta).tolist(),
        "eclipse_minutes_per_orbit": (minutes * orbit.period_s / 60).tolist(),
        "node_rate_deg_day": float(np.degrees(rate) * DAY_S),
    }


def _generation(positions, suns, system: PowerSystem):
    """Visible share of the Sun and the power (W) of the array at each position (km)."""
    light = illumination(positions, suns)
    to_sun = suns - positions
    distance = np.linalg.norm(to_sun, axis=1)
    flux = SOLAR_CONSTANT_W_M2 * (AU_KM / distance) ** 2
    facing = np.ones(len(positions))
    if not system.sun_tracking:
        outward = positions / np.linalg.norm(positions, axis=1)[:, None]
        facing = np.maximum(np.sum(outward * to_sun, axis=1) / distance, 0)
    return light, flux * light * facing * system.array_area_m2 * system.array_efficiency


def analyze_eclipse_power(orbit: EarthOrbit, system: PowerSystem) -> dict:
    """Find eclipses, then integrate generation, load and battery charge over the study."""
    orbit.validate()
    system.validate()
    duration = orbit.duration_hours * 3600
    sun_at = _body_interpolator(orbit, "sun")
    step = min(20.0, orbit.period_s / 360)
    grid = np.linspace(0, duration, int(np.ceil(duration / step)) + 1)
    positions, suns = orbit.kepler(grid).positions_km, sun_at(grid)

    def margins(position, sun):
        solar, earth, separation = shadow_angles(position, sun)
        return separation - (earth - solar), separation - (earth + solar)

    def margin_at(index):
        return lambda t: float(
            margins(orbit.kepler(np.array([t])).positions_km, sun_at(np.array([t])))[index][0]
        )

    umbra_margin, any_margin = margins(positions, suns)
    umbra = _windows(grid, umbra_margin, margin_at(0))
    shadow = _windows(grid, any_margin, margin_at(1))

    light, generated = _generation(positions, suns, system)
    net = generated - system.load_w
    hours = np.diff(grid) / 3600
    energy = (net[1:] + net[:-1]) / 2 * hours
    charge = np.empty(len(grid))
    charge[0] = system.battery_wh * system.initial_charge_percent / 100
    unmet = 0.0
    for k, amount in enumerate(energy):
        level = charge[k] + (amount * system.charge_efficiency if amount > 0 else amount)
        unmet += max(0.0, -level)
        charge[k + 1] = min(max(level, 0.0), system.battery_wh)
    shown = np.linspace(0, len(grid) - 1, orbit.samples).round().astype(int)
    longest = max((end - start for start, end in shadow), default=0.0)
    normal = np.cross(positions[0], orbit.kepler(np.array([0.0])).velocities_km_s[0])
    beta = np.arcsin(
        np.clip(normal @ suns[0] / np.linalg.norm(normal) / np.linalg.norm(suns[0]), -1, 1)
    )
    final, start_charge = float(charge[-1]), float(charge[0])
    lap_change, whole_lap = None, (grid, generated)
    if duration >= orbit.period_s:
        lap_change = final - float(np.interp(duration - orbit.period_s, grid, charge))
    else:  # the sizes need at least one whole lap
        lap = replace(orbit, duration_hours=orbit.period_s / 3600)
        t = np.linspace(0, orbit.period_s, 361)
        whole_lap = (
            t,
            _generation(lap.kepler(t).positions_km, _body_interpolator(lap, "sun")(t), system)[1],
        )
    return {
        "elapsed_s": grid[shown].tolist(),
        "positions_km": positions[shown].tolist(),
        "sun_direction": (suns[shown] / np.linalg.norm(suns[shown], axis=1)[:, None]).tolist(),
        "illumination": light[shown].tolist(),
        "generated_w": generated[shown].tolist(),
        "battery_percent": (charge[shown] / system.battery_wh * 100).tolist(),
        "load_w": system.load_w,
        "eclipses": [{"start_s": a, "end_s": b, "duration_min": (b - a) / 60} for a, b in shadow],
        "umbra_total_s": float(sum(b - a for a, b in umbra)),
        "shadow_total_s": float(sum(b - a for a, b in shadow)),
        "longest_eclipse_min": longest / 60,
        "sunlit_fraction": 1 - float(sum(b - a for a, b in shadow)) / duration,
        "beta_deg": float(np.degrees(beta)),
        "average_generation_w": float(np.trapezoid(generated, grid) / duration),
        "minimum_battery_percent": float(charge.min() / system.battery_wh * 100),
        "final_battery_percent": final / system.battery_wh * 100,
        "battery_change_wh": final - start_charge,
        # Charge now against one lap earlier, at the same place of the orbit.
        "lap_change_wh": lap_change,
        "unmet_energy_wh": unmet,
        "period_s": float(orbit.period_s),
        "sizing": size_power(*whole_lap, orbit, system),
        "year": yearly_survey(orbit),
        "frame": FRAME,
        "epoch_utc": parse_epoch(orbit.epoch_utc).utc.isot + "Z",
        "notices": [
            "Spherical Earth with conical umbra and penumbra; atmospheric refraction is omitted.",
            "The detailed study uses an unperturbed orbit. The yearly survey adds mean J₂ nodal "
            "precession, a circular mean orbit and a cylindrical shadow.",
            "Constant array efficiency and load; no temperature, ageing or self-shading.",
            "Discharge is lossless; the charge efficiency applies to all stored energy.",
            "The suggested sizes balance the energy of this study exactly. They hold no margin for "
            "ageing, failures or a darker season.",
        ],
    }

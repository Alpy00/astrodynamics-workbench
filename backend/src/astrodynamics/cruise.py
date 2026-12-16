"""Restricted N-body sensitivity of a Lambert coast between two interior checkpoints."""

from dataclasses import dataclass
from datetime import date
from math import ceil

import astropy.units as u
import numpy as np
from astropy.coordinates import get_body_barycentric_posvel
from astropy.time import Time, TimeDelta
from scipy.integrate import solve_ivp
from scipy.interpolate import CubicSpline
from scipy.optimize import root

from astrodynamics.bodies import SUPPORTED_BODIES
from astrodynamics.constants import (
    DAY_S,
    MARS_MU_KM3_S2,
    SUN_MU_KM3_S2,
    VENUS_MU_KM3_S2,
)
from astrodynamics.ephemeris import date_to_utc_iso, get_heliocentric_state, tdb_elapsed_seconds
from astrodynamics.exceptions import EphemerisError, PropagationError, ValidationError
from astrodynamics.lambert import solve_zero_revolution_lambert
from astrodynamics.propagation import propagate_two_body
from astrodynamics.units import days_to_seconds
from astrodynamics.validation import validate_mission_epochs

# NAIF gm_de440.tpc in km^3/s^2. The giant planets include their satellite systems.
_PERTURBERS = (
    ("earth", 398600.43550702266),
    ("moon", 4902.80011845755),
    ("mars", MARS_MU_KM3_S2),
    ("venus", VENUS_MU_KM3_S2),
    ("jupiter", 126712764.1),
    ("saturn", 37940584.8418),
)


@dataclass(frozen=True)
class CruiseArc:
    positions_km: list[list[float]]
    speed_km_s: list[float]
    position_gap_km: list[float]
    velocity_gap_km_s: list[float]


@dataclass(frozen=True)
class CruiseComparison:
    frame: str
    bodies: list[str]
    buffer_days: int
    epochs_utc: list[str]
    elapsed_days: list[float]
    baseline: CruiseArc
    uncorrected: CruiseArc
    without_earth_gap_km: float | None
    corrected: CruiseArc | None
    entry_delta_v_km_s: float | None
    exit_delta_v_km_s: float | None


def _ephemeris(start: Time, duration: float, spacing: float) -> CubicSpline:
    """Interpolate Sun-relative ICRS positions (km) on a uniform TDB second grid."""
    times = np.linspace(0, duration, ceil(duration / spacing) + 1)
    epochs = start + TimeDelta(times, format="sec", scale="tdb")

    def position(name):
        pos, _ = get_body_barycentric_posvel(name, epochs, ephemeris="builtin")
        return pos.xyz.to_value(u.km).T

    try:
        sun = position("sun")
        positions = np.stack([position(name) - sun for name, _ in _PERTURBERS], axis=1)
        return CubicSpline(times, positions, extrapolate=False)
    except (ValueError, OSError, TypeError) as exc:
        raise EphemerisError("Unable to sample the cruise ephemeris.") from exc


def _gravity(r, bodies, mu):
    """Heliocentric acceleration (km/s²), including each body's pull on the Sun."""
    relative = bodies - r
    direct = relative / np.linalg.norm(relative, axis=1)[:, None] ** 3
    indirect = bodies / np.linalg.norm(bodies, axis=1)[:, None] ** 3
    return -SUN_MU_KM3_S2 * r / np.linalg.norm(r) ** 3 + mu @ (direct - indirect)


def _integrate(initial, times, ephemeris, *, omit_earth=False):
    """Propagate a massless probe on the same Sun-centred axes and TDB clock."""
    mu = np.array([0.0 if omit_earth and name == "earth" else gm for name, gm in _PERTURBERS])
    radii = np.array([SUPPORTED_BODIES[name].mean_radius_km for name, _ in _PERTURBERS])

    def derivative(t, state):
        r = state[:3]
        bodies = ephemeris(t)
        if np.linalg.norm(r) <= SUPPORTED_BODIES["sun"].mean_radius_km or np.any(
            np.linalg.norm(bodies - r, axis=1) <= radii
        ):
            raise PropagationError("Cruise passes inside a modelled body.")
        return np.concatenate((state[3:], _gravity(r, bodies, mu)))

    try:
        result = solve_ivp(
            derivative,
            (0, times[-1]),
            initial,
            method="DOP853",
            t_eval=times,
            rtol=2e-12,
            atol=1e-12,
            max_step=days_to_seconds(3),
        )
    except (ValueError, FloatingPointError, OverflowError) as exc:
        raise PropagationError("Invalid multi-body cruise state.") from exc
    if not result.success or not np.isfinite(result.y).all():
        raise PropagationError("The multi-body cruise could not be integrated.")
    return result.y.T


def _arc(states, baseline):
    def norms(values):
        return np.linalg.norm(values, axis=1).tolist()

    return CruiseArc(
        positions_km=states[:, :3].tolist(),
        speed_km_s=norms(states[:, 3:]),
        position_gap_km=norms(states[:, :3] - baseline[:, :3]),
        velocity_gap_km_s=norms(states[:, 3:] - baseline[:, 3:]),
    )


def _retarget(baseline, times, ephemeris):
    """Shoot for the reference exit position. Keep the final velocity mismatch separate."""

    def trial(delta):
        initial = baseline[0].copy()
        initial[3:] += delta
        return _integrate(initial, times, ephemeris)

    def residual(delta):
        return trial(delta)[-1, :3] - baseline[-1, :3]

    try:
        fit = root(residual, np.zeros(3), options={"maxfev": 32, "eps": 1e-12})
        states = trial(fit.x)
    except (PropagationError, ValueError, FloatingPointError):
        return None
    if np.linalg.norm(states[-1, :3] - baseline[-1, :3]) > 0.1:
        return None
    return _arc(states, baseline)


def compare_cruise(departure: date, tof_days: int, buffer_days: int = 5) -> CruiseComparison:
    """Compare a solar Lambert coast with ephemeris-driven point masses.

    UTC midnights define endpoints. Integrate in TDB seconds in Sun-centred,
    ICRS-parallel axes. Distances are km and velocities km/s. Exclude equal
    TDB-day intervals at both planet centres. The uncorrected case starts
    from the identical two-body state. The optional two-impulse experiment
    restores position then velocity at the exit, without changing mission budgets.
    """
    arrival = validate_mission_epochs(departure, tof_days)
    if tof_days < 30 or buffer_days not in (5, 10):
        raise ValidationError("Use at least 30 flight days and a 5 or 10 day buffer.")
    duration = tdb_elapsed_seconds(departure, arrival)
    earth = get_heliocentric_state("earth", date_to_utc_iso(departure))
    mars = get_heliocentric_state("mars", date_to_utc_iso(arrival))
    solution = solve_zero_revolution_lambert(
        SUN_MU_KM3_S2, earth.position_km, mars.position_km, duration
    )
    pad = days_to_seconds(buffer_days)
    times = np.linspace(0, duration - 2 * pad, 121)
    coast = propagate_two_body(
        earth.position_km, solution.departure_velocity_km_s, np.r_[0, pad], SUN_MU_KM3_S2
    )
    reference = propagate_two_body(
        coast.positions_km[-1], coast.velocities_km_s[-1], times, SUN_MU_KM3_S2
    )
    baseline = np.column_stack((reference.positions_km, reference.velocities_km_s))
    start = Time(departure.isoformat(), scale="utc").tdb + TimeDelta(pad, format="sec", scale="tdb")
    epochs = (start + TimeDelta(times, format="sec", scale="tdb")).utc
    epochs.precision = 0
    ephemeris = _ephemeris(start, times[-1], DAY_S / 4)
    free = _integrate(baseline[0], times, ephemeris)
    # Diagnostic only. Keep the Moon and the ephemerides fixed while removing both Earth terms.
    try:
        other = _integrate(baseline[0], times, ephemeris, omit_earth=True)
        no_earth = float(np.linalg.norm(other[-1, :3] - baseline[-1, :3]))
    except PropagationError:
        no_earth = None
    corrected = _retarget(baseline, times, ephemeris)
    return CruiseComparison(
        frame="Sun-centred, ICRS-parallel axes with indirect acceleration of the origin",
        bodies=["sun", *[name for name, _ in _PERTURBERS]],
        buffer_days=buffer_days,
        epochs_utc=[stamp + "Z" for stamp in epochs.isot],
        elapsed_days=((pad + times) / DAY_S).tolist(),
        baseline=_arc(baseline, baseline),
        uncorrected=_arc(free, baseline),
        without_earth_gap_km=no_earth,
        corrected=corrected,
        entry_delta_v_km_s=corrected.velocity_gap_km_s[0] if corrected else None,
        exit_delta_v_km_s=corrected.velocity_gap_km_s[-1] if corrected else None,
    )

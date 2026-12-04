"""Lambert boundary-value wrappers with stable domain errors."""

from dataclasses import dataclass

import numpy as np
from lamberthub import izzo2015
from numpy.typing import NDArray

from astrodynamics.exceptions import LambertSolutionError

Vector = NDArray[np.float64]


@dataclass(frozen=True, slots=True)
class LambertSolution:
    """Zero-revolution prograde low-path transfer endpoint velocities in km/s."""

    departure_velocity_km_s: Vector
    arrival_velocity_km_s: Vector
    solver: str = "Izzo 2015 (lamberthub)"
    revolutions: int = 0
    prograde: bool = True
    low_path: bool = True


def solve_zero_revolution_lambert(
    mu_km3_s2: float,
    departure_position_km: Vector,
    arrival_position_km: Vector,
    tof_s: float,
) -> LambertSolution:
    """Solve a prograde, zero-revolution, low-path Lambert transfer.

    Inputs use km, seconds, and km^3/s^2 in a common heliocentric inertial frame.
    The returned transfer velocities use km/s in that same frame. Collinear,
    non-finite, or non-positive-time cases raise ``LambertSolutionError``.
    """

    r1 = np.asarray(departure_position_km, dtype=np.float64)
    r2 = np.asarray(arrival_position_km, dtype=np.float64)
    if r1.shape != (3,) or r2.shape != (3,):
        raise LambertSolutionError("Lambert endpoint positions must be three-vectors.")
    if mu_km3_s2 <= 0 or tof_s <= 0:
        raise LambertSolutionError("Lambert gravitational parameter and time must be positive.")
    if not np.all(np.isfinite(np.concatenate((r1, r2, [mu_km3_s2, tof_s])))):
        raise LambertSolutionError("Lambert inputs must be finite.")
    if np.linalg.norm(np.cross(r1, r2)) < 1e-12 * np.linalg.norm(r1) * np.linalg.norm(r2):
        raise LambertSolutionError("Lambert endpoints are collinear for the selected branch.")
    try:
        v1, v2 = izzo2015(
            mu_km3_s2,
            r1,
            r2,
            tof_s,
            M=0,
            prograde=True,
            low_path=True,
            maxiter=50,
            atol=1e-8,
            rtol=1e-10,
        )
    except (ValueError, RuntimeError, ZeroDivisionError) as exc:
        raise LambertSolutionError(f"Izzo solver did not converge: {exc}") from exc
    v1_array = np.asarray(v1, dtype=np.float64)
    v2_array = np.asarray(v2, dtype=np.float64)
    if not np.all(np.isfinite(np.concatenate((v1_array, v2_array)))):
        raise LambertSolutionError("Izzo solver returned a non-finite velocity.")
    return LambertSolution(v1_array, v2_array)

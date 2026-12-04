"""Numerical two-body Cartesian propagation."""

from dataclasses import dataclass

import numpy as np
from numpy.typing import NDArray
from scipy.integrate import solve_ivp

from astrodynamics.exceptions import PropagationError

Vector = NDArray[np.float64]


@dataclass(frozen=True, slots=True)
class PropagationResult:
    """Cartesian two-body states in km and km/s at elapsed seconds."""

    elapsed_s: Vector
    positions_km: NDArray[np.float64]
    velocities_km_s: NDArray[np.float64]


def specific_orbital_energy_km2_s2(position_km: Vector, velocity_km_s: Vector, mu: float) -> float:
    """Return v^2/2 - mu/r in km^2/s^2."""

    return float(np.dot(velocity_km_s, velocity_km_s) / 2 - mu / np.linalg.norm(position_km))


def specific_angular_momentum_km2_s(position_km: Vector, velocity_km_s: Vector) -> Vector:
    """Return the specific angular-momentum vector r x v in km^2/s."""

    return np.cross(position_km, velocity_km_s)


def _two_body_derivative(_time_s: float, state: Vector, mu_km3_s2: float) -> Vector:
    position = state[:3]
    radius = np.linalg.norm(position)
    acceleration = -mu_km3_s2 * position / radius**3
    return np.concatenate((state[3:], acceleration))


def propagate_two_body(
    position_km: Vector,
    velocity_km_s: Vector,
    elapsed_s: Vector,
    mu_km3_s2: float,
) -> PropagationResult:
    """Propagate a Cartesian state under point-mass two-body gravity.

    All states share the input inertial frame. The integration uses DOP853 with
    tight tolerances suitable for visualization and conservation regression tests.
    Perturbations, finite burns, and mass dynamics are intentionally absent.
    """

    epochs = np.asarray(elapsed_s, dtype=np.float64)
    position = np.asarray(position_km, dtype=np.float64)
    velocity = np.asarray(velocity_km_s, dtype=np.float64)
    if (
        position.shape != (3,)
        or velocity.shape != (3,)
        or not np.all(np.isfinite(position))
        or not np.all(np.isfinite(velocity))
    ):
        raise PropagationError("Position and velocity must each contain three finite components.")
    if np.linalg.norm(position) == 0:
        raise PropagationError("Position magnitude must be greater than zero.")
    if (
        epochs.ndim != 1
        or len(epochs) < 2
        or not np.all(np.isfinite(epochs))
        or epochs[0] != 0
        or np.any(np.diff(epochs) <= 0)
    ):
        raise PropagationError(
            "Elapsed times must be finite, strictly increasing and start at zero."
        )
    if not np.isfinite(mu_km3_s2) or mu_km3_s2 <= 0:
        raise PropagationError("Gravitational parameter must be finite and positive.")
    initial_state = np.concatenate((position, velocity))
    try:
        solution = solve_ivp(
            _two_body_derivative,
            (0.0, float(epochs[-1])),
            initial_state,
            args=(mu_km3_s2,),
            method="DOP853",
            t_eval=epochs,
            rtol=1e-10,
            atol=1e-9,
        )
    except (ValueError, FloatingPointError, OverflowError) as exc:
        raise PropagationError(f"Two-body integration failed: {exc}") from exc
    if not solution.success:
        raise PropagationError(f"Two-body integration failed: {solution.message}")
    if solution.y.shape != (6, len(epochs)) or not np.all(np.isfinite(solution.y)):
        raise PropagationError("Two-body integration returned invalid state samples.")
    return PropagationResult(epochs, solution.y[:3].T, solution.y[3:].T)

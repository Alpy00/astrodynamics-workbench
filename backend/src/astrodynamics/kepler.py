"""Analytical elliptic Kepler propagation; km, km/s, elapsed SI seconds, radians.

All vectors share one fixed central-body inertial frame. No perturbations.
The mean anomaly evolves analytically; Kepler's equation is solved numerically.
"""

import numpy as np

from astrodynamics.exceptions import PropagationError, ValidationError
from astrodynamics.orbital_elements import _perifocal_to_inertial_matrix
from astrodynamics.propagation import PropagationResult


def propagate_elliptic_elements(a, e, inclination, raan, argp, nu0, elapsed_s, mu):
    """Propagate finite elliptic elements using E - e sin(E) = M, without time stepping."""
    values = np.asarray([a, e, inclination, raan, argp, nu0, mu], dtype=float)
    times = np.asarray(elapsed_s, dtype=float)
    if not np.all(np.isfinite(values)) or a <= 0 or mu <= 0 or not 0 <= e < 0.95:
        raise ValidationError("Kepler propagation requires a > 0, mu > 0 and 0 <= e < 0.95.")
    if not 0 <= inclination <= np.pi:
        raise ValidationError("Inclination must be between 0 and pi radians.")
    if times.ndim != 1 or not len(times) or not np.all(np.isfinite(times)):
        raise ValidationError("Elapsed times must be a finite vector.")
    if np.any(times < 0) or np.any(np.diff(times) < 0):
        raise ValidationError("Elapsed times must be nonnegative and ordered.")
    eccentric0 = np.arctan2(np.sqrt(1 - e**2) * np.sin(nu0), e + np.cos(nu0))
    mean0 = eccentric0 - e * np.sin(eccentric0)
    mean_motion = np.sqrt(mu / a**3)
    mean = (mean0 + mean_motion * times + np.pi) % (2 * np.pi) - np.pi
    eccentric = mean.copy() if e < 0.8 else np.where(mean >= 0, np.pi, -np.pi)
    for _ in range(60):
        correction = (eccentric - e * np.sin(eccentric) - mean) / (1 - e * np.cos(eccentric))
        eccentric -= correction
        if np.max(np.abs(correction)) < 2e-14:
            break
    else:
        raise PropagationError("Kepler equation did not converge.")
    ce, se = np.cos(eccentric), np.sin(eccentric)
    factor = mean_motion * a / (1 - e * ce)
    position = np.column_stack((a * (ce - e), a * np.sqrt(1 - e**2) * se, np.zeros(len(times))))
    velocity = np.column_stack(
        (-factor * se, factor * np.sqrt(1 - e**2) * ce, np.zeros(len(times)))
    )
    rotation = _perifocal_to_inertial_matrix(inclination, raan, argp)
    return PropagationResult(times, position @ rotation.T, velocity @ rotation.T)

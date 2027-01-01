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


def _stumpff(psi):
    """Stumpff functions C(psi) and S(psi), with series near the parabolic limit."""
    c = np.full_like(psi, 0.5)
    s = np.full_like(psi, 1 / 6)
    small = np.abs(psi) < 1e-3
    x = psi[small]
    c[small] = 1 / 2 - x / 24 + x**2 / 720 - x**3 / 40320
    s[small] = 1 / 6 - x / 120 + x**2 / 5040 - x**3 / 362880
    elliptic = psi >= 1e-3
    root = np.sqrt(psi[elliptic])
    c[elliptic] = (1 - np.cos(root)) / root**2
    s[elliptic] = (root - np.sin(root)) / root**3
    hyperbolic = psi <= -1e-3
    root = np.sqrt(-psi[hyperbolic])
    c[hyperbolic] = (np.cosh(root) - 1) / root**2
    s[hyperbolic] = (np.sinh(root) - root) / root**3
    return c, s


def propagate_universal(states, elapsed_s, mu):
    """Advance a batch of Cartesian states through any conic with universal variables.

    ``states`` is (n, 6) in km and km/s, ``elapsed_s`` is a scalar or (n,) and may be
    negative, ``mu`` is km^3/s^2. All vectors share one inertial frame. Laguerre
    iteration solves the universal Kepler equation; no time stepping is involved.
    """
    y = np.atleast_2d(np.asarray(states, dtype=float))
    dt = np.broadcast_to(np.asarray(elapsed_s, dtype=float), (len(y),))
    r, v = y[:, :3], y[:, 3:]
    r0 = np.linalg.norm(r, axis=1)
    if y.shape[1] != 6 or not np.all(np.isfinite(y)) or not np.all(np.isfinite(dt)):
        raise PropagationError("Universal propagation requires finite six-component states.")
    if mu <= 0 or np.any(r0 == 0):
        raise PropagationError("Universal propagation requires positive mu and radius.")
    root_mu = np.sqrt(mu)
    sigma = np.sum(r * v, axis=1) / root_mu
    alpha = 2 / r0 - np.sum(v * v, axis=1) / mu
    chi = root_mu * dt * np.where(alpha > 0, alpha, 1 / r0)
    # A long hyperbolic arc grows like a logarithm, and the linear guess then overflows cosh.
    far = (alpha < 0) & (np.sqrt(np.maximum(-alpha, 0)) * np.abs(chi) > 3)
    if np.any(far):
        sign, b = np.sign(dt[far]), np.sqrt(-1 / alpha[far])
        ratio = -2 * root_mu * alpha[far] * np.abs(dt[far])
        ratio = ratio / (sign * sigma[far] + b * (1 - alpha[far] * r0[far]))
        chi[far] = np.where(ratio > 1, sign * b * np.log(np.maximum(ratio, 1)), chi[far])
    for _ in range(80):
        psi = alpha * chi**2
        c, s = _stumpff(psi)
        f = sigma * chi**2 * c + (1 - alpha * r0) * chi**3 * s + r0 * chi - root_mu * dt
        df = sigma * chi * (1 - psi * s) + (1 - alpha * r0) * chi**2 * c + r0
        ddf = sigma * (1 - psi * c) + (1 - alpha * r0) * chi * (1 - psi * s)
        slope = np.sqrt(np.abs(16 * df**2 - 20 * f * ddf))
        step = 5 * f / (df + np.where(df >= 0, slope, -slope))
        chi = chi - step
        if not np.all(np.isfinite(chi)):
            break
        if np.all(np.abs(step) <= 1e-13 * np.maximum(1, np.abs(chi))):
            break
    else:
        # Roundoff can stall just above the step tolerance; accept only a closed equation.
        if np.any(np.abs(f) > 1e-9 * np.maximum(root_mu * np.abs(dt), r0)):
            raise PropagationError("Universal Kepler equation did not converge.")
    if not np.all(np.isfinite(chi)):
        raise PropagationError("Universal Kepler equation did not converge.")
    psi = alpha * chi**2
    c, s = _stumpff(psi)
    f = 1 - chi**2 * c / r0
    g = dt - chi**3 * s / root_mu
    position = f[:, None] * r + g[:, None] * v
    radius = np.linalg.norm(position, axis=1)
    f_dot = root_mu / (radius * r0) * chi * (psi * s - 1)
    g_dot = 1 - chi**2 * c / radius
    return np.hstack((position, f_dot[:, None] * r + g_dot[:, None] * v))


def transition_matrices(states, elapsed_s, mu):
    """Central-difference (n, 6, 6) state transition matrices of the Kepler flow."""
    y = np.atleast_2d(np.asarray(states, dtype=float))
    n = len(y)
    dt = np.broadcast_to(np.asarray(elapsed_s, dtype=float), (n,))
    steps = np.hstack(
        (
            np.repeat(np.linalg.norm(y[:, :3], axis=1)[:, None], 3, axis=1),
            np.repeat(np.linalg.norm(y[:, 3:], axis=1)[:, None], 3, axis=1),
        )
    )
    steps = steps * 3e-6
    offsets = steps[:, :, None] * np.eye(6)[None]
    batch = np.concatenate((y[:, None, :] + offsets, y[:, None, :] - offsets), axis=1)
    moved = propagate_universal(batch.reshape(-1, 6), np.repeat(dt, 12), mu).reshape(n, 12, 6)
    return np.swapaxes((moved[:, :6] - moved[:, 6:]) / (2 * steps[:, :, None]), 1, 2)

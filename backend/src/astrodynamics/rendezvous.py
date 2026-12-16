"""Two-impulse rendezvous near a circular Earth orbit.

The Clohessy-Wiltshire equations give a first estimate of the departure burn. Differential
correction then makes the exact two-body relative path reach the hold point.

Target-centred rotating axes: x radial outward, y along the target velocity,
z along the orbit normal. Core units are km, km/s and s.
"""

from dataclasses import dataclass

import numpy as np

from astrodynamics.earth_labs import EARTH_MU, EARTH_RADIUS
from astrodynamics.exceptions import PropagationError, ValidationError
from astrodynamics.kepler import propagate_universal


@dataclass(frozen=True)
class RendezvousDesign:
    """Circular target altitude in km; relative positions km; relative velocities m/s."""

    target_altitude_km: float = 420.0
    position_km: tuple[float, float, float] = (-2.0, -15.0, 0.5)
    velocity_m_s: tuple[float, float, float] = (0.0, 3.4, 0.0)
    hold_position_km: tuple[float, float, float] = (0.0, -0.25, 0.0)
    transfer_minutes: float = 60.0
    keep_out_km: float = 0.2

    def validate(self):
        values = np.r_[
            self.target_altitude_km,
            self.position_km,
            self.velocity_m_s,
            self.hold_position_km,
            self.transfer_minutes,
            self.keep_out_km,
        ]
        if len(values) != 12 or not np.all(np.isfinite(values)):
            raise ValidationError("Rendezvous inputs must be finite three-vectors and scalars.")
        if not 150 <= self.target_altitude_km <= 36_000:
            raise ValidationError("Target altitude must be between 150 and 36000 km.")
        if np.linalg.norm(self.position_km) > 200 or np.linalg.norm(self.hold_position_km) > 50:
            raise ValidationError("Start within 200 km and hold within 50 km of the target.")
        if np.linalg.norm(self.velocity_m_s) > 200:
            raise ValidationError("Relative speed must not exceed 200 m/s.")
        if not 1 <= self.transfer_minutes <= 3000:
            raise ValidationError("Transfer time must be between 1 and 3000 minutes.")
        if not 0 <= self.keep_out_km <= 20:
            raise ValidationError("Keep-out radius must be between 0 and 20 km.")


def cw_matrix(n: float, t: float) -> np.ndarray:
    """Closed-form 6x6 Clohessy-Wiltshire transition matrix for mean motion n (rad/s)."""
    s, c = np.sin(n * t), np.cos(n * t)
    return np.array(
        [
            [4 - 3 * c, 0, 0, s / n, 2 * (1 - c) / n, 0],
            [6 * (s - n * t), 1, 0, -2 * (1 - c) / n, (4 * s - 3 * n * t) / n, 0],
            [0, 0, c, 0, 0, s / n],
            [3 * n * s, 0, 0, c, 2 * s, 0],
            [-6 * n * (1 - c), 0, 0, -2 * s, 4 * c - 3, 0],
            [0, 0, -n * s, 0, 0, c],
        ]
    )


def two_impulse(n, start, velocity, end, duration):
    """Velocity changes (km/s) that leave `start` and stop at `end` after `duration`."""
    phi = cw_matrix(n, duration)
    if np.linalg.cond(phi[:3, 3:] * n) > 1e5:
        raise PropagationError(
            "This transfer time is close to a whole or half orbit, where the two-impulse "
            "solution is singular. Change it by a few minutes."
        )
    needed = np.linalg.solve(phi[:3, 3:], end - phi[:3, :3] @ start)
    arrival = phi[3:, :3] @ start + phi[3:, 3:] @ needed
    return needed - velocity, -arrival


def relative_to_inertial(relative, radius, n, angle):
    """Target and chaser inertial states from a rotating relative state, target at `angle`."""
    c, s = np.cos(angle), np.sin(angle)
    axes = np.array([[c, s, 0], [-s, c, 0], [0, 0, 1.0]])
    target = np.r_[radius * axes[0], radius * n * axes[1]]
    spin = np.array([0, 0, n])
    position = relative[:3] @ axes
    velocity = (relative[3:] + np.cross(spin, relative[:3])) @ axes
    return target, target + np.r_[position, velocity]


def nonlinear_relative(relative, radius, n, times):
    """Exact two-body relative states (rows of km, km/s) in the target's rotating axes."""
    target, chaser = relative_to_inertial(relative, radius, n, 0.0)
    a = propagate_universal(np.tile(target, (len(times), 1)), times, EARTH_MU)
    b = propagate_universal(np.tile(chaser, (len(times), 1)), times, EARTH_MU)
    c, s = np.cos(n * times), np.sin(n * times)
    d = b - a
    x, y = c * d[:, 0] + s * d[:, 1], -s * d[:, 0] + c * d[:, 1]
    u, v = c * d[:, 3] + s * d[:, 4], -s * d[:, 3] + c * d[:, 4]
    return np.column_stack((x, y, d[:, 2], u + n * y, v - n * x, d[:, 5]))


def correct_departure(n, radius, start, departure, end, duration):
    """Refine a departure velocity (km/s) until the two-body path reaches `end` within 1 mm.

    Returns the corrected velocity and the miss (km) of the uncorrected estimate.
    """
    sensitivity = cw_matrix(n, duration)[:3, 3:]
    times = np.array([duration])
    first_miss = None
    for _ in range(40):
        reached = nonlinear_relative(np.r_[start, departure], radius, n, times)[0, :3]
        miss = end - reached
        size = float(np.linalg.norm(miss))
        if first_miss is None:
            first_miss = size
        if size < 1e-6:
            return departure, first_miss
        if not np.isfinite(size) or size > 10 * first_miss:
            break
        departure = departure + np.linalg.solve(sensitivity, miss)
    raise PropagationError(
        "The burn could not be corrected for two-body motion. Start closer or change the "
        "transfer time."
    )


def plan_rendezvous(design: RendezvousDesign, samples: int = 241) -> dict:
    """Solve a two-burn transfer and check its clearance, both with exact two-body motion."""
    design.validate()
    radius = EARTH_RADIUS + design.target_altitude_km
    n = float(np.sqrt(EARTH_MU / radius**3))
    period = 2 * np.pi / n
    start = np.array(design.position_km, dtype=float)
    velocity = np.array(design.velocity_m_s, dtype=float) / 1000
    end = np.array(design.hold_position_km, dtype=float)
    duration = design.transfer_minutes * 60
    if duration > 3 * period:
        raise ValidationError("Transfer time must not exceed three target orbits.")
    estimate, _ = two_impulse(n, start, velocity, end, duration)
    departure, linear_miss = correct_departure(n, radius, start, velocity + estimate, end, duration)
    first = departure - velocity
    times = np.linspace(0, duration, samples)
    states = nonlinear_relative(np.r_[start, departure], radius, n, times)
    second = -states[-1, 3:]
    linear = np.array([cw_matrix(n, t)[:3] @ np.r_[start, velocity + estimate] for t in times])
    one_orbit = np.linspace(0, period, 181)
    coast = nonlinear_relative(np.r_[start, velocity], radius, n, one_orbit)
    drift = nonlinear_relative(states[-1], radius, n, one_orbit)
    distance = np.linalg.norm(states[:, :3], axis=1)
    drift_distance = np.linalg.norm(drift[:, :3], axis=1)
    scan_minutes, scan_cost = [], []
    for t in np.linspace(0.08, 2.0, 193) * period:
        scan_minutes.append(float(t / 60))
        try:
            one, two = two_impulse(n, start, velocity, end, t)
            scan_cost.append(float((np.linalg.norm(one) + np.linalg.norm(two)) * 1000))
        except PropagationError:
            scan_cost.append(None)
    usable = [(c, m) for c, m in zip(scan_cost, scan_minutes, strict=True) if c is not None]
    cheapest = min(usable)
    return {
        "elapsed_s": times.tolist(),
        "path_km": states[:, :3].tolist(),
        "relative_speed_m_s": (np.linalg.norm(states[:, 3:], axis=1) * 1000).tolist(),
        "range_km": distance.tolist(),
        "linear_path_km": linear.tolist(),
        "linear_miss_m": linear_miss * 1000,
        "burn_correction_m_s": float(np.linalg.norm(first - estimate) * 1000),
        "no_burn_path_km": coast[:, :3].tolist(),
        "missed_second_burn_path_km": drift[:, :3].tolist(),
        "burn_1_m_s": (first * 1000).tolist(),
        "burn_2_m_s": (second * 1000).tolist(),
        "burn_1_size_m_s": float(np.linalg.norm(first) * 1000),
        "burn_2_size_m_s": float(np.linalg.norm(second) * 1000),
        "total_delta_v_m_s": float((np.linalg.norm(first) + np.linalg.norm(second)) * 1000),
        "orbital_period_min": float(period / 60),
        "minimum_range_km": float(distance.min()),
        "missed_burn_minimum_range_km": float(drift_distance.min()),
        "keep_out_km": design.keep_out_km,
        "transfer_is_clear": bool(distance.min() >= design.keep_out_km),
        "missed_burn_is_clear": bool(drift_distance.min() >= design.keep_out_km),
        "scan": {"minutes": scan_minutes, "total_delta_v_m_s": scan_cost},
        "cheapest_scan": {"minutes": cheapest[1], "total_delta_v_m_s": cheapest[0]},
        "frame": "Target-centred rotating axes: x radial out, y along velocity, z orbit normal",
        "notices": [
            "Both spacecraft follow exact two-body motion. The target orbit is circular. "
            "Drag and J₂ are omitted.",
            "The transfer-time scan uses the linear Clohessy-Wiltshire estimate.",
            "Burns are instantaneous and error-free. Attitude, plume and docking "
            "constraints are omitted.",
            "Passive safety covers one orbit after a missed second burn, sampled 181 times."
            " Distances are measured at the plotted samples.",
        ],
    }

"""Canonical interplanetary trajectory performance metrics."""

import numpy as np
from numpy.typing import NDArray


def hyperbolic_excess_speed_km_s(
    transfer_velocity_km_s: NDArray[np.float64],
    planet_velocity_km_s: NDArray[np.float64],
) -> float:
    """Return |v_transfer - v_planet| in km/s in one common inertial frame."""

    return float(np.linalg.norm(transfer_velocity_km_s - planet_velocity_km_s))


def c3_km2_s2(departure_v_inf_km_s: float) -> float:
    """Return characteristic energy C3 = |v-infinity|^2 in km^2/s^2."""

    return departure_v_inf_km_s**2

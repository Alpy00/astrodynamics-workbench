"""Engine-off flight between the Earth and the Moon.

Geocentric ICRS states in km and km/s, elapsed time in TDB seconds after the epoch of the supplied
ephemeris. Forces: point-mass Earth, Moon and Sun plus the Earth's equatorial bulge (J2) about its
true pole at the middle of the arc.
"""

import numpy as np
from scipy.integrate import solve_ivp

from astrodynamics.earth_labs import j2_acceleration
from astrodynamics.exceptions import PropagationError
from astrodynamics.lunar_transfer import acceleration, earth_true_of_date_axes


def coast(ephemeris, state, start, end, bulge=True):
    """Dense path from ``start`` to ``end`` (s), forward or backward. Call it with a time.

    ``bulge=False`` leaves out J2, for states that were designed without it.
    """
    bodies = ephemeris.bodies
    axes = earth_true_of_date_axes(ephemeris.time((start + end) / 2))

    def derivative(t, y):
        near = bodies(t)
        pull = acceleration(y[:3], near[:3], near[3:])
        if bulge:
            pull = pull + j2_acceleration(axes @ y[:3]) @ axes
        return np.concatenate([y[3:], pull])

    solution = solve_ivp(
        derivative, (start, end), state, method="DOP853", rtol=1e-10, atol=1e-7, dense_output=True
    )
    if solution.status < 0:
        raise PropagationError(f"Coasting flight could not be computed: {solution.message}")
    return solution.sol

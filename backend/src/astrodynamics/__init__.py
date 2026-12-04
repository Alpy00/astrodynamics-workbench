"""Framework-independent astrodynamics calculations.

Unless a function explicitly says otherwise, internal vectors use km and km/s,
elapsed times use seconds, angles use radians, and gravitational parameters use
km^3/s^2.
"""

from astrodynamics.exceptions import AstrodynamicsError

__all__ = ["AstrodynamicsError"]

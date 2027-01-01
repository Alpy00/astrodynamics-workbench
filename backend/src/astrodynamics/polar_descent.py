"""Can a lander on its way to the south pole of the Moon see the Earth?

The descent follows a great circle to a ridge beside Shackleton crater. It comes either over the
near side, which faces the Earth, or over the far side. The Moon is a sphere of 1737.4 km, places
use the IAU mean-Earth/polar-axis frame and heights are above that sphere. The Earth is a point
at its centre; a clearance of one degree keeps practically the whole disc, which is 0.9 to 1.02
degrees in radius, in view.

From a height h the horizon lies below the level line by acos(R / (R + h)), which is 7.5 degrees at
15 km. All angles here are measured from that horizon. Hills, light time (1.3 s) and the question
which station on Earth is listening are left out.
"""

from functools import lru_cache

import numpy as np

from astrodynamics.earth_labs import parse_epoch
from astrodynamics.exceptions import ValidationError
from astrodynamics.landing_simulator import ORBIT_START_KM, starting_state
from astrodynamics.sun_earth_moon import (
    MOON_RADIUS_KM,
    body_to_frame,
    days,
    geocentric_state,
    in_body_frame,
    moon_orientation,
)

SITE_LATITUDE_DEG = -89.5
SITE_LONGITUDE_DEG = -137.0
SIDES = ("near", "far")
EARTH_CLEARANCE_DEG = 1.0
MONTH_DAYS = 28
MONTH_STEP_H = 3.0


def _earth_from_moon_km(epochs) -> np.ndarray:
    """Centre of the Earth in Moon-fixed axes, one row per epoch."""
    moon = geocentric_state(epochs)[0]
    return in_body_frame(body_to_frame(*moon_orientation(epochs)), -moon)


def _path_axes(side: str) -> tuple[np.ndarray, np.ndarray]:
    """Unit vectors to the site and, at right angles to it, back along the incoming path."""
    if side not in SIDES:
        raise ValidationError(f"Come in over the {' or the '.join(SIDES)} side.")
    lat, lon = np.radians([SITE_LATITUDE_DEG, SITE_LONGITUDE_DEG])
    site = np.array([np.cos(lat) * np.cos(lon), np.cos(lat) * np.sin(lon), np.sin(lat)])
    middle_of_near_side = np.array([1.0, 0.0, 0.0])
    back = middle_of_near_side - (middle_of_near_side @ site) * site
    back /= np.linalg.norm(back)
    return site, back if side == "near" else -back


def _above_horizon_deg(earth_km, downrange_m, height_m, side: str) -> np.ndarray:
    site, back = _path_axes(side)
    # Downrange counts up to zero at the site, so the lander is still behind it by that angle.
    behind = -np.atleast_1d(np.asarray(downrange_m, dtype=float)) / 1000 / MOON_RADIUS_KM
    height = np.atleast_1d(np.asarray(height_m, dtype=float)) / 1000
    up = np.cos(behind)[:, None] * site + np.sin(behind)[:, None] * back
    offset = earth_km - (MOON_RADIUS_KM + height)[:, None] * up
    offset /= np.linalg.norm(offset, axis=1)[:, None]
    level = np.degrees(np.arcsin(np.clip(np.sum(offset * up, axis=1), -1, 1)))
    ratio = MOON_RADIUS_KM / (MOON_RADIUS_KM + np.maximum(height, 0.0))
    return level + np.degrees(np.arccos(ratio))


@lru_cache(maxsize=64)
def _earth_at(start_utc: str) -> tuple[float, float, float]:
    return tuple(_earth_from_moon_km(parse_epoch(start_utc) + days(np.zeros(1)))[0])


def earth_above_horizon_deg(start_utc: str, downrange_m, height_m, side: str) -> np.ndarray:
    """Angle between the horizon and the Earth's centre, seen from points of one descent.

    The Earth is held where it is at ``start_utc``. It moves by about 0.01 degrees in the nine
    minutes of a landing.
    """
    return _above_horizon_deg(np.array(_earth_at(start_utc)), downrange_m, height_m, side)


@lru_cache(maxsize=8)
def earth_month(start_utc: str = "2027-01-01T00:00:00Z") -> dict:
    """The same angle over four weeks at both ends of the descent, for both sides."""
    hours = np.arange(0, MONTH_DAYS * 24 + 0.1, MONTH_STEP_H)
    epochs = parse_epoch(start_utc) + days(hours / 24)
    earth = _earth_from_moon_km(epochs)
    ones = np.ones(len(hours))
    first = starting_state("orbit", "robotic")
    return {
        "utc": [text[:19] + "Z" for text in epochs.utc.isot],
        "touchdown_deg": np.round(
            _above_horizon_deg(earth, 0 * ones, 0 * ones, "near"), 3
        ).tolist(),
        "start_deg": {
            side: np.round(
                _above_horizon_deg(earth, first.downrange_m * ones, first.height_m * ones, side), 3
            ).tolist()
            for side in SIDES
        },
        "clearance_deg": EARTH_CLEARANCE_DEG,
        "start_distance_km": ORBIT_START_KM["robotic"],
        "start_height_km": first.height_m / 1000,
        "site_latitude_deg": SITE_LATITUDE_DEG,
        "site_longitude_deg": SITE_LONGITUDE_DEG,
        "frame": (
            "Moon-fixed mean-Earth/polar-axis frame on a sphere of 1737.4 km. Angles are measured "
            "from the horizon of the lander to the centre of the Earth."
        ),
        "notices": [
            "The hills around the real crater are left out. They would hide the Earth more often.",
            "Every place on Earth can listen here. Lunar relay asks which stations see the Moon.",
            "The ground under the lander is still the invented one of the simulator.",
        ],
    }

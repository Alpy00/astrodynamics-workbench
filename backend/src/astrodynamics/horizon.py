"""The skyline around a ground station: how high hills reach above the level horizon.

Input is a table of ground heights along straight rays from the station. Heights are metres above
sea level, distances km along the ground, angles deg. Azimuth 0 is north and 90 is east. The Earth
is a sphere, and the usual 4/3 radius stands for the slight downward bend of radio waves.
"""

from dataclasses import dataclass

import numpy as np

from astrodynamics.exceptions import ValidationError

EARTH_RADIUS_KM = 6371.0
RADIO_RADIUS_KM = 4 / 3 * EARTH_RADIUS_KM
# From a high place the ground lies below the level. Nothing here needs an angle below this.
LOWEST_ANGLE_DEG = -5.0


@dataclass(frozen=True)
class Horizon:
    """Skyline in equal steps of azimuth, starting in the north. Straight lines join the steps."""

    angles_deg: tuple[float, ...]
    ground_m: float = 0.0

    def validate(self) -> "Horizon":
        angles = np.asarray(self.angles_deg, dtype=float)
        if len(angles) < 4 or not np.all(np.isfinite(angles)) or np.any(np.abs(angles) > 90):
            raise ValidationError("A skyline needs at least four angles between -90 and 90 deg.")
        return self

    def at(self, azimuth_deg):
        """Angle of the skyline (deg) in any direction."""
        angles = np.asarray(self.angles_deg)
        place = np.asarray(azimuth_deg, dtype=float) % 360 / 360 * len(angles)
        before = np.floor(place).astype(int)
        share = place - before
        size = len(angles)
        return angles[before % size] * (1 - share) + angles[(before + 1) % size] * share


def ray_distances_km(reach_km: float = 90.0) -> np.ndarray:
    """Distances of the samples: every 60 m in the first 12 km and every 200 m farther out.

    The nearest 500 m are left out, because a map cell there says little about the free view.
    """
    return np.concatenate([np.arange(0.5, 12, 0.06), np.arange(12, reach_km, 0.2)])


def _destination(latitude_deg: float, longitude_deg: float, turn_rad, distance_km):
    """Latitude and longitude (deg) of the places at a bearing and a distance, on a sphere."""
    lat, lon = np.radians([latitude_deg, longitude_deg])
    arc = np.asarray(distance_km, dtype=float) / EARTH_RADIUS_KM
    sine = np.sin(lat) * np.cos(arc) + np.cos(lat) * np.sin(arc) * np.cos(turn_rad)
    there = np.arcsin(np.clip(sine, -1, 1))
    east = np.arctan2(
        np.sin(turn_rad) * np.sin(arc) * np.cos(lat), np.cos(arc) - np.sin(lat) * sine
    )
    return np.degrees(there), (np.degrees(lon + east) + 180) % 360 - 180


def ray_points(latitude_deg: float, longitude_deg: float, azimuth_deg, distance_km):
    """Latitude and longitude (deg) at every distance along every azimuth."""
    turn = np.radians(np.asarray(azimuth_deg, dtype=float))[:, None]
    distance = np.asarray(distance_km, dtype=float)[None, :]
    return _destination(latitude_deg, longitude_deg, turn, distance)


def square_points(latitude_deg: float, longitude_deg: float, half_width_km: float, count: int):
    """Latitude and longitude (deg) of a square of places around the station.

    Rows run from north to south and columns from west to east, both in equal steps on the ground.
    """
    if count < 3 or count % 2 == 0 or half_width_km <= 0:
        raise ValidationError("A square needs an odd number of rows and a positive width.")
    steps = np.linspace(-half_width_km, half_width_km, count)
    east, north = np.meshgrid(steps, steps[::-1])
    distance = np.hypot(east, north)
    return _destination(latitude_deg, longitude_deg, np.arctan2(east, north), distance)


def skyline_deg(eye_m: float, distance_km, height_m) -> np.ndarray:
    """Highest angle (deg) along each ray. ``height_m`` has one row per ray."""
    distance = np.asarray(distance_km, dtype=float)
    drop_km = distance**2 / (2 * RADIO_RADIUS_KM)
    rise_km = (np.asarray(height_m, dtype=float) - eye_m) / 1000 - drop_km
    return np.maximum(np.degrees(np.arctan2(rise_km, distance)).max(axis=-1), LOWEST_ANGLE_DEG)


def widest(angles_deg: np.ndarray, per_step: int) -> np.ndarray:
    """Fewer steps of azimuth. Each keeps the highest ray up to half a step to either side."""
    angles = np.asarray(angles_deg, dtype=float)
    half = per_step // 2
    around = np.stack([np.roll(angles, shift) for shift in range(-half, half + 1)])
    return around.max(axis=0)[::per_step]

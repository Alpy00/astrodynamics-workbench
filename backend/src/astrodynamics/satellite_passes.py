"""When a satellite passes over a place, and whether it can be seen by eye.

Model
-----
* Motion: SGP4 from public mean elements (``sgp4.py``), or from a circular orbit the user
  describes, which is turned into mean elements without drag.
* Axes: SGP4 returns TEME axes. They are turned to Earth-fixed axes with Greenwich mean
  sidereal time (IAU 1982), UT1 taken as UTC and no polar motion. That costs well under a
  kilometre, less than SGP4's own error of a few kilometres per day.
* Observer: a WGS84 site. Angles are geometric: no refraction, hills or buildings.
* Seeing it by eye: the satellite is in sunlight (conical shadow of a spherical Earth), the
  Sun is at least 6 degrees below the observer's horizon (civil twilight has ended) and the
  satellite is above the chosen height in the sky. Brightness is not modelled.

Units: km, s, degrees at the boundary. All times are UTC.
"""

from dataclasses import dataclass

import erfa
import numpy as np
from astropy.time import Time, TimeDelta

from astrodynamics.constants import AU_KM
from astrodynamics.earth_labs import EARTH_J2, EARTH_MU, EARTH_RADIUS, parse_epoch
from astrodynamics.eclipse_power import illumination
from astrodynamics.exceptions import ValidationError
from astrodynamics.ground_tracks import GroundStation, station_observables
from astrodynamics.sgp4 import MeanElements, propagate

SEARCH_STEP_S = 10.0
DETAIL_STEP_S = 5.0
DARK_SUN_DEG = -6.0
MAX_DAYS = 10
MARGIN_S = 480.0
MAX_AGE_DAYS = 30.0


@dataclass(frozen=True)
class CircularOrbit:
    """A satellite of the user's own: circular height, tilt and where it starts."""

    altitude_km: float = 550.0
    inclination_deg: float = 53.0
    raan_deg: float = 0.0
    position_deg: float = 0.0

    def elements(self, epoch_utc: str) -> MeanElements:
        values = [self.altitude_km, self.inclination_deg, self.raan_deg, self.position_deg]
        if not np.all(np.isfinite(values)):
            raise ValidationError("Orbit inputs must be finite numbers.")
        if not 200 <= self.altitude_km <= 5000:
            raise ValidationError("Height must be 200 to 5000 km.")
        if not 0 <= self.inclination_deg <= 180:
            raise ValidationError("Tilt must be 0 to 180 degrees.")
        radius = EARTH_RADIUS + self.altitude_km
        return MeanElements(
            epoch_utc=epoch_utc,
            mean_motion_rev_day=float(np.sqrt(EARTH_MU / radius**3) * 86400 / (2 * np.pi)),
            eccentricity=0.0,
            inclination_deg=self.inclination_deg,
            raan_deg=self.raan_deg,
            argument_of_perigee_deg=0.0,
            mean_anomaly_deg=self.position_deg,
        )


def earth_fixed(position_teme, times: Time):
    """TEME to Earth-fixed axes with IAU 1982 sidereal time; UT1 = UTC, no polar motion."""
    utc = times.utc
    angle = erfa.gmst82(utc.jd1, utc.jd2)
    c, s = np.cos(angle), np.sin(angle)
    x, y, z = np.asarray(position_teme).T
    return np.column_stack((c * x + s * y, -s * x + c * y, z))


def sun_earth_fixed(times: Time):
    """Geocentric Sun position (km) in Earth-fixed axes, from ERFA's analytical Earth."""
    tt, utc = times.tt, times.utc
    heliocentric, _ = erfa.epv00(tt.jd1, tt.jd2)
    rotation = erfa.c2t06a(tt.jd1, tt.jd2, utc.jd1, utc.jd2, 0.0, 0.0)
    return np.einsum("nij,nj->ni", rotation, -heliocentric["p"] * AU_KM)


def _utc(start: Time, seconds) -> str:
    return (start + TimeDelta(float(seconds), format="sec")).utc.isot[:19] + "Z"


def _windows(flags):
    edges = np.flatnonzero(np.diff(np.r_[0, flags.astype(int), 0]))
    return list(zip(edges[::2], edges[1::2] - 1, strict=True))


def _crossing(t, value, limit, index, other):
    """Linear interpolation of the limit crossing between two neighbouring samples."""
    if not 0 <= other < len(t) or value[index] == value[other]:
        return float(t[index])
    fraction = (limit - value[index]) / (value[other] - value[index])
    return float(t[index] + np.clip(fraction, 0, 1) * (t[other] - t[index]))


def _highest(elevation_at, t, peak):
    """Time (s) of the highest point, narrowed from the samples next to index ``peak``.

    Overhead, a low satellite crosses several degrees between two samples.
    """
    low, high = t[max(peak - 1, 0)], t[min(peak + 1, len(t) - 1)]
    for _ in range(2):
        fine = np.linspace(low, high, 21)
        best = int(np.argmax(elevation_at(fine)))
        low, high = fine[max(best - 1, 0)], fine[min(best + 1, 20)]
    return float(fine[best])


def find_passes(
    elements: MeanElements, station: GroundStation, start_utc: str, days: float = 3.0
) -> dict:
    """List every pass above the station's lowest angle, with its sky path and visibility."""
    elements.validate()
    station.validate()
    if not np.isfinite(days) or not 0.1 <= days <= MAX_DAYS:
        raise ValidationError(f"Search 0.1 to {MAX_DAYS} days ahead.")
    start, epoch = parse_epoch(start_utc), parse_epoch(elements.epoch_utc)
    offset = float((start - epoch).to_value("sec"))
    if max(abs(offset), abs(offset + days * 86400)) > MAX_AGE_DAYS * 86400:
        raise ValidationError(
            f"Orbit data are only useful within {MAX_AGE_DAYS:.0f} days of their date."
        )

    def fixed(seconds):
        position, _ = propagate(elements, (offset + seconds) / 60)
        return earth_fixed(position, start + TimeDelta(seconds, format="sec"))

    grid = np.arange(0, days * 86400 + SEARCH_STEP_S, SEARCH_STEP_S)
    coarse = station_observables(fixed(grid), station)[0]
    mask = station.minimum_elevation_deg
    passes = []
    for first, last in _windows(coarse >= mask):
        low = max(0.0, grid[first] - MARGIN_S)
        high = min(grid[-1], grid[last] + MARGIN_S)
        t = np.arange(low, high + DETAIL_STEP_S / 2, DETAIL_STEP_S)
        path = fixed(t)
        elevation, azimuth, distance = station_observables(path, station)
        middle = np.searchsorted(t, (grid[first] + grid[last]) / 2)
        window = next(
            (a, b) for a, b in _windows(elevation >= mask) if b >= middle - 2 and a <= middle + 2
        )
        a, b = window
        moments = start + TimeDelta(t, format="sec")
        sun = sun_earth_fixed(moments)
        light = illumination(path, sun) > 0.5
        sun_height = station_observables(sun, station)[0]
        seen = light & (sun_height <= DARK_SUN_DEG)
        up = np.zeros(len(t), dtype=bool)
        up[a : b + 1] = True
        good = _windows(seen & up)
        best = max(good, key=lambda pair: pair[1] - pair[0]) if good else None
        peak = a + int(np.argmax(elevation[a : b + 1]))
        top = _highest(lambda value: station_observables(fixed(value), station)[0], t, peak)
        top_path = fixed(np.array([top]))
        top_elevation, top_azimuth, top_distance = (
            float(value[0]) for value in station_observables(top_path, station)
        )
        rise = _crossing(t, elevation, mask, a, a - 1)
        fall = _crossing(t, elevation, mask, b, b + 1)
        reason = "visible" if best else "daylight" if sun_height[peak] > DARK_SUN_DEG else "shadow"
        shown = slice(None, None, 2)
        passes.append(
            {
                "start_utc": _utc(start, rise),
                "peak_utc": _utc(start, top),
                "end_utc": _utc(start, fall),
                "duration_s": round(fall - rise, 1),
                "peak_elevation_deg": round(top_elevation, 1),
                "peak_distance_km": round(top_distance, 0),
                "start_azimuth_deg": round(float(azimuth[a]), 1),
                "peak_azimuth_deg": round(top_azimuth, 1),
                "end_azimuth_deg": round(float(azimuth[b]), 1),
                "sun_elevation_deg": round(float(sun_height[peak]), 1),
                "reason": reason,
                "visible": None
                if best is None
                else {
                    "start_utc": _utc(start, t[best[0]]),
                    "end_utc": _utc(start, t[best[1]]),
                    "duration_s": round(float(t[best[1]] - t[best[0]]), 0),
                    "peak_elevation_deg": round(
                        top_elevation
                        if t[best[0]] <= top <= t[best[1]]
                        else float(elevation[best[0] : best[1] + 1].max()),
                        1,
                    ),
                    "fades_into_shadow": bool(best[1] < b and not light[best[1] + 1]),
                },
                "cut": bool(first == 0 or last == len(grid) - 1),
                "path": {
                    "utc": [_utc(start, value) for value in t[shown]],
                    "azimuth_deg": np.round(azimuth[shown], 2).tolist(),
                    "elevation_deg": np.round(elevation[shown], 2).tolist(),
                    "distance_km": np.round(distance[shown], 0).tolist(),
                    "sunlit": light[shown].tolist(),
                    "seen": (seen & up)[shown].tolist(),
                    "dark_sky": (sun_height <= DARK_SUN_DEG)[shown].tolist(),
                    "position_km": np.round(path[shown], 1).tolist(),
                },
                "sun_direction": np.round(sun[peak] / np.linalg.norm(sun[peak]), 5).tolist(),
            }
        )

    day = np.arange(0, min(days, 1.0) * 86400 + 1, 60.0)
    lon, lat, height = erfa.gc2gd(1, fixed(day) * 1000)
    age = offset / 86400
    period = 1440 / elements.mean_motion_rev_day
    return {
        "passes": passes,
        "visible_count": sum(item["visible"] is not None for item in passes),
        "contact_minutes_per_day": round(sum(p["duration_s"] for p in passes) / 60 / days, 1),
        "station_km": np.round(station.ecef(), 3).tolist(),
        "track": {
            "longitude_deg": np.round(np.degrees(lon), 3).tolist(),
            "latitude_deg": np.round(np.degrees(lat), 3).tolist(),
        },
        "orbit": {
            "period_min": round(period, 2),
            "height_km": round(float(np.mean(height)) / 1000, 0),
            "inclination_deg": elements.inclination_deg,
            "westward_shift_deg": round(_westward_shift(elements), 1),
        },
        "data": {
            "epoch_utc": epoch.utc.isot[:19] + "Z",
            "age_days": round(age, 2),
        },
        "start_utc": _utc(start, 0),
        "days": days,
        "frame": "Observer's horizon at a WGS84 site; Earth-fixed axes from TEME with IAU 1982 "
        "sidereal time. Times are UTC.",
        "notices": [
            "SGP4 with public mean elements is typically good to a few kilometres on the day of "
            "the data and drifts by a few kilometres per day, so times can be off by some seconds.",
            "The International Space Station changes its orbit from time to time. A burn after "
            "the date of the data shifts every later pass.",
            "Angles are geometric. Refraction, hills, buildings and clouds are not included.",
            "“Visible” means the satellite is in sunlight while the Sun is at least 6° below "
            "your horizon. How bright it looks depends on its size and is not calculated.",
            "Passes shorter than 10 seconds above the lowest angle can be missed.",
        ],
    }


def _westward_shift(elements: MeanElements) -> float:
    """How far west (deg) the ground track moves per lap: Earth rotation minus node drift."""
    n = elements.mean_motion_rev_day * 2 * np.pi / 86400
    a = (EARTH_MU / n**2) ** (1 / 3)
    p = a * (1 - elements.eccentricity**2)
    drift = (
        -1.5 * EARTH_J2 * (EARTH_RADIUS / p) ** 2 * n * np.cos(np.radians(elements.inclination_deg))
    )
    return float(np.degrees((7.2921159e-5 - drift) * 2 * np.pi / n))

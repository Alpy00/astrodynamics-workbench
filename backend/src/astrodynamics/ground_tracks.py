"""WGS84 ground tracks and geometric single-station access windows.

Orbit axes: fixed mean equator/equinox of initial epoch. ERFA transforms through
GCRS to ITRS using IAU 2006/2000A; UT1 is approximated by UTC, xp=yp=0.
Times advance in TT SI seconds; all displayed epochs are UTC. No refraction,
terrain masking, link budget, light time or atmospheric propagation is included.
"""

from dataclasses import dataclass
from itertools import pairwise

import erfa
import numpy as np
from astropy.time import TimeDelta
from scipy.optimize import brentq, minimize_scalar

from astrodynamics.earth_labs import EarthOrbit, epoch_rotation, parse_epoch
from astrodynamics.exceptions import ValidationError


@dataclass(frozen=True)
class GroundStation:
    latitude_deg: float = 41.0
    longitude_deg: float = 29.0
    altitude_km: float = 0.0
    minimum_elevation_deg: float = 10.0

    def validate(self):
        values = [
            self.latitude_deg,
            self.longitude_deg,
            self.altitude_km,
            self.minimum_elevation_deg,
        ]
        if not np.all(np.isfinite(values)):
            raise ValidationError("Station parameters must be finite.")
        if not (-90 <= self.latitude_deg <= 90 and -180 <= self.longitude_deg <= 180):
            raise ValidationError("Station latitude/longitude is outside its valid range.")
        if not (-0.5 <= self.altitude_km <= 10 and 0 <= self.minimum_elevation_deg <= 89):
            raise ValidationError("Station height: -0.5 to 10 km; elevation mask: 0 to 89 degrees.")
        return self

    def ecef(self):
        return (
            erfa.gd2gc(
                1,
                np.radians(self.longitude_deg),
                np.radians(self.latitude_deg),
                self.altitude_km * 1000,
            )
            / 1000
        )


def terrestrial_positions(orbit: EarthOrbit, elapsed_s):
    """Mean-of-epoch -> GCRS -> ITRS position rotation; km. UT1=UTC, zero polar motion."""
    times = np.atleast_1d(np.asarray(elapsed_s, dtype=float))
    inertial = orbit.kepler(times).positions_km
    epochs = parse_epoch(orbit.epoch_utc).tt + TimeDelta(times, format="sec", scale="tt")
    tt, utc = epochs.tt, epochs.utc
    rotation = erfa.c2t06a(tt.jd1, tt.jd2, utc.jd1, utc.jd2, 0.0, 0.0)
    gcrs = inertial @ epoch_rotation(orbit)
    return np.einsum("nij,nj->ni", rotation, gcrs)


def station_observables(positions_ecef, station: GroundStation):
    """WGS84 geodetic station to topocentric east/north/up; deg and km."""
    offset = np.atleast_2d(positions_ecef) - station.ecef()
    lat, lon = np.radians([station.latitude_deg, station.longitude_deg])
    east = -np.sin(lon) * offset[:, 0] + np.cos(lon) * offset[:, 1]
    north = (
        -np.sin(lat) * np.cos(lon) * offset[:, 0]
        - np.sin(lat) * np.sin(lon) * offset[:, 1]
        + np.cos(lat) * offset[:, 2]
    )
    up = (
        np.cos(lat) * np.cos(lon) * offset[:, 0]
        + np.cos(lat) * np.sin(lon) * offset[:, 1]
        + np.sin(lat) * offset[:, 2]
    )
    ranges = np.linalg.norm(offset, axis=1)
    elevation = np.degrees(np.arctan2(up, np.hypot(east, north)))
    azimuth = np.degrees(np.arctan2(east, north)) % 360
    return elevation, azimuth, ranges


def _utc_label(orbit, t):
    return (parse_epoch(orbit.epoch_utc).tt + TimeDelta(t, format="sec", scale="tt")).utc.isot + "Z"


def access_grid(orbit):
    """Times (s) and Earth-fixed positions (km) on the <=20s grid of the event search."""
    duration = orbit.duration_hours * 3600
    step = min(20.0, orbit.period_s / 360)
    times = np.linspace(0, duration, int(np.ceil(duration / step)) + 1)
    return times, terrestrial_positions(orbit, times)


def find_access_windows(orbit, station, grid=None):
    """Bracket elevation crossings on <=20s grid; refine maxima and roots.

    Event search is independent of UI plot samples. Refined local maxima are
    inserted before root finding so short grazing passes are not discarded
    merely because their samples sit below the mask. Times are refined to 0.01s;
    this is numerical precision, not operational Earth-orientation accuracy.
    ``grid`` takes the result of ``access_grid`` so that several stations can share it.
    """
    duration = orbit.duration_hours * 3600
    grid, positions = access_grid(orbit) if grid is None else grid
    elevations = station_observables(positions, station)[0]

    def elevation_at(t):
        return float(station_observables(terrestrial_positions(orbit, [t]), station)[0][0])

    peak_indices = (
        np.where((elevations[1:-1] >= elevations[:-2]) & (elevations[1:-1] >= elevations[2:]))[0]
        + 1
    )
    refined = []
    for index in peak_indices:
        peak = minimize_scalar(
            lambda t: -elevation_at(t),
            bounds=(grid[index - 1], grid[index + 1]),
            method="bounded",
            options={"xatol": 0.01},
        )
        refined.append((float(peak.x), -float(peak.fun)))
    merged = sorted([*zip(grid.tolist(), elevations.tolist(), strict=True), *refined])
    mask = station.minimum_elevation_deg
    windows = []
    start = 0.0 if merged[0][1] >= mask else None
    for (t0, e0), (t1, e1) in pairwise(merged):
        if t1 == t0:
            continue
        if (e0 >= mask) != (e1 >= mask):
            crossing = brentq(lambda t: elevation_at(t) - mask, t0, t1, xtol=0.005)
            if e1 >= mask:
                start = crossing
            elif start is not None:
                windows.append((start, crossing))
                start = None
    if start is not None:
        windows.append((start, duration))
    result = []
    for start, end in windows:
        inside = [(t, el) for t, el in merged if start <= t <= end]
        inside += [(start, elevation_at(start)), (end, elevation_at(end))]
        peak_t, peak_el = max(inside, key=lambda pair: pair[1])
        result.append(
            {
                "start_utc": _utc_label(orbit, start),
                "end_utc": _utc_label(orbit, end),
                "peak_utc": _utc_label(orbit, peak_t),
                "start_s": start,
                "end_s": end,
                "duration_s": end - start,
                "peak_elevation_deg": peak_el,
                "peak_range_km": float(
                    station_observables(terrestrial_positions(orbit, [peak_t]), station)[2][0]
                ),
                "clipped_start": start == 0.0,
                "clipped_end": end == duration,
            }
        )
    return result


def analyze_ground_track(orbit: EarthOrbit, station: GroundStation):
    """Two-body trajectory, WGS84 subpoints, instantaneous visibility and access list."""
    orbit.validate()
    station.validate()
    if orbit.duration_hours > 72:
        raise ValidationError("Ground-track studies are limited to 72 hours.")
    elapsed = np.linspace(0, orbit.duration_hours * 3600, orbit.samples)
    ecef = terrestrial_positions(orbit, elapsed)
    lon, lat, height_m = erfa.gc2gd(1, ecef * 1000)
    elevation, azimuth, ranges = station_observables(ecef, station)
    passes = find_access_windows(orbit, station)
    return {
        "elapsed_s": elapsed.tolist(),
        "longitude_deg": np.degrees(lon).tolist(),
        "latitude_deg": np.degrees(lat).tolist(),
        "altitude_km": (height_m / 1000).tolist(),
        "elevation_deg": elevation.tolist(),
        "azimuth_deg": azimuth.tolist(),
        "range_km": ranges.tolist(),
        "visible": (elevation >= station.minimum_elevation_deg).tolist(),
        "passes": passes,
        "total_access_s": float(sum(p["duration_s"] for p in passes)),
        "period_s": float(orbit.period_s),
        "epoch_utc": parse_epoch(orbit.epoch_utc).utc.isot + "Z",
        "frame": "WGS84 geodetic latitude/longitude; IAU 2006/2000A Earth rotation",
        "notices": [
            "The trajectory is two-body; no J2, drag or third bodies in this laboratory.",
            "Inertial mean-of-epoch axes are transformed through GCRS to ITRS.",
            "Future UTC conversions assume the installed leap-second table.",
            "UT1 is approximated by UTC; polar motion is zero. No external EOP download is needed.",
            "Geometric access excludes terrain, refraction, light time and radio link constraints.",
            "Pass detection is independent of plot resolution; clipped windows are marked.",
        ],
    }

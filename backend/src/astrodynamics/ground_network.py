"""One satellite and several ground stations: joint contact time and the longest silence.

The orbit is two-body in the mean-of-epoch axes of ``EarthOrbit``. Passes come from the
single-station search in ``ground_tracks``, so one station gives the same passes here as there.
Lengths are km, angles deg and times seconds from the epoch. A pass is geometric: the satellite
stands above the lowest useful angle. Every station is always free, and radio strength is not
considered.
"""

from itertools import combinations

import numpy as np

from astrodynamics.earth_labs import EarthOrbit, parse_epoch
from astrodynamics.exceptions import ValidationError
from astrodynamics.ground_tracks import (
    GroundStation,
    _utc_label,
    access_grid,
    find_access_windows,
    station_observables,
    terrestrial_positions,
)
from astrodynamics.windows import (
    longest_gap,
    merge_windows,
    overlap_windows,
    total_seconds,
)

MAX_STATIONS = 6
MAX_HOURS = 72
MAX_CANDIDATES = 80
SITE_STEP_S = 30.0
SITE_CELL_DEG = 5.0
# Earth rotation angle in turns per day of UT1 (IAU 2000).
TURNS_PER_DAY = 1.00273781191135448
# Contact circles need one height. Longer ellipses get none.
CIRCLE_HEIGHT_RANGE_KM = 200.0

Station = tuple[str, GroundStation]


def check_network(orbit: EarthOrbit, stations: list[Station], minimum: int = 1) -> None:
    orbit.validate()
    if orbit.duration_hours > MAX_HOURS:
        raise ValidationError(f"Ground network studies are limited to {MAX_HOURS} hours.")
    if not minimum <= len(stations) <= MAX_STATIONS:
        raise ValidationError(f"Choose {minimum} to {MAX_STATIONS} stations.")
    for _, station in stations:
        station.validate()


def network_windows(windows: list[list], duration_s: float) -> dict:
    """Joint contact of several stations from the windows of each one.

    ``longest_gap`` counts the time before the first and after the last contact. Such a gap may go
    on outside the study, which ``open`` marks. Of equally long gaps the earliest is returned.
    """
    merged = merge_windows([pair for station in windows for pair in station], duration_s)
    shared = [
        pair for a, b in combinations(windows, 2) for pair in overlap_windows(a, b, duration_s)
    ]
    gap = longest_gap(merged, duration_s)
    total = total_seconds(merged)
    return {
        "merged_windows": merged,
        "total_access_s": total,
        "availability_fraction": total / duration_s,
        "overlap_s": total_seconds(merge_windows(shared, duration_s)),
        "longest_gap_s": gap[1] - gap[0] if gap else 0.0,
        "longest_gap": {
            "start_s": gap[0],
            "end_s": gap[1],
            "open": gap[0] == 0 or gap[1] == duration_s,
        }
        if gap
        else None,
    }


def contact_circle(orbit: EarthOrbit, station: GroundStation) -> dict | None:
    """Ground points below a satellite that stands exactly at the station's lowest angle.

    Drawn on a round Earth at the mean height, so only for nearly circular orbits.
    """
    if orbit.apogee_altitude_km - orbit.perigee_altitude_km > CIRCLE_HEIGHT_RANGE_KM:
        return None
    radius = np.linalg.norm(station.ecef())
    low = np.radians(station.minimum_elevation_deg)
    reach = np.arccos(radius * np.cos(low) / orbit.a) - low
    lat, lon = np.radians([station.latitude_deg, station.longitude_deg])
    turn = np.linspace(0, 2 * np.pi, 73)
    sine = np.sin(lat) * np.cos(reach) + np.cos(lat) * np.sin(reach) * np.cos(turn)
    around = np.arctan2(
        np.sin(turn) * np.sin(reach) * np.cos(lat), np.cos(reach) - np.sin(lat) * sine
    )
    return {
        "longitude_deg": np.round((np.degrees(lon + around) + 180) % 360 - 180, 2).tolist(),
        "latitude_deg": np.round(np.degrees(np.arcsin(sine)), 2).tolist(),
    }


def _track(orbit: EarthOrbit, duration_s: float) -> dict:
    """Display samples. The axes are the Earth-fixed ones at the epoch, held still afterwards."""
    step = float(np.clip(orbit.period_s / 90, 30, 300))
    times = np.linspace(0, duration_s, int(np.ceil(duration_s / step)) + 1)
    fixed = terrestrial_positions(orbit, times)
    angle = 2 * np.pi * TURNS_PER_DAY * times / 86400
    cos, sin = np.cos(angle), np.sin(angle)
    still = np.column_stack(
        [cos * fixed[:, 0] - sin * fixed[:, 1], sin * fixed[:, 0] + cos * fixed[:, 1], fixed[:, 2]]
    )
    radius = np.linalg.norm(fixed, axis=1)
    return {
        "elapsed_s": np.round(times, 1).tolist(),
        "longitude_deg": np.round(np.degrees(np.arctan2(fixed[:, 1], fixed[:, 0])), 2).tolist(),
        "latitude_deg": np.round(np.degrees(np.arcsin(fixed[:, 2] / radius)), 2).tolist(),
        "position_km": np.round(still, 1).tolist(),
        "earth_angle_deg": np.round(np.degrees(angle) % 360, 3).tolist(),
    }


def analyze_ground_network(orbit: EarthOrbit, stations: list[Station]) -> dict:
    """Passes of every station, and the joint result for every choice of these stations.

    ``networks`` holds all combinations, so a station can be switched off without a new calculation.
    What a station adds is the difference between the network with it and the network without it.
    """
    check_network(orbit, stations)
    duration = orbit.duration_hours * 3600
    grid = access_grid(orbit)
    passes = [find_access_windows(orbit, station, grid) for _, station in stations]
    windows = [[(p["start_s"], p["end_s"]) for p in own] for own in passes]
    networks = []
    for size in range(len(stations) + 1):
        for chosen in combinations(range(len(stations)), size):
            result = network_windows([windows[i] for i in chosen], duration)
            networks.append({"stations": list(chosen)} | result)
    return {
        "stations": [
            {
                "name": name,
                "latitude_deg": station.latitude_deg,
                "longitude_deg": station.longitude_deg,
                "minimum_elevation_deg": station.minimum_elevation_deg,
                "position_km": station.ecef().tolist(),
                "circle": contact_circle(orbit, station),
                "passes": own,
            }
            for (name, station), own in zip(stations, passes, strict=True)
        ],
        "networks": networks,
        "track": _track(orbit, duration),
        "duration_s": duration,
        "period_s": float(orbit.period_s),
        "epoch_utc": parse_epoch(orbit.epoch_utc).utc.isot + "Z",
        "end_utc": _utc_label(orbit, duration),
        "frame": (
            "WGS84 stations and Earth-fixed satellite positions; IAU 2006/2000A Earth rotation. "
            "The view from space uses the Earth-fixed axes of the start time, held still."
        ),
        "notices": [
            "The orbit is two-body. A real one also turns slowly, by a few degrees a day.",
            "UT1 is approximated by UTC and polar motion is zero.",
            "Contact is geometric: no hills, no bending in the air and no signal strength.",
            "Every station is free at every pass and takes over without a delay.",
            "A silence at the start or end of the study may last longer in reality.",
            "The circles on the map assume a round Earth and the mean height of the orbit.",
        ],
    }


def _sampled(ok: np.ndarray, duration_s: float, step: float) -> tuple[np.ndarray, np.ndarray]:
    """Longest gap (s) and share of time in contact for every column of a time-by-site table.

    A contact is taken to start half a step before its first sample and to end half a step after
    its last one, so a gap is known to about one step.
    """
    index = np.arange(len(ok))[:, None]
    last = np.maximum.accumulate(np.where(ok, index, -1), axis=0)
    before = np.vstack([np.full((1, ok.shape[1]), -1), last[:-1]])
    between = np.where(ok & (before >= 0), (index - before - 1) * step, 0).max(axis=0)
    first = np.where(ok.any(axis=0), np.argmax(ok, axis=0), 0)
    lead = np.maximum(0, (first - 0.5) * step)
    tail = np.maximum(0, (len(ok) - 1 - last[-1] - 0.5) * step)
    gap = np.where(ok.any(axis=0), np.maximum(between, np.maximum(lead, tail)), duration_s)
    return gap, ok.mean(axis=0)


def find_next_site(
    orbit: EarthOrbit,
    stations: list[Station],
    candidates: list[Station],
    minimum_elevation_deg: float = 10.0,
) -> dict:
    """Longest silence of the network if one more station stood at each place on Earth.

    The map has 5 deg cells and 30 s samples. It is a quick overview: the exact pass search of
    ``analyze_ground_network`` decides once a place has been chosen. Candidates are named places
    judged in the same way, best first.
    """
    check_network(orbit, stations, minimum=0)
    if len(candidates) > MAX_CANDIDATES:
        raise ValidationError(f"Compare at most {MAX_CANDIDATES} places.")
    duration = orbit.duration_hours * 3600
    count = int(np.ceil(duration / SITE_STEP_S))
    step = duration / count
    positions = terrestrial_positions(orbit, np.linspace(0, duration, count + 1))
    present = np.zeros(count + 1, dtype=bool)
    for _, station in stations:
        present |= station_observables(positions, station)[0] >= station.minimum_elevation_deg

    def judge(places: list[GroundStation]):
        gaps, shares = [], []
        for start in range(0, len(places), 72):
            part = [place.validate() for place in places[start : start + 72]]
            sites = np.array([place.ecef() for place in part])
            lat, lon = np.radians([[p.latitude_deg, p.longitude_deg] for p in part]).T
            up = np.column_stack(
                [np.cos(lat) * np.cos(lon), np.cos(lat) * np.sin(lon), np.sin(lat)]
            )
            height = positions @ up.T - np.sum(sites * up, axis=1)
            distance = np.sqrt(
                np.sum(positions**2, axis=1)[:, None]
                - 2 * positions @ sites.T
                + np.sum(sites**2, axis=1)
            )
            low = np.sin(np.radians([p.minimum_elevation_deg for p in part]))
            gap, share = _sampled((height >= low * distance) | present[:, None], duration, step)
            gaps.append(gap)
            shares.append(share)
        return np.concatenate(gaps), np.concatenate(shares)

    half = SITE_CELL_DEG / 2
    latitudes = np.arange(-90 + half, 90, SITE_CELL_DEG)
    longitudes = np.arange(-180 + half, 180, SITE_CELL_DEG)
    grid = [
        GroundStation(float(lat), float(lon), 0.0, minimum_elevation_deg)
        for lat in latitudes
        for lon in longitudes
    ]
    gaps, _ = judge(grid)
    now, share = _sampled(present[:, None], duration, step)
    named = []
    if candidates:
        named_gaps, named_shares = judge([place for _, place in candidates])
        named = [
            {
                "name": name,
                "latitude_deg": place.latitude_deg,
                "longitude_deg": place.longitude_deg,
                "longest_gap_s": float(gap),
                "availability_fraction": float(part),
            }
            for (name, place), gap, part in zip(candidates, named_gaps, named_shares, strict=True)
        ]
        named.sort(key=lambda item: (item["longest_gap_s"], -item["availability_fraction"]))
    return {
        "latitude_deg": latitudes.tolist(),
        "longitude_deg": longitudes.tolist(),
        "cell_deg": SITE_CELL_DEG,
        "longest_gap_s": np.round(gaps.reshape(len(latitudes), -1)).astype(int).tolist(),
        "current_longest_gap_s": float(now[0]),
        "current_availability_fraction": float(share[0]),
        "candidates": named,
        "step_s": step,
        "frame": "WGS84 places at sea level; IAU 2006/2000A Earth rotation.",
        "notices": [
            f"Sampled every {step:.0f} s, so a silence is known to about one step.",
            "The map does not know where the sea is, or where a station could really be built.",
        ],
    }

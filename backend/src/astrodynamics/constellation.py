"""Equal satellites on circular orbits, arranged in evenly spaced planes (Walker patterns).

Every arrangement is ``inclination: T/P/F``. ``T`` satellites share ``P`` planes equally, and each
plane is ``F`` steps ahead of the one before, where a step is a lap divided by ``T``. Only the
remainder of ``F`` after division by ``P`` matters.

Axes: the mean equator and equinox of the start time, held still. The Earth turns in them by its
rotation angle (IAU 2000), with bias, precession and nutation frozen at the start, which moves a
place by a few metres in three days. Orbits are two-body, so all planes keep their places. Places
lie on the WGS84 ellipsoid. Lengths are km, times seconds from the start and angles degrees unless
a name says otherwise. In view means geometric: the satellite stands at or above the lowest angle.

Three results differ in how exact they are. The timeline of the chosen place is solved to about
0.01 s. The comparison of all arrangements and the world map sample every satellite and interpolate
its rises and sets, which is good to about a second.
"""

from dataclasses import dataclass, replace
from functools import lru_cache

import erfa
import numpy as np
from scipy.optimize import minimize_scalar
from scipy.spatial import ConvexHull, QhullError

from astrodynamics.earth_labs import EARTH_MU, EARTH_RADIUS, EarthOrbit, epoch_rotation, parse_epoch
from astrodynamics.exceptions import ValidationError
from astrodynamics.ground_tracks import GroundStation
from astrodynamics.windows import Window, longest_gap, merge_windows, total_seconds, windows_above

MAX_SATELLITES = 72
MAX_DAYS = 3
MAX_ALTITUDE_KM = 60000
MAP_CELL_DEG = 5.0
# A satellite this far below the lowest angle at a sample cannot rise above it between samples.
HIDDEN_KM = 400.0
DAY_S = 86400.0
# Earth rotation angle in turns per day of UT1 (IAU 2000).
TURNS_PER_DAY = 1.00273781191135448
# How many satellites at once are worth a line of their own. Four give a position.
LEVELS = 4
# Closer than this counts as a meeting. Real satellites stray from their slots by kilometres.
MEETING_KM = 50.0


@dataclass(frozen=True)
class Constellation:
    """``planes`` orbits with ``per_plane`` satellites each, all at one height and tilt.

    ``spread_deg`` is the angle over which the planes are shared out: 360 puts them all the way
    round (a delta pattern), 180 half way round (a star pattern).
    """

    planes: int = 6
    per_plane: int = 2
    phase_steps: int = 1
    altitude_km: float = 1200.0
    inclination_deg: float = 53.0
    spread_deg: float = 360.0
    first_node_deg: float = 0.0
    duration_days: float = 1.0
    epoch_utc: str = "2026-12-26T00:00:00Z"

    def validate(self) -> "Constellation":
        counts = (self.planes, self.per_plane, self.phase_steps)
        if not all(isinstance(value, (int, np.integer)) for value in counts):
            raise ValidationError("Planes, satellites and steps must be whole numbers.")
        if self.planes < 1 or self.per_plane < 1 or not 0 <= self.phase_steps <= MAX_SATELLITES:
            raise ValidationError("Use at least one plane, one satellite in it and no fewer steps.")
        if self.total > MAX_SATELLITES:
            raise ValidationError(
                f"That makes {self.total} satellites. This page follows up to {MAX_SATELLITES}."
            )
        numbers = (
            self.altitude_km,
            self.inclination_deg,
            self.spread_deg,
            self.first_node_deg,
            self.duration_days,
        )
        if not np.all(np.isfinite(numbers)):
            raise ValidationError("Constellation inputs must be finite.")
        if not 150 <= self.altitude_km <= MAX_ALTITUDE_KM:
            raise ValidationError(f"The height must be between 150 and {MAX_ALTITUDE_KM} km.")
        if not 0 <= self.inclination_deg <= 180:
            raise ValidationError("The tilt must be between 0 and 180 degrees.")
        if not 0 < self.spread_deg <= 360:
            raise ValidationError(
                "The planes can be spread over more than 0 and up to 360 degrees."
            )
        if not 0.1 <= self.duration_days <= MAX_DAYS:
            raise ValidationError(f"Follow the satellites for 0.1 to {MAX_DAYS} days.")
        self.orbit().validate()
        return self

    @property
    def total(self) -> int:
        return self.planes * self.per_plane

    @property
    def radius_km(self) -> float:
        return EARTH_RADIUS + self.altitude_km

    @property
    def period_s(self) -> float:
        return float(2 * np.pi * np.sqrt(self.radius_km**3 / EARTH_MU))

    @property
    def duration_s(self) -> float:
        return self.duration_days * DAY_S

    @property
    def shift(self) -> int:
        """The steps that matter: a shift by ``planes`` steps moves each satellite one slot on."""
        return self.phase_steps % self.planes

    def slots(self) -> list[tuple[int, int]]:
        """Plane and starting place of every satellite, the latter in steps of a lap over ``T``."""
        return [
            (plane, (seat * self.planes + plane * self.shift) % self.total)
            for plane in range(self.planes)
            for seat in range(self.per_plane)
        ]

    def orbit(self, plane: int = 0, slot: int = 0) -> EarthOrbit:
        """One satellite as the single orbit that the ground-station calculations use."""
        node = self.first_node_deg + plane * self.spread_deg / self.planes
        return EarthOrbit(
            perigee_altitude_km=self.altitude_km,
            apogee_altitude_km=self.altitude_km,
            inclination_deg=self.inclination_deg,
            raan_deg=node,
            argument_of_periapsis_deg=0,
            true_anomaly_deg=slot * 360 / self.total,
            duration_hours=self.duration_days * 24,
            epoch_utc=self.epoch_utc,
        )


def plane_axes(design: Constellation) -> tuple[np.ndarray, np.ndarray]:
    """Unit vectors of each plane: toward its northward equator crossing, and a quarter lap on."""
    node = np.radians(
        design.first_node_deg + np.arange(design.planes) * design.spread_deg / design.planes
    )
    tilt = np.radians(design.inclination_deg)
    start = np.column_stack([np.cos(node), np.sin(node), np.zeros(design.planes)])
    quarter = np.column_stack(
        [
            -np.sin(node) * np.cos(tilt),
            np.cos(node) * np.cos(tilt),
            np.full(design.planes, np.sin(tilt)),
        ]
    )
    return start, quarter


class TurningEarth:
    """Turns Earth-fixed vectors into the still axes of the start time."""

    def __init__(self, design: Constellation):
        start = parse_epoch(design.epoch_utc)
        tt, utc = start.tt, start.utc
        earth_fixed = erfa.c2t06a(tt.jd1, tt.jd2, utc.jd1, utc.jd2, 0.0, 0.0)
        # Rows are Earth-fixed axes, columns the still axes of the orbits.
        self._start = earth_fixed @ epoch_rotation(design.orbit()).T

    @staticmethod
    def angle(t) -> np.ndarray:
        return 2 * np.pi * TURNS_PER_DAY * np.asarray(t, dtype=float) / DAY_S

    def still(self, vectors: np.ndarray, t: np.ndarray) -> np.ndarray:
        """Vectors (..., 3) at every time (n): an array (n, ..., 3)."""
        cos, sin = np.cos(self.angle(t)), np.sin(self.angle(t))
        x, y, z = np.moveaxis(np.asarray(vectors, dtype=float), -1, 0)
        turned = np.stack(
            [
                np.multiply.outer(cos, x) - np.multiply.outer(sin, y),
                np.multiply.outer(sin, x) + np.multiply.outer(cos, y),
                np.broadcast_to(z, (len(cos), *np.shape(z))),
            ],
            axis=-1,
        )
        return turned @ self._start


def _up(latitude_deg, longitude_deg) -> np.ndarray:
    lat, lon = np.radians(latitude_deg), np.radians(longitude_deg)
    return np.stack([np.cos(lat) * np.cos(lon), np.cos(lat) * np.sin(lon), np.sin(lat)], axis=-1)


def _rise(along_up, along_site, up_site, radius_km: float, site_km, low_deg: float):
    """Height (km) of a satellite above the cone of the lowest angle.

    ``along_up`` and ``along_site`` are the satellite's position times the upward direction and
    times the place. The result is zero exactly at the lowest angle and grows smoothly above it.
    """
    distance = np.sqrt(radius_km**2 + site_km**2 - 2 * along_site)
    return along_up - up_site - np.sin(np.radians(low_deg)) * distance


def place_windows(design: Constellation, place: GroundStation) -> list[list[Window]]:
    """Times (s) in which each satellite stands above the lowest angle of the place."""
    earth, radius = TurningEarth(design), design.radius_km
    site, up = place.ecef(), _up(place.latitude_deg, place.longitude_deg)
    up_site, size = float(site @ up), float(np.linalg.norm(site))
    start, quarter = plane_axes(design)
    rate, duration = 2 * np.pi / design.period_s, design.duration_s
    step = min(30.0, design.period_s / 180)
    times = np.linspace(0, duration, int(np.ceil(duration / step)) + 1)
    found = []
    for plane, slot in design.slots():
        first = 2 * np.pi * slot / design.total

        def rise(t, plane=plane, first=first):
            angle = first + rate * t
            moved = radius * (
                np.outer(np.cos(angle), start[plane]) + np.outer(np.sin(angle), quarter[plane])
            )
            both = earth.still(np.stack([up, site]), t)
            along = np.einsum("nij,nj->ni", both, moved)
            return _rise(
                along[:, 0], along[:, 1], up_site, radius, size, place.minimum_elevation_deg
            )

        found.append(windows_above(rise, times, 0.0))
    return found


def count_windows(windows: list[list[Window]], duration_s: float) -> list[dict]:
    """How many satellites are in view, as steps in time: ``start_s``, ``end_s`` and ``count``."""
    changes: dict[float, int] = {0.0: 0}
    for own in windows:
        for begin, end in own:
            changes[begin] = changes.get(begin, 0) + 1
            changes[end] = changes.get(end, 0) - 1
    moments, steps, count = sorted(changes), [], 0
    for begin, end in zip(moments, [*moments[1:], duration_s], strict=True):
        count += changes[begin]
        if end > begin:
            if steps and steps[-1]["count"] == count:
                steps[-1]["end_s"] = end
            else:
                steps.append({"start_s": begin, "end_s": end, "count": count})
    return steps


def _level(steps: list[dict], count: int, duration_s: float) -> dict:
    windows = merge_windows(
        [(item["start_s"], item["end_s"]) for item in steps if item["count"] >= count], duration_s
    )
    gap = longest_gap(windows, duration_s)
    return {
        "count": count,
        "windows": windows,
        "share": total_seconds(windows) / duration_s,
        "longest_gap_s": gap[1] - gap[0] if gap else 0.0,
        "longest_gap": {
            "start_s": gap[0],
            "end_s": gap[1],
            "open": gap[0] == 0 or gap[1] == duration_s,
        }
        if gap
        else None,
    }


Edges = tuple[np.ndarray, np.ndarray, np.ndarray]


def pass_edges(rise: np.ndarray) -> Edges:
    """Rises and sets of one satellite over many cases, from a time-by-case table.

    ``rise`` is the height above the cone of the lowest angle. The result lists the case, the
    moment in samples, and +1 for a rise or -1 for a set. Crossings between samples follow a
    parabola through three samples. So does a peak that stays below zero in the samples but rises
    above it between them. Every rise has a set, at the last sample if need be.
    """
    count, cases = rise.shape
    ok = rise >= 0
    row, column = np.divmod(np.flatnonzero(ok[1:] != ok[:-1]), cases)
    # Count from the sample in view outward: x = 0 there and x = 1 at the sample out of view.
    setting = ok[row, column]
    inside, outward = np.where(setting, row, row + 1), np.where(setting, 1, -1)
    top = rise[inside, column].astype(float)
    out = rise[inside + outward, column].astype(float)
    behind = rise[np.clip(inside - outward, 0, count - 1), column].astype(float)
    bend = (out + behind) / 2 - top
    slope = out - top - bend
    root = np.sqrt(np.maximum(slope**2 - 4 * bend * top, 0))
    x = np.clip(2 * top / np.maximum(root - slope, 1e-12), 0, 1)
    edges = [(column, inside + outward * x, np.where(setting, -1, 1))]

    middle = rise[1:-1]
    row, column = np.divmod(np.flatnonzero((middle < 0) & (middle > -HIDDEN_KM)), cases)
    left, top, right = (rise[row + shift, column].astype(float) for shift in (0, 1, 2))
    bend, slope = np.minimum((left + right) / 2 - top, -1e-9), (right - left) / 2
    peak = top - slope**2 / (4 * bend)
    real = (top >= left) & (top > right) & (peak > 0)
    centre = (row + 1 - slope / (2 * bend))[real]
    half = np.sqrt(peak[real] / -bend[real])
    one = np.ones(len(half), dtype=int)
    edges += [(column[real], centre - half, one), (column[real], centre + half, -one)]

    for moment, kind in ((0, 1), (count - 1, -1)):
        there = np.flatnonzero(ok[moment])
        edges.append((there, np.full(len(there), float(moment)), np.full(len(there), kind)))
    return tuple(np.concatenate(part) for part in zip(*edges, strict=True))


def gaps_between(edges: Edges, cases: int, last: float) -> tuple[np.ndarray, np.ndarray]:
    """Longest gap (samples) and share of time in view, for the passes of all satellites.

    ``last`` is the last sample. Silence before the first pass and after the last one counts.
    """
    everyone, none = np.arange(cases), np.zeros(cases, dtype=int)
    column = np.concatenate([edges[0], everyone, everyone])
    moment = np.concatenate([edges[1], np.zeros(cases), np.full(cases, float(last))])
    kind = np.concatenate([edges[2], none, none])
    order = np.argsort(column * (last + 1.0) + moment, kind="stable")
    column, moment, kind = column[order], moment[order], kind[order]
    # Rises and sets of one case add up to zero, so the count starts afresh for the next case.
    empty = np.flatnonzero((np.cumsum(kind)[:-1] == 0) & (column[:-1] == column[1:]))
    length = moment[empty + 1] - moment[empty]
    longest, silent = np.zeros(cases), np.zeros(cases)
    np.maximum.at(longest, column[empty], length)
    np.add.at(silent, column[empty], length)
    return longest, 1 - silent / last


def closest_approach(design: Constellation) -> float | None:
    """Smallest distance (km) that two satellites ever have. None for a single satellite.

    On circular orbits of one height two satellites come closest where their planes cross. With an
    angle b between the planes, and the second one d ahead of the first at that crossing, the
    distance is 2 a |sin(d/2)| cos(b/2).
    """
    total, planes, seats = design.total, design.planes, design.per_plane
    if total == 1:
        return None
    a, tilt = design.radius_km, np.radians(design.inclination_deg)
    closest = 2 * a * np.sin(np.pi / seats) if seats > 1 else np.inf
    if planes > 1:
        apart = np.arange(1, planes)
        half_node = np.radians(apart * design.spread_deg / planes) / 2
        between = np.arccos(
            np.clip(np.cos(tilt) ** 2 + np.sin(tilt) ** 2 * np.cos(2 * half_node), -1, 1)
        )
        steps = apart[:, None] * design.shift + planes * np.arange(seats)
        crossing = 2 * np.arctan2(np.cos(tilt) * np.sin(half_node), np.cos(half_node))
        ahead = 2 * np.pi * steps / total + crossing[:, None]
        distance = 2 * a * np.abs(np.sin(ahead / 2)) * np.cos(between / 2)[:, None]
        closest = min(closest, float(distance.min()))
    return float(closest)


def arrangements(total: int) -> list[tuple[int, int]]:
    """Every way to share ``total`` satellites among planes, with every shift that differs."""
    return [
        (planes, shift)
        for planes in range(1, total + 1)
        if total % planes == 0
        for shift in range(planes)
    ]


def _sample_times(design: Constellation, per_lap: int, longest_step_s: float) -> np.ndarray:
    step = min(design.period_s / per_lap, longest_step_s)
    return np.linspace(0, design.duration_s, int(np.ceil(design.duration_s / step)) + 1)


def compare_arrangements(design: Constellation, place: GroundStation) -> list[dict]:
    """The longest silence at the place for every arrangement of the same satellites.

    For one number of planes every shift uses the same planes and the same starting places, so
    the passes are found once for each of those and only combined differently.
    """
    earth, radius, total = TurningEarth(design), design.radius_km, design.total
    times = _sample_times(design, 240, 30.0)
    last, step = len(times) - 1, times[1]
    site, up = place.ecef(), _up(place.latitude_deg, place.longitude_deg)
    ups, sites = np.moveaxis(earth.still(np.stack([up, site]), times), 1, 0)
    up_site, size = float(site @ up), float(np.linalg.norm(site))
    angle = 2 * np.pi * (times[:, None] / design.period_s + np.arange(total) / total)
    cos, sin = np.cos(angle).astype(np.float32), np.sin(angle).astype(np.float32)
    results = []
    for planes in [n for n in range(1, total + 1) if total % n == 0]:
        trial = replace(design, planes=planes, per_plane=total // planes, phase_steps=0)
        start, quarter = plane_axes(trial)
        found = []
        for plane in range(planes):
            along = [
                radius
                * (
                    cos * (vectors @ start[plane]).astype(np.float32)[:, None]
                    + sin * (vectors @ quarter[plane]).astype(np.float32)[:, None]
                )
                for vectors in (ups, sites)
            ]
            rise = _rise(*along, up_site, radius, size, place.minimum_elevation_deg)
            slot, moment, kind = pass_edges(rise)
            found.append((np.full(len(slot), plane), slot % planes, moment, kind))
        plane, offset, moment, kind = (np.concatenate(p) for p in zip(*found, strict=True))
        # Starting places with one remainder belong to the same shift of this plane.
        shift, edge = np.nonzero(plane * np.arange(planes)[:, None] % planes == offset)
        gaps, shares = gaps_between((shift, moment[edge], kind[edge]), planes, last)
        for shift in range(planes):
            closest = closest_approach(replace(trial, phase_steps=shift))
            results.append(
                {
                    "planes": planes,
                    "per_plane": total // planes,
                    "phase_steps": shift,
                    "longest_gap_s": float(gaps[shift] * step),
                    "share": float(shares[shift]),
                    "closest_km": closest,
                    "meets": closest is not None and closest < MEETING_KM,
                }
            )
    return results


def world_map(design: Constellation, low_deg: float) -> dict:
    """Longest silence (s) at the centre of every 5 deg cell, sampled as described above."""
    earth, radius = TurningEarth(design), design.radius_km
    times = _sample_times(design, 90, 75.0)
    half = MAP_CELL_DEG / 2
    latitudes = np.arange(-90 + half, 90, MAP_CELL_DEG)
    longitudes = np.arange(-180 + half, 180, MAP_CELL_DEG)
    lat, lon = (axis.ravel() for axis in np.meshgrid(latitudes, longitudes, indexing="ij"))
    ups = _up(lat, lon)
    sites = erfa.gd2gc(1, np.radians(lon), np.radians(lat), np.zeros(len(lat))) / 1000
    up_site, size = np.sum(ups * sites, axis=1), np.linalg.norm(sites, axis=1)
    # Satellites are turned into Earth-fixed axes, so the places stand still.
    start, quarter = plane_axes(design)
    spin = earth.still(np.eye(3), times)
    fixed_start = np.einsum("nij,pj->npi", spin, start)
    fixed_quarter = np.einsum("nij,pj->npi", spin, quarter)
    phase = 2 * np.pi * times / design.period_s
    columns = [part.astype(np.float32).T for part in (ups, sites)]
    up_site, size = up_site.astype(np.float32), size.astype(np.float32)
    found = []
    for plane, slot in design.slots():
        angle = (phase + 2 * np.pi * slot / design.total)[:, None]
        moved = radius * (
            np.cos(angle) * fixed_start[:, plane] + np.sin(angle) * fixed_quarter[:, plane]
        )
        along = [moved.astype(np.float32) @ part for part in columns]
        found.append(pass_edges(_rise(*along, up_site, radius, size, low_deg)))
    edges = tuple(np.concatenate(part) for part in zip(*found, strict=True))
    gaps, shares = gaps_between(edges, len(lat), len(times) - 1)
    gaps = gaps * times[1]
    weight = np.cos(np.radians(lat))
    # Shown to the second, so shorter gaps count as none.
    gaps = np.round(gaps)
    always = gaps == 0
    return {
        "latitude_deg": latitudes.tolist(),
        "longitude_deg": longitudes.tolist(),
        "cell_deg": MAP_CELL_DEG,
        "longest_gap_s": gaps.reshape(len(latitudes), -1).astype(int).tolist(),
        "always_share": float(np.sum(weight * always) / weight.sum()),
        "average_share": float(np.sum(weight * shares) / weight.sum()),
        "worst_gap_s": float(gaps.max()),
        "never_share": float(np.sum(weight * (shares <= 0)) / weight.sum()),
        "step_s": float(times[1]),
    }


def _widest_hole(directions: np.ndarray) -> float:
    """Angle (rad) from the emptiest point on a sphere to the nearest of these directions.

    The points farthest from all satellites are the centres of the faces of their convex hull.
    """
    try:
        hull = ConvexHull(directions)
    except QhullError:
        # All satellites lie in one plane, so a pole of that plane is at least 90 deg away.
        normal = np.linalg.svd(directions - directions.mean(axis=0))[2][-1]
        return float(np.arccos(np.clip(-abs(directions[0] @ normal), -1, 1)))
    return float(np.arccos(np.clip(-hull.equations[:, 3].max(), -1, 1)))


def widest_hole_deg(design: Constellation) -> float | None:
    """Largest angle that any point on Earth ever has to the nearest point below a satellite.

    It depends on the arrangement and the tilt but not on the height. The pattern repeats after
    the time in which each satellite takes the place of the next one in its plane. Fewer than four
    satellites always leave more than half of the Earth out of view at some moment: None.
    """
    if design.total < 4:
        return None
    start, quarter = plane_axes(design)
    planes, slots = np.array(design.slots()).T
    first = 2 * np.pi * slots / design.total

    def hole(angle: float) -> float:
        turned = (first + angle)[:, None]
        return _widest_hole(np.cos(turned) * start[planes] + np.sin(turned) * quarter[planes])

    span = 2 * np.pi / design.per_plane
    count = max(24, min(181, int(np.ceil(np.degrees(span))) + 1))
    angles = np.linspace(0, span, count)
    holes = np.array([hole(angle) for angle in angles])
    best = holes.max()
    gap = angles[1]
    for index in np.argsort(-holes)[:3]:
        found = minimize_scalar(
            lambda angle: -hole(angle),
            bounds=(angles[index] - gap, angles[index] + gap),
            method="bounded",
            options={"xatol": 1e-5},
        )
        best = max(best, -found.fun)
    return float(np.degrees(best))


def always_covered_altitude(hole_deg: float | None, low_deg: float) -> float | None:
    """Lowest height (km) at which every place on a round Earth always sees a satellite."""
    if hole_deg is None or hole_deg + low_deg >= 89.9:
        return None
    hole, low = np.radians([hole_deg, low_deg])
    return float(EARTH_RADIUS * (np.cos(low) / np.cos(hole + low) - 1))


def view_circle(design: Constellation, place: GroundStation) -> dict:
    """The circle in which a satellite is in view: on the ground below it, and at its height.

    Both use a round Earth of the place's radius. ``sky_km`` is Earth-fixed.
    """
    site = np.linalg.norm(place.ecef())
    low = np.radians(place.minimum_elevation_deg)
    reach = np.arccos(site * np.cos(low) / design.radius_km) - low
    up = _up(place.latitude_deg, place.longitude_deg)
    lon = np.radians(place.longitude_deg)
    east = np.array([-np.sin(lon), np.cos(lon), 0.0])
    north = np.cross(up, east)
    turn = np.linspace(0, 2 * np.pi, 97)[:, None]
    ring = np.cos(reach) * up + np.sin(reach) * (np.cos(turn) * north + np.sin(turn) * east)
    return {
        "reach_deg": float(np.degrees(reach)),
        "longitude_deg": np.round(np.degrees(np.arctan2(ring[:, 1], ring[:, 0])), 2).tolist(),
        "latitude_deg": np.round(np.degrees(np.arcsin(ring[:, 2])), 2).tolist(),
        "sky_km": np.round(ring * design.radius_km, 1).tolist(),
    }


def _scene(design: Constellation) -> dict:
    """One lap of every plane, as points in space and as places on the ground below.

    Axes: the Earth-fixed ones of the start time, held still. A satellite moves on by one point of
    its ring every ``step_s`` seconds. In that time the Earth turns by ``earth_step_deg``, which
    has to be taken from the longitudes.
    """
    points = design.total * int(np.ceil(240 / design.total))
    angle = np.linspace(0, 2 * np.pi, points + 1)[:, None]
    start, quarter = plane_axes(design)
    to_scene = TurningEarth(design).still(np.eye(3), np.zeros(1))[0].T
    rings, places = [], []
    for one, two in zip(start, quarter, strict=True):
        ring = design.radius_km * (np.cos(angle) * one + np.sin(angle) * two) @ to_scene
        rings.append(np.round(ring, 1).tolist())
        longitude = np.degrees(np.arctan2(ring[:, 1], ring[:, 0]))
        latitude = np.degrees(np.arcsin(ring[:, 2] / design.radius_km))
        places.append(np.round(np.column_stack([longitude, latitude]), 2).tolist())
    step = design.period_s / points
    return {
        "rings_km": rings,
        "below_deg": places,
        "step_s": step,
        "earth_step_deg": float(np.degrees(TurningEarth.angle(step))),
    }


@lru_cache(maxsize=16)
def analyze_constellation(design: Constellation, name: str, place: GroundStation) -> dict:
    """The chosen arrangement at one place and over the world, beside all others of its size."""
    design.validate()
    place.validate()
    duration = design.duration_s
    windows = place_windows(design, place)
    steps = count_windows(windows, duration)
    levels = [_level(steps, count, duration) for count in range(1, LEVELS + 1)]
    counts = [item["count"] for item in steps]
    options = compare_arrangements(design, place)
    for option in options:
        option["chosen"] = (option["planes"], option["phase_steps"]) == (
            design.planes,
            design.shift,
        )
        if option["chosen"]:
            # The chosen one is known exactly.
            option["longest_gap_s"] = levels[0]["longest_gap_s"]
            option["share"] = levels[0]["share"]
    closest = closest_approach(design)
    hole = widest_hole_deg(design)
    scene = _scene(design)
    points = len(scene["rings_km"][0]) - 1
    return {
        "total": design.total,
        "planes": design.planes,
        "per_plane": design.per_plane,
        "phase_steps": design.shift,
        "phase_step_deg": 360 / design.total,
        "place": {
            "name": name,
            "latitude_deg": place.latitude_deg,
            "longitude_deg": place.longitude_deg,
            "minimum_elevation_deg": place.minimum_elevation_deg,
            "position_km": place.ecef().tolist(),
            "circle": view_circle(design, place),
        },
        "satellites": [
            {
                "plane": plane,
                "start": slot * points // design.total,
                "windows": np.round(own, 1).tolist(),
            }
            for (plane, slot), own in zip(design.slots(), windows, strict=True)
        ],
        "steps": steps,
        "levels": levels,
        "fewest": min(counts),
        "most": max(counts),
        "average": sum(i["count"] * (i["end_s"] - i["start_s"]) for i in steps) / duration,
        "passes": sum(len(own) for own in windows),
        "arrangements": options,
        "closest_km": closest,
        "meets": closest is not None and closest < MEETING_KM,
        "meeting_km": MEETING_KM,
        "widest_hole_deg": hole,
        "always_covered_altitude_km": always_covered_altitude(hole, place.minimum_elevation_deg),
        "map": world_map(design, place.minimum_elevation_deg),
        "scene": scene,
        "altitude_km": design.altitude_km,
        "period_s": design.period_s,
        "duration_s": duration,
        "epoch_utc": parse_epoch(design.epoch_utc).utc.isot + "Z",
        "frame": (
            "Orbits in the mean equator and equinox of the start time, places on WGS84, Earth "
            "rotation angle of IAU 2000. The view from space uses the Earth-fixed axes of the "
            "start time, held still."
        ),
        "notices": [
            "The orbits are perfect circles around a round pull. The bulge of the Earth slowly "
            "turns real planes, but all of them by the same amount, so the pattern stays.",
            "Real satellites drift in their slots and need small burns to stay there.",
            "In view is geometric: no hills, no bending in the air and no signal strength.",
            f"The comparison and the map are sampled and good to about a second. The map shows the "
            f"centre of each {MAP_CELL_DEG:.0f}° cell.",
            "On the map, neighbours on one latitude differ only because the study is short. Over "
            "months they would become alike.",
            f"Two satellites count as meeting when they pass within {MEETING_KM:.0f} km.",
            "The height for a view from everywhere assumes a round Earth.",
        ],
    }

"""When and how sharply a satellite can photograph one place, and when the picture arrives.

Orbit
-----
Circular and Sun-synchronous: the equatorial bulge turns the orbit once a year, so the satellite
passes at the same solar time every day. Secular J2 rates only, no drag and no corrections.
The tilt follows from the height. Axes: mean equator and equinox of date for the orbit, WGS84
for places. The Earth turns by its mean sidereal time with UT1 = UTC.

Camera
------
* One pixel covers ``p * distance / f``. The mirror blurs by ``1.22 * wavelength * distance / D``.
  Seen at an angle, both grow by ``1 / sin(elevation)``. The larger one is the detail.
* The camera looks up to ``max_look_deg`` away from straight down. The picture is taken at the
  moment when the satellite must turn least. It counts if the Sun is high enough over the place.

Data
----
Pictures of the place and of others go into a memory, and stations empty it, oldest first
(``store.py``). A picture taken while the memory is full is lost.

Units: km, s, deg, m for detail, bit; Gbit and Mbit/s where a name says so. No clouds.
"""

from dataclasses import dataclass, field, replace
from functools import lru_cache

import erfa
import numpy as np
from astropy.time import TimeDelta

from astrodynamics.earth_labs import EARTH_MU, EARTH_RADIUS, parse_epoch
from astrodynamics.exceptions import ValidationError
from astrodynamics.ground_tracks import GroundStation
from astrodynamics.orbit_gallery import sun_synchronous_inclination
from astrodynamics.satellite_passes import sun_earth_fixed
from astrodynamics.store import StoreRun, rates_from_windows, simulate_store
from astrodynamics.windows import merge_windows, total_seconds, windows_above

J2 = 1.08262668e-3
DAY_S = 86400.0
SIDEREAL_TURNS = 1.00273790935  # mean sidereal days per day of UT1
MEAN_SUN_DEG_DAY = 0.98564736
SEARCH_STEP_S = 30.0
WIDEST_LOOK_DEG = 60.0
LOWEST_ELEVATION_DEG = 10.0  # closer to the horizon haze and stretching ruin a picture
MAX_DAYS = 90
FASTEST_DOWNLOAD_MBIT_S = 1e5
MAX_STATIONS = 6
SHOWN_PASSES = 40
LOOKS_DEG = np.arange(5, 61, 2.5)
HEIGHTS_KM = np.arange(400, 801, 10)


@dataclass(frozen=True)
class Camera:
    """``bits_per_pixel`` counts all colours together, after compression."""

    focal_length_m: float = 3.6
    aperture_m: float = 0.35
    pixel_um: float = 6.5
    pixels_across: int = 8000
    bits_per_pixel: float = 12.0
    wavelength_nm: float = 550.0

    def validate(self) -> None:
        for name, value, low, high in (
            ("Focal length (m)", self.focal_length_m, 0.01, 50),
            ("Mirror width (m)", self.aperture_m, 0.005, 10),
            ("Pixel size (um)", self.pixel_um, 0.5, 100),
            ("Pixels across", self.pixels_across, 10, 200_000),
            ("Bits per pixel", self.bits_per_pixel, 0.1, 200),
            ("Wavelength (nm)", self.wavelength_nm, 200, 15_000),
        ):
            if not np.isfinite(value) or not low <= value <= high:
                raise ValidationError(f"{name} must be between {low:g} and {high:g}.")

    def pixel_m(self, distance_km, elevation_deg=90.0):
        """Ground size of one pixel in the stretched direction, m."""
        size = self.pixel_um * 1e-6 * np.asarray(distance_km) * 1000 / self.focal_length_m
        return size / np.sin(np.radians(elevation_deg))

    def blur_m(self, distance_km, elevation_deg=90.0):
        """Rayleigh limit of the mirror on the ground in the same direction, m."""
        angle = 1.22 * self.wavelength_nm * 1e-9 / self.aperture_m
        return angle * np.asarray(distance_km) * 1000 / np.sin(np.radians(elevation_deg))

    def detail_m(self, distance_km, elevation_deg=90.0):
        return np.maximum(
            self.pixel_m(distance_km, elevation_deg), self.blur_m(distance_km, elevation_deg)
        )

    def mirror_for_m(self, detail_m: float, distance_km: float) -> float:
        """Smallest mirror (m) that shows this detail straight below."""
        return 1.22 * self.wavelength_nm * 1e-9 * distance_km * 1000 / detail_m


@dataclass(frozen=True)
class ObservationDesign:
    epoch_utc: str = "2027-06-01T00:00:00Z"
    days: float = 30.0
    altitude_km: float = 510.0
    crossing_hour: float = 10.5
    northbound: bool = False
    start_position_deg: float = 0.0
    place: GroundStation = field(default=GroundStation(41.01, 28.98))
    max_look_deg: float = 30.0
    lowest_sun_deg: float = 15.0
    camera: Camera = field(default=Camera())
    strip_km: float = 20.0
    other_minutes: float = 1.5
    memory_gbit: float = 1000.0
    downlink_mbit_s: float = 300.0
    stations: tuple[tuple[str, GroundStation], ...] = ()

    def validate(self) -> None:
        for name, value, low, high in (
            ("Days", self.days, 1, MAX_DAYS),
            ("Height (km)", self.altitude_km, 300, 1500),
            ("Crossing time (h)", self.crossing_hour, 0, 24),
            ("Start position (deg)", self.start_position_deg, 0, 360),
            ("Side look (deg)", self.max_look_deg, 1, WIDEST_LOOK_DEG),
            ("Lowest Sun (deg)", self.lowest_sun_deg, -5, 80),
            ("Strip length (km)", self.strip_km, 1, 2000),
            ("Other pictures (minutes per lap)", self.other_minutes, 0, 40),
            ("Memory (Gbit)", self.memory_gbit, 0.1, 1e6),
            ("Download speed (Mbit/s)", self.downlink_mbit_s, 0.001, FASTEST_DOWNLOAD_MBIT_S),
        ):
            if not np.isfinite(value) or not low <= value <= high:
                raise ValidationError(f"{name} must be between {low:g} and {high:g}.")
        self.camera.validate()
        self.place.validate()
        if len(self.stations) > MAX_STATIONS:
            raise ValidationError(f"Choose up to {MAX_STATIONS} stations.")
        for _, station in self.stations:
            station.validate()

    @property
    def radius_km(self) -> float:
        return EARTH_RADIUS + self.altitude_km

    @property
    def inclination_deg(self) -> float:
        return float(sun_synchronous_inclination(self.radius_km))

    @property
    def duration_s(self) -> float:
        return self.days * DAY_S

    @property
    def lap_rate(self) -> float:
        """Laps from equator to equator, rad/s, with the secular pull of the bulge."""
        n = np.sqrt(EARTH_MU / self.radius_km**3)
        bulge = 1.5 * J2 * (EARTH_RADIUS / self.radius_km) ** 2
        return float(n * (1 + bulge * (3 - 4 * np.sin(np.radians(self.inclination_deg)) ** 2)))

    @property
    def ground_speed_km_s(self) -> float:
        return float(EARTH_RADIUS * np.sqrt(EARTH_MU / self.radius_km**3))

    @property
    def data_rate_bit_s(self) -> float:
        """The camera writes one line for every pixel length the satellite moves on."""
        lines = self.ground_speed_km_s * 1000 / float(self.camera.pixel_m(self.altitude_km))
        return lines * self.camera.pixels_across * self.camera.bits_per_pixel


class Flight:
    """Earth-fixed positions of the satellite at any time after the start."""

    def __init__(self, design: ObservationDesign):
        epoch = parse_epoch(design.epoch_utc)
        utc, tt = epoch.utc, epoch.tt
        self.epoch = epoch
        self.sidereal = erfa.gmst06(utc.jd1, utc.jd2, tt.jd1, tt.jd2)
        days = (utc.jd1 - 2451545.0) + utc.jd2
        mean_sun = 280.4606184 + MEAN_SUN_DEG_DAY * days
        # The given hour belongs to the pass over the day side.
        rising_hour = design.crossing_hour if design.northbound else design.crossing_hour + 12
        self.node = np.radians(mean_sun + 15 * (rising_hour - 12))
        self.first = np.radians(design.start_position_deg)
        self.radius, self.rate = design.radius_km, design.lap_rate
        self.tilt = np.radians(design.inclination_deg)

    def positions(self, seconds) -> np.ndarray:
        t = np.atleast_1d(np.asarray(seconds, dtype=float))
        u = self.first + self.rate * t
        turned = self.node + np.radians(MEAN_SUN_DEG_DAY) * t / DAY_S
        angle = turned - self.sidereal - 2 * np.pi * SIDEREAL_TURNS * t / DAY_S
        cu, su, c, s = np.cos(u), np.sin(u), np.cos(angle), np.sin(angle)
        ci, si = np.cos(self.tilt), np.sin(self.tilt)
        return self.radius * np.column_stack([cu * c - su * s * ci, cu * s + su * c * ci, su * si])


def _up(place: GroundStation) -> np.ndarray:
    lat, lon = np.radians([place.latitude_deg, place.longitude_deg])
    return np.array([np.cos(lat) * np.cos(lon), np.cos(lat) * np.sin(lon), np.sin(lat)])


def look(positions: np.ndarray, place: GroundStation):
    """Angle away from straight down, elevation at the place (deg) and distance (km)."""
    ray = positions - place.ecef()
    distance = np.linalg.norm(ray, axis=1)
    cosine = np.sum(ray * positions, axis=1) / distance / np.linalg.norm(positions, axis=1)
    off = np.degrees(np.arccos(np.clip(cosine, -1, 1)))
    elevation = np.degrees(np.arcsin(np.clip(ray @ _up(place) / distance, -1, 1)))
    return off, elevation, distance


def _reach(flight: Flight, place: GroundStation, limit_deg: float):
    """Positive while the satellite is well above the place's horizon and within the side look."""

    def value(t):
        off, elevation, _ = look(flight.positions(t), place)
        return np.minimum(limit_deg - off, elevation - LOWEST_ELEVATION_DEG)

    return value


def _best_moments(flight: Flight, place: GroundStation, windows) -> np.ndarray:
    """Time in each window at which the satellite must look least to the side."""
    if not windows:
        return np.empty(0)
    low, high = np.array(windows).T
    for _ in range(4):
        share = np.linspace(0, 1, 9)
        grid = low[:, None] + (high - low)[:, None] * share
        off = look(flight.positions(grid.ravel()), place)[0].reshape(grid.shape)
        pick = np.argmin(off, axis=1)
        rows = np.arange(len(low))
        low, high = grid[rows, np.maximum(pick - 1, 0)], grid[rows, np.minimum(pick + 1, 8)]
    return (low + high) / 2


def _passes(design: ObservationDesign, flight: Flight, limit_deg: float) -> dict:
    times = np.linspace(0, design.duration_s, int(np.ceil(design.duration_s / SEARCH_STEP_S)) + 1)
    windows = windows_above(_reach(flight, design.place, limit_deg), times, 0.0)
    moments = _best_moments(flight, design.place, windows)
    if not len(moments):
        empty = np.empty(0)
        return dict.fromkeys(("time", "off", "elevation", "distance", "sun"), empty) | {
            "windows": []
        }
    positions = flight.positions(moments)
    off, elevation, distance = look(positions, design.place)
    sun = sun_earth_fixed(flight.epoch + _seconds(moments)) - design.place.ecef()
    height = np.degrees(np.arcsin(sun @ _up(design.place) / np.linalg.norm(sun, axis=1)))
    return {
        "windows": windows,
        "time": moments,
        "off": off,
        "elevation": elevation,
        "distance": distance,
        "sun": height,
    }


def _seconds(values) -> TimeDelta:
    return TimeDelta(np.asarray(values, dtype=float), format="sec")


def _local_day(design: ObservationDesign, flight: Flight, seconds) -> np.ndarray:
    """Number of the solar day at the place, 0 for the day of the start."""
    utc = flight.epoch.utc
    start = (utc.jd1 + utc.jd2 + 0.5) % 1 + design.place.longitude_deg / 360
    return np.floor(start + np.asarray(seconds) / DAY_S).astype(int) - int(np.floor(start))


def _summary(design: ObservationDesign, flight: Flight, moments: np.ndarray) -> dict:
    """How many days have a picture, and the longest time without one (days)."""
    marks = np.concatenate([[0.0], np.sort(moments), [design.duration_s]])
    waits = np.diff(marks)
    worst = int(np.argmax(waits))
    return {
        "days_with_picture": len(set(_local_day(design, flight, moments).tolist())),
        "longest_wait_days": round(float(waits[worst]) / DAY_S, 2),
        "wait_from_s": round(float(marks[worst]), 0),
        "wait_open": worst in (0, len(waits) - 1),
    }


def _ground_point(position: np.ndarray, direction: np.ndarray) -> np.ndarray:
    """Where a view line meets a sphere of the Earth's radius below, km. Used for drawing only."""
    along = -(position @ direction)
    room = along**2 - (position @ position - EARTH_RADIUS**2)
    return position + direction * (along - np.sqrt(max(room, 0.0)))


def _picture_geometry(design: ObservationDesign, flight: Flight, moment: float) -> dict:
    """Path of the satellite around one picture and what the camera could reach, Earth-fixed."""
    offsets = np.arange(-240, 241, 12.0)
    track = flight.positions(moment + offsets)
    off, _, range_km = look(track, design.place)
    left, right = [], []
    limit = np.radians(design.max_look_deg)
    for index, position in enumerate(track):
        other = track[min(index + 1, len(track) - 1)] - track[max(index - 1, 0)]
        down = -position / np.linalg.norm(position)
        ahead = other - (other @ down) * down
        side = np.cross(down, ahead / np.linalg.norm(ahead))
        for sign, edge in ((-1, left), (1, right)):
            edge.append(_ground_point(position, np.cos(limit) * down + sign * np.sin(limit) * side))
    here = flight.positions([moment])[0]
    ahead = flight.positions([moment + 1])[0] - here
    up = _up(design.place)
    along = ahead - (ahead @ up) * up
    along /= np.linalg.norm(along)
    across = np.cross(up, along)
    _, elevation, distance = look(here[None], design.place)
    nadir_width = float(design.camera.pixel_m(distance[0])) * design.camera.pixels_across / 1000
    width = nadir_width / np.sin(np.radians(elevation[0]))
    centre = design.place.ecef()
    corners = [
        centre + a * along * design.strip_km / 2 + b * across * width / 2
        for a, b in ((-1, -1), (1, -1), (1, 1), (-1, 1), (-1, -1))
    ]
    return {
        "offset_s": offsets.tolist(),
        "track_km": np.round(track, 1).tolist(),
        "look_deg": np.round(off, 2).tolist(),
        "distance_km": np.round(range_km, 1).tolist(),
        "left_km": np.round(left, 1).tolist(),
        "right_km": np.round(right, 1).tolist(),
        "strip_km": np.round(corners, 2).tolist(),
        "strip_width_km": round(float(width), 1),
    }


def _utc(flight: Flight, seconds: float) -> str:
    return (flight.epoch + _seconds(float(seconds))).utc.isot[:19] + "Z"


def _other_windows(design: ObservationDesign) -> list[tuple[float, float]]:
    """Pictures for others: the same time on every lap, centred on the daytime equator crossing."""
    if design.other_minutes <= 0:
        return []
    half = design.other_minutes * 30
    crossing = 0.0 if design.northbound else np.pi
    first = (crossing - np.radians(design.start_position_deg)) % (2 * np.pi) / design.lap_rate
    lap = 2 * np.pi / design.lap_rate
    centres = np.arange(first - lap, design.duration_s + lap, lap)
    return [(float(c - half), float(c + half)) for c in centres]


def _heights(design: ObservationDesign) -> dict:
    """The same study at other heights. Only the orbit changes."""
    found, waits, detail = [], [], []
    for height in HEIGHTS_KM:
        other = replace(design, altitude_km=float(height))
        flight = Flight(other)
        passes = _passes(other, flight, design.max_look_deg)
        lit = passes["time"][passes["sun"] >= design.lowest_sun_deg]
        summary = _summary(other, flight, lit)
        found.append(summary["days_with_picture"])
        waits.append(summary["longest_wait_days"])
        detail.append(round(float(design.camera.detail_m(height)), 3))
    return {
        "height_km": HEIGHTS_KM.tolist(),
        "days_with_picture": found,
        "longest_wait_days": waits,
        "detail_m": detail,
    }


def orbit_passes(design: ObservationDesign) -> tuple[Flight, dict, list]:
    """Everything that depends on the orbit and the places, but not on camera or radio."""
    flight, duration = Flight(design), design.duration_s
    times = np.linspace(0, duration, int(np.ceil(duration / SEARCH_STEP_S)) + 1)
    contacts = []
    for _, station in design.stations:

        def height(t, station=station):
            return look(flight.positions(t), station)[1] - station.minimum_elevation_deg

        contacts.append(windows_above(height, times, 0.0))
    return flight, _passes(design, flight, design.max_look_deg), contacts


@dataclass(frozen=True)
class Observation:
    """Passes over the place and over the stations, and what the memory does in between."""

    flight: Flight
    passes: dict
    lit: np.ndarray
    # One list of windows per station, and all of them joined.
    contacts: list
    contact: list
    picture_s: float
    camera_on: list
    run: StoreRun

    def pictures(self, design: ObservationDesign) -> list[dict]:
        """Time (s), state and way home (s) of each daylight chance, in order of time."""
        found, end = [], design.duration_s
        for moment in self.passes["time"][self.lit].tolist():
            window = (moment - self.picture_s / 2, moment + self.picture_s / 2)
            share = self.run.lost_between(*window) / (design.data_rate_bit_s * self.picture_s)
            arrival = self.run.delivered_at(min(window[1], end))
            lost = share > 0.01
            state = "lost" if lost else "taken" if arrival is None else "delivered"
            found.append(
                {
                    "time_s": moment,
                    "state": state,
                    "arrives_s": None if arrival is None or lost else arrival - moment,
                }
            )
        return found


def observe(design: ObservationDesign, orbit: tuple | None = None) -> Observation:
    """Follow the passes and the memory. ``orbit`` reuses ``orbit_passes`` in a search."""
    flight, passes, contacts = orbit or orbit_passes(design)
    duration = design.duration_s
    lit = passes["sun"] >= design.lowest_sun_deg
    picture_s = design.strip_km / design.ground_speed_km_s
    pictures = [(float(t - picture_s / 2), float(t + picture_s / 2)) for t in passes["time"][lit]]
    camera_on = merge_windows([*pictures, *_other_windows(design)], duration)
    contact = merge_windows([pair for own in contacts for pair in own], duration)
    edges, (made, wanted) = rates_from_windows(
        [(camera_on, design.data_rate_bit_s), (contact, design.downlink_mbit_s * 1e6)], duration
    )
    run = simulate_store(edges, made, wanted, design.memory_gbit * 1e9)
    return Observation(flight, passes, lit, contacts, contact, picture_s, camera_on, run)


@lru_cache(maxsize=32)
def analyze_observation(design: ObservationDesign) -> dict:
    """Every chance to photograph the place, the memory, and other angles and heights.

    The result is cached. Do not change it.
    """
    design.validate()
    camera = design.camera
    seen = observe(design)
    flight, passes, lit, run = seen.flight, seen.passes, seen.lit, seen.run
    duration, contact, picture_s = design.duration_s, seen.contact, seen.picture_s
    stations = [
        {
            "name": name,
            "latitude_deg": station.latitude_deg,
            "longitude_deg": station.longitude_deg,
            "contact_minutes_per_day": round(total_seconds(own) / 60 / design.days, 1),
        }
        for (name, station), own in zip(design.stations, seen.contacts, strict=True)
    ]

    pictures = seen.pictures(design)
    order = 0
    chances = []
    for index, moment in enumerate(passes["time"]):
        start, end = passes["windows"][index]
        usable = bool(lit[index])
        item = {
            "time_s": round(float(moment), 1),
            "utc": _utc(flight, moment),
            "day": int(_local_day(design, flight, moment)),
            "solar_hour": round(
                float(
                    ((flight.epoch.utc.jd1 + 0.5) % 1 + flight.epoch.utc.jd2) * 24
                    + moment / 3600
                    + design.place.longitude_deg / 15
                )
                % 24,
                2,
            ),
            "reach_s": round(end - start, 1),
            "look_deg": round(float(passes["off"][index]), 2),
            "elevation_deg": round(float(passes["elevation"][index]), 2),
            "sun_deg": round(float(passes["sun"][index]), 1),
            "distance_km": round(float(passes["distance"][index]), 1),
            "pixel_m": round(
                float(camera.pixel_m(passes["distance"][index], passes["elevation"][index])), 3
            ),
            "detail_m": round(
                float(camera.detail_m(passes["distance"][index], passes["elevation"][index])), 3
            ),
            "daylight": usable,
            "state": "night",
        }
        if usable:
            picture = pictures[order]
            order += 1
            item["state"] = picture["state"]
            way = picture["arrives_s"]
            item["arrives_s"] = None if way is None else round(way, 0)
            if order <= SHOWN_PASSES:
                item["geometry"] = _picture_geometry(design, flight, float(moment))
        chances.append(item)

    usable = passes["time"][lit]
    kept = [item for item in chances if item["state"] in ("taken", "delivered")]
    summary = _summary(design, flight, np.array([item["time_s"] for item in kept]))
    details = [item["detail_m"] for item in kept]
    waits = [item["arrives_s"] for item in kept if item.get("arrives_s") is not None]

    wide = _passes(design, flight, WIDEST_LOOK_DEG)
    bright = wide["sun"] >= design.lowest_sun_deg
    looks = [
        _summary(design, flight, wide["time"][bright & (wide["off"] <= limit)])
        for limit in LOOKS_DEG
    ]
    made_total, delivered = run.made, float(run.delivered[-1])
    stored, lost = float(run.level[-1]), float(run.lost[-1])
    laps_per_day = design.lap_rate * DAY_S / (2 * np.pi)
    straight = float(camera.detail_m(design.altitude_km))
    return {
        "chances": chances,
        "summary": summary
        | {
            "pictures": len(kept),
            "chances": len(chances),
            "chances_in_daylight": len(usable),
            "lost_pictures": sum(item["state"] == "lost" for item in chances),
            "detail_best_m": min(details, default=None),
            "detail_worst_m": max(details, default=None),
            "arrival_median_s": round(float(np.median(waits)), 0) if waits else None,
            "arrival_longest_s": max(waits, default=None),
        },
        "days": design.days,
        "calendar_days": int(_local_day(design, flight, duration - 1e-3)) + 1,
        "camera": {
            "pixel_m": round(float(camera.pixel_m(design.altitude_km)), 4),
            "blur_m": round(float(camera.blur_m(design.altitude_km)), 4),
            "detail_m": round(straight, 4),
            "limited_by": "mirror"
            if camera.blur_m(design.altitude_km) > camera.pixel_m(design.altitude_km)
            else "pixels",
            "swath_km": round(
                float(camera.pixel_m(design.altitude_km)) * camera.pixels_across / 1000, 2
            ),
            "mirror_for_pixel_m": round(
                camera.mirror_for_m(float(camera.pixel_m(design.altitude_km)), design.altitude_km),
                4,
            ),
            "mirror_for_one_metre_m": round(camera.mirror_for_m(1.0, design.altitude_km), 4),
            "data_rate_mbit_s": round(design.data_rate_bit_s / 1e6, 2),
            "picture_s": round(picture_s, 2),
            "picture_gbit": round(design.data_rate_bit_s * picture_s / 1e9, 3),
        },
        "orbit": {
            "inclination_deg": round(design.inclination_deg, 3),
            "lap_minutes": round(2 * np.pi / design.lap_rate / 60, 2),
            "laps_per_day": round(laps_per_day, 3),
            "ground_speed_km_s": round(design.ground_speed_km_s, 3),
        },
        "memory": {
            "time_s": np.round(run.time_s, 1).tolist(),
            "level_gbit": np.round(run.level / 1e9, 3).tolist(),
            "made_gbit": round(made_total / 1e9, 3),
            "delivered_gbit": round(delivered / 1e9, 3),
            "stored_gbit": round(stored / 1e9, 3),
            "lost_gbit": round(lost / 1e9, 3),
            "made_gbit_day": round(made_total / 1e9 / design.days, 1),
            "room_gbit_day": round(
                total_seconds(contact) * design.downlink_mbit_s / 1e3 / design.days, 1
            ),
            "full_share": round(_share_full(run, design.memory_gbit * 1e9), 4),
        },
        "stations": stations,
        "place_km": np.round(design.place.ecef(), 2).tolist(),
        "looks": {
            "look_deg": LOOKS_DEG.tolist(),
            "days_with_picture": [item["days_with_picture"] for item in looks],
            "longest_wait_days": [item["longest_wait_days"] for item in looks],
        },
        "heights": _heights(design),
        "earth_radius_km": EARTH_RADIUS,
        "epoch_utc": _utc(flight, 0),
        # Date of day 0. West of Greenwich the solar day can still be the day before the UTC date.
        "first_day": _utc(flight, design.place.longitude_deg / 360 * DAY_S)[:10],
        "frame": (
            "Orbit: mean equator and equinox of date with secular J2 rates. Places: WGS84, turned "
            "by mean sidereal time with UT1 = UTC."
        ),
        "notices": [
            "Clouds are left out. In reality many of these pictures would show only clouds.",
            f"A picture needs the satellite at least {LOWEST_ELEVATION_DEG:.0f}° above the horizon "
            "of the place.",
            "The satellite keeps its height and its crossing time without any corrections shown.",
            "Detail is the larger of one pixel and the blur of a perfect mirror. Shaking, haze and "
            "light are left out, so a real picture is less sharp.",
            "The other pictures are taken around the daytime equator crossing of every lap.",
            "The memory sends the oldest data first, at one speed, while a station sees the "
            "satellite. Every station is free.",
        ],
    }


def _share_full(run, capacity: float) -> float:
    full = (run.level[1:] >= capacity) & (run.level[:-1] >= capacity)
    return float(np.sum(np.diff(run.time_s)[full]) / (run.time_s[-1] - run.time_s[0]))

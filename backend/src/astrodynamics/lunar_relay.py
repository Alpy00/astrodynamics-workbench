"""Can a team on the Moon talk to the Earth through relay satellites, also when one of them fails?

A signal goes from the team up to a relay and on to a station on Earth. It gets through while one
relay has both legs at the same moment. Relays do not pass signals to each other and do not store
data for later.

Axes of all states: centred on the Moon, z along the normal of the Moon's path around the Earth at
the start, x from the Moon to the Earth at the start, held still afterwards. The orbit tilt is
measured from the plane of that path, as is usual for frozen lunar orbits, and not from the Moon's
equator (the two planes lie 6.7 deg apart). Lengths are km, times seconds from the start, angles
deg unless a name says otherwise.

Relays feel a point-mass Moon and the pull of the Earth, integrated with DOP853. The Earth and Moon
come from ``sun_earth_moon`` (Astropy's built-in ephemeris, IAU rotation models, UT1 = UTC).
Light time is left out: the signal needs about 1.3 s, in which a relay moves a few kilometres.
"""

from collections.abc import Iterable
from dataclasses import dataclass
from itertools import combinations

import erfa
import numpy as np
from scipy.integrate import solve_ivp
from scipy.interpolate import CubicHermiteSpline, CubicSpline

from astrodynamics.constants import DAY_S
from astrodynamics.earth_labs import EARTH_MU, MOON_MU, parse_epoch
from astrodynamics.exceptions import PropagationError, ValidationError
from astrodynamics.ground_network import MAX_STATIONS, TURNS_PER_DAY, Station
from astrodynamics.kepler import propagate_elliptic_elements
from astrodynamics.link_budget import BOLTZMANN_J_K, LIGHT_SPEED_KM_S, decibel
from astrodynamics.sun_earth_moon import (
    MOON_RADIUS_KM,
    body_to_frame,
    days,
    earth_orientation,
    geocentric_state,
    moon_orientation,
)
from astrodynamics.windows import (
    Window,
    find_gaps,
    longest_gap,
    merge_windows,
    overlap_windows,
    total_seconds,
    windows_above,
)

MAX_RELAYS = 6
MAX_DAYS = 28
MAX_LAPS = 130
# The Earth's pull tears wider orbits away from the Moon within weeks.
MAX_ALTITUDE_KM = 20_000.0
LOWEST_SAFE_KM = 10.0
SLOW_STEP_S = 3600.0
SEARCH_STEP_S = 120.0
TRACK_PER_LAP = 96
LAYOUTS = ("even", "behind", "planes")
# Why a moment has no contact, in the order in which the parts of the path are checked.
REASONS = ("relay", "signal", "moon", "station")


@dataclass(frozen=True)
class RelayRadio:
    """The first leg: a transmitter of the team and the receiving side of a relay.

    Defaults: a small lander (EIRP 21.5 dBW) and the S-band receiver of Lunar Pathfinder (G/T above
    -10.13 dB/K at 2.2-2.29 GHz), both from SSTL's service guide V004. The needed Eb/N0 and the
    spare margin are those of the Link budget module.
    """

    eirp_dbw: float = 21.5
    receiver_g_t_db_k: float = -10.13
    data_rate_bps: float = 3e5
    frequency_ghz: float = 2.245
    required_ebn0_db: float = 4.5
    required_margin_db: float = 3.0

    def validate(self) -> "RelayRadio":
        limits = {
            "eirp_dbw": (-30, 80),
            "receiver_g_t_db_k": (-60, 40),
            "data_rate_bps": (1, 1e10),
            "frequency_ghz": (0.1, 100),
            "required_ebn0_db": (-1.59, 40),
            "required_margin_db": (0, 40),
        }
        for name, (low, high) in limits.items():
            value = getattr(self, name)
            if not np.isfinite(value) or not low <= value <= high:
                raise ValidationError(f"{name} must lie between {low} and {high}.")
        return self

    def fastest_bps(self, range_km):
        """Highest data rate that keeps the margin: EIRP - (4 pi r / wavelength)^2 + G/T - k."""
        wavelength_m = LIGHT_SPEED_KM_S / self.frequency_ghz / 1e6
        spreading = 2 * decibel(4 * np.pi * np.asarray(range_km, dtype=float) * 1000 / wavelength_m)
        density = self.eirp_dbw - spreading + self.receiver_g_t_db_k - decibel(BOLTZMANN_J_K)
        return 10 ** ((density - self.required_ebn0_db - self.required_margin_db) / 10)

    @property
    def reach_km(self) -> float:
        """Distance at which the wanted rate just gets through. Four times the rate halves it."""
        return float(np.sqrt(self.fastest_bps(1.0) / self.data_rate_bps))


@dataclass(frozen=True)
class RelayDesign:
    """A place on the Moon (mean-Earth axes, mean sphere) and identical orbits for all relays.

    ``even`` spreads the relays over one orbit so that they pass a point at equal times. ``behind``
    lets each one follow the one before by ``apart_deg`` of mean anomaly, which is a share of the
    period and not an angle seen from the Moon. ``planes`` gives every relay an orbit plane of its
    own, with nodes and mean anomalies spread evenly.
    """

    site_latitude_deg: float = -89.5
    site_longitude_deg: float = -137.0
    site_minimum_elevation_deg: float = 5.0
    relays: int = 3
    layout: str = "even"
    apart_deg: float = 30.0
    perilune_altitude_km: float = 879.2
    apolune_altitude_km: float = 8728.8
    inclination_deg: float = 56.2
    argument_of_perilune_deg: float = 90.0
    node_deg: float = 0.0
    first_anomaly_deg: float = 0.0
    start_utc: str = "2027-01-01T00:00:00Z"
    duration_days: float = 28.0
    radio: RelayRadio | None = None

    def validate(self) -> "RelayDesign":
        limits = {
            "site_latitude_deg": (-90, 90),
            "site_longitude_deg": (-180, 180),
            "site_minimum_elevation_deg": (0, 80),
            "relays": (1, MAX_RELAYS),
            "apart_deg": (0, 360),
            "perilune_altitude_km": (50, MAX_ALTITUDE_KM),
            "apolune_altitude_km": (50, MAX_ALTITUDE_KM),
            "inclination_deg": (0, 180),
            "argument_of_perilune_deg": (-360, 360),
            "node_deg": (-360, 360),
            "first_anomaly_deg": (-360, 360),
            "duration_days": (0.25, MAX_DAYS),
        }
        for name, (low, high) in limits.items():
            value = getattr(self, name)
            if not np.isfinite(value) or not low <= value <= high:
                raise ValidationError(f"{name} must lie between {low:g} and {high:g}.")
        if self.relays != int(self.relays):
            raise ValidationError("The number of relays must be a whole number.")
        if self.layout not in LAYOUTS:
            raise ValidationError(f"The layout must be one of {', '.join(LAYOUTS)}.")
        if self.apolune_altitude_km < self.perilune_altitude_km:
            raise ValidationError("The highest point must not lie below the lowest one.")
        if self.duration_s > MAX_LAPS * self.period_s:
            most = np.floor(MAX_LAPS * self.period_s / DAY_S)
            raise ValidationError(
                f"One lap of this orbit takes only {self.period_s / 3600:.1f} hours. "
                f"Follow it for at most {most:.0f} days."
            )
        if self.radio is not None:
            self.radio.validate()
        parse_epoch(self.start_utc)
        return self

    @property
    def semi_major_axis_km(self) -> float:
        return MOON_RADIUS_KM + (self.perilune_altitude_km + self.apolune_altitude_km) / 2

    @property
    def eccentricity(self) -> float:
        spread = self.apolune_altitude_km - self.perilune_altitude_km
        return spread / 2 / self.semi_major_axis_km

    @property
    def period_s(self) -> float:
        return float(2 * np.pi * np.sqrt(self.semi_major_axis_km**3 / MOON_MU))

    @property
    def duration_s(self) -> float:
        return self.duration_days * DAY_S

    def places(self) -> list[tuple[float, float]]:
        """Node and mean anomaly (deg) of every relay at the start."""
        number = np.arange(int(self.relays))
        share = 360 / self.relays
        # A relay that follows another passes every point later, so its anomaly is smaller.
        anomaly = -number * (self.apart_deg if self.layout == "behind" else share)
        node = number * share if self.layout == "planes" else 0 * number
        return [
            (self.node_deg + float(n), (self.first_anomaly_deg + float(m)) % 360)
            for n, m in zip(node, anomaly, strict=True)
        ]


def _true_anomaly(mean_rad: float, e: float) -> float:
    eccentric = mean_rad if e < 0.8 else np.pi
    for _ in range(60):
        eccentric -= (eccentric - e * np.sin(eccentric) - mean_rad) / (1 - e * np.cos(eccentric))
    return 2 * np.arctan2(
        np.sqrt(1 + e) * np.sin(eccentric / 2), np.sqrt(1 - e) * np.cos(eccentric / 2)
    )


def _unit(vectors):
    return vectors / np.linalg.norm(vectors, axis=-1, keepdims=True)


def _dot(a, b):
    return np.sum(a * b, axis=-1)


def height_deg(offset, up):
    """Angle above the horizon of something at ``offset``, where ``up`` is a unit vector."""
    return np.degrees(np.arcsin(np.clip(_dot(_unit(offset), up), -1, 1)))


def clearance_deg(relay, target):
    """Angle between the line from a relay to a far target and the edge of the Moon.

    Negative while the Moon hides the target. Both positions are measured from the Moon's centre.
    """
    distance = np.linalg.norm(relay, axis=-1)
    apart = np.arccos(np.clip(_dot(_unit(target - relay), -_unit(relay)), -1, 1))
    return np.degrees(apart - np.arcsin(np.clip(MOON_RADIUS_KM / distance, -1, 1)))


class Scene:
    """Positions (km) of the team, the relays, the Earth and its stations as functions of time.

    Slow motions are sampled every hour and joined by cubic splines, which is good to well under a
    metre. The Earth's daily turn is applied afterwards and not interpolated.
    """

    def __init__(self, design: RelayDesign):
        self.design = design
        self.duration = design.duration_s
        start = parse_epoch(design.start_utc)
        hours = np.arange(0, self.duration + 3 * SLOW_STEP_S, SLOW_STEP_S)
        epochs = start + days(hours / DAY_S)
        earth = -geocentric_state(epochs)[0]
        path = CubicSpline(hours, earth)
        x = _unit(path(0))
        z = _unit(np.cross(path(0), path(0, 1)))
        # Rows are the scene axes, written in the J2000 ecliptic axes of the ephemeris.
        self.axes = np.array([x, np.cross(z, x), z])
        self.earth = CubicSpline(hours, earth @ self.axes.T)
        moon_pole, self._moon_angles = moon_orientation(epochs)
        self._moon_poles = self.axes @ moon_pole
        lat, lon = np.radians([design.site_latitude_deg, design.site_longitude_deg])
        local = np.array([np.cos(lat) * np.cos(lon), np.cos(lat) * np.sin(lon), np.sin(lat)])
        self.site_up = CubicSpline(
            hours, body_to_frame(self._moon_poles, self._moon_angles) @ local
        )
        earth_pole, _ = earth_orientation(epochs)
        self._earth_pole = CubicSpline(hours, self.axes @ earth_pole)
        self._earth_start = float(erfa.era00(start.utc.jd1, start.utc.jd2))
        self._hours = hours
        self.relays = self._fly()

    def site(self, t):
        return MOON_RADIUS_KM * self.site_up(t)

    def moon_axes(self, t):
        """Pole matrix and angle (rad): Moon-fixed to scene axes is pole times a turn about z."""
        middle = self._moon_poles[len(self._moon_poles) // 2]
        return middle, np.interp(t, self._hours, self._moon_angles)

    def earth_turn(self, t):
        return self._earth_start + 2 * np.pi * TURNS_PER_DAY * np.asarray(t) / DAY_S

    def from_earth_fixed(self, vector, t):
        """Turn an Earth-fixed vector (WGS84 axes) into scene axes at every time."""
        angle = self.earth_turn(t)
        c, s = np.cos(angle), np.sin(angle)
        x, y, z = vector
        turned = np.stack((c * x - s * y, s * x + c * y, np.full_like(c, z)), axis=-1)
        return np.einsum("nij,nj->ni", self._earth_pole(t), turned)

    def _fly(self) -> CubicHermiteSpline:
        design, a, e = self.design, self.design.semi_major_axis_km, self.design.eccentricity
        states = []
        for node, anomaly in design.places():
            angles = np.radians([design.inclination_deg, node, design.argument_of_perilune_deg])
            true = _true_anomaly(np.radians(anomaly), e)
            state = propagate_elliptic_elements(a, e, *angles, true, np.zeros(1), MOON_MU)
            states.append((state.positions_km[0], state.velocities_km_s[0]))
        shape = (len(states), 2, 3)

        def derivative(t, y):
            y = y.reshape(shape)
            r, body = y[:, 0], self.earth(t)
            offset = body - r
            pull = -MOON_MU * r / np.linalg.norm(r, axis=1)[:, None] ** 3 + EARTH_MU * (
                offset / np.linalg.norm(offset, axis=1)[:, None] ** 3
                - body / np.linalg.norm(body) ** 3
            )
            return np.stack((y[:, 1], pull), axis=1).ravel()

        step = min(60.0, design.period_s / 200)
        times = np.linspace(0, self.duration, int(np.ceil(self.duration / step)) + 1)
        solution = solve_ivp(
            derivative,
            (0, self.duration),
            np.array(states).ravel(),
            method="DOP853",
            rtol=1e-9,
            atol=1e-7,
            t_eval=times,
        )
        if solution.status < 0:
            raise PropagationError(f"The relay orbits could not be followed: {solution.message}")
        y = solution.y.T.reshape(-1, *shape)
        height = np.linalg.norm(y[:, :, 0], axis=2) - MOON_RADIUS_KM
        self.lowest_km, self.highest_km = float(height.min()), float(height.max())
        low = np.flatnonzero(height.min(axis=1) < LOWEST_SAFE_KM)
        if len(low):
            raise PropagationError(
                f"The Earth's pull brings a relay down to the Moon after "
                f"{times[low[0]] / DAY_S:.1f} days. Raise the lowest point or change the tilt."
            )
        return CubicHermiteSpline(times, y[:, :, 0], y[:, :, 1])


def join_windows(groups: Iterable[list[Window]], duration_s: float) -> list[Window]:
    return merge_windows([pair for group in groups for pair in group], duration_s)


def _quality(windows: list[Window], duration_s: float) -> dict:
    """Share of the time with contact and the longest silence. ``open``: it may last longer."""
    gap = longest_gap(windows, duration_s)
    return {
        "service_fraction": total_seconds(windows) / duration_s,
        "longest_gap_s": gap[1] - gap[0] if gap else 0.0,
        "longest_gap": {
            "start_s": gap[0],
            "end_s": gap[1],
            "open": gap[0] == 0 or gap[1] == duration_s,
        }
        if gap
        else None,
    }


def relay_service(
    near: list[list[Window]],
    team: list[list[Window]],
    clear: list[list[Window]],
    earth: list[list[Window]],
    duration_s: float,
) -> dict:
    """Join the windows of several relays, one list of windows per relay in every argument.

    ``near``: the relay stands above the team. ``team``: the team's signal also reaches it.
    ``clear``: the Moon does not hide the Earth from the relay. ``earth``: a station can also see
    the relay. A relay helps only while its own ``team`` and ``earth`` windows overlap. Every
    moment without contact gets the first reason that applies to all relays at once.
    """

    def both(second):
        pairs = zip(team, second, strict=True)
        return join_windows((overlap_windows(a, b, duration_s) for a, b in pairs), duration_s)

    service = both(earth)
    steps = [
        join_windows([*near, service], duration_s),
        join_windows([*team, service], duration_s),
        join_windows([both(clear), service], duration_s),
        service,
    ]
    silence = []
    reached: list[Window] = [(0.0, float(duration_s))]
    for reason, passed in zip(REASONS, steps, strict=True):
        lost = overlap_windows(reached, find_gaps(passed, duration_s), duration_s)
        silence += [(start, end, reason) for start, end in lost]
        reached = passed
    return {
        "windows": service,
        "silence": sorted(silence),
        "reasons_s": {
            reason: float(sum(end - start for start, end, why in silence if why == reason))
            for reason in REASONS
        },
    } | _quality(service, duration_s)


def _grid(scene: Scene) -> np.ndarray:
    """Search times, fine enough for the fastest leg."""
    step = min(SEARCH_STEP_S, scene.design.period_s / 100)
    return np.linspace(0, scene.duration, int(np.ceil(scene.duration / step)) + 1)


def in_reach(scene: Scene, near: list[list[Window]], reach_km: float) -> list[list[Window]]:
    """The parts of ``near`` in which each relay is also close enough for the team's radio."""
    grid, found = _grid(scene), []
    for index, risen in enumerate(near):

        def spare_km(t, index=index):
            return reach_km - np.linalg.norm(scene.relays(t)[:, index] - scene.site(t), axis=1)

        found.append(overlap_windows(risen, windows_above(spare_km, grid, 0.0), scene.duration))
    return found


def contact_legs(scene: Scene, stations: list[Station], radio: bool = True) -> dict:
    """Contact windows of every single leg. ``radio=False`` leaves the reach of the team out."""
    design, end = scene.design, scene.duration
    grid = _grid(scene)
    # The Moon crosses the sky of a station slowly, and a relay stays within a few degrees of it.
    slow = np.linspace(0, end, int(np.ceil(end / 600)) + 1)
    low = design.site_minimum_elevation_deg

    def above_team(position):
        """Windows in which something at ``position(t)`` stands high enough over the team."""

        def height(t):
            return height_deg(position(t) - scene.site(t), scene.site_up(t))

        return height

    def above_station(position, station_at, up):
        def height(t):
            return height_deg(position(t) - station_at(t), scene.from_earth_fixed(up, t))

        return height

    receivers = []
    for _, station in stations:
        lat, lon = np.radians([station.latitude_deg, station.longitude_deg])
        up = np.array([np.cos(lat) * np.cos(lon), np.cos(lat) * np.sin(lon), np.sin(lat)])
        fixed = station.ecef()

        def station_at(t, fixed=fixed):
            return scene.earth(t) + scene.from_earth_fixed(fixed, t)

        receivers.append((station_at, up, station.minimum_elevation_deg))

    near, clear, earth = [], [], []
    for index in range(int(design.relays)):

        def relay(t, index=index):
            return scene.relays(t)[:, index]

        near.append(windows_above(above_team(relay), grid, low))
        clear.append([])
        earth.append([])
        for station_at, up, lowest in receivers:

            def beside_moon(t, relay=relay, station_at=station_at):
                return clearance_deg(relay(t), station_at(t))

            free = windows_above(beside_moon, grid, 0.0)
            seen = windows_above(above_station(relay, station_at, up), slow, lowest)
            clear[-1].append(free)
            earth[-1].append(overlap_windows(free, seen, end))

    def moon(t):
        return np.zeros((len(t), 3))

    moon_up = [
        windows_above(above_station(moon, station_at, up), slow, lowest)
        for station_at, up, lowest in receivers
    ]
    direct = [
        overlap_windows(risen, windows_above(above_team(station_at), slow, low), end)
        for risen, (station_at, _, _) in zip(moon_up, receivers, strict=True)
    ]
    return {
        "near": near,
        "team": in_reach(scene, near, design.radio.reach_km) if radio and design.radio else near,
        "clear": clear,
        "earth": earth,
        "moon_up": moon_up,
        "direct": direct,
    }


def _rings(scene: Scene) -> list[dict]:
    """The ellipse that each relay follows on every day, because the Earth slowly reshapes it."""
    noons = np.arange(0, scene.duration, DAY_S) + min(DAY_S, scene.duration) / 2
    noons = np.minimum(noons, scene.duration)
    r_all, v_all = scene.relays(noons), scene.relays(noons, 1)
    turn = np.linspace(0, 2 * np.pi, 97)
    found = []
    for day in range(len(noons)):
        rings = []
        for r, v in zip(r_all[day], v_all[day], strict=True):
            size = np.linalg.norm(r)
            a = 1 / (2 / size - v @ v / MOON_MU)
            h = np.cross(r, v)
            toward = np.cross(v, h) / MOON_MU - r / size
            e = np.linalg.norm(toward)
            p = toward / e if e > 1e-6 else r / size
            q = np.cross(h / np.linalg.norm(h), p)
            ring = a * (np.cos(turn) - e)[:, None] * p
            ring = ring + a * np.sqrt(1 - e**2) * np.sin(turn)[:, None] * q
            rings.append(np.round(ring).astype(int).tolist())
        found.append(rings)
    return found


def _track(scene: Scene) -> dict:
    """Display samples in scene axes, and the point on Earth that has the Moon overhead."""
    laps = scene.duration / scene.design.period_s
    count = int(np.clip(np.ceil(laps * TRACK_PER_LAP), 240, 7200)) + 1
    t = np.linspace(0, scene.duration, count)
    earth = scene.earth(t)
    pole, angle = scene.moon_axes(t)
    # Earth-fixed direction of the Moon: undo the pole matrix, then the daily turn.
    moon = np.einsum("nji,nj->ni", scene._earth_pole(t), -earth)
    turn = scene.earth_turn(t)
    longitude = np.degrees(np.arctan2(moon[:, 1], moon[:, 0]) - turn)
    return {
        "elapsed_s": np.round(t, 1).tolist(),
        "relays_km": np.round(np.moveaxis(scene.relays(t), 0, 1), 1).tolist(),
        "site_km": np.round(scene.site(t), 1).tolist(),
        "earth_km": np.round(earth).astype(int).tolist(),
        "moon_pole": np.round(pole, 6).tolist(),
        "moon_angle_deg": np.round(np.degrees(angle) % 360, 2).tolist(),
        "below_moon_longitude_deg": np.round((longitude + 180) % 360 - 180, 2).tolist(),
        "below_moon_latitude_deg": np.round(
            np.degrees(np.arcsin(moon[:, 2] / np.linalg.norm(moon, axis=1))), 2
        ).tolist(),
    }


def _span(values) -> list[float]:
    return [float(np.min(values)), float(np.max(values))]


def _distances(scene: Scene, legs: dict) -> dict:
    """Range of the first leg while a relay is above the team, and how high the Earth gets."""
    t = np.linspace(0, scene.duration, int(np.ceil(scene.duration / SEARCH_STEP_S)) + 1)
    site, earth, relays = scene.site(t), scene.earth(t), scene.relays(t)
    ranges = []
    for index, windows in enumerate(legs["near"]):
        for start, end in windows:
            inside = (t >= start) & (t <= end)
            ranges += np.linalg.norm(relays[inside, index] - site[inside], axis=1).tolist()
    near, radio = _span(ranges) if ranges else None, scene.design.radio
    return {
        "team_to_relay_km": near,
        "fastest_bps": radio.fastest_bps(near).tolist() if near and radio else None,
        "reach_km": radio.reach_km if radio else None,
        "earth_height_deg": _span(height_deg(earth - site, scene.site_up(t))),
        "moon_distance_km": _span(np.linalg.norm(earth, axis=1)),
    }


def serve_with(legs: dict, relays, open_stations, duration_s: float) -> dict:
    """``relay_service`` with some of the relays and some of the stations."""
    return relay_service(
        [legs["near"][i] for i in relays],
        [legs["team"][i] for i in relays],
        [join_windows((legs["clear"][i][s] for s in open_stations), duration_s) for i in relays],
        [join_windows((legs["earth"][i][s] for s in open_stations), duration_s) for i in relays],
        duration_s,
    )


def analyze_lunar_relay(design: RelayDesign, stations: list[Station]) -> dict:
    """Service through the relays, with every choice of them switched off, and the direct view.

    ``networks`` holds every combination of working relays, so a breakdown needs no new
    calculation. The others keep their places after a breakdown. ``without_station`` repeats the
    result of all relays with one Earth station closed.
    """
    design.validate()
    if not 1 <= len(stations) <= MAX_STATIONS:
        raise ValidationError(f"Choose 1 to {MAX_STATIONS} stations.")
    for _, station in stations:
        station.validate()
    scene = Scene(design)
    end, legs = scene.duration, contact_legs(scene, stations)
    count, everyone = int(design.relays), range(len(stations))

    def serve(relays, open_stations=everyone):
        return serve_with(legs, relays, open_stations, end)

    direct = join_windows(legs["direct"], end)
    networks = []
    for size in range(count + 1):
        for chosen in combinations(range(count), size):
            result = serve(chosen)
            joined = join_windows([result["windows"], direct], end)
            networks.append({"relays": list(chosen), "with_direct": _quality(joined, end)} | result)
    without = [
        {
            key: value
            for key, value in serve(range(count), [s for s in everyone if s != closed]).items()
            if key in ("service_fraction", "longest_gap_s", "reasons_s")
        }
        for closed in everyone
    ]
    broken = [item for item in networks if len(item["relays"]) == count - 1]
    start = parse_epoch(design.start_utc)
    return {
        "relays": [
            {
                "name": f"Relay {index + 1}",
                "team_windows": legs["team"][index],
                "earth_windows": join_windows(legs["earth"][index], end),
            }
            for index in range(count)
        ],
        "stations": [
            {
                "name": name,
                "latitude_deg": station.latitude_deg,
                "longitude_deg": station.longitude_deg,
                "minimum_elevation_deg": station.minimum_elevation_deg,
                "position_km": np.round(station.ecef(), 1).tolist(),
                "moon_windows": risen,
                "moon_fraction": total_seconds(risen) / end,
                "without": lost,
            }
            for (name, station), risen, lost in zip(stations, legs["moon_up"], without, strict=True)
        ],
        "networks": networks,
        "one_broken": {
            "service_fraction": min(item["service_fraction"] for item in broken),
            "longest_gap_s": max(item["longest_gap_s"] for item in broken),
        },
        "moon_up_fraction": total_seconds(join_windows(legs["moon_up"], end)) / end,
        "direct": {"windows": direct} | _quality(direct, end),
        "distances": _distances(scene, legs),
        "orbit": {
            "period_s": design.period_s,
            "semi_major_axis_km": design.semi_major_axis_km,
            "eccentricity": design.eccentricity,
            "lowest_km": scene.lowest_km,
            "highest_km": scene.highest_km,
        },
        "track": _track(scene),
        "rings_km": _rings(scene),
        "moon_radius_km": MOON_RADIUS_KM,
        "duration_s": end,
        "start_utc": start.utc.isot[:19] + "Z",
        "frame": (
            "Moon-centred axes that keep their direction: z is the normal of the Moon's path "
            "around the Earth at the start, x points from the Moon to the Earth at the start. The "
            "orbit tilt is measured from the plane of that path. The place on the Moon uses the "
            "IAU mean-Earth/polar-axis frame, stations use WGS84."
        ),
        "notices": [
            "The Moon is a smooth ball. Real hills near the pole hide low satellites and the "
            "Earth, which is why the lowest angle matters.",
            "Relays feel the Moon as a point and the pull of the Earth. The lumpy gravity of the "
            "Moon is left out, which matters most for low orbits.",
            "A relay passes the signal on at once. It does not store data and does not talk to "
            "other relays.",
            "After a breakdown the other relays stay where they are.",
            "The link from a relay to the Earth is taken to be strong enough whenever a station "
            "sees the relay. Every station is free at any time.",
            "The signal needs about 1.3 seconds from the Moon to the Earth. This is left out.",
        ]
        + (
            [
                "The radio check is careful: the usual numbers take the relay's antenna at the "
                "edge of its beam and keep a reserve. SSTL expects up to 1966 kbit/s from a "
                "similar lander through Lunar Pathfinder."
            ]
            if design.radio
            else []
        ),
    }

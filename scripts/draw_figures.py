"""Draw the small orbit figures of the user interface from the scientific core.

Run from the backend folder: uv run python ../scripts/draw_figures.py
The shapes in frontend/lib/figures.ts are computed here, so the interface never has to
calculate an orbit and no figure is drawn by hand.
"""

from __future__ import annotations

import json
from concurrent.futures import ProcessPoolExecutor
from datetime import date, datetime, timedelta
from itertools import pairwise
from pathlib import Path

import numpy as np

from astrodynamics.coasting import coast
from astrodynamics.docking import plan_docking
from astrodynamics.ephemeris import get_heliocentric_state
from astrodynamics.low_thrust import LowThrustDesign, design_low_thrust
from astrodynamics.lunar_transfer import _Ephemeris
from astrodynamics.mission_replay import MISSIONS, _flown, _julian, replay_mission
from astrodynamics.orbit_gallery import explore_orbit
from astrodynamics.orbit_lifetime import plan_orbit_lifetime
from astrodynamics.sun_earth_moon import ICRS_TO_ECLIPTIC

TARGET = Path(__file__).resolve().parents[1] / "frontend/lib/figures.ts"
DATA = Path(__file__).resolve().parent / "data"
EARTH_FACE = (20.0, 22.0)  # longitude and latitude in the middle of the drawn Earth, degrees
CRATERS = (  # name, latitude and longitude in degrees, diameter in km (IAU gazetteer)
    ("Tycho", -43.3, -11.2, 85),
    ("Clavius", -58.8, -14.1, 231),
    ("Schickard", -44.4, -54.6, 206),
    ("Petavius", -25.3, 60.4, 177),
    ("Janssen", -45.4, 40.3, 190),
    ("Copernicus", 9.6, -20.1, 96),
)
WIDTH, HEIGHT = 240.0, 124.0
RADIUS_KM = {"earth": 6378.137, "moon": 1737.4}
ORBITS = {  # view, azimuth and elevation of the eye in degrees
    "station": ("inertial", 30, 25),
    "sun-synchronous": ("inertial", 20, 12),
    "transfer": ("inertial", 0, 90),
    "molniya": ("inertial", 0, 4),
    "tundra": ("rotating", None, None),
    "quasi-zenith": ("rotating", None, None),
    "geostationary": ("inertial", 0, 28),
    "navigation": ("inertial", 30, 22),
    "lunar-resonant": ("rotating", 0, 90),
    "low-polar": ("inertial", 40, 10),
    "frozen": ("inertial", 35, 8),
    "near-rectilinear": ("rotating", 50, 12),
    "l2-halo": ("rotating", 50, 20),
    "distant-retrograde": ("rotating", 0, 90),
    "figure-eight": ("rotating", 0, 90),
    "triangular": ("rotating", 0, 90),
}


def project(points: np.ndarray, azimuth_deg: float, elevation_deg: float) -> np.ndarray:
    """Look at 3-D points from the given direction; returns right and up."""
    azimuth, elevation = np.radians([azimuth_deg, elevation_deg])
    right = np.array([np.cos(azimuth), np.sin(azimuth), 0.0])
    up = np.array(
        [
            -np.sin(azimuth) * np.sin(elevation),
            np.cos(azimuth) * np.sin(elevation),
            np.cos(elevation),
        ]
    )
    return np.stack([points @ right, points @ up], axis=1)


def thin(path: np.ndarray, tolerance: float) -> np.ndarray:
    """Douglas-Peucker: keep only the points that matter at this size."""
    if len(path) < 3:
        return path
    start, end = path[0], path[-1]
    chord = end - start
    length = np.hypot(*chord)
    offset = path - start
    distance = (
        np.hypot(offset[:, 0], offset[:, 1])
        if length < 1e-9
        else np.abs(chord[0] * offset[:, 1] - chord[1] * offset[:, 0]) / length
    )
    worst = int(np.argmax(distance))
    if distance[worst] <= tolerance:
        return np.stack([start, end])
    return np.vstack([thin(path[: worst + 1], tolerance)[:-1], thin(path[worst:], tolerance)])


def text(path: np.ndarray, tolerance: float = 0.15) -> str:
    return "M" + "L".join(f"{x:.1f} {y:.1f}" for x, y in thin(path, tolerance))


def in_sight(points: np.ndarray, azimuth_deg: float, elevation_deg: float, radius: float):
    """True where the globe does not cover the path."""
    azimuth, elevation = np.radians([azimuth_deg, elevation_deg])
    eye = np.array(
        [
            np.sin(azimuth) * np.cos(elevation),
            -np.cos(azimuth) * np.cos(elevation),
            np.sin(elevation),
        ]
    )
    flat = project(points, azimuth_deg, elevation_deg)
    return (points @ eye > 0) | (np.hypot(*flat.T) > radius)


def visible_text(path: np.ndarray, seen: np.ndarray, tolerance: float = 0.15) -> str:
    """The path without the stretches behind the globe."""
    return "".join(text(path[a:b], tolerance) for a, b in runs(seen) if b - a > 1)


def globes() -> dict[str, dict[str, str]]:
    """The Earth and the Moon as line drawings on a disc of radius 100."""
    longitude, latitude = np.radians(EARTH_FACE)
    east = np.array([-np.sin(longitude), np.cos(longitude), 0])
    toward = np.array(
        [
            np.cos(latitude) * np.cos(longitude),
            np.cos(latitude) * np.sin(longitude),
            np.sin(latitude),
        ]
    )
    north = np.cross(toward, east)
    land = ""
    for ring_deg in json.loads((DATA / "land-110m.json").read_text())["rings"]:
        corner = np.radians(np.array(ring_deg))
        share = np.linspace(0, 1, 6)[:-1, None]
        corner = np.vstack([a + (b - a) * share for a, b in pairwise(corner)])
        lon, lat = corner.T
        points = np.stack([np.cos(lat) * np.cos(lon), np.cos(lat) * np.sin(lon), np.sin(lat)], 1)
        front = points @ toward > 0
        if not front.any():
            continue
        flat = np.stack([points @ east, points @ north], axis=1)
        # Whatever lies behind the edge is folded onto it, so coasts end at the rim.
        flat = np.where(front[:, None], flat, flat / np.linalg.norm(flat, axis=1)[:, None])
        area = 0.5 * abs(np.sum(flat[:, 0] * np.roll(flat[:, 1], 1)
                                - flat[:, 1] * np.roll(flat[:, 0], 1)))  # fmt: skip
        if area > 0.0035:
            land += text(flat * [100, -100], 0.7) + "Z"
    maria = "".join(
        text(np.array(area) * [100, -100], 0.6) + "Z"
        for area in json.loads((DATA / "moon-maria.json").read_text())["areas"]
    )
    craters = ""
    for _, lat_deg, lon_deg, size in CRATERS:
        lat, lon = np.radians([lat_deg, lon_deg])
        middle = np.array([np.cos(lat) * np.sin(lon), np.sin(lat), np.cos(lat) * np.cos(lon)])
        side = np.array([np.cos(lon), 0, -np.sin(lon)])
        up = np.cross(middle, side)
        turn = np.linspace(0, 2 * np.pi, 25)[:, None]
        rim = middle + size / 2 / RADIUS_KM["moon"] * (np.cos(turn) * side + np.sin(turn) * up)
        craters += text(rim[:, :2] * [100, -100], 0.05) + "Z"
    return {"earth": {"land": land}, "moon": {"land": maria, "craters": craters}}


class Frame:
    """Fits flat points into the drawing area and flips the vertical axis."""

    def __init__(self, points: np.ndarray, margin: float = 12.0) -> None:
        low, high = points.min(axis=0), points.max(axis=0)
        size = np.maximum(high - low, 1e-9)
        self.scale = min((WIDTH - 2 * margin) / size[0], (HEIGHT - 2 * margin) / size[1])
        self.middle = (low + high) / 2

    def __call__(self, points: np.ndarray) -> np.ndarray:
        moved = (np.atleast_2d(points) - self.middle) * self.scale
        return np.stack([WIDTH / 2 + moved[:, 0], HEIGHT / 2 - moved[:, 1]], axis=1)


def disc(frame: Frame, at: np.ndarray, radius: float, minimum: float) -> list[float]:
    x, y = frame(at)[0]
    return [round(float(x), 1), round(float(y), 1), round(max(radius * frame.scale, minimum), 1)]


def orbit_figure(name: str) -> dict[str, object]:
    view, azimuth, elevation = ORBITS[name]
    result = explore_orbit(name)
    centre = result["centre"]
    if azimuth is None:  # Seen from the turning ground: longitude and latitude on the map.
        ground = result["ground"]
        flat = np.stack([ground["longitude_deg"], ground["latitude_deg"]], axis=1)
        frame = Frame(np.vstack([flat, [[flat[:, 0].min(), -flat[:, 1].max()]]]))
        line = frame(np.array([[flat[:, 0].min() - 60, 0], [flat[:, 0].max() + 60, 0]]))
        return {"path": text(frame(flat)), "bodies": [], "equator": text(line)}
    points = np.array(result[view])
    if name in ("station", "sun-synchronous", "low-polar"):  # One lap is clearer than a day.
        lap = np.searchsorted(result["days"], result["facts"]["period_days"] * 1.01)
        points = points[: int(lap) + 1]
    flat = project(points, azimuth, elevation)
    radius = RADIUS_KM[centre]
    seen = in_sight(points, azimuth, elevation, radius)
    bodies = [(centre, np.zeros(2), radius)]
    other = result["other_body"]
    if other and view == "rotating" and name not in ("near-rectilinear", "l2-halo"):
        place = project(np.array([other["rotating"]]), azimuth, elevation)[0]
        bodies.append((other["name"].lower(), place, RADIUS_KM[other["name"].lower()]))
    around = [np.vstack([at + size, at - size]) for _, at, size in bodies]
    frame = Frame(np.vstack([flat, *around]))
    return {
        "path": visible_text(frame(flat), seen),
        "bodies": [[body, *disc(frame, at, size, 3.0)] for body, at, size in bodies],
    }


YEARS = {"venus": 0.6152, "earth": 1.0, "mars": 1.8809, "jupiter": 11.862, "saturn": 29.457}
YEARS |= {"uranus": 84.02, "neptune": 164.8}
SIZES = {"jupiter": 4.4, "saturn": 4.0, "uranus": 3.6, "neptune": 3.6}
FIXED_VIEW = ("capstone", "chandrayaan-3", "danuri", "hakuto-r")
TILT = np.radians(23.4392911)
ECLIPTIC = np.array([[1, 0, 0], [0, np.cos(TILT), np.sin(TILT)]])


def ring(planet: str, start: datetime, points: int = 145) -> np.ndarray:
    """One lap of a planet around the Sun, seen from the ecliptic pole (au)."""
    states = [
        get_heliocentric_state(planet, f"{(start + timedelta(days=float(day))).isoformat()}Z")
        for day in np.linspace(0, YEARS[planet] * 365.25, points)
    ]
    lap = np.array([ECLIPTIC @ np.array(state.position_km) for state in states]) / 149_597_870.7
    # Outer planets do not close exactly, because their orbits turn a little.
    return np.vstack([lap[:-1], lap[:1]])


def level(points: np.ndarray, fixed: np.ndarray | None = None) -> np.ndarray:
    """Rotation that lays the long side of a path along the wide side of the drawing."""
    centred = points - points.mean(axis=0)
    _, _, axes = np.linalg.svd(centred, full_matrices=False)
    turn = np.stack([axes[0], [-axes[0][1], axes[0][0]]])
    if fixed is not None and (turn @ (fixed - points.mean(axis=0)))[0] > 0:
        turn = -turn  # The Sun or the Earth belongs on the left.
    return turn.T


def way_out(name: str) -> np.ndarray:
    """The hours before tracking begins: the first state run backwards to its lowest point."""
    row = np.array(_flown()["flights"][name]["start"])
    path = coast(_Ephemeris(_julian(row[0]), 3), row[1:], 0.0, -86_400.0)
    states = np.array([path(-t) for t in np.linspace(0, 86_400, 1500)])
    low = int(np.argmin(np.linalg.norm(states[:, :3], axis=1)))
    return (states[: low + 1, :3] @ ICRS_TO_ECLIPTIC.T)[::-1, :2]


def mission_figure(name: str) -> dict[str, object]:
    result = replay_mission(name)
    fine = 0.06
    if result["kind"] == "moon":
        zero = np.zeros(2)
        if name in FIXED_VIEW:
            craft, moon = (np.array(result[key])[:, :2] for key in ("craft_km", "moon_km"))
            days = np.array(result["days"])
            month = moon[days > days[-1] - 27.4] if days[-1] > 28 else None
            if month is None:
                lap = replay_mission("danuri")
                month = np.array(lap["moon_km"])[np.array(lap["days"]) < 27.4][:, :2]
            if name == "capstone":
                craft = np.vstack([way_out(name), craft])
            turn = level(craft, zero)
            craft, month, end = craft @ turn, month @ turn, moon[-1] @ turn
            frame = Frame(np.vstack([craft, month]), margin=8)
            rings = [text(frame(month), fine)]
        else:
            craft = np.array(result["turning_km"])[:, :2]
            leaving = [
                e["index"] for e in result["events"] if e["name"].startswith("Leaving the E")
            ]
            craft = craft[leaving[0] if leaving else 0 :]
            end = np.array([float(np.mean(result["moon_turning_km"])), 0.0])
            frame, rings = Frame(np.vstack([craft, [zero], [end]])), []
        bodies = [["earth", *disc(frame, zero, 6378, 5)], ["moon", *disc(frame, end, 1737, 3.6)]]
        return {"path": text(frame(craft), fine), "bodies": bodies, "rings": rings}
    craft = np.array(result["craft_au"])[:, :2]
    days = np.array(result["days"])
    if name == "roadster":
        craft = craft[days < result["summary"]["lap_days"] * 1.02]
    if name == "hayabusa2":  # The way out, from the Earth flyby to the asteroid.
        marks = {e["name"]: e["index"] for e in result["events"]}
        craft = craft[marks["Earth flyby"] : marks["At Ryugu"] + 1]
    start = datetime.fromisoformat(result["start_utc"][:19])
    laps = {}
    for body, path in result["bodies_au"].items():
        if body in YEARS:
            laps[body] = ring(body, start)
        else:
            flat = np.array(path)[:, :2]
            lap = {"ryugu": 474.0, "comet 67P": 2354.0}[body]
            laps[body] = flat[days < lap * 1.01]
    turn = level(craft, np.zeros(2))
    # The flight fills the drawing; the wide orbits of the planets may run off its edges.
    frame = Frame(np.vstack([craft, [[0, 0]]]) @ turn, margin=10)
    bodies = [["sun", *disc(frame, np.zeros(2), 0, 4.2)]]
    whole = np.array(result["craft_au"])[:, :2]
    for event in result["events"]:
        for body, path in result["bodies_au"].items():
            at = np.array(path[event["index"]])[:2]
            close = np.hypot(*(at - whole[event["index"]])) < 0.03
            if close and np.hypot(*(craft - at).T).min() < 0.03:
                bodies.append([body, *disc(frame, at @ turn, 0, SIZES.get(body, 3.2))])
    return {
        "path": text(frame(craft @ turn), fine),
        "bodies": bodies,
        "rings": [text(frame(lap @ turn), fine) for lap in laps.values()],
    }


def runs(mask: np.ndarray) -> list[tuple[int, int]]:
    """Start and end index of every unbroken stretch where ``mask`` is true."""
    edges = np.flatnonzero(np.diff(np.r_[0, mask.astype(int), 0]))
    return [(int(a), int(b)) for a, b in zip(edges[::2], edges[1::2], strict=True)]


def module_art(missions: dict) -> dict[str, object]:
    """Small module drawings that come from a real result: lines and dots with their classes."""
    zero = np.zeros(2)
    art = {}

    def dots(figure):
        return [[f"art-{body}", x, y, size] for body, x, y, size in figure["bodies"]]

    artemis = missions["artemis-2"]
    result = explore_orbit("lunar-resonant")
    path = np.array(result["rotating"])[:, :2]
    turn = level(path)
    moon = np.array(result["other_body"]["rotating"])[:2] @ turn
    frame = Frame(np.vstack([path @ turn, [zero, moon]]), margin=9)
    resonant = {
        "path": text(frame(path @ turn), 0.06),
        "bodies": [["earth", *disc(frame, zero, 0, 6)], ["moon", *disc(frame, moon, 0, 4)]],
    }
    art["mission-replay"] = {"lines": [["art-path", artemis["path"]]], "dots": dots(artemis)}
    art["orbit-gallery"] = {"lines": [["art-path", resonant["path"]]], "dots": dots(resonant)}

    # The slow and the fast way to the Moon, both seen from above the Earth.
    slow, fast = replay_mission("hakuto-r"), replay_mission("im-1")
    slow_path, fast_path = (np.array(flight["craft_km"])[:, :2] for flight in (slow, fast))
    moon = np.array(slow["moon_km"])[:, :2]
    turn = level(slow_path, zero)
    # The fast flight is turned so that both reach the Moon at the same place.
    ends = [np.arctan2(*np.array(flight["moon_km"])[-1, 1::-1]) for flight in (slow, fast)]
    swing = ends[1] - ends[0]
    spin = np.array([[np.cos(swing), -np.sin(swing)], [np.sin(swing), np.cos(swing)]])
    month = moon[np.array(slow["days"]) > slow["days"][-1] - 27.4]
    frame = Frame(np.vstack([slow_path, month]) @ turn, margin=8)
    art["lunar-transfer"] = {
        "lines": [
            ["art-dim", text(frame(month @ turn), 0.06)],
            ["art-path", text(frame(slow_path @ turn), 0.06)],
            ["art-path", text(frame(fast_path @ spin @ turn), 0.06)],
        ],
        "dots": [
            ["art-earth", *disc(frame, zero, 0, 6)],
            ["art-moon", *disc(frame, moon[-1] @ turn, 0, 4)],
        ],
    }

    # Sun-centred flight with an engine that pushes in two long stretches.
    flight = design_low_thrust(LowThrustDesign(date(2033, 4, 1), tof_days=400))
    path = np.array(flight["spacecraft_km"]) @ ECLIPTIC.T / 149_597_870.7
    start = datetime.fromisoformat(flight["epochs_utc"][0][:19])
    laps = [ring(planet, start) for planet in ("earth", "mars")]
    frame = Frame(np.vstack(laps), margin=8)
    on = np.array(flight["throttle"]) > 0.3
    art["low-thrust"] = {
        "lines": [
            *[["art-dim", text(frame(lap), 0.06)] for lap in laps],
            ["art-thin", text(frame(path), 0.06)],
            *[["art-thrust", text(frame(path[a : b + 1]), 0.06)] for a, b in runs(on)],
        ],
        "dots": [
            ["art-sun", *disc(frame, zero, 0, 6)],
            ["art-earth", *disc(frame, path[0], 0, 4.5)],
            ["art-mars", *disc(frame, path[-1], 0, 4.5)],
        ],
    }

    # A flyby is a hyperbola around the planet; the dashed line is the path without its pull.
    stretch, nearest = 1.45, 1.0
    limit = np.arccos(-1 / stretch) - 0.36
    angle = np.linspace(-limit, limit, 400)
    radius = nearest * (1 + stretch) / (1 + stretch * np.cos(angle))
    bend = np.stack([radius * np.cos(angle), radius * np.sin(angle)], axis=1)
    bend = bend @ np.array([[0.0, 1.0], [1.0, 0.0]])
    along = bend[1] - bend[0]
    straight = bend[0] + along / np.hypot(*along) * np.array([[0.0], [9.0]])
    frame = Frame(np.vstack([bend, straight, [[0, -0.6]]]), margin=9)
    art["gravity-assist"] = {
        "lines": [["art-dim", text(frame(straight))], ["art-path", text(frame(bend), 0.06)]],
        "dots": [
            ["art-venus", *disc(frame, zero, 0, 9)],
            ["art-ship", *disc(frame, bend[250], 0, 4)],
        ],
    }

    # The last kilometres to the station, height against distance.
    plan = plan_docking()
    first = plan["phase_start"]["hop"]
    path = np.stack([plan["along_km"][first:], plan["height_km"][first:]], axis=1)
    frame = Frame(np.vstack([path, path * [1, -0.35]]), margin=20)
    line = frame(np.array([[path[:, 0].min() * 1.12, 0], [-path[:, 0].min() * 0.12, 0]]))
    x, y = frame(zero)[0]
    station = (
        f"M{x - 7:.1f} {y - 4:.1f}h14v8h-14ZM{x:.1f} {y - 22:.1f}v18M{x:.1f} {y + 4:.1f}v18"
        f"M{x - 5:.1f} {y - 22:.1f}h10v11h-10ZM{x - 5:.1f} {y + 11:.1f}h10v11h-10Z"
    )
    art["rendezvous"] = {
        "lines": [
            ["art-dim", text(line)],
            ["art-path", text(frame(path), 0.06)],
            ["art-line", station],
        ],
        "dots": [["art-ship", *disc(frame, path[len(path) // 5], 0, 4)]],
    }

    # An orbit that sinks: real heights over the last third of the years, with a few laps drawn.
    history = plan_orbit_lifetime()["history"]
    share = np.linspace(0.65, 1, 900)
    height = np.interp(share, np.array(history["years"]) / history["years"][-1],
                       history["perigee_km"])  # fmt: skip
    radius = 19 + 35 * height / height.max()
    angle = 2 * np.pi * (0.1 + 12 * (share - 0.65))
    spiral = np.stack([120 + radius * np.cos(angle), 62 - radius * np.sin(angle)], axis=1)
    x, y = spiral[-1]
    art["orbit-lifetime"] = {
        "lines": [["art-line", text(spiral, 0.06)]],
        "dots": [["art-earth", 120, 62, 18], ["art-ship", *spiral[0].round(1).tolist(), 4]],
    }

    # Off the Moon: straight up, then ever flatter until the path joins the orbit.
    share = np.linspace(0, 1, 200)
    angle = np.radians(-21 + 34 * share**1.7)
    radius = 150 + 46 * (1 - (1 - share) ** 2.2)
    climb = np.stack([112 + radius * np.sin(angle), 244 - radius * np.cos(angle)], axis=1)
    ground, high = (
        np.stack([112 + r * np.sin(a), 244 - r * np.cos(a)], axis=1)
        for r, a in ((150, np.linspace(-0.6, 0.72, 120)), (196, np.linspace(-0.55, 0.62, 120)))
    )
    art["lunar-ascent"] = {
        "lines": [
            ["art-line", text(ground, 0.06)],
            ["art-dim", text(high, 0.06)],
            ["art-path", text(climb, 0.06)],
        ],
        "dots": [["art-ship", *climb[-1].round(1).tolist(), 5]],
    }
    return art


def main() -> None:
    orbits = {name: orbit_figure(name) for name in ORBITS}
    with ProcessPoolExecutor(4) as pool:
        missions = dict(zip(MISSIONS, pool.map(mission_figure, MISSIONS), strict=True))

    # Equal times sweep equal areas: twelve slices of one stretched orbit.
    lap = np.array(explore_orbit("frozen")["inertial"])
    days = np.array(explore_orbit("frozen")["days"])
    distance = np.linalg.norm(lap, axis=1)
    normal = np.cross(lap[0], lap[5])
    first = lap[np.argmin(distance)] / distance.min()
    second = np.cross(normal / np.linalg.norm(normal), first)
    flat = np.stack([lap @ first, lap @ second], axis=1)
    period = explore_orbit("frozen")["facts"]["period_days"]
    start = days[np.argmin(distance[: len(distance) // 2])]
    times = start + np.linspace(0, period, 241)
    curve = np.stack([np.interp(times, days, flat[:, i]) for i in range(2)], axis=1)
    big = Frame(curve, margin=2)
    wedges = [
        text(np.vstack([big(np.zeros(2)), big(curve[step : step + 21])]), 0.1) + "Z"
        for step in range(0, 240, 20)
    ]
    focus = [round(float(value), 1) for value in big(np.zeros(2))[0]]

    # Four real orbits and the Earth at one scale.
    def around(names, azimuth, elevation, radius):
        paths = [np.array(explore_orbit(name)["inertial"]) for name in names]
        flat = [project(path, azimuth, elevation) for path in paths]
        return flat, [in_sight(path, azimuth, elevation, radius) for path in paths]

    near, seen = around(
        ("station", "navigation", "molniya", "geostationary"), 24, 20, RADIUS_KM["earth"]
    )
    frame = Frame(np.vstack(near), margin=2)
    earth = {
        "paths": [visible_text(frame(a), b) for a, b in zip(near, seen, strict=True)],
        "disc": disc(frame, np.zeros(2), RADIUS_KM["earth"], 0),
    }

    # Two real lunar orbits and the Moon at one scale.
    near, seen = around(("low-polar", "frozen"), 35, 14, RADIUS_KM["moon"])
    frame = Frame(np.vstack([*near, [[-1737, 0], [1737, 0]]]), margin=2)
    moon = {
        "paths": [visible_text(frame(a), b) for a, b in zip(near, seen, strict=True)],
        "disc": disc(frame, np.zeros(2), RADIUS_KM["moon"], 0),
    }

    # The orbits of Venus, the Earth and Mars with the flight of Perseverance between them.
    rings = [ring(planet, datetime(2020, 7, 30)) for planet in ("venus", "earth", "mars")]
    flight = np.array(replay_mission("perseverance")["craft_au"])[:, :2]
    frame = Frame(np.vstack(rings), margin=2)
    planets = {
        "paths": [text(frame(ring)) for ring in rings],
        "flight": text(frame(flight)),
        "ends": [[round(float(v), 1) for v in frame(flight[i])[0]] for i in (0, -1)],
        "sun": [round(float(v), 1) for v in frame(np.zeros(2))[0]],
    }

    body = json.dumps(
        {
            "orbits": orbits,
            "missions": missions,
            "art": module_art(missions),
            "wedges": {"paths": wedges, "focus": focus},
            "earth": earth,
            "moon": moon,
            "planets": planets,
            "globes": globes(),
        },
        ensure_ascii=False,
        separators=(",", ":"),
    )
    TARGET.write_text(
        "// Generated by scripts/draw_figures.py from the scientific core. Do not edit.\n"
        "export interface Figure { path: string; bodies: [string, number, number, number][];"
        " equator?: string; rings?: string[] }\n"
        "interface Figures { orbits: Record<string, Figure>; missions: Record<string, Figure>;"
        " art: Record<string, { lines: [string, string][];"
        " dots: [string, number, number, number][] }>;"
        " wedges: { paths: string[]; focus: number[] };"
        " earth: { paths: string[]; disc: number[] }; moon: { paths: string[]; disc: number[] };"
        " planets: { paths: string[]; flight: string; ends: number[][]; sun: number[] };"
        " globes: Record<string, { land: string; craters?: string }> }\n"
        f"export const FIGURES = {body} as unknown as Figures;\n",
        encoding="utf-8",
    )
    print(TARGET.name, TARGET.stat().st_size, "bytes")


if __name__ == "__main__":
    main()

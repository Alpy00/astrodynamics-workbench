"""Draw the small orbit figures of the user interface from the scientific core.

Run from the backend folder: uv run python ../scripts/draw_figures.py
The shapes in frontend/lib/figures.ts are computed here, so the interface never has to
calculate an orbit and no figure is drawn by hand.
"""

from __future__ import annotations

import json
from datetime import datetime, timedelta
from pathlib import Path

import numpy as np

from astrodynamics.ephemeris import get_heliocentric_state
from astrodynamics.mission_replay import MISSIONS, replay_mission
from astrodynamics.orbit_gallery import explore_orbit

TARGET = Path(__file__).resolve().parents[1] / "frontend/lib/figures.ts"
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
    "near-rectilinear": ("rotating", 0, 0),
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
    flat = project(np.array(result[view]), azimuth, elevation)
    if name in ("station", "sun-synchronous", "low-polar"):  # One lap is clearer than a day.
        lap = np.searchsorted(result["days"], result["facts"]["period_days"] * 1.01)
        flat = flat[: int(lap) + 1]
    radius = RADIUS_KM[centre]
    bodies = [(centre, np.zeros(2), radius)]
    other = result["other_body"]
    if other and view == "rotating" and name not in ("near-rectilinear", "l2-halo"):
        place = project(np.array([other["rotating"]]), azimuth, elevation)[0]
        bodies.append((other["name"].lower(), place, RADIUS_KM[other["name"].lower()]))
    around = [np.vstack([at + size, at - size]) for _, at, size in bodies]
    frame = Frame(np.vstack([flat, *around]))
    return {
        "path": text(frame(flat)),
        "bodies": [[body, *disc(frame, at, size, 3.0)] for body, at, size in bodies],
    }


def mission_figure(name: str) -> dict[str, object]:
    result = replay_mission(name)
    if result["kind"] == "moon":
        craft = np.array(result["turning_km"])[:, :2]
        moon = np.array([float(np.mean(result["moon_turning_km"])), 0.0])
        frame = Frame(np.vstack([craft, [[0, 0]], [moon]]))
        bodies = [
            ["earth", *disc(frame, np.zeros(2), 6378, 4.5)],
            ["moon", *disc(frame, moon, 1737, 3.5)],
        ]
        return {"path": text(frame(craft)), "bodies": bodies}
    craft = np.array(result["craft_au"])[:, :2]
    frame = Frame(np.vstack([craft, [[0, 0]]]))
    bodies = [["sun", *disc(frame, np.zeros(2), 0, 4.0)]]
    for flyby in result["events"]:
        for body, path in result["bodies_au"].items():
            at = np.array(path[flyby["index"]])[:2]
            if np.hypot(*(at - craft[flyby["index"]])) < 0.02:
                bodies.append([body, *disc(frame, at, 0, 3.2)])
    return {"path": text(frame(craft)), "bodies": bodies}


def main() -> None:
    orbits = {name: orbit_figure(name) for name in ORBITS}
    missions = {name: mission_figure(name) for name in MISSIONS}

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
    near = [
        project(np.array(explore_orbit(name)["inertial"]), 24, 20)
        for name in ("station", "navigation", "molniya", "geostationary")
    ]
    frame = Frame(np.vstack(near), margin=2)
    earth = {
        "paths": [text(frame(path)) for path in near],
        "disc": disc(frame, np.zeros(2), RADIUS_KM["earth"], 0),
    }

    # Two real lunar orbits and the Moon at one scale.
    near = [
        project(np.array(explore_orbit(name)["inertial"]), 35, 14)
        for name in ("low-polar", "frozen")
    ]
    frame = Frame(np.vstack([*near, [[-1737, 0], [1737, 0]]]), margin=2)
    moon = {
        "paths": [text(frame(path)) for path in near],
        "disc": disc(frame, np.zeros(2), RADIUS_KM["moon"], 0),
    }

    # The orbits of Venus, the Earth and Mars with the flight of Perseverance between them.
    tilt = np.radians(23.4392911)
    ecliptic = np.array([[1, 0, 0], [0, np.cos(tilt), np.sin(tilt)]])
    rings = []
    for planet, year_days in (("venus", 225), ("earth", 366), ("mars", 687)):
        dates = [
            datetime(2020, 7, 30) + timedelta(days=float(day))
            for day in np.linspace(0, year_days, 73)
        ]
        states = [get_heliocentric_state(planet, f"{date.isoformat()}Z") for date in dates]
        rings.append(np.array([ecliptic @ np.array(state.position_km) for state in states]))
    flight = np.array(replay_mission("perseverance")["craft_au"])[:, :2] * 149_597_870.7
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
            "wedges": {"paths": wedges, "focus": focus},
            "earth": earth,
            "moon": moon,
            "planets": planets,
        },
        ensure_ascii=False,
        separators=(",", ":"),
    )
    TARGET.write_text(
        "// Generated by scripts/draw_figures.py from the scientific core. Do not edit.\n"
        "export interface Figure { path: string; bodies: [string, number, number, number][];"
        " equator?: string }\n"
        "interface Figures { orbits: Record<string, Figure>; missions: Record<string, Figure>;"
        " wedges: { paths: string[]; focus: number[] };"
        " earth: { paths: string[]; disc: number[] }; moon: { paths: string[]; disc: number[] };"
        " planets: { paths: string[]; flight: string; ends: number[][]; sun: number[] } }\n"
        f"export const FIGURES = {body} as unknown as Figures;\n",
        encoding="utf-8",
    )
    print(TARGET.name, TARGET.stat().st_size, "bytes")


if __name__ == "__main__":
    main()

"""Trace the dark plains of the near side of the Moon for the vector drawings.

Run from the backend folder on a Mac: uv run python ../scripts/trace_moon.py
It reads the bundled NASA map (CGI Moon Kit, LRO), looks at it as the Moon appears from the
Earth, and writes the outline of the dark areas to scripts/data/moon-maria.json. Only needed
again if the map changes.
"""

from __future__ import annotations

import json
import subprocess
import tempfile
from pathlib import Path

import numpy as np
from scipy.ndimage import gaussian_filter, map_coordinates

ROOT = Path(__file__).resolve().parents[1]
MAP = ROOT / "frontend/public/textures/moon-lroc.jpg"
TARGET = ROOT / "scripts/data/moon-maria.json"
CELLS = 240


def brightness() -> np.ndarray:
    """The map as rows from north to south and columns from 180° W to 180° E, 0 to 1."""
    with tempfile.TemporaryDirectory() as folder:
        plain = Path(folder) / "map.bmp"
        command = ["sips", "-s", "format", "bmp", str(MAP), "--out", str(plain)]
        subprocess.run(command, check=True, capture_output=True)
        raw = plain.read_bytes()
    offset, width, height = (int.from_bytes(raw[a : a + 4], "little", signed=True)
                             for a in (10, 18, 22))  # fmt: skip
    pixels = np.frombuffer(raw, np.uint8, width * abs(height) * 3, offset)
    picture = pixels.reshape(abs(height), width, 3).mean(axis=2) / 255
    return picture if height < 0 else picture[::-1]


def contour(field: np.ndarray, limit: float) -> list[np.ndarray]:
    """Closed lines where the field crosses the limit (marching squares, linear)."""
    pieces: dict[tuple, list] = {}

    def cross(a, b):
        share = (limit - field[a]) / (field[b] - field[a])
        return (a, b), np.array(a) + share * (np.array(b) - np.array(a))

    for i in range(field.shape[0] - 1):
        for j in range(field.shape[1] - 1):
            corners = [(i, j), (i, j + 1), (i + 1, j + 1), (i + 1, j)]
            inside = [field[c] < limit for c in corners]
            if all(inside) or not any(inside):
                continue
            hits = [
                cross(*sorted((corners[k], corners[(k + 1) % 4])))
                for k in range(4)
                if inside[k] != inside[(k + 1) % 4]
            ]
            for (one, at), (two, to) in zip(hits[::2], hits[1::2], strict=True):
                pieces.setdefault(one, []).append((two, at, to))
                pieces.setdefault(two, []).append((one, to, at))
    lines, used = [], set()
    for first in pieces:
        if first in used:
            continue
        key, line = first, []
        while key not in used:
            used.add(key)
            step = next((item for item in pieces[key] if item[0] not in used), None)
            line.append(pieces[key][0][1])
            if step is None:
                break
            key = step[0]
        lines.append(np.array(line))
    return lines


def main() -> None:
    picture = brightness()
    height, width = picture.shape
    grid = np.linspace(-1.02, 1.02, CELLS)
    x, y = np.meshgrid(grid, grid[::-1])
    depth = np.sqrt(np.clip(1 - x**2 - y**2, 0, None))
    latitude, longitude = np.arcsin(np.clip(y, -1, 1)), np.arctan2(x, depth)
    rows = (0.5 - latitude / np.pi) * height
    columns = (0.5 + longitude / (2 * np.pi)) * width
    seen = map_coordinates(gaussian_filter(picture, 5), [rows, columns], order=1, mode="nearest")
    disc = x**2 + y**2 < 0.965**2
    seen = np.where(disc, seen, np.quantile(seen[disc], 0.8))
    smooth = gaussian_filter(seen, 2.6)
    limit = np.quantile(smooth[disc], 0.33)
    areas = []
    for line in contour(smooth, limit):
        flat = np.stack([np.interp(line[:, 1], np.arange(CELLS), grid),
                         np.interp(line[:, 0], np.arange(CELLS), grid[::-1])], axis=1)  # fmt: skip
        size = 0.5 * abs(np.sum(flat[:, 0] * np.roll(flat[:, 1], 1)
                                - flat[:, 1] * np.roll(flat[:, 0], 1)))  # fmt: skip
        if size > 0.004:
            areas.append(np.round(flat[::2], 3).tolist())
    TARGET.write_text(
        json.dumps(
            {
                "source": "Traced from the NASA CGI Moon Kit map (LRO), public domain",
                "axes": "x to the east and y to the north, in Moon radii, seen from the Earth",
                "areas": areas,
            },
            separators=(",", ":"),
        )
        + "\n",
        encoding="utf-8",
    )
    print(len(areas), "areas", TARGET.stat().st_size, "bytes")


if __name__ == "__main__":
    main()

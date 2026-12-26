"""Make the relief of the globe and the land around every listed ground station.

Run from the backend folder: uv run python ../scripts/make_relief.py [folder for map tiles]
It reads Terrain Tiles (open data on Amazon S3, about 45 MB) and writes two files:

- frontend/public/textures/earth-heights.png, the whole Earth as a grey map of 4096 x 2048 cells.
  A grey value g stands for a height of 8849 m x (g / 255)^2. The sea is 0.
- backend/src/astrodynamics/data/lands.npz, 28 km x 28 km around every town in the list.

Only needed again if the list of towns changes. Tiles are kept in the folder, if one is given.
"""

from __future__ import annotations

import struct
import sys
import tempfile
import time
import zlib
from concurrent.futures import ProcessPoolExecutor
from functools import partial
from pathlib import Path

import numpy as np
from make_horizons import ROOT, listed_towns

from api.terrain_data import (
    LAND_COUNT,
    STORED_LANDS,
    _download,
    _pixels,
    measure_land,
    place_key,
    tile_heights,
)

HIGHEST_M = 8849.0
WORLD_ZOOM = 4
COLUMNS, ROWS = 4096, 2048
MAP_EDGE_DEG = 85.0
SOUTH_POLE_M = 2835.0
# The map holds the floor of part of Lake Superior. South, north, west and east in deg.
LAKE_SUPERIOR = (46.3, 49.1, -93.0, -84.0)
LAKE_LEVEL_M = 179.0
TEXTURE = ROOT / "frontend/public/textures/earth-heights.png"


def read_tile(tile: tuple[int, int, int], folder: Path) -> bytes:
    file = folder / "{}-{}-{}.png".format(*tile)
    for attempt in range(6):
        if file.exists():
            break
        try:
            file.write_bytes(_download(tile))
        except OSError:
            if attempt == 5:
                raise
            time.sleep(1 + 2 * attempt)
    return file.read_bytes()


def world_column(x: int, folder: Path) -> np.ndarray:
    count = 2**WORLD_ZOOM
    return np.vstack([tile_heights(read_tile((WORLD_ZOOM, x, y), folder)) for y in range(count)])


def grey_png(picture: np.ndarray) -> bytes:
    """An 8-bit grey PNG. Each row uses the filter that leaves the smallest numbers."""
    rows, above = [], np.zeros(picture.shape[1], np.int16)
    for row in picture.astype(np.int16):
        left = np.concatenate([[0], row[:-1]])
        corner = np.concatenate([[0], above[:-1]])
        guess = left + above - corner
        a, b, c = np.abs(guess - left), np.abs(guess - above), np.abs(guess - corner)
        paeth = np.where((a <= b) & (a <= c), left, np.where(b <= c, above, corner))
        tries = [row, row - left, row - above, row - (left + above) // 2, row - paeth]
        packed = [(item & 255).astype(np.uint8) for item in tries]
        costs = [int(np.minimum(item, 256 - item.astype(np.int16)).sum()) for item in packed]
        best = int(np.argmin(costs))
        rows.append(bytes([best]) + packed[best].tobytes())
        above = row

    def chunk(kind: bytes, body: bytes) -> bytes:
        return (
            struct.pack(">I", len(body)) + kind + body + struct.pack(">I", zlib.crc32(kind + body))
        )

    head = struct.pack(">IIBBBBB", picture.shape[1], picture.shape[0], 8, 0, 0, 0, 0)
    body = zlib.compress(b"".join(rows), 9)
    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", head) + chunk(b"IDAT", body) + chunk(b"IEND", b"")


def world_relief(columns: list[np.ndarray]) -> np.ndarray:
    """The square web map (Mercator) redrawn in equal steps of latitude and longitude."""
    web = np.maximum(np.hstack(columns), 0)
    south, north, west, east = LAKE_SUPERIOR
    left, bottom = _pixels(np.array(south), np.array(west), WORLD_ZOOM)
    right, top = _pixels(np.array(north), np.array(east), WORLD_ZOOM)
    lake = np.s_[int(top) : int(bottom), int(left) : int(right)]
    web[lake] = np.maximum(web[lake], LAKE_LEVEL_M)
    latitude = 90 - (np.arange(ROWS) + 0.5) / ROWS * 180
    _, row = _pixels(np.clip(latitude, -MAP_EDGE_DEG, MAP_EDGE_DEG), np.zeros(ROWS), WORLD_ZOOM)
    above = np.clip(np.floor(row).astype(int), 0, web.shape[0] - 2)
    share = (row - above)[:, None]
    heights = web[above] * (1 - share) + web[above + 1] * share
    # The web map ends 5 deg from the poles. From there the smoothest surface that fits the edge
    # leads to the South Pole: waves around the pole fade with their number, like r^k.
    inner = latitude < -MAP_EDGE_DEG
    radius = ((90 + latitude[inner]) / (90 - MAP_EDGE_DEG))[:, None]
    edge = heights[np.argmax(inner)]
    waves = np.fft.rfft(edge - edge.mean())
    ice = np.fft.irfft(waves * radius ** np.arange(len(waves)), COLUMNS, axis=1)
    heights[inner] = ice + SOUTH_POLE_M + (edge.mean() - SOUTH_POLE_M) * radius**2
    return np.round(255 * np.sqrt(np.clip(heights / HIGHEST_M, 0, 1))).astype(np.uint8)


def land(town: tuple[str, float, float], folder: Path) -> np.ndarray:
    return measure_land(town[1], town[2], partial(read_tile, folder=folder)).heights_m


def main() -> None:
    folder = Path(sys.argv[1] if len(sys.argv) > 1 else tempfile.mkdtemp())
    folder.mkdir(parents=True, exist_ok=True)
    towns = listed_towns()
    with ProcessPoolExecutor(max_workers=5) as pool:
        columns = list(pool.map(partial(world_column, folder=folder), range(2**WORLD_ZOOM)))
        lands = np.stack(list(pool.map(partial(land, folder=folder), towns)))
    TEXTURE.write_bytes(grey_png(world_relief(columns)))
    # Steps between neighbours are small numbers and pack well. They wrap around without loss.
    first = np.zeros((len(towns), LAND_COUNT, 1), np.int16)
    steps = np.diff(lands, axis=2, prepend=first).astype(np.int16)
    places = np.array([place_key(*town[1:]) for town in towns])
    np.savez_compressed(STORED_LANDS, places=places, steps_m=steps)
    for file in (TEXTURE, STORED_LANDS):
        print(f"{file.name}: {file.stat().st_size / 1e6:.1f} MB")


if __name__ == "__main__":
    main()

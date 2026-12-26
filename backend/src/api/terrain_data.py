"""The skyline of a place and the land around it, from open height maps.

Listed towns come with the program: ``scripts/make_horizons.py`` wrote their skylines to
``astrodynamics/data/horizons.json``, and ``scripts/make_relief.py`` the land around them to
``astrodynamics/data/lands.npz``. For any other place this module reads Terrain Tiles, an open
data set on Amazon S3 that needs no key. Only the numbers of about 30 map squares leave this
computer, and only when someone switches the hills on for such a place.
"""

import json
import ssl
import struct
import urllib.request
import zlib
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass
from functools import lru_cache
from pathlib import Path

import certifi
import numpy as np

from astrodynamics import horizon as skyline
from astrodynamics.exceptions import AstrodynamicsError

URL = "https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png"
STORED = Path(skyline.__file__).parent / "data" / "horizons.json"
STORED_LANDS = STORED.with_name("lands.npz")
TIMEOUT_S = 15
TILE = 256
WIDEST_LATITUDE_DEG = 84.0
# Wanted size of a map cell (m): fine near the station, coarse from this distance (km) on.
CELLS_M = (60.0, 230.0)
COARSE_FROM_KM = 12.0
RAY_STEP_DEG = 0.5
ANTENNA_HEIGHT_M = 10.0
EQUATOR_CELL_M = 156_543.03
# Dry land lies at most this deep, except in the valley of the Dead Sea.
DEEPEST_LAND_M = -160.0
# The picture of the land around a station: a square of LAND_COUNT x LAND_COUNT points.
LAND_HALF_WIDTH_KM = 14.0
LAND_COUNT = 161
LAND_CELL_M = 90.0
# Marks the sea in stored heights.
SEA = -32768
# Dikes keep land dry down to about this depth. Deeper points near a coast are sea floor.
DEEPEST_POLDER_M = -7.0
# Dry basins below sea level without a sea next to them: south, north, west and east in deg.
DRY_BASINS = (
    (30.0, 33.5, 35.0, 36.0),  # Dead Sea and Jordan valley
    (36.0, 48.5, 46.5, 55.0),  # Shores of the Caspian Sea
    (32.5, 37.0, -117.5, -115.0),  # Death Valley and Salton Sea
    (42.0, 43.5, 88.0, 90.5),  # Turpan
    (28.5, 30.5, 25.5, 29.5),  # Qattara
    (11.5, 15.0, 40.0, 42.5),  # Danakil
    (-29.5, -27.0, 136.0, 138.5),  # Lake Eyre
)


class TerrainDataError(AstrodynamicsError):
    """The height map of a place could not be read."""


def decode_png(raw: bytes) -> np.ndarray:
    """Pixels of an 8-bit RGB or RGBA PNG without interlacing, as (height, width, channels)."""
    if raw[:8] != b"\x89PNG\r\n\x1a\n":
        raise ValueError("not a PNG file")
    place, packed, head = 8, b"", None
    while place + 8 <= len(raw):
        size, kind = struct.unpack(">I4s", raw[place : place + 8])
        body = raw[place + 8 : place + 8 + size]
        if kind == b"IHDR":
            head = struct.unpack(">IIBBBBB", body)
        elif kind == b"IDAT":
            packed += body
        place += size + 12
    if head is None or head[2] != 8 or head[3] not in (2, 6) or head[6] != 0:
        raise ValueError("unexpected PNG format")
    width, height, channels = head[0], head[1], 3 if head[3] == 2 else 4
    if not 0 < width <= 1024 or not 0 < height <= 1024:
        raise ValueError("unexpected PNG size")
    line = width * channels
    expected = height * (line + 1)
    data = zlib.decompressobj().decompress(packed, expected)
    if len(data) != expected:
        raise ValueError("incomplete PNG file")
    picture = np.zeros((height, line), np.uint8)
    above = np.zeros(line, np.uint8)
    for row in range(height):
        kind = data[row * (line + 1)]
        now = np.frombuffer(data, np.uint8, line, row * (line + 1) + 1)
        if kind == 0:
            picture[row] = now
        elif kind == 1:
            picture[row] = np.cumsum(now.reshape(width, channels), axis=0, dtype=np.uint64).ravel()
        elif kind == 2:
            picture[row] = now + above
        elif kind in (3, 4):
            picture[row] = _by_neighbours(now.tolist(), above.tolist(), channels, kind)
        else:
            raise ValueError("unknown PNG filter")
        above = picture[row]
    return picture.reshape(height, width, channels)


def _by_neighbours(now: list[int], above: list[int], channels: int, kind: int) -> list[int]:
    """PNG filters 3 (average) and 4 (Paeth), which need the pixel before them."""
    out = [0] * len(now)
    for i, value in enumerate(now):
        left = out[i - channels] if i >= channels else 0
        up = above[i]
        if kind == 3:
            guess = (left + up) >> 1
        else:
            corner = above[i - channels] if i >= channels else 0
            a, b, c = abs(up - corner), abs(left - corner), abs(left + up - 2 * corner)
            guess = left if a <= b and a <= c else up if b <= c else corner
        out[i] = (value + guess) & 255
    return out


def tile_heights(raw: bytes) -> np.ndarray:
    """Heights in metres from one "terrarium" tile."""
    pixels = decode_png(raw).astype(float)
    if pixels.shape[:2] != (TILE, TILE):
        raise ValueError("unexpected tile size")
    return pixels[..., 0] * 256 + pixels[..., 1] + pixels[..., 2] / 256 - 32768


@dataclass(frozen=True)
class Land:
    """Heights (m) in a square on the ground. Rows run north to south, columns west to east."""

    heights_m: np.ndarray
    half_width_km: float = LAND_HALF_WIDTH_KM


def _download(tile: tuple[int, int, int]) -> bytes:
    z, x, y = tile
    request = urllib.request.Request(
        URL.format(z=z, x=x, y=y),
        headers={"User-Agent": "Mozilla/5.0 (compatible; python-urllib)"},
    )
    context = ssl.create_default_context(cafile=certifi.where())
    with urllib.request.urlopen(request, timeout=TIMEOUT_S, context=context) as response:
        return response.read(1_000_000)


def _pixels(latitude_deg: np.ndarray, longitude_deg: np.ndarray, zoom: int):
    """Column and row in the web map (Mercator), counted in cells from its north-west corner."""
    size = TILE * 2**zoom
    column = (longitude_deg + 180) / 360 * size
    row = (1 - np.arcsinh(np.tan(np.radians(latitude_deg))) / np.pi) / 2 * size
    return column - 0.5, row - 0.5


def _heights(latitude_deg: np.ndarray, longitude_deg: np.ndarray, cell_m: float, read):
    """Height (m) at many places close to each other, straight between the four nearest cells."""
    middle = np.cos(np.radians(np.mean(latitude_deg)))
    zoom = int(np.clip(np.round(np.log2(EQUATOR_CELL_M * middle / cell_m)), 0, 13))
    column, row = _pixels(latitude_deg, longitude_deg, zoom)
    west, north = np.floor(column).astype(int), np.floor(row).astype(int)
    east, south = column - west, row - north
    count = 2**zoom
    limit = count * TILE
    corners = [
        (w % limit, np.clip(n, 0, limit - 1))
        for w, n in ((west, north), (west + 1, north), (west, north + 1), (west + 1, north + 1))
    ]
    needed = {
        (int(key) // count, int(key) % count)
        for w, n in corners
        for key in np.unique((w // TILE) * count + n // TILE)
    }
    tiles = sorted(needed)
    with ThreadPoolExecutor(max_workers=8) as pool:
        raw = list(pool.map(read, [(zoom, x, y) for x, y in tiles]))
    maps = np.stack([tile_heights(item) for item in raw])
    order = np.zeros((count, count), np.int32) if count <= 2048 else None
    if order is not None:
        for index, (x, y) in enumerate(tiles):
            order[x, y] = index
    lookup = {tile: index for index, tile in enumerate(tiles)}

    def at(w, n):
        x, y = w // TILE, n // TILE
        if order is not None:
            index = order[x, y]
        else:
            index = np.array([lookup[pair] for pair in zip(x.flat, y.flat, strict=True)])
            index = index.reshape(x.shape)
        return maps[index, n % TILE, w % TILE]

    a, b, c, d = (at(w, n) for w, n in corners)
    return (a * (1 - east) + b * east) * (1 - south) + (c * (1 - east) + d * east) * south


UNREACHABLE = (
    "The height map around this place could not be downloaded. Check the internet connection, "
    "choose a listed town, or switch the hills off."
)


def _check_latitude(latitude_deg: float) -> None:
    if abs(latitude_deg) > WIDEST_LATITUDE_DEG:
        raise TerrainDataError(
            f"The height map ends at {WIDEST_LATITUDE_DEG:.0f}° north and south. "
            "Switch the hills off for this place."
        )


def _in_dry_basin(latitude_deg: float, longitude_deg: float) -> bool:
    return any(
        south < latitude_deg < north and west < longitude_deg < east
        for south, north, west, east in DRY_BASINS
    )


def sea_marked(heights_m: np.ndarray, latitude_deg: float, longitude_deg: float) -> np.ndarray:
    """Whole metres, with ``SEA`` where the map shows the sea floor.

    The map does not say what is water. Points below sea level count as sea, except in dry basins
    and in polders. A polder is a place where shallow points far outnumber the deep ones.
    """
    heights = np.round(heights_m).astype(np.int16)
    if _in_dry_basin(latitude_deg, longitude_deg):
        return heights
    shallow = np.count_nonzero((heights_m < 0) & (heights_m >= DEEPEST_POLDER_M))
    deep = np.count_nonzero(heights_m < DEEPEST_POLDER_M)
    limit = DEEPEST_POLDER_M if shallow > 5 * deep and shallow > 0.1 * heights.size else 0.0
    return np.where(heights_m < limit, np.int16(SEA), heights)


def measure_land(latitude_deg: float, longitude_deg: float, read=_download) -> Land:
    """Heights around a place, 28 km across, with a point every 175 m."""
    _check_latitude(latitude_deg)
    lat, lon = skyline.square_points(latitude_deg, longitude_deg, LAND_HALF_WIDTH_KM, LAND_COUNT)
    try:
        heights = _heights(lat, lon, LAND_CELL_M, read)
    except (OSError, ValueError, zlib.error, struct.error) as exc:
        raise TerrainDataError(UNREACHABLE) from exc
    return Land(sea_marked(heights, latitude_deg, longitude_deg))


def measure_skyline(latitude_deg: float, longitude_deg: float, read=_download) -> skyline.Horizon:
    """Skyline in steps of one degree. ``read`` returns the file of a map tile (zoom, x, y)."""
    _check_latitude(latitude_deg)
    azimuth = np.arange(0, 360, RAY_STEP_DEG)
    distance = skyline.ray_distances_km()
    lat, lon = skyline.ray_points(latitude_deg, longitude_deg, azimuth, distance)
    near = distance < COARSE_FROM_KM
    # The station itself counts as one more point of the fine map.
    fine_lat = np.append(lat[:, near], latitude_deg)
    fine_lon = np.append(lon[:, near], longitude_deg)
    try:
        fine = _heights(fine_lat, fine_lon, CELLS_M[0], read)
        coarse = _heights(lat[:, ~near], lon[:, ~near], CELLS_M[1], read)
    except (OSError, ValueError, zlib.error, struct.error) as exc:
        raise TerrainDataError(UNREACHABLE) from exc
    ground, fine = fine[-1], fine[:-1].reshape(len(azimuth), -1)
    # Water is level, but the map holds the sea floor in some places.
    if ground < DEEPEST_LAND_M and not _in_dry_basin(latitude_deg, longitude_deg):
        ground = 0.0
    heights = np.maximum(np.hstack([fine, coarse]), min(ground, 0.0))
    angles = skyline.skyline_deg(ground + ANTENNA_HEIGHT_M, distance, heights)
    per_step = round(1 / RAY_STEP_DEG)
    return skyline.Horizon(
        tuple(np.round(skyline.widest(angles, per_step), 1).tolist()), round(float(ground))
    )


def place_key(latitude_deg: float, longitude_deg: float) -> str:
    return f"{latitude_deg:.2f},{longitude_deg:.2f}"


@lru_cache(maxsize=1)
def _stored() -> dict:
    return json.loads(STORED.read_text())["places"]


@lru_cache(maxsize=1)
def _stored_lands() -> dict[str, np.ndarray]:
    """Heights of all listed towns. The file holds the step from each column to the next."""
    with np.load(STORED_LANDS, allow_pickle=False) as file:
        heights = np.cumsum(file["steps_m"], axis=2, dtype=np.int16)
        return dict(zip(file["places"].tolist(), heights, strict=True))


@lru_cache(maxsize=16)
def _measured_land(latitude_deg: float, longitude_deg: float) -> Land:
    return measure_land(latitude_deg, longitude_deg, _download)


@lru_cache(maxsize=64)
def _measured(latitude_deg: float, longitude_deg: float) -> skyline.Horizon:
    return measure_skyline(latitude_deg, longitude_deg, _download)


def _listed(latitude_deg: float, longitude_deg: float) -> dict | None:
    """The entry of a town in the list. Its coordinates have two decimals and must match."""
    key = place_key(latitude_deg, longitude_deg)
    exact = np.allclose([float(part) for part in key.split(",")], [latitude_deg, longitude_deg])
    return _stored().get(key) if exact else None


def skyline_of(latitude_deg: float, longitude_deg: float) -> skyline.Horizon:
    """Skyline of a listed town from the program itself, of any other place from the internet."""
    known = _listed(latitude_deg, longitude_deg)
    if known:
        return skyline.Horizon(tuple(known["angles_deg"]), known["ground_m"])
    return _measured(latitude_deg, longitude_deg)


def is_listed(latitude_deg: float, longitude_deg: float) -> bool:
    return _listed(latitude_deg, longitude_deg) is not None


def land_of(latitude_deg: float, longitude_deg: float) -> Land:
    """Land around a listed town from the program itself, of any other place from the internet."""
    if is_listed(latitude_deg, longitude_deg):
        return Land(_stored_lands()[place_key(latitude_deg, longitude_deg)])
    return _measured_land(latitude_deg, longitude_deg)


def listed_ground_m(latitude_deg: float, longitude_deg: float) -> float:
    """Height of the ground above sea level (m) in a listed town, and 0 for any other place."""
    known = _listed(latitude_deg, longitude_deg)
    return float(known["ground_m"]) if known else 0.0

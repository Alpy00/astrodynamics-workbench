"""The skyline: geometry, the map tiles and real mountains."""

import json
import struct
import zlib

import numpy as np
import pytest
from fastapi.testclient import TestClient

from api import terrain_data
from api.main import app
from api.terrain_data import (
    LAND_COUNT,
    LAND_HALF_WIDTH_KM,
    SEA,
    STORED,
    TerrainDataError,
    decode_png,
    land_of,
    measure_land,
    measure_skyline,
    sea_marked,
    skyline_of,
)
from astrodynamics.exceptions import ValidationError
from astrodynamics.horizon import (
    RADIO_RADIUS_KM,
    Horizon,
    ray_distances_km,
    ray_points,
    skyline_deg,
    square_points,
    widest,
)

PLACES = json.loads(STORED.read_text())["places"]


def png(picture: np.ndarray, filters) -> bytes:
    """A small PNG writer. Row number n uses filter ``filters[n % len(filters)]``."""
    height, width, channels = picture.shape
    rows, above = b"", np.zeros(width * channels, int)
    for number, row in enumerate(picture.reshape(height, -1).astype(int)):
        left = np.concatenate([np.zeros(channels, int), row[:-channels]])
        corner = np.concatenate([np.zeros(channels, int), above[:-channels]])
        guess = left + above - corner
        a, b, c = abs(guess - left), abs(guess - above), abs(guess - corner)
        paeth = np.where((a <= b) & (a <= c), left, np.where(b <= c, above, corner))
        kind = filters[number % len(filters)]
        rows += bytes([kind])
        rows += ((row - (0, left, above, (left + above) // 2, paeth)[kind]) % 256).astype(
            np.uint8
        ).tobytes()  # fmt: skip
        above = row

    def chunk(name: bytes, body: bytes) -> bytes:
        return (
            struct.pack(">I", len(body)) + name + body + struct.pack(">I", zlib.crc32(name + body))
        )

    head = struct.pack(">IIBBBBB", width, height, 8, 2 if channels == 3 else 6, 0, 0, 0)
    packed = zlib.compress(rows)
    data = chunk(b"IDAT", packed[:40]) + chunk(b"IDAT", packed[40:])
    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", head) + data + chunk(b"IEND", b"")


@pytest.mark.parametrize("channels", [3, 4])
def test_png_decoder_reads_every_filter(channels):
    picture = np.random.default_rng(4).integers(0, 256, (23, 17, channels), dtype=np.uint8)
    assert np.array_equal(decode_png(png(picture, [0, 1, 2, 3, 4])), picture)


def test_broken_pictures_are_rejected():
    good = png(np.zeros((8, 8, 3), np.uint8), [0])
    for raw in (b"", b"<html>", good[:45], good.replace(b"IHDR", b"JHDR")):
        with pytest.raises((ValueError, zlib.error)):
            decode_png(raw)


def test_one_peak_by_hand():
    distance = np.array([1.0, 10.0, 40.0])
    # A summit 1100 m above the antenna, 10 km away. The Earth curves 5.9 m down on the way.
    angle = skyline_deg(100, distance, [[0, 1200, 0]])[0]
    drop = 10**2 / (2 * RADIO_RADIUS_KM)
    assert drop * 1000 == pytest.approx(5.89, abs=0.01)
    assert angle == pytest.approx(np.degrees(np.arctan((1.1 - drop) / 10)))
    # The same summit at 40 km hides behind a smaller hill that stands closer.
    assert skyline_deg(0, distance, [[60, 0, 1200]])[0] == pytest.approx(3.434, abs=0.01)
    # Over a calm sea the edge of the view lies a little below the level.
    sea = skyline_deg(10, ray_distances_km(), np.zeros((1, len(ray_distances_km()))))[0]
    assert sea == pytest.approx(-np.degrees(np.sqrt(2 * 0.010 / RADIO_RADIUS_KM)), abs=0.005)


def test_rays_go_where_they_should():
    latitude, longitude = ray_points(41, 29, [0, 90, 180, 270], [111.195])
    assert latitude[:, 0] == pytest.approx([42, 40.9925, 40, 40.9925], abs=1e-3)
    assert longitude[:, 0] == pytest.approx([29, 30.3248, 29, 27.6752], abs=1e-3)
    # Across the date line.
    assert ray_points(0, 179.9, [90], [111.195])[1][0, 0] == pytest.approx(-179.1, abs=1e-3)


def test_square_of_places_around_a_station():
    latitude, longitude = square_points(46, 8, 14, 5)
    assert latitude.shape == longitude.shape == (5, 5)
    assert (latitude[2, 2], longitude[2, 2]) == pytest.approx((46, 8))
    degree = np.radians(1) * 6371
    # The first row is the north edge and the first column the west edge.
    assert latitude[0, 2] == pytest.approx(46 + 14 / degree)
    assert longitude[2, 0] == pytest.approx(8 - 14 / (degree * np.cos(np.radians(46))), abs=1e-5)
    assert latitude[4, 4] < 46 < latitude[0, 0] and longitude[0, 0] < 8 < longitude[4, 4]
    for width, count in ((14, 4), (14, 1), (0, 5)):
        with pytest.raises(ValidationError):
            square_points(46, 8, width, count)


def test_directions_between_the_steps():
    skyline = Horizon((0, 10, 20, 10)).validate()
    assert skyline.at([0, 45, 90, 180, 315, 360, -45]) == pytest.approx([0, 5, 10, 20, 5, 0, 5])
    assert widest(np.array([0, 9, 0, 0, 0, 0, 0, 3]), 2).tolist() == [9, 9, 0, 3]
    for angles in ((1, 2), (0, 0, 0, float("nan")), (0, 0, 0, 95)):
        with pytest.raises(ValidationError):
            Horizon(angles).validate()


def test_a_place_on_the_water_stands_at_sea_level():
    def read(depth):
        code = 32768 - depth
        tile = np.broadcast_to([code // 256, code % 256, 0], (256, 256, 3)).astype(np.uint8)
        return lambda _tile: png(tile, [0])

    assert measure_skyline(10, -30, read(3000)).ground_m == 0
    assert measure_skyline(31.5, 35.45, read(420)).ground_m == -420


def test_sea_is_told_apart_from_low_land():
    coast = np.array([[-300.0, -40, -2, 3], [-200, -9, -1, 12]])
    assert sea_marked(coast, 41, 29).tolist() == [[SEA, SEA, SEA, 3], [SEA, SEA, SEA, 12]]
    # Behind dikes most of the low ground is only a little below the sea.
    polder = np.array([[-4.0, -3, -5, -2, -3, 1, 2, -6, -4, -2, -20, 4]])
    assert np.count_nonzero(sea_marked(polder, 52.4, 4.9) == SEA) == 1
    # The shore of the Dead Sea is dry land far below sea level.
    assert sea_marked(np.array([[-430.0, 200]]), 31.5, 35.45).tolist() == [[-430, 200]]


def test_an_invented_wall_is_found_in_the_right_direction():
    """Tiles of a flat land at 200 m with a wall of 1200 m, east of 11.1 deg east."""
    asked = []

    def read(tile):
        zoom, x, _ = tile
        asked.append(tile)
        column = np.arange(256) + 0.5 + 256 * x
        longitude = column / (256 * 2**zoom) * 360 - 180
        height = np.where(longitude > 11.1, 1200, 200) + 32768
        row = np.stack([height // 256, height % 256, height * 0], axis=-1)
        return png(np.broadcast_to(row, (256, 256, 3)).astype(np.uint8), [2])

    found = measure_skyline(47, 11, read)
    assert found.ground_m == 200
    distance = np.radians(0.1) * 6371 * np.cos(np.radians(47))
    assert found.at(90) == pytest.approx(np.degrees(np.arctan(0.99 / distance)), abs=0.2)
    assert found.at(270) < 0
    assert len(asked) == len(set(asked)) < 40
    asked.clear()
    land = measure_land(47, 11, read).heights_m
    # The wall stands 7.58 km east of the station, and the columns are 175 m apart.
    assert np.all(land[:, :122] == 200) and np.all(land[:, 126:] == 1200)
    assert len(asked) == len(set(asked)) < 12


# Published height of the summit above sea level and its place.
@pytest.mark.parametrize(
    ("town", "summit_m", "latitude", "longitude"),
    [
        ("Chamonix, France", 4806, 45.8326, 6.8652),
        ("Zermatt, Switzerland", 4478, 45.9766, 7.6585),
        ("Innsbruck, Austria", 2334, 47.3128, 11.3863),
    ],
)
def test_real_summits_stand_where_they_should(town, summit_m, latitude, longitude):
    key, place = next((key, item) for key, item in PLACES.items() if item["name"] == town)
    here = [float(part) for part in key.split(",")]
    north = np.radians(latitude - here[0]) * 6371
    east = np.radians(longitude - here[1]) * 6371 * np.cos(np.radians(latitude))
    distance = np.hypot(north, east)
    rise = (summit_m - place["ground_m"] - 10) / 1000 - distance**2 / (2 * RADIO_RADIUS_KM)
    angle = np.degrees(np.arctan(rise / distance))
    skyline = Horizon(tuple(place["angles_deg"]))
    # Something nearer may stand in front, and a map cell cuts the tip of a sharp summit.
    seen = skyline.at(np.degrees(np.arctan2(east, north)))
    assert angle - 1.5 < seen < angle + 4


def test_every_listed_town_has_a_skyline():
    assert len(PLACES) >= 57
    for place in PLACES.values():
        assert len(place["angles_deg"]) == 360
        assert -1 < max(place["angles_deg"]) < 60 and min(place["angles_deg"]) >= -5
        assert -5 <= place["ground_m"] < 4000


def test_every_listed_town_has_land_around_it():
    for key, place in PLACES.items():
        land = land_of(*(float(part) for part in key.split(",")))
        assert land.heights_m.shape == (LAND_COUNT, LAND_COUNT), place["name"]
        dry = land.heights_m[land.heights_m != SEA]
        # The map has no heights for the ice around McMurdo.
        assert dry.size > 0.2 * land.heights_m.size or place["name"].startswith("McMurdo")
        assert dry.min() >= -7 and dry.max() < 7000, place["name"]


def test_the_land_around_zermatt_peaks_at_monte_rosa():
    heights = land_of(46.02, 7.75).heights_m
    row, column = np.unravel_index(heights.argmax(), heights.shape)
    latitude, longitude = square_points(46.02, 7.75, LAND_HALF_WIDTH_KM, LAND_COUNT)
    # Dufourspitze, 4634 m at 45.9369 N, 7.8668 E. A map cell cuts the tip of a sharp summit.
    assert latitude[row, column] == pytest.approx(45.9369, abs=0.004)
    assert longitude[row, column] == pytest.approx(7.8668, abs=0.005)
    assert 4634 - 180 < heights[row, column] < 4634 + 20


def test_land_api_contract(monkeypatch):
    def offline(_tile):
        raise OSError("offline")

    monkeypatch.setattr(terrain_data, "_download", offline)
    client = TestClient(app)
    ask = lambda **place: client.post("/api/v1/terrain/land", json=place)  # noqa: E731
    answer = ask(latitude_deg=-33.92, longitude_deg=18.42)
    assert answer.status_code == 200, answer.text
    rows = answer.json()["heights_m"]
    assert answer.json()["half_width_km"] == LAND_HALF_WIDTH_KM
    assert len(rows) == LAND_COUNT and all(len(row) == LAND_COUNT for row in rows)
    # Cape Town: the Atlantic in the north-west corner and Table Mountain south of the city.
    assert rows[0][0] is None and 900 < max(h for r in rows[81:] for h in r if h is not None) < 1100
    away = ask(latitude_deg=40.9519, longitude_deg=41.1014)
    assert away.status_code == 422 and "internet" in away.json()["detail"]
    pole = ask(latitude_deg=-90, longitude_deg=0)
    assert pole.status_code == 422 and "ends at" in pole.json()["detail"]
    assert ask(latitude_deg=91, longitude_deg=0).status_code == 422
    assert ask(latitude_deg=41).status_code == 422


def test_only_places_outside_the_list_need_the_internet(monkeypatch):
    def offline(_tile):
        raise OSError("offline")

    monkeypatch.setattr(terrain_data, "_download", offline)
    assert skyline_of(47.27, 11.39).ground_m > 500
    with pytest.raises(TerrainDataError, match="internet"):
        skyline_of(47.271, 11.39)
    monkeypatch.setattr(terrain_data, "_download", lambda _tile: b"<html>busy</html>")
    with pytest.raises(TerrainDataError, match="internet"):
        skyline_of(47.272, 11.39)
    with pytest.raises(TerrainDataError, match="ends at"):
        skyline_of(-90, 0)

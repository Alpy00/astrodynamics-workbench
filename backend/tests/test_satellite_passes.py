"""SGP4 against its published test case, passes against JPL Horizons, and the route."""

import numpy as np
import pytest
from astropy.time import Time
from fastapi.testclient import TestClient

from api import satellite_data
from api.main import app
from astrodynamics.earth_labs import parse_epoch
from astrodynamics.exceptions import PropagationError, ValidationError
from astrodynamics.ground_tracks import GroundStation, station_observables
from astrodynamics.satellite_passes import CircularOrbit, earth_fixed, find_passes
from astrodynamics.sgp4 import MeanElements, propagate

# Public elements of the International Space Station, CelesTrak, 25 December 2026.
STATION = MeanElements(
    "2026-12-25T04:28:58.967040Z",
    15.499865,
    0.0006737,
    51.6324,
    74.7365,
    165.0456,
    195.0733,
    0.00011495376,
)
ISTANBUL = GroundStation(41.01, 28.98, 0.05, 10)


def test_sgp4_reproduces_the_published_vanguard_case():
    """Satellite 00005 of AIAA 2006-6753: positions km and velocities km/s, TEME."""
    vanguard = MeanElements(
        "2000-06-27T18:50:19.733568Z",
        10.82419157,
        0.1859667,
        34.2682,
        348.7242,
        331.7664,
        19.3264,
        0.28098e-4,
    )
    position, velocity = propagate(vanguard, [0, 360, 720])
    expected = [
        [7022.46529266, -1400.08296755, 0.03995155],
        [-7154.03120202, -3783.17682504, -3536.19412294],
        [-7134.59340119, 6531.68641334, 3260.27186483],
    ]
    assert position == pytest.approx(np.array(expected), abs=1e-6)
    assert velocity[0] == pytest.approx([1.893841015, 6.405893759, 4.534807250], abs=1e-8)


@pytest.mark.parametrize(
    ("elements", "minutes", "expected"),
    [
        (  # 06251, lowest point 377 km: every drag term counts after two days
            (15.56387291, 0.0030035, 58.0579, 54.0425, 139.1568, 221.1854, 0.12808e-3),
            [0, 120, 2880],
            [
                [3988.31022699, 5498.96657235, 0.90055879],
                [-3935.69800083, 409.10980837, 5471.33577327],
                [1159.27802897, 5056.60175495, 4353.49418579],
            ],
        ),
        (  # 28350, lowest point below 156 km
            (16.47856722, 0.0024870, 64.9977, 345.6130, 260.7578, 99.9590, 0.18678e-3),
            [0, 120],
            [
                [6333.08123128, -1580.82852326, 90.69355720],
                [-3990.93845855, 3052.98341907, 4155.32700629],
            ],
        ),
        (  # 88888, lowest point below 220 km
            (16.05824518, 0.0086731, 72.8435, 115.9689, 52.6988, 110.5714, 0.66816e-4),
            [0],
            [[2328.96975262, -5995.22051338, 1719.97297192]],
        ),
    ],
)
def test_sgp4_reproduces_published_low_orbits(elements, minutes, expected):
    """More satellites of AIAA 2006-6753. The epoch does not enter the calculation."""
    position, _ = propagate(MeanElements("2006-06-25T00:00:00Z", *elements), minutes)
    assert position == pytest.approx(np.array(expected), abs=1e-6)


def test_shadow_and_dark_sky_follow_the_sun():
    found = find_passes(STATION, ISTANBUL, "2026-12-25T06:00:00Z", 6.0)["passes"]
    lat, lon = np.radians([ISTANBUL.latitude_deg, ISTANBUL.longitude_deg])
    up = np.array([np.cos(lat) * np.cos(lon), np.cos(lat) * np.sin(lon), np.sin(lat)])
    shaded, dark = 0, []
    for item in found:
        sun, path = np.array(item["sun_direction"]), np.array(item["path"]["position_km"])
        height = np.degrees(np.arcsin(sun @ up))
        assert item["sun_elevation_deg"] == pytest.approx(height, abs=0.1)
        # Seen from the turning Earth, the Sun moves west by 15 degrees an hour.
        moments = Time([text.rstrip("Z") for text in item["path"]["utc"]], scale="utc")
        peak = Time(item["peak_utc"].rstrip("Z"), scale="utc")
        turn = -2 * np.pi * (moments - peak).to_value("day")
        suns = np.column_stack(
            (
                sun[0] * np.cos(turn) - sun[1] * np.sin(turn),
                sun[0] * np.sin(turn) + sun[1] * np.cos(turn),
                np.full(len(turn), sun[2]),
            )
        )
        along = np.sum(path * suns, axis=1)
        beside = np.linalg.norm(path - along[:, None] * suns, axis=1)
        lit = np.array(item["path"]["sunlit"])
        # The edge itself is soft: the Sun is half a degree wide and the Earth is flattened.
        assert not np.any(lit[(along < 0) & (beside < 6330)])
        assert np.all(lit[(along > 0) | (beside > 6400)])
        shaded += int(np.sum(~lit))
        heights = np.degrees(np.arcsin(suns @ up))
        sure = abs(heights + 6) > 0.1
        sky = np.array(item["path"]["dark_sky"])
        assert np.array_equal(sky[sure], heights[sure] < -6)
        dark.append(float(np.mean(sky)))
    assert shaded
    assert any(0 < share < 1 for share in dark)  # one pass reaches into the dawn


def test_station_angles_agree_with_jpl_horizons():
    """Airless azimuth and elevation (deg) and range (km) from Greenwich, target -125544."""
    rows = [
        ("2026-12-25T05:00:00", 92.714910, -6.558531, 3187.7),
        ("2026-12-26T04:00:00", 266.648676, 5.620132, 1817.6),
        ("2026-12-26T23:00:00", 22.440425, -58.757349, 11394.2),
    ]
    greenwich = GroundStation(51.4779, 0.0, 0.05, 0)
    for moment, azimuth, elevation, distance in rows:
        time = Time([moment], scale="utc")
        minutes = (time - parse_epoch(STATION.epoch_utc)).to_value("min")
        position, _ = propagate(STATION, minutes)
        height, direction, length = station_observables(earth_fixed(position, time), greenwich)
        assert direction[0] == pytest.approx(azimuth, abs=0.01)
        assert height[0] == pytest.approx(elevation, abs=0.01)
        assert length[0] == pytest.approx(distance, abs=2)


def test_passes_are_ordered_above_the_limit_and_explained():
    result = find_passes(STATION, ISTANBUL, "2026-12-25T12:00:00Z", 3)
    passes = result["passes"]
    assert len(passes) > 8
    assert [p["start_utc"] for p in passes] == sorted(p["start_utc"] for p in passes)
    for item in passes:
        assert item["start_utc"] < item["peak_utc"] < item["end_utc"]
        assert item["peak_elevation_deg"] >= 10
        assert (item["reason"] == "visible") == (item["visible"] is not None)
        if item["reason"] == "daylight":
            assert item["sun_elevation_deg"] > -6
        if item["visible"]:
            assert item["start_utc"] <= item["visible"]["start_utc"]
            assert item["visible"]["end_utc"] <= item["end_utc"]
            assert any(item["path"]["seen"])
    assert result["visible_count"] == sum(p["visible"] is not None for p in passes)
    # A lap of 92.9 min lets the Earth turn 23.2 degrees; the node drift adds the rest.
    assert result["orbit"]["westward_shift_deg"] == pytest.approx(23.6, abs=0.1)


def test_low_tilt_never_reaches_high_latitude():
    orbit = CircularOrbit(500, 20).elements("2027-01-01T00:00:00Z")
    result = find_passes(orbit, GroundStation(60, 10, 0, 10), "2027-01-01T00:00:00Z", 1)
    assert result["passes"] == [] and result["contact_minutes_per_day"] == 0
    assert max(np.abs(result["track"]["latitude_deg"])) < 20.3


def test_unsupported_orbits_and_old_data_are_refused():
    with pytest.raises(ValidationError):
        propagate(MeanElements("2027-01-01T00:00:00Z", 1.0027, 0, 0, 0, 0, 0), 0)
    with pytest.raises(PropagationError):
        propagate(MeanElements("2027-01-01T00:00:00Z", 16.4, 0.001, 51, 0, 0, 0, 0.01), 40000)
    with pytest.raises(ValidationError, match="30 days"):
        find_passes(STATION, ISTANBUL, "2027-02-25T12:00:00Z", 1)


def test_route_uses_listed_satellites_and_works_offline_for_an_own_orbit(monkeypatch):
    client = TestClient(app)
    monkeypatch.setattr(satellite_data, "_read", lambda number, slot: STATION)
    body = {"satellite": "iss", "start_utc": "2026-12-25T12:00:00Z", "days": 1}
    response = client.post("/api/v1/ground-tracks/passes", json=body)
    assert response.status_code == 200
    assert response.json()["satellite"] == "International Space Station"
    assert response.json()["live_data"] is True

    def offline(*_args, **_kwargs):
        raise OSError("no network")

    monkeypatch.undo()
    satellite_data._read.cache_clear()
    monkeypatch.setattr(satellite_data.urllib.request, "urlopen", offline)
    failed = client.post("/api/v1/ground-tracks/passes", json=body)
    assert failed.status_code == 422 and "CelesTrak" in failed.json()["detail"]
    own = client.post("/api/v1/ground-tracks/passes", json={"satellite": "own", "days": 1})
    assert own.status_code == 200 and own.json()["live_data"] is False
    assert client.post("/api/v1/ground-tracks/passes", json={"satellite": "x"}).status_code == 422

"""Sun-Earth-Moon geometry, orientation, lighting and phases.

Reference values come from JPL Horizons (observer tables, geocentre 500@399 and Sun centre
500@10, queried 2026-12-19) and from published almanac lunar phase times.
"""

import erfa
import numpy as np
import pytest
from fastapi.testclient import TestClient

from api.main import app
from astrodynamics.earth_labs import parse_epoch
from astrodynamics.exceptions import ValidationError
from astrodynamics.sun_earth_moon import (
    ICRS_TO_ECLIPTIC,
    J2000_OBLIQUITY_RAD,
    SkyRequest,
    _lat_lon,
    analyze_sun_earth_moon,
    barycentric_km,
    body_to_frame,
    days,
    earth_orientation,
    geocentric_state,
    icrs_to_ecliptic,
    in_body_frame,
    moon_orientation,
    phase_name,
    principal_phases,
)

client = TestClient(app)
LIGHT_KM_S = 299_792.458
AU_KM = 149_597_870.7
WGS84_FLATTENING = 1 / 298.257223563


def window(iso, hours=1, samples=2):
    start = parse_epoch(iso)
    end = start + days(hours / 24)
    return SkyRequest(iso, end.utc.isot + "Z", samples)


def test_ecliptic_rotation_keeps_length_and_tilts_the_pole():
    vectors = np.array([[1.0, 2.0, 3.0], [-4.0, 0.5, 2.0]])
    rotated = icrs_to_ecliptic(vectors)
    assert np.allclose(np.linalg.norm(rotated, axis=1), np.linalg.norm(vectors, axis=1))
    # The equatorial pole lies 23.44 degrees from ecliptic north, toward +y (winter solstice side).
    pole = icrs_to_ecliptic([0.0, 0.0, 1.0])
    assert pole == pytest.approx([0, np.sin(J2000_OBLIQUITY_RAD), np.cos(J2000_OBLIQUITY_RAD)])
    assert np.rad2deg(J2000_OBLIQUITY_RAD) == pytest.approx(23.4392794, abs=1e-7)
    assert np.allclose(ICRS_TO_ECLIPTIC @ ICRS_TO_ECLIPTIC.T, np.eye(3))


def test_body_matrices_are_rotations_and_round_trip():
    times = parse_epoch("2026-12-19T12:00:00Z") + days(np.linspace(0, 30, 7))
    vectors = np.random.default_rng(4).normal(size=(7, 3))
    for pole, angle in (earth_orientation(times), moon_orientation(times)):
        matrices = body_to_frame(pole, angle)
        assert np.allclose(matrices @ np.transpose(matrices, (0, 2, 1)), np.eye(3), atol=1e-12)
        assert np.allclose(np.linalg.det(matrices), 1)
        body = in_body_frame(matrices, vectors)
        assert np.allclose(np.einsum("nij,nj->ni", matrices, body), vectors)


def test_earth_spin_axis_and_sidereal_day():
    start = parse_epoch("2024-06-01T00:00:00Z")
    pole, angle = earth_orientation(start + days(np.linspace(0.0, 1.0, 25)))
    # Against the fixed J2000 ecliptic the mean equator barely moves (0.026 arcsec a century),
    # so the tilt is the J2000 obliquity plus the nutation in obliquity (IAU 2006/2000A).
    north = pole[0] @ [0, 0, 1]
    tt = start.tt
    _, nutation = erfa.nut06a(tt.jd1, tt.jd2)
    expected = np.rad2deg(J2000_OBLIQUITY_RAD + nutation)
    assert np.rad2deg(np.arccos(north[2])) == pytest.approx(expected, abs=2e-4)
    # Earth turns 360.9856 degrees per UT1 day (one sidereal day is 23 h 56 m 4.1 s).
    assert np.rad2deg(angle[-1] - angle[0]) == pytest.approx(360.98561, abs=1e-5)


@pytest.mark.parametrize(
    ("iso", "longitude", "geodetic_latitude"),
    [
        ("2024-03-20T03:05:45.6Z", 137.490960, -0.000081),  # March equinox
        ("2024-04-14T12:00:00Z", 2.129800, 9.752240),
        ("2024-06-20T20:51:21.6Z", 229.724934, 23.578996),  # June solstice
    ],
)
def test_subsolar_point_matches_horizons(iso, longitude, geodetic_latitude):
    """Horizons gives Earth as seen from the Sun: the surface point at light-departure time.

    Its latitude is geodetic on the WGS84 ellipsoid; the direction's latitude is geocentric.
    """
    epoch = parse_epoch(iso)
    _, sun = geocentric_state(epoch)
    departed = epoch - days(np.linalg.norm(sun) / LIGHT_KM_S / 86_400)
    times = departed + days([0.0, 1e-6])
    _, suns = geocentric_state(times)
    lat, lon = _lat_lon(in_body_frame(body_to_frame(*earth_orientation(times)), suns))
    geocentric = np.rad2deg(
        np.arctan((1 - WGS84_FLATTENING) ** 2 * np.tan(np.deg2rad(geodetic_latitude)))
    )
    assert (lon[0] - longitude + 180) % 360 - 180 == pytest.approx(0, abs=2e-3)
    assert lat[0] == pytest.approx(geocentric, abs=2e-3)


def test_equinox_and_solstice_subsolar_latitude():
    equinox = analyze_sun_earth_moon(window("2024-03-20T03:06:00Z"))
    solstice = analyze_sun_earth_moon(window("2024-06-20T20:51:00Z"))
    assert equinox["subsolar_earth"]["lat_deg"][0] == pytest.approx(0, abs=0.01)
    assert solstice["subsolar_earth"]["lat_deg"][0] == pytest.approx(23.438, abs=0.01)


@pytest.mark.parametrize(
    ("iso", "illuminated_percent", "sub_lon", "sub_lat", "range_au"),
    [
        ("2024-04-15T00:00:00Z", 42.12493, 6.698071, -6.845494, 0.00261788066202),
        ("2024-10-16T18:00:00Z", 99.18907, 359.637216, -0.845757, 0.00238814869903),
        ("2025-11-21T06:00:00Z", 1.03010, 358.651370, 6.553176, 0.00271583157510),
    ],
)
def test_moon_lighting_libration_and_range_match_horizons(
    iso, illuminated_percent, sub_lon, sub_lat, range_au
):
    result = analyze_sun_earth_moon(window(iso))
    assert 100 * result["illuminated_fraction"][0] == pytest.approx(illuminated_percent, abs=0.01)
    libration = result["moon_libration"]
    # Libration is the sub-Earth point on the Moon: within 0.02 degrees of Horizons.
    assert (libration["lon_deg"][0] - sub_lon + 180) % 360 - 180 == pytest.approx(0, abs=0.02)
    assert libration["lat_deg"][0] == pytest.approx(sub_lat, abs=0.02)
    # Horizons gives the way of the light: from the Moon a moment ago to the Earth now.
    light_s = range_au * AU_KM / LIGHT_KM_S
    earlier = parse_epoch(iso) - days(light_s / 86400)
    path = barycentric_km("moon", earlier) - barycentric_km("earth", parse_epoch(iso))
    # The worst case of the lunar theory (moon98) is 32 km. At these moments it is within 4 km.
    assert np.linalg.norm(path) == pytest.approx(range_au * AU_KM, abs=4)


@pytest.mark.parametrize(
    ("iso", "distance_km"),
    [("2024-01-03T00:39:00Z", 147_100_632), ("2024-07-05T05:06:00Z", 152_099_968)],
)
def test_perihelion_and_aphelion_distances(iso, distance_km):
    assert analyze_sun_earth_moon(window(iso))["earth_sun_km"][0] == pytest.approx(
        distance_km, abs=50
    )


def test_principal_phases_match_almanac():
    phases = principal_phases(parse_epoch("2024-09-15T00:00Z"), parse_epoch("2024-11-20T00:00Z"))
    almanac = [
        ("Full moon", "2024-09-18T02:34Z"),
        ("Last quarter", "2024-09-24T18:50Z"),
        ("New moon", "2024-10-02T18:49Z"),
        ("First quarter", "2024-10-10T18:55Z"),
        ("Full moon", "2024-10-17T11:26Z"),
        ("Last quarter", "2024-10-24T08:03Z"),
        ("New moon", "2024-11-01T12:47Z"),
        ("First quarter", "2024-11-09T05:55Z"),
        ("Full moon", "2024-11-15T21:28Z"),
    ]
    assert [phase["name"] for phase in phases] == [name for name, _ in almanac]
    for phase, (_, published) in zip(phases, almanac, strict=True):
        error = (parse_epoch(phase["time_utc"]) - parse_epoch(published)).to_value("min")
        assert abs(error) < 2.5


def test_phase_names_and_bounds():
    assert phase_name(2.0) == "New moon"
    assert phase_name(358.0) == "New moon"
    assert phase_name(45.0) == "Waxing crescent"
    assert phase_name(93.0) == "First quarter"
    assert phase_name(130.0) == "Waxing gibbous"
    assert phase_name(185.0) == "Full moon"
    assert phase_name(200.0) == "Waning gibbous"
    assert phase_name(268.0) == "Last quarter"
    assert phase_name(300.0) == "Waning crescent"


def test_window_samples_tracks_and_near_side():
    result = analyze_sun_earth_moon(SkyRequest("2026-12-19T00:00:00Z", "2027-01-18T00:00:00Z", 121))
    assert len(result["times_utc"]) == 121
    assert result["elapsed_s"][-1] == pytest.approx(30 * 86_400, abs=1)
    angle = np.array(result["earth_orientation"]["rotation_angle_rad"])
    assert np.all(np.diff(angle) > 0)  # unwrapped and increasing
    # The near side always faces Earth: libration stays within about 8 degrees.
    libration = result["moon_libration"]
    assert np.max(np.abs(libration["lon_deg"])) < 8.5
    assert np.max(np.abs(libration["lat_deg"])) < 7.0
    distance = np.array(result["earth_moon_km"])
    assert distance.min() > 356_000 and distance.max() < 407_000
    moon_offsets = result["moon_track"]["offset_s"]
    assert moon_offsets[0] == -15 * 86_400 and moon_offsets[-1] >= 45 * 86_400
    earth_track = np.linalg.norm(result["earth_track"]["km"], axis=1)
    assert earth_track.min() > 0.98 * AU_KM and earth_track.max() < 1.02 * AU_KM
    names = {phase["name"] for phase in result["phases"]}
    assert names == {"New moon", "First quarter", "Full moon", "Last quarter"}
    # Heliocentric Moon = heliocentric Earth + geocentric Moon.
    sum_km = np.array(result["heliocentric_km"]["earth"]) + result["geocentric_km"]["moon"]
    assert np.allclose(sum_km, result["heliocentric_km"]["moon"], atol=2)


@pytest.mark.parametrize(
    ("start", "end", "samples"),
    [
        ("2026-12-19T00:00:00", "2026-12-20T00:00:00Z", 10),
        ("2026-12-19T00:00:00Z", "2026-12-18T00:00:00Z", 10),
        ("2026-01-01T00:00:00Z", "2026-12-01T00:00:00Z", 10),
        ("2026-12-19T00:00:00Z", "2026-12-20T00:00:00Z", 1),
        ("2026-12-19T00:00:00Z", "2026-12-20T00:00:00Z", 500),
        ("2100-01-01T00:00:00Z", "2100-01-02T00:00:00Z", 10),
    ],
)
def test_invalid_windows(start, end, samples):
    with pytest.raises(ValidationError):
        analyze_sun_earth_moon(SkyRequest(start, end, samples))


def test_route():
    response = client.post(
        "/api/v1/sun-earth-moon/analyze",
        json={"start_utc": "2026-12-19T18:00:00+03:00", "end_utc": "2026-12-20T18:00:00+03:00"},
    )
    assert response.status_code == 200
    body = response.json()
    assert body["times_utc"][0] == "2026-12-19T15:00:00Z"
    assert len(body["earth_orientation"]["pole_matrix"][0]) == 9
    assert client.post("/api/v1/sun-earth-moon/analyze", json={"unknown": 1}).status_code == 422
    error = client.post("/api/v1/sun-earth-moon/analyze", json={"samples": 1000})
    assert error.status_code == 422
    assert "samples" in error.text

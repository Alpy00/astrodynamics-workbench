"""Independent dynamics, frame, event and transport checks for Earth laboratories."""

from dataclasses import replace

import erfa
import numpy as np
import pytest
from fastapi.testclient import TestClient

from api.main import app
from astrodynamics.earth_labs import (
    EARTH_J2,
    EARTH_MU,
    EARTH_OMEGA,
    EARTH_RADIUS,
    EarthOrbit,
    _body_interpolator,
    analyze_earth_orbit,
    drag_acceleration,
    epoch_rotation,
    integrate_earth,
    j2_acceleration,
    parse_epoch,
    third_body_acceleration,
)
from astrodynamics.exceptions import ValidationError
from astrodynamics.ground_tracks import (
    GroundStation,
    _utc_label,
    analyze_ground_track,
    find_access_windows,
    station_observables,
    terrestrial_positions,
)
from astrodynamics.kepler import propagate_elliptic_elements

client = TestClient(app)


def test_kepler_circular_quarter_orbit():
    radius = 7000.0
    speed = np.sqrt(EARTH_MU / radius)
    period = 2 * np.pi * radius / speed
    states = propagate_elliptic_elements(
        radius, 0, 0, 0, 0, 0, np.array([0, period / 4, period]), EARTH_MU
    )
    np.testing.assert_allclose(states.positions_km[1], [0, radius, 0], atol=1e-10)
    np.testing.assert_allclose(states.velocities_km_s[1], [-speed, 0, 0], atol=1e-12)
    np.testing.assert_allclose(states.positions_km[-1], states.positions_km[0], atol=1e-10)


@pytest.mark.parametrize("eccentricity", [0.1, 0.7, 0.94])
def test_elliptic_apsis_speed_period_and_invariants(eccentricity):
    a = 20000
    period = 2 * np.pi * np.sqrt(a**3 / EARTH_MU)
    states = propagate_elliptic_elements(
        a, eccentricity, 1.1, 0.6, 0.8, 0, np.linspace(0, period, 401), EARTH_MU
    )
    radii = np.linalg.norm(states.positions_km, axis=1)
    speed2 = np.sum(states.velocities_km_s**2, axis=1)
    np.testing.assert_allclose(radii[[0, 200]], [a * (1 - eccentricity), a * (1 + eccentricity)])
    np.testing.assert_allclose(speed2 / 2 - EARTH_MU / radii, -EARTH_MU / (2 * a), atol=2e-12)
    h = np.cross(states.positions_km, states.velocities_km_s)
    np.testing.assert_allclose(h, np.broadcast_to(h[0], h.shape), rtol=2e-13)
    np.testing.assert_allclose(states.positions_km[-1], states.positions_km[0], atol=1e-9)


def test_numerical_propagation_against_independent_kepler():
    result = analyze_earth_orbit(
        EarthOrbit(apogee_altitude_km=20000, duration_hours=24), rtol=1e-12
    )
    assert result["max_position_difference_km"] < 2e-4
    assert result["max_relative_energy_change"] < 2e-10
    assert result["max_relative_angular_momentum_change"] < 1e-10
    assert not result["stopped_at_altitude_floor"]


def test_j2_acceleration_matches_potential_gradient():
    def potential(r):
        radius = np.linalg.norm(r)
        return (
            EARTH_MU * EARTH_J2 * EARTH_RADIUS**2 / (2 * radius**3) * (3 * (r[2] / radius) ** 2 - 1)
        )

    for r in (np.array([7000.0, 0, 0]), np.array([0.0, 0, 7000]), np.array([5000.0, 3000, 6000])):
        delta = 0.01
        gradient = np.array(
            [
                (potential(r + axis * delta) - potential(r - axis * delta)) / (2 * delta)
                for axis in np.eye(3)
            ]
        )
        np.testing.assert_allclose(j2_acceleration(r), -gradient, rtol=1e-9, atol=1e-14)


def test_j2_conserves_total_energy_and_axial_momentum():
    _, states, _ = integrate_earth(EarthOrbit(duration_hours=12), j2=True, rtol=1e-12)
    r, v = states[:, :3], states[:, 3:]
    radii = np.linalg.norm(r, axis=1)
    potential = -EARTH_MU / radii + EARTH_MU * EARTH_J2 * EARTH_RADIUS**2 / (2 * radii**3) * (
        3 * (r[:, 2] / radii) ** 2 - 1
    )
    energy = np.sum(v * v, axis=1) / 2 + potential
    hz = np.cross(r, v)[:, 2]
    assert np.max(np.abs((energy - energy[0]) / energy[0])) < 1e-10
    assert np.max(np.abs((hz - hz[0]) / hz[0])) < 1e-10


@pytest.mark.parametrize("inclination, sign", [(51.6, -1), (98.2, 1)])
def test_j2_node_precession_agrees_with_first_order_average(inclination, sign):
    orbit = EarthOrbit(
        perigee_altitude_km=700,
        apogee_altitude_km=700,
        inclination_deg=inclination,
        duration_hours=48,
    )
    result = analyze_earth_orbit(orbit, perturbations=True, j2=True)
    predicted = result["predicted_j2_node_rate_deg_day"]
    measured = result["measured_node_rate_deg_day"]
    assert sign * measured > 0
    assert measured == pytest.approx(predicted, rel=0.02)


def test_equatorial_raan_and_disabled_forces():
    orbit = EarthOrbit(inclination_deg=0, duration_hours=0.2, samples=121)
    base = analyze_earth_orbit(orbit)
    selected = analyze_earth_orbit(
        orbit, perturbations=True, j2=False, drag=False, sun=False, moon=False
    )
    assert selected["positions_km"] == base["positions_km"]
    assert all(value is None for value in selected["history"]["raan_deg"])
    assert selected["measured_node_rate_deg_day"] is None


def test_drag_units_direction_and_corotation():
    position = np.array([EARTH_RADIUS + 400, 0.0, 0.0])
    corotation = np.array([0.0, EARTH_OMEGA * position[0], 0.0])
    velocity = corotation + np.array([0.0, 7.0, 0.0])
    acceleration = drag_acceleration(position, velocity, 0.02, 4e-12, 60)
    # 7 km/s = 7000 m/s, acceleration in m/s2 divided by 1000.
    expected = -0.5 * 4e-12 * 0.02 * 7000**2 / 1000
    np.testing.assert_allclose(acceleration, [0, expected, 0], atol=1e-18)
    assert np.dot(acceleration, velocity - corotation) < 0
    np.testing.assert_array_equal(drag_acceleration(position, corotation, 0.02, 4e-12, 60), 0)


def test_dense_atmosphere_stops_at_altitude_floor():
    orbit = EarthOrbit(
        perigee_altitude_km=150, apogee_altitude_km=150, duration_hours=2, samples=121
    )
    times, states, stopped = integrate_earth(
        orbit, drag=True, cd_area_mass=1, density_400=1e-10, scale_height=60
    )
    assert stopped
    assert 0 < times[-1] < 7200
    assert np.linalg.norm(states[-1, :3]) - EARTH_RADIUS == pytest.approx(120, abs=1e-7)
    assert np.all(np.isfinite(states))


def test_third_body_is_differential_and_has_correct_tidal_limit():
    body = np.array([1e8, 0.0, 0.0])
    mu = 1e11
    np.testing.assert_array_equal(third_body_acceleration(np.zeros(3), body, mu), 0)
    r = np.array([7000.0, 5000.0, -2000.0])
    tide = mu / np.linalg.norm(body) ** 3 * np.array([2 * r[0], -r[1], -r[2]])
    np.testing.assert_allclose(third_body_acceleration(r, body, mu), tide, rtol=3e-4)


@pytest.mark.parametrize("body", ["sun", "moon"])
def test_interpolated_ephemeris_matches_direct_midpoint(body):
    import astropy.units as u
    from astropy.coordinates import get_body_barycentric_posvel
    from astropy.time import TimeDelta

    orbit = EarthOrbit(duration_hours=24)
    times = np.array([900.0, 4500.0, 85500.0])
    epoch = parse_epoch(orbit.epoch_utc).tt + TimeDelta(times, format="sec", scale="tt")
    earth, _ = get_body_barycentric_posvel("earth", epoch, ephemeris="builtin")
    other, _ = get_body_barycentric_posvel(body, epoch, ephemeris="builtin")
    reference = (other.xyz - earth.xyz).to_value(u.km).T @ epoch_rotation(orbit).T
    difference = _body_interpolator(orbit, body)(times) - reference
    assert np.max(np.linalg.norm(difference, axis=1)) < 0.02


def test_all_forces_produce_finite_nontrivial_result():
    result = analyze_earth_orbit(
        EarthOrbit(duration_hours=3, samples=121),
        perturbations=True,
        j2=True,
        drag=True,
        moon=True,
        sun=True,
    )
    assert result["max_position_difference_km"] > 1
    assert np.all(np.isfinite(result["positions_km"]))
    assert np.all(np.isfinite(result["velocities_km_s"]))


def test_terrestrial_rotation_roundtrip_preserves_position():
    orbit = EarthOrbit(duration_hours=1)
    tt, utc = parse_epoch(orbit.epoch_utc).tt, parse_epoch(orbit.epoch_utc).utc
    c2t = erfa.c2t06a(tt.jd1, tt.jd2, utc.jd1, utc.jd2, 0, 0)
    recovered = epoch_rotation(orbit) @ c2t.T @ terrestrial_positions(orbit, [0])[0]
    np.testing.assert_allclose(recovered, orbit.kepler([0]).positions_km[0], atol=1e-9)


def test_wgs84_station_axes_and_topocentric_geometry():
    equator = GroundStation(0, 0)
    np.testing.assert_allclose(equator.ecef(), [6378.137, 0, 0], atol=1e-9)
    assert GroundStation(90, 0).ecef()[2] == pytest.approx(6356.752314245, abs=1e-8)
    positions = equator.ecef() + np.array([[500, 0, 0], [0, 500, 0], [-500, 0, 0]])
    elevation, azimuth, ranges = station_observables(positions, equator)
    np.testing.assert_allclose(elevation, [90, 0, -90], atol=1e-12)
    assert azimuth[1] == pytest.approx(90)
    np.testing.assert_allclose(ranges, 500)


def test_near_geostationary_ground_track_and_geodetic_roundtrip():
    radius = (EARTH_MU * (86164.0905 / (2 * np.pi)) ** 2) ** (1 / 3)
    orbit = EarthOrbit(
        perigee_altitude_km=radius - EARTH_RADIUS,
        apogee_altitude_km=radius - EARTH_RADIUS,
        inclination_deg=0,
        duration_hours=24,
        samples=121,
    )
    result = analyze_ground_track(orbit, GroundStation())
    longitude = np.unwrap(np.radians(result["longitude_deg"]))
    assert np.ptp(np.degrees(longitude)) < 0.01
    assert np.max(np.abs(result["latitude_deg"])) < 0.02
    recovered = (
        erfa.gd2gc(
            1,
            np.radians(result["longitude_deg"]),
            np.radians(result["latitude_deg"]),
            np.array(result["altitude_km"]) * 1000,
        )
        / 1000
    )
    np.testing.assert_allclose(
        recovered, terrestrial_positions(orbit, result["elapsed_s"]), atol=1e-8
    )


def test_pass_boundaries_and_plot_resolution_independence():
    orbit = EarthOrbit(duration_hours=12, samples=121)
    station = GroundStation()
    low = analyze_ground_track(orbit, station)
    high = analyze_ground_track(replace(orbit, samples=721), station)
    assert low["passes"] == high["passes"]
    assert len(low["passes"]) > 0
    for window in low["passes"]:
        assert window["duration_s"] > 0
        assert window["peak_elevation_deg"] >= station.minimum_elevation_deg
        for key, clipped in [("start_s", "clipped_start"), ("end_s", "clipped_end")]:
            if not window[clipped]:
                elevation = station_observables(
                    terrestrial_positions(orbit, [window[key]]), station
                )[0][0]
                assert elevation == pytest.approx(station.minimum_elevation_deg, abs=0.002)


def test_access_at_study_boundary_and_no_polar_access():
    orbit = EarthOrbit(
        perigee_altitude_km=35786,
        apogee_altitude_km=35786,
        inclination_deg=0,
        duration_hours=1,
        samples=121,
    )
    lon, lat, _ = erfa.gc2gd(1, terrestrial_positions(orbit, [0])[0] * 1000)
    station = GroundStation(float(np.degrees(lat)), float(np.degrees(lon)))
    windows = find_access_windows(orbit, station)
    assert len(windows) == 1
    assert windows[0]["clipped_start"] and windows[0]["clipped_end"]
    assert windows[0]["duration_s"] == 3600
    assert find_access_windows(orbit, GroundStation(90, 0)) == []


def test_timezones_and_leap_seconds():
    assert parse_epoch("2026-09-05T03:00:00+03:00") == parse_epoch("2026-09-05T00:00:00Z")
    orbit = EarthOrbit(epoch_utc="2016-12-31T23:59:59Z")
    assert _utc_label(orbit, 1) == "2016-12-31T23:59:60.000Z"
    assert _utc_label(orbit, 2) == "2017-01-01T00:00:00.000Z"


@pytest.mark.parametrize(
    "changes",
    [
        {"perigee_altitude_km": 700, "apogee_altitude_km": 600},
        {"samples": 121.5},
        {"samples": float("nan")},
        {"duration_hours": 0},
        {"inclination_deg": float("inf")},
        {"epoch_utc": "2026-09-05T00:00:00"},
        {"epoch_utc": "1972-01-01T00:00:00+03:00"},
        {"epoch_utc": "2099-12-31T23:59:00Z", "duration_hours": 24},
    ],
)
def test_core_rejects_invalid_orbit(changes):
    with pytest.raises(ValidationError):
        EarthOrbit(**changes).validate()


@pytest.mark.parametrize("lab", ["propagation", "perturbations", "ground-tracks"])
def test_earth_lab_api_contract(lab):
    response = client.post(f"/api/v1/{lab}/analyze", json={"duration_hours": 0.1, "samples": 121})
    assert response.status_code == 200, response.text
    result = response.json()
    assert len(result["elapsed_s"]) == 121
    assert result["elapsed_s"][-1] == pytest.approx(360)
    assert result["frame"] and result["notices"]
    assert result["epoch_utc"].endswith("Z")
    if lab == "ground-tracks":
        assert len(result["longitude_deg"]) == len(result["elevation_deg"]) == 121
        assert isinstance(result["passes"], list)
    else:
        assert np.shape(result["positions_km"]) == (121, 3)
        assert len(result["history"]["raan_deg"]) == 121


@pytest.mark.parametrize(
    "lab,payload",
    [
        ("propagation", {"relative_tolerance": 0}),
        ("propagation", {"perigee_altitude_km": 700}),
        ("propagation", {"samples": 121.5}),
        ("propagation", {"epoch_utc": "bad"}),
        ("perturbations", {"density_at_400_kg_m3": 0}),
        ("perturbations", {"unrecognized_force": True}),
        ("ground-tracks", {"station_latitude_deg": 91}),
        ("ground-tracks", {"minimum_elevation_deg": 90}),
        ("ground-tracks", {"duration_hours": 73}),
    ],
)
def test_earth_lab_api_rejects_invalid_inputs(lab, payload):
    response = client.post(f"/api/v1/{lab}/analyze", json=payload)
    assert response.status_code == 422
    assert response.json()["detail"]


def test_grazing_pass_survives_coarse_display_samples():
    orbit = EarthOrbit(duration_hours=12, samples=121)
    station = GroundStation()
    ordinary = find_access_windows(orbit, station)
    target = ordinary[0]
    grazing_station = replace(station, minimum_elevation_deg=target["peak_elevation_deg"] - 0.001)
    windows = find_access_windows(orbit, grazing_station)
    grazing = next(w for w in windows if abs(w["start_s"] - target["start_s"]) < 300)
    assert 0 < grazing["duration_s"] < 5
    display_times = np.linspace(0, 43200, orbit.samples)
    assert not np.any((display_times >= grazing["start_s"]) & (display_times <= grazing["end_s"]))


@pytest.mark.parametrize(
    "times, eccentricity",
    [
        ([-1, 0], 0.2),
        ([1, 0], 0.2),
        ([float("nan")], 0.2),
        ([], 0.2),
        ([0], 1),
        ([0], -0.1),
    ],
)
def test_kepler_rejects_invalid_domain(times, eccentricity):
    with pytest.raises(ValidationError):
        propagate_elliptic_elements(7000, eccentricity, 0.5, 0, 0, 0, times, EARTH_MU)

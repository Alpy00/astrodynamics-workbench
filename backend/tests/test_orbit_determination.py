"""Batch least-squares orbit determination: partials, stations, fit quality and failures."""

from dataclasses import replace

import numpy as np
import pytest
from fastapi.testclient import TestClient

from api.main import app
from astrodynamics.earth_labs import EARTH_OMEGA
from astrodynamics.exceptions import ValidationError
from astrodynamics.ground_tracks import GroundStation
from astrodynamics.orbit_determination import (
    STATIONS,
    TrackingDesign,
    determine_orbit,
    observe,
    partials,
    station_states,
)

DESIGN = TrackingDesign()


def test_measurement_partials_match_finite_differences():
    state = np.array([[7000.0, 300.0, -200.0, 0.5, 7.3, 1.1]])
    site, motion = np.array([[4000.0, 1000.0, 4500.0]]), np.array([[-0.07, 0.29, 0.0]])
    d_range, d_rate = partials(state, site, motion)
    for k in range(6):
        step = np.zeros(6)
        step[k] = 1e-4 if k < 3 else 1e-7
        up = observe(state + step, site, motion)
        down = observe(state - step, site, motion)
        assert (up[0] - down[0])[0] / (2 * step[k]) == pytest.approx(d_range[0, k], abs=1e-7)
        assert (up[1] - down[1])[0] / (2 * step[k]) == pytest.approx(d_rate[0, k], abs=1e-7)


def test_station_moves_with_earth_rotation():
    _, lat, lon, height = STATIONS["kiruna"]
    station = GroundStation(lat, lon, height, 10)
    times = np.array([0.0, 3600.0, 7200.0])
    position, velocity, c2t, precession = station_states(DESIGN, station, times)
    # Round trip back to the terrestrial frame reproduces the fixed site.
    ecef = np.einsum("nij,nj->ni", c2t, position @ precession)
    assert np.allclose(ecef, station.ecef(), atol=1e-6)
    expected = EARTH_OMEGA * np.linalg.norm(station.ecef()[:2])
    assert np.linalg.norm(velocity, axis=1) == pytest.approx(expected, rel=2e-3)


@pytest.fixture(scope="module")
def result():
    return determine_orbit(DESIGN)


def test_fit_recovers_truth_within_its_uncertainty(result):
    # Weighted RMS near 1 means the residuals look like the simulated noise.
    assert 0.8 < result["final_rms"] < 1.2
    error = np.abs(result["estimate_error"]["position_rtn_m"])
    sigma = np.array(result["sigma_epoch"]["position_rtn_m"])
    assert np.all(error < 4 * sigma)
    assert result["estimate_error"]["initial_position_m"] == pytest.approx(5000)


def test_covariance_is_consistent_over_noise_realizations():
    ratios = []
    for seed in range(2, 10):
        run = determine_orbit(replace(DESIGN, seed=seed, tracking_hours=12, prediction_hours=0))
        error = np.array(run["estimate_error"]["position_rtn_m"])
        ratios += list((error / np.array(run["sigma_epoch"]["position_rtn_m"])) ** 2)
    # Mean squared normalized error of a consistent estimator is 1.
    assert 0.35 < np.mean(ratios) < 2.5


def test_knowledge_improves_with_passes_and_fades_without_them(result):
    known, hours = np.array(result["scene"]["known_to_m"]), np.array(result["scene"]["hours"])
    # Before the first pass the first guess is all there is: 5 km in position.
    assert known[0] == pytest.approx(5000, rel=1e-6)
    first_pass = min(result["passes"], key=lambda item: item["start_h"])
    assert known[hours > first_pass["end_h"]][0] < known[hours < first_pass["start_h"]][-1] / 10
    # At the end it equals the covariance of the full fit, apart from rounding and relinearizing.
    assert known[-1] == pytest.approx(
        np.linalg.norm(result["prediction"]["sigma_rtn_m"][-1]), rel=1e-2
    )
    later = known[hours > result["prediction"]["tracking_end_h"]]
    assert later[-20:].max() > 2 * later[:20].min()


def test_scene_marks_tracking_only_above_the_mask(result):
    scene = result["scene"]
    path = np.array(scene["position_km"])
    hours = np.array(scene["hours"])
    for station in scene["stations"]:
        seen, site = np.array(station["tracking"]), np.array(station["position_km"])
        assert seen.any() and not seen[hours > 24].any()
        away = path - site
        up = away @ (site / np.linalg.norm(site)) / np.linalg.norm(away, axis=1)
        assert np.degrees(np.arcsin(up[seen])).min() > 9.5


def test_unmodelled_j2_shows_in_residuals_and_prediction(result):
    biased = determine_orbit(replace(DESIGN, truth_j2=True))
    assert biased["final_rms"] > 50 * result["final_rms"]
    assert biased["estimate_error"]["position_m"] > 1000
    end_error = np.linalg.norm(biased["prediction"]["error_rtn_m"][-1])
    assert end_error > 100 * np.linalg.norm(biased["prediction"]["sigma_rtn_m"][-1])


def test_range_only_is_less_certain_than_range_and_rate(result):
    only_range = determine_orbit(replace(DESIGN, measurements="range"))
    assert np.prod(only_range["sigma_epoch"]["position_rtn_m"]) > np.prod(
        result["sigma_epoch"]["position_rtn_m"]
    )


def test_invisible_orbit_and_bad_inputs_are_rejected():
    with pytest.raises(ValidationError):
        determine_orbit(replace(DESIGN, inclination_deg=0.0, stations=("svalbard",)))
    with pytest.raises(ValidationError):
        replace(DESIGN, stations=("atlantis",)).validate()
    with pytest.raises(ValidationError):
        replace(DESIGN, measurements="angles").validate()


def test_route():
    client = TestClient(app)
    response = client.post(
        "/api/v1/orbit-determination/fit",
        json={"stations": ["usuda", "canberra"], "tracking_hours": 12, "prediction_hours": 12},
    )
    assert response.status_code == 200
    body = response.json()
    assert len(body["residuals"]["hours"]) == body["measurements"]
    assert client.post("/api/v1/orbit-determination/fit", json={"stations": []}).status_code == 422
    assert client.post("/api/v1/orbit-determination/fit", json={"seed": -1}).status_code == 422

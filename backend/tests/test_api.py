import math

import pytest
from fastapi.testclient import TestClient

from api.main import app

client = TestClient(app)


def test_health_endpoint() -> None:
    response = client.get("/health")

    assert response.status_code == 200
    assert response.json() == {
        "status": "ok",
        "service": "trajectarium-api",
        "version": "2.0.1",
    }


def test_earth_mars_search_api_integration() -> None:
    response = client.post(
        "/api/v1/missions/earth-mars/search",
        json={
            "departure_start_date": "2033-04-26",
            "departure_end_date": "2033-04-27",
            "minimum_tof_days": 275,
            "maximum_tof_days": 276,
            "departure_step_days": 1,
            "tof_step_days": 1,
            "optimization_metric": "c3",
        },
    )

    assert response.status_code == 200
    payload = response.json()
    assert payload["attempted_solution_count"] == 4
    assert payload["successful_solution_count"] == 4
    assert payload["best_candidate"]["c3_km2_s2"] < 8.0
    assert payload["diagnostics"]["frame"].startswith("Sun-centered inertial")


def test_state_to_elements_api_integration() -> None:
    response = client.post(
        "/api/v1/orbital-elements/state-to-elements",
        json={
            "position_km": [6524.834, 6862.875, 6448.296],
            "velocity_km_s": [4.901327, 5.533756, -1.976341],
            "gravitational_parameter_km3_s2": 398600.4418,
            "central_body_radius_km": 6371.0,
            "samples": 100,
        },
    )

    assert response.status_code == 200
    payload = response.json()
    assert payload["elements"]["eccentricity"] == pytest.approx(0.832853, abs=1e-6)
    assert payload["elements"]["inclination_deg"] == pytest.approx(87.8691, abs=1e-3)
    assert len(payload["orbit"]["positions_km"]) == 100
    assert payload["frame"].startswith("User-supplied central-body-centered inertial")
    assert payload["central_body_radius_km"] == 6371.0
    assert payload["surface_intersection"] is True


@pytest.mark.parametrize("speed", [1e-8, 1e-7])
def test_an_almost_radial_ellipse_is_answered_and_drawn_inside_its_apoapsis(speed) -> None:
    response = client.post(
        "/api/v1/orbital-elements/state-to-elements",
        json={
            "position_km": [7000, 0, 0],
            "velocity_km_s": [0, speed, 0],
            "gravitational_parameter_km3_s2": 398600.436,
            "central_body_radius_km": 6371.0084,
            "samples": 241,
        },
    )
    assert response.status_code == 200
    payload = response.json()
    assert payload["elements"]["orbit_type"] == "elliptic"
    apoapsis = payload["elements"]["apoapsis_radius_km"]
    farthest = max(math.hypot(*point) for point in payload["orbit"]["positions_km"])
    assert apoapsis == pytest.approx(7000, rel=1e-9)
    assert farthest == pytest.approx(apoapsis, rel=1e-9)


def test_elements_to_state_api_integration() -> None:
    response = client.post(
        "/api/v1/orbital-elements/elements-to-state",
        json={
            "semi_major_axis_km": 10000,
            "eccentricity": 0.2,
            "inclination_deg": 28.5,
            "raan_deg": 40,
            "argument_of_periapsis_deg": 60,
            "true_anomaly_deg": 30,
            "gravitational_parameter_km3_s2": 398600.4418,
            "central_body_radius_km": 6371.0,
            "samples": 90,
        },
    )

    assert response.status_code == 200
    payload = response.json()
    assert payload["elements"]["semi_major_axis_km"] == pytest.approx(10000)
    assert payload["elements"]["eccentricity"] == pytest.approx(0.2)
    assert len(payload["state"]["position_km"]) == 3
    assert len(payload["orbit"]["positions_km"]) == 90
    assert payload["central_body_radius_km"] == 6371.0
    assert payload["surface_intersection"] is False


def test_maneuver_analysis_api_integration() -> None:
    response = client.post(
        "/api/v1/maneuvers/analyze",
        json={
            "initial_orbit_radius_km": 7000,
            "final_orbit_radius_km": 42164,
            "intermediate_apoapsis_km": 100000,
            "inclination_change_deg": 28.5,
            "gravitational_parameter_km3_s2": 398600.436,
            "central_body_radius_km": 6371.0084,
            "samples": 91,
        },
    )

    assert response.status_code == 200
    payload = response.json()
    assert payload["hohmann"]["total_delta_v_km_s"] == pytest.approx(3.7707, abs=1e-4)
    assert len(payload["bielliptic"]["burns_km_s"]) == 3
    assert len(payload["geometry"]["hohmann_positions_km"]) == 91
    assert payload["combined"]["savings_km_s"] > 0
    assert payload["hohmann"]["burn_events"][0]["direction"] == "prograde"
    assert payload["bielliptic"]["burn_events"][2]["direction"] == "retrograde"
    assert payload["plane_change"]["animation_burn_event"]["direction"] == "retrograde + normal"


def test_maneuver_analysis_rejects_invalid_intermediate_radius() -> None:
    response = client.post(
        "/api/v1/maneuvers/analyze",
        json={
            "initial_orbit_radius_km": 7000,
            "final_orbit_radius_km": 42164,
            "intermediate_apoapsis_km": 40000,
            "inclination_change_deg": 0,
            "gravitational_parameter_km3_s2": 398600.436,
        },
    )

    assert response.status_code == 422
    assert "must exceed both" in response.json()["detail"]

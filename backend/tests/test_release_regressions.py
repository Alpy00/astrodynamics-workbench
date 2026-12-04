"""Analytical and reproduced edge-case regressions for the completed laboratories."""

from datetime import date
from math import pi, sqrt

import numpy as np
import pytest
from fastapi.testclient import TestClient

from api.main import app
from astrodynamics.ephemeris import get_heliocentric_state, tdb_elapsed_seconds
from astrodynamics.exceptions import PropagationError, ValidationError
from astrodynamics.lambert import solve_zero_revolution_lambert
from astrodynamics.maneuvers import (
    _vector_difference,
    analyze_maneuvers,
    bielliptic_transfer,
    combined_hohmann_plane_change,
    hohmann_transfer,
)
from astrodynamics.orbital_elements import (
    cartesian_state_to_elements,
    classical_elements_to_cartesian_state,
)
from astrodynamics.propagation import propagate_two_body
from astrodynamics.trajectory import build_earth_mars_trajectory

MU = 398600.4418


@pytest.mark.parametrize("radius", [float("nan"), float("inf")])
def test_nonfinite_intermediate_radius(radius):
    with pytest.raises(ValidationError, match="finite"):
        bielliptic_transfer(7000, 42164, radius, MU)


def test_small_burns_retain_precision():
    assert _vector_difference(7.5, 7.5, 1e-8) == pytest.approx(7.5e-8, rel=1e-12)
    result = hohmann_transfer(7000, 7000.01, MU)
    assert result.total_delta_v_km_s == pytest.approx(5.39003229072e-6, rel=1e-8)
    assert result.transfer_time_s == pytest.approx(2914.26144126, rel=1e-10)


@pytest.mark.parametrize("inclination", [1e-8, pi - 1e-8])
def test_near_equatorial_round_trip(inclination):
    state = classical_elements_to_cartesian_state(10000, 0.2, inclination, 0.9, 1.1, 2.1, MU)
    e = cartesian_state_to_elements(state.position_km, state.velocity_km_s, MU)
    assert e.inclination_rad == pytest.approx(inclination, abs=1e-15)
    recovered = classical_elements_to_cartesian_state(
        e.semi_major_axis_km,
        e.eccentricity,
        e.inclination_rad,
        e.raan_rad,
        e.argument_of_periapsis_rad,
        e.true_anomaly_rad,
        MU,
    )
    np.testing.assert_allclose(recovered.position_km, state.position_km, atol=1e-8)
    np.testing.assert_allclose(recovered.velocity_km_s, state.velocity_km_s, atol=1e-11)


def test_finite_plane_change_directions_and_boundary_optimum():
    large = combined_hohmann_plane_change(7000, 42164, pi / 2, MU)
    assert large.burn_events[1].direction == "retrograde + anti-normal"
    boundary = combined_hohmann_plane_change(7000, 42164, pi, MU)
    assert boundary.first_burn_plane_change_deg == 0
    assert boundary.second_burn_plane_change_deg == 180
    assert boundary.total_delta_v_km_s == pytest.approx(7.05219689972364, rel=1e-12)
    result = analyze_maneuvers(7000, 42164, 100000, 180, MU)
    assert result["plane_change"]["animation_burn_event"]["direction"] == "retrograde"


@pytest.mark.parametrize(
    "r,v,t,mu",
    [
        ([7000, 0], [0, 7.5], [0, 60], MU),
        ([0, 0, 0], [0, 7.5, 0], [0, 60], MU),
        ([7000, 0, 0], [0, float("nan"), 0], [0, 60], MU),
        ([7000, 0, 0], [0, 7.5, 0], [0, float("nan")], MU),
        ([7000, 0, 0], [0, 7.5, 0], [0, 60], float("inf")),
    ],
)
def test_invalid_propagator_inputs(r, v, t, mu):
    with pytest.raises(PropagationError):
        propagate_two_body(r, v, t, mu)


def test_leap_second_tdb_duration_and_trajectory_closure():
    elapsed = tdb_elapsed_seconds(date(2016, 12, 1), date(2017, 1, 1))
    assert elapsed == pytest.approx(2678401.0008483073, abs=2e-6)
    result = build_earth_mars_trajectory(date(2016, 12, 1), 31, samples=16)
    mars = get_heliocentric_state("mars", "2017-01-01T00:00:00Z")
    np.testing.assert_allclose(result.mars.positions_km[-1], mars.position_km, atol=1e-4)
    assert np.linalg.norm(np.array(result.spacecraft.positions_km[-1]) - mars.position_km) < 10
    assert result.elapsed_days[-1] * 86400 == pytest.approx(elapsed, abs=2e-6)


def test_ephemeris_cache_is_immutable():
    state = get_heliocentric_state("earth", "2033-04-26T00:00:00Z")
    with pytest.raises(ValueError):
        state.position_km[0] = 0
    with pytest.raises(ValueError):
        state.velocity_km_s.setflags(write=True)


@pytest.mark.parametrize("departure", ["1000-01-01", "9999-12-31", "2099-12-20"])
def test_invalid_dates_return_422(departure):
    client = TestClient(app)
    response = client.post(
        "/api/v1/missions/earth-mars/trajectory",
        json={
            "departure_date": departure,
            "tof_days": 30,
        },
    )
    assert response.status_code == 422
    response = client.post(
        "/api/v1/missions/earth-mars/search",
        json={
            "departure_start_date": departure,
            "departure_end_date": departure,
            "minimum_tof_days": 30,
            "maximum_tof_days": 30,
            "departure_step_days": 1,
            "tof_step_days": 1,
        },
    )
    assert response.status_code == 422


def test_analytic_quarter_circle_lambert():
    radius = 7000
    speed = sqrt(MU / radius)
    duration = 0.5 * pi * sqrt(radius**3 / MU)
    solution = solve_zero_revolution_lambert(
        MU,
        np.array([radius, 0, 0]),
        np.array([0, radius, 0]),
        duration,
    )
    np.testing.assert_allclose(solution.departure_velocity_km_s, [0, speed, 0], atol=1e-10)
    np.testing.assert_allclose(solution.arrival_velocity_km_s, [-speed, 0, 0], atol=1e-10)


def test_failed_ephemeris_epoch_preserves_other_grid_cells(monkeypatch):
    from astrodynamics import porkchop
    from astrodynamics.exceptions import EphemerisError

    original = porkchop.get_heliocentric_state

    def fail_one(body, epoch):
        if body == "earth" and epoch.startswith("2033-04-26"):
            raise EphemerisError("Injected unavailable epoch")
        return original(body, epoch)

    monkeypatch.setattr(porkchop, "get_heliocentric_state", fail_one)
    result = porkchop.evaluate_earth_mars_grid(
        date(2033, 4, 26),
        date(2033, 4, 27),
        275,
        275,
        1,
        1,
    )
    assert result.successful_solution_count == 1
    assert result.failed_solution_count == 1
    assert result.grid.c3_km2_s2[0][0] is None
    assert result.best_candidate.departure_date == "2033-04-27"

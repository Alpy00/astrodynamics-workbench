"""Halo/NRHO station keeping: Floquet control law, Monte Carlo behaviour and the route."""

from dataclasses import replace

import numpy as np
import pytest
from fastapi.testclient import TestClient

from api.main import app
from astrodynamics import cr3bp
from astrodynamics.exceptions import ValidationError
from astrodynamics.station_keeping import (
    StationKeepingDesign,
    control_burn,
    plan_station_keeping,
    unstable_direction,
)

QUICK = StationKeepingDesign(trials=12, revolutions=5)


@pytest.fixture(scope="module")
def nrho():
    return cr3bp.orbit_with_period(2, "southern-halo", cr3bp.NRHO_9_2_PERIOD_DAYS)


def test_left_eigenvector_of_monodromy(nrho):
    monodromy = np.array(nrho.monodromy)
    value, w = unstable_direction(monodromy)
    assert w @ monodromy == pytest.approx(value * w, abs=1e-8)
    assert abs(value) == pytest.approx(nrho.largest_multiplier, rel=1e-6)


def test_control_burn_cancels_unstable_part_with_minimum_norm(nrho):
    _, w = unstable_direction(nrho.monodromy)
    deviation = np.array([1e-5, -2e-5, 3e-6, 1e-6, 2e-6, -1e-6])
    burn = control_burn(deviation, w)
    assert w @ (deviation + np.r_[0, 0, 0, burn]) == pytest.approx(0, abs=1e-18)
    # Any other burn that also cancels it, here along the velocity, is larger.
    along = np.array(nrho.state[3:]) / np.linalg.norm(nrho.state[3:])
    scale = -(w @ deviation) / (w[3:] @ along)
    assert np.linalg.norm(burn) <= np.linalg.norm(scale * along) + 1e-18


def test_perfect_knowledge_needs_almost_no_fuel():
    result = plan_station_keeping(
        replace(QUICK, nav_position_km=0, nav_velocity_cm_s=0, execution_percent=0, pointing_deg=0)
    )
    assert result["total"]["mean_cm_s"] < 1e-3
    assert max(result["deviation"]["mean_km"]) < 1e-3


def test_control_holds_the_orbit_and_cost_scales_with_errors():
    base = plan_station_keeping(QUICK)
    assert base["failed_trials"] == 0
    assert base["deviation"]["mean_km"][-1] < base["uncontrolled"]["deviation_km"][5] / 3
    noisy = plan_station_keeping(replace(QUICK, nav_position_km=10, nav_velocity_cm_s=10))
    ratio = noisy["total"]["mean_cm_s"] / base["total"]["mean_cm_s"]
    assert 8 < ratio < 12  # linear regime: ten times the error, ten times the fuel


def test_very_unstable_orbit_reports_failures_without_aborting():
    result = plan_station_keeping(
        StationKeepingDesign(
            point=1, family="northern-halo", period_days=12, trials=10, revolutions=3
        )
    )
    assert result["orbit"]["largest_multiplier"] > 1000
    # Once-per-revolution control cannot hold an orbit that grows 1000-fold per revolution.
    assert result["failed_trials"] >= 8
    assert len(result["per_revolution"]["mean_cm_s"]) == 3


def test_invalid_designs():
    for change in ({"trials": 5}, {"family": "lyapunov"}, {"nav_position_km": -1}, {"point": 3}):
        with pytest.raises(ValidationError):
            replace(QUICK, **change).validate()


def test_route():
    client = TestClient(app)
    response = client.post(
        "/api/v1/cislunar/station-keeping", json={"trials": 10, "revolutions": 3}
    )
    assert response.status_code == 200
    body = response.json()
    assert len(body["per_revolution"]["mean_cm_s"]) == 3
    assert body["sample"]["path_km"]
    bad = client.post("/api/v1/cislunar/station-keeping", json={"family": "lyapunov"})
    assert bad.status_code == 422

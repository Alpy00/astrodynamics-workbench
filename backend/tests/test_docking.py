"""The full docking flight: phasing, exact transfers, final approach and engine failures."""

import numpy as np
import pytest
from fastapi.testclient import TestClient
from scipy.integrate import quad

from api.main import app
from astrodynamics.docking import (
    APPROACH_GAIN,
    DockingDesign,
    drift_clearance,
    final_approach,
    hohmann_wait,
    plan_docking,
)
from astrodynamics.earth_labs import EARTH_MU, EARTH_RADIUS
from astrodynamics.exceptions import ValidationError
from astrodynamics.kepler import propagate_universal


def test_climb_burns_match_vis_viva_and_reach_the_hold_point():
    design = DockingDesign()
    wait, transfer, burn_1, burn_2 = hohmann_wait(design)
    high = EARTH_RADIUS + design.station_altitude_km
    low = high - design.below_km
    # Fly the plan with an independent propagator in inertial axes.
    ship = np.array([low, 0, 0, 0, np.sqrt(EARTH_MU / low), 0])
    ship = propagate_universal(ship, wait, EARTH_MU)[0]
    ship[3:] *= 1 + burn_1 / np.linalg.norm(ship[3:])
    ship = propagate_universal(ship, transfer, EARTH_MU)[0]
    ship[3:] *= 1 + burn_2 / np.linalg.norm(ship[3:])
    start = design.behind_km / high
    station = start + np.sqrt(EARTH_MU / high**3) * (wait + transfer)
    angle = np.mod(station - np.arctan2(ship[1], ship[0]), 2 * np.pi)
    assert np.linalg.norm(ship[:3]) == pytest.approx(high, abs=1e-6)
    assert angle * high == pytest.approx(design.hold_km, abs=1e-6)
    assert np.linalg.norm(ship[3:]) == pytest.approx(np.sqrt(EARTH_MU / high), abs=1e-9)


@pytest.mark.parametrize("side", ["behind", "below"])
def test_flight_is_continuous_and_ends_at_the_port(side):
    result = plan_docking(DockingDesign(side=side))
    path, time = np.array(result["relative_km"]), np.array(result["time_s"])
    starts = result["phase_start"]
    assert np.all(np.diff(time) >= 0)
    for name in ("climb", "hold", "hop", "near", "final"):
        assert np.linalg.norm(path[starts[name]] - path[starts[name] - 1]) < 2e-5
    assert np.linalg.norm(path[-1]) < 1e-6
    assert result["closing_m_s"][-1] == pytest.approx(0.1, abs=1e-6)
    axis = 1 if side == "behind" else 0
    assert path[starts["near"]][axis] == pytest.approx(-0.25, abs=2e-6)
    assert result["total_delta_v_m_s"] == pytest.approx(
        sum(b["delta_v_m_s"] for b in result["burns"]), abs=0.01
    )


def test_final_approach_speed_is_the_derivative_of_distance():
    t, distance, speed, control = final_approach(0.0011, 250, 0.1, "behind", 2001)
    assert np.gradient(distance, t)[1:-1] == pytest.approx(-speed[1:-1], abs=1e-5)
    assert speed[0] == pytest.approx(0.6) and speed[-1] == pytest.approx(0.1)
    # Pushing off costs 0.6 m/s and slowing to contact speed another 0.5 m/s, plus steering.
    assert control > 1.1


@pytest.mark.parametrize("side", ["behind", "below"])
def test_final_approach_thrust_balances_the_hill_equations(side):
    """x up, y forward: x'' = 3n²x + 2ny' + thrust and y'' = -2nx' + thrust."""
    n, far, contact, gain = 0.0011, 1000.0, 0.1, APPROACH_GAIN

    def thrust(t):
        distance = (far + contact / gain) * np.exp(-gain * t) - contact / gain
        speed = gain * distance + contact
        if side == "below":
            return np.hypot(-gain * speed + 3 * n**2 * distance, 2 * n * speed)
        return np.hypot(-2 * n * speed, -gain * speed)

    end = np.log((far * gain + contact) / contact) / gain
    wanted = quad(thrust, 0, end, limit=200)[0] + gain * far + contact
    assert final_approach(n, far, contact, side, 4001)[3] == pytest.approx(wanted, rel=1e-5)


def test_pushing_straight_at_the_station_flies_over_and_falls_behind():
    push = plan_docking()["straight_push"]
    path = np.array(push["path_km"])
    assert path[:, 0].max() > 1  # the ship rises more than a kilometre
    assert push["after_one_lap_km"] < -15 and push["closest_m"] > 1000


def test_drift_clearance_flags_a_ship_on_a_collision_line():
    radius, n = 6800.0, np.sqrt(EARTH_MU / 6800.0**3)
    closest, _ = drift_clearance(np.array([0, -0.05, 0, 0, 0.0002, 0]), radius, n)
    assert closest < 0.055
    failures = plan_docking()["failures"]
    assert failures[0]["clear"] and not failures[-1]["clear"]


def test_starts_without_room_are_refused_and_the_route_answers():
    with pytest.raises(ValidationError, match="km behind"):
        plan_docking(DockingDesign(behind_km=20))
    client = TestClient(app)
    response = client.post("/api/v1/rendezvous/docking", json={"behind_km": 2000})
    assert response.status_code == 200
    data = response.json()
    assert len(data["phase"]) == len(data["time_s"]) == len(data["space"]["ship_turning_km"])
    assert client.post("/api/v1/rendezvous/docking", json={"side": "top"}).status_code == 422

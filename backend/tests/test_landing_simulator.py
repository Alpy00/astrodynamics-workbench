"""The flight model behind the landing simulator."""

import math
from dataclasses import asdict, replace

import pytest
from fastapi.testclient import TestClient

from api.main import app
from astrodynamics import landing_simulator as sim
from astrodynamics.constants import STANDARD_GRAVITY_KM_S2
from astrodynamics.earth_labs import MOON_MU
from astrodynamics.exceptions import ValidationError

LANDER = sim.VEHICLES["robotic"]
HIGH = sim.FlightState(0.0, 20_000.0, 400.0, -10.0, 0.0, 800.0)


def glide(state, seconds, **controls):
    status = "flying"
    while seconds > 1e-9 and status == "flying":
        part = min(seconds, sim.MAX_SECONDS)
        _, state, status, verdict = sim.fly(state, LANDER, seconds=part, **controls)
        seconds -= part
    return state, status, verdict


def test_free_fall_keeps_energy_and_angular_momentum():
    def invariants(state):
        r = sim.MOON_RADIUS_KM + state.height_m / 1000
        u, w = state.horizontal_m_s / 1000, state.vertical_m_s / 1000
        return (u * u + w * w) / 2 - MOON_MU / r, r * u

    end, _, _ = glide(HIGH, 100)
    assert invariants(end)[0] == pytest.approx(invariants(HIGH)[0], rel=1e-10)
    assert invariants(end)[1] == pytest.approx(invariants(HIGH)[1], rel=1e-10)
    assert end.mass_kg == HIGH.mass_kg


def test_a_circular_orbit_stays_level():
    height = 15_000.0
    speed = math.sqrt(MOON_MU / (sim.MOON_RADIUS_KM + 15)) * 1000
    end, _, _ = glide(sim.FlightState(-5e5, height, speed, 0.0, 0.0, 900.0), 200)
    assert end.height_m == pytest.approx(height, abs=1e-3)
    assert end.horizontal_m_s == pytest.approx(speed, abs=1e-6)


def test_fuel_use_follows_the_rocket_equation():
    end, _, _ = glide(HIGH, 60, throttle=0.5)
    flow = 0.5 * LANDER.max_thrust_n / (LANDER.isp_s * STANDARD_GRAVITY_KM_S2 * 1000)
    assert HIGH.mass_kg - end.mass_kg == pytest.approx(60 * flow, rel=1e-9)


def test_empty_tank_stops_the_engine():
    nearly_empty = replace(HIGH, mass_kg=LANDER.dry_mass_kg + 0.5)
    end, _, _ = glide(nearly_empty, 30, throttle=1.0)
    assert end.mass_kg == pytest.approx(LANDER.dry_mass_kg, abs=1e-9)
    track, *_ = sim.fly(end, LANDER, throttle=1.0, seconds=1)
    assert all(used == 0 for _, used in track)


def test_short_calls_add_up_to_a_long_one():
    whole, _, _ = glide(HIGH, 4, throttle=0.6, turn=0.3)
    state = HIGH
    for _ in range(20):
        _, state, _, _ = sim.fly(state, LANDER, 0.6, 0.3, 0.2)
    for a, b in zip(asdict(whole).values(), asdict(state).values(), strict=True):
        assert a == pytest.approx(b, rel=1e-9, abs=1e-7)


def test_vertical_drop_hits_the_ground_at_the_textbook_speed():
    state = sim.FlightState(0.0, 100.0, 0.0, 0.0, 0.0, 600.0)
    end, status, verdict = glide(state, 60)
    gravity = MOON_MU / sim.MOON_RADIUS_KM**2 * 1000
    assert end.vertical_m_s == pytest.approx(-math.sqrt(2 * gravity * 100), rel=1e-3)
    assert end.elapsed_s == pytest.approx(math.sqrt(200 / gravity), rel=1e-3)
    assert end.height_m == pytest.approx(0, abs=0.01)
    assert status == "crashed" and not verdict["checks"][0]["passed"]


def test_gentle_and_tilted_touchdowns_are_told_apart():
    gentle = sim.FlightState(0.0, 0.5, 0.0, -1.0, 0.0, 600.0)
    assert glide(gentle, 5)[1] == "landed"
    assert glide(replace(gentle, tilt_deg=30.0), 5)[1] == "crashed"
    assert glide(replace(gentle, horizontal_m_s=1.8), 5)[1] == "damaged"


@pytest.mark.parametrize("vehicle", sim.VEHICLES)
@pytest.mark.parametrize("scenario", sim.SCENARIOS)
def test_autopilot_lands_softly_on_the_site(scenario, vehicle):
    example = sim.autopilot_flight(scenario, vehicle)
    assert example["status"] == "landed" and example["verdict"]["on_site"]
    assert example["verdict"]["fuel_left_kg"] > 0
    assert min(example["path"]["height_m"]) > -1


def test_the_site_is_level_and_the_ground_is_smooth():
    assert sim.ground_height_m(0.0) == 0 and sim.ground_slope_deg(10.0) == 0
    assert max(abs(sim.ground_slope_deg(x)) for x in range(-3000, 3000, 7)) < 40


def test_routes_and_validation():
    client = TestClient(app)
    ready = client.post("/api/v1/landing-simulator/prepare", json={"scenario": "approach"}).json()
    payload = {"state": ready["state"], "throttle": 0.5, "turn": -0.5, "seconds": 0.4}
    body = client.post("/api/v1/landing-simulator/step", json=payload).json()
    assert body["status"] == "flying" and len(body["track"]) == 5
    assert body["state"]["elapsed_s"] == pytest.approx(0.4)
    for change in ({"throttle": 2}, {"seconds": 60}, {"turn": 3}):
        response = client.post("/api/v1/landing-simulator/step", json=payload | change)
        assert response.status_code == 422
    with pytest.raises(ValidationError):
        sim.prepare_landing("final", "saucer")
    with pytest.raises(ValidationError):
        sim.fly(replace(HIGH, mass_kg=100.0), LANDER)

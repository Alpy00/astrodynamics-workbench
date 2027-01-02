"""Lunar descent: DOI, guidance, propellant, altitude-error outcomes and site light."""

from dataclasses import replace

import numpy as np
import pytest
from fastapi.testclient import TestClient
from scipy.integrate import solve_ivp

from api.main import app
from astrodynamics.constants import STANDARD_GRAVITY_KM_S2
from astrodynamics.earth_labs import MOON_MU, parse_epoch
from astrodynamics.exceptions import TransferNotFoundError, ValidationError
from astrodynamics.lunar_landing import (
    MOON_RADIUS_KM,
    LandingDesign,
    _braking,
    _pdi_state,
    _search,
    _terminal,
    descent_orbit,
    guidance_acceleration,
    plan_lunar_landing,
    site_light,
    surface_gravity_km_s2,
)
from astrodynamics.sun_earth_moon import body_to_frame, geocentric_state, moon_orientation

DESIGN = LandingDesign()


@pytest.fixture(scope="module")
def plan():
    return plan_lunar_landing(DESIGN)


def test_descent_orbit_matches_hohmann_and_vis_viva():
    burn, coast, perilune = descent_orbit(DESIGN)
    r0, rp = MOON_RADIUS_KM + 100, MOON_RADIUS_KM + 15
    a = (r0 + rp) / 2
    assert burn == pytest.approx(np.sqrt(MOON_MU / r0) - np.sqrt(MOON_MU * (2 / r0 - 1 / a)))
    assert coast == pytest.approx(np.pi * np.sqrt(a**3 / MOON_MU))
    # Angular momentum is shared by apolune and perilune.
    assert perilune * rp == pytest.approx(np.sqrt(MOON_MU * (2 / r0 - 1 / a)) * r0)
    assert 18 < burn * 1000 < 21


def test_guidance_profile_reaches_target_in_free_space():
    """With constant commanded c0 + c1 t and no gravity, the target is met exactly."""
    r, v = np.array([[0.0, 10.0]]), np.array([[1.5, -0.1]])
    rf, vf, total = np.array([[400.0, 0.1]]), np.array([[0.0, -0.0015]]), 400.0
    c0 = guidance_acceleration(r, v, rf, vf, [total])
    dr, dv = rf - r - v * total, vf - v
    c1 = (6 * dv * total - 12 * dr) / total**3
    assert np.allclose(v + c0 * total + c1 * total**2 / 2, vf)
    assert np.allclose(r + v * total + c0 * total**2 / 2 + c1 * total**3 / 6, rf)


def test_braking_reaches_gate_and_mass_follows_rocket_equation(plan):
    braking = plan["braking"]
    assert braking["gate_error_m"] < 20 and braking["gate_speed_error_m_s"] < 0.5
    assert braking["max_throttle"] <= 1.0 + 1e-9
    exhaust = DESIGN.isp_s * STANDARD_GRAVITY_KM_S2 * 1000
    expected = plan["pdi"]["mass_kg"] * (1 - np.exp(-braking["delta_v_m_s"] / exhaust))
    assert plan["propellant"]["braking_kg"] == pytest.approx(expected, rel=1e-3)


def test_braking_is_converged_in_step_size():
    duration, angle, _ = _search(DESIGN)
    start = _pdi_state(DESIGN)
    coarse = _braking(DESIGN, start, [duration], [np.pi + angle])
    from astrodynamics import lunar_landing

    steps = lunar_landing.GUIDANCE_STEPS
    try:
        lunar_landing.GUIDANCE_STEPS = steps * 4
        fine = _braking(DESIGN, start, [duration], [np.pi + angle])
    finally:
        lunar_landing.GUIDANCE_STEPS = steps
    assert abs(coarse["m"][0] - fine["m"][0]) < 0.5
    assert np.linalg.norm(coarse["r"][0] - fine["r"][0]) < 0.05


def test_coast_reproduced_by_independent_integration():
    burn, coast, _ = descent_orbit(DESIGN)
    r0 = MOON_RADIUS_KM + DESIGN.orbit_altitude_km
    v0 = np.sqrt(MOON_MU / r0) - burn

    def two_body(_t, y):
        return np.r_[y[2:], -MOON_MU * y[:2] / np.linalg.norm(y[:2]) ** 3]

    end = solve_ivp(two_body, (0, coast), [r0, 0, 0, v0], rtol=1e-12, atol=1e-12).y[:, -1]
    assert np.allclose(end, _pdi_state(DESIGN), atol=1e-6)


def test_total_delta_v_in_apollo_range(plan):
    # Apollo-derived descent budgets are about 2.0-2.3 km/s (Wilhite et al., AIAA 2008-6939).
    assert 1800 < plan["total_delta_v_m_s"] < 2300
    assert plan["terminal"]["touchdown_speed_m_s"] == DESIGN.touchdown_speed_m_s
    assert plan["propellant_margin_kg"] > 0


def test_altitude_error_outcomes(plan):
    rows = {row["bias_m"]: row for row in plan["altitude_error"]["sweep"]}
    assert rows[0]["outcome"] == "landed" and rows[0]["safe"]
    # Estimate 5 km too low: the lander hovers down until empty, then falls (HAKUTO-R M1).
    hakuto = rows[-5000]
    assert hakuto["outcome"] == "propellant" and hakuto["propellant_left_kg"] == 0
    g = MOON_MU / MOON_RADIUS_KM**2 * 1000
    assert 60 < hakuto["touchdown_speed_m_s"] < np.sqrt(2 * g * 5000) + 2
    assert rows[1000]["outcome"] == "impact" and not rows[1000]["safe"]
    # A small low estimate only costs propellant.
    assert rows[-100]["safe"] and rows[-100]["propellant_left_kg"] < rows[0]["propellant_left_kg"]


@pytest.mark.parametrize("throttle", [0.4, 0.5, 0.6])
def test_an_engine_stronger_than_the_weight_cannot_land(throttle):
    """A constant speed needs 885 to 916 N. An engine that cannot go that low climbs again."""
    design = replace(DESIGN, min_throttle=throttle)
    with pytest.raises(TransferNotFoundError, match="cannot throttle down enough"):
        plan_lunar_landing(design)
    response = TestClient(app).post("/api/v1/lunar-landing/plan", json={"min_throttle": throttle})
    assert response.status_code == 422
    assert f"{3000 * throttle:,.0f} N" in response.json()["detail"]


def test_the_ready_engine_covers_the_whole_terminal_descent(plan):
    gravity = surface_gravity_km_s2() * 1000
    gate, end = plan["braking"]["gate_mass_kg"] * gravity, plan["final_mass_kg"] * gravity
    assert DESIGN.min_throttle * DESIGN.max_thrust_n < end < gate < DESIGN.max_thrust_n
    assert end == pytest.approx(885, abs=1) and gate == pytest.approx(916, abs=1)


@pytest.mark.parametrize(
    ("throttle", "altitude", "outcome"),
    [
        (0.1, 100, "landed"),
        (0.3, 100, "landed"),
        (0.29, 5000, "too-strong"),
        (0.6, 100, "too-strong"),
        (0.1, 5000, "propellant"),
        (0.6, 0.5, "landed"),
    ],
)
def test_terminal_descent_against_an_independent_integration(throttle, altitude, outcome):
    """Thrust is the weight or the lowest thrust, whichever is larger, until the tank is empty."""
    design, mass = replace(DESIGN, min_throttle=throttle), 564.0
    gravity = surface_gravity_km_s2() * 1000
    exhaust = design.isp_s * STANDARD_GRAVITY_KM_S2 * 1000
    lowest = throttle * design.max_thrust_n

    def motion(_t, y):
        thrust = max(lowest, y[2] * gravity) if y[2] > design.dry_mass_kg else 0.0
        return [-y[1], gravity - thrust / y[2], -thrust / exhaust]

    def ground(_t, y):
        return y[0]

    ground.terminal = True
    flown = solve_ivp(
        motion, (0, 20000), [altitude, 1.5, mass], events=ground, max_step=0.5, rtol=1e-8
    )
    speed, _, used, seconds, found = _terminal(design, mass, altitude)
    assert found == outcome
    assert seconds == pytest.approx(flown.t[-1], rel=2e-3)
    assert speed == pytest.approx(flown.y[1, -1], rel=5e-3)
    assert used == pytest.approx(mass - flown.y[2, -1], rel=5e-3)
    # An engine that is a little too strong near the ground only makes the landing softer.
    assert speed <= 1.5 or outcome != "landed"


def test_site_light_at_subsolar_and_sub_earth_points():
    epoch = parse_epoch("2027-04-14T12:00:00Z")
    moon, sun = geocentric_state(epoch.reshape(1))
    pole, spin = moon_orientation(epoch.reshape(1))
    matrix = body_to_frame(pole, spin)[0]
    for target, index in ((sun[0] - moon[0], 1), (-moon[0], 2)):
        local = matrix.T @ target
        lat = np.rad2deg(np.arcsin(local[2] / np.linalg.norm(local)))
        lon = np.rad2deg(np.arctan2(local[1], local[0]))
        hours, *elevations = site_light(epoch, lat, lon, span_days=0.5)
        assert elevations[index - 1][len(hours) // 2] > 89.5


def test_invalid_and_impossible_designs():
    with pytest.raises(ValidationError):
        replace(DESIGN, perilune_altitude_km=150).validate()
    with pytest.raises(ValidationError):
        replace(DESIGN, max_thrust_n=1000).validate()
    with pytest.raises(TransferNotFoundError):
        plan_lunar_landing(replace(DESIGN, dry_mass_kg=900))


def test_route_returns_plan_and_rejects_bad_input():
    client = TestClient(app)
    response = client.post("/api/v1/lunar-landing/plan", json={"altitude_bias_m": -5000})
    assert response.status_code == 200
    body = response.json()
    assert body["altitude_error"]["chosen"]["outcome"] == "propellant"
    assert len(body["descent"]["altitude_km"]) == len(body["descent"]["time_s"])
    assert client.post("/api/v1/lunar-landing/plan", json={"isp_s": 10}).status_code == 422
    assert client.post("/api/v1/lunar-landing/plan", json={"extra": 1}).status_code == 422

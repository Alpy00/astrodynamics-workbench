"""Conjunction assessment: encounter geometry, Pc, Monte Carlo check and avoidance burns."""

from dataclasses import replace

import numpy as np
import pytest
from fastapi.testclient import TestClient

from api.main import app
from astrodynamics.conjunction import (
    ConjunctionDesign,
    assess_conjunction,
    collision_probability,
    covariance_eci,
    encounter_states,
    required_delta_v,
    rtn_basis,
)
from astrodynamics.earth_labs import EARTH_MU
from astrodynamics.exceptions import ValidationError
from astrodynamics.kepler import propagate_universal

DESIGN = ConjunctionDesign()


@pytest.fixture(scope="module")
def result():
    return assess_conjunction(DESIGN)


def test_encounter_geometry_is_a_true_closest_approach():
    primary, secondary = encounter_states(DESIGN)
    relative_r = secondary[:3] - primary[:3]
    relative_v = secondary[3:] - primary[3:]
    assert np.dot(relative_r, relative_v) == pytest.approx(0, abs=1e-9)
    assert np.linalg.norm(relative_r) * 1000 == pytest.approx(np.hypot(60, 120), rel=1e-9)
    # Both are circular at the chosen altitude.
    radius = np.linalg.norm(primary[:3])
    assert np.linalg.norm(primary[3:]) == pytest.approx(np.sqrt(EARTH_MU / radius))


def test_tca_and_miss_recovered_from_epoch_states(result):
    assert result["hours_to_tca"] == pytest.approx(30, abs=1e-6)
    assert result["miss_distance_m"] == pytest.approx(np.hypot(60, 120), abs=0.05)
    assert result["miss_in_frame_m"][1] == pytest.approx(0, abs=1e-6)


def test_rtn_covariance_is_rotation_of_diagonal():
    primary, _ = encounter_states(DESIGN)
    covariance = covariance_eci(primary, (10, 80, 8))
    basis = rtn_basis(primary)
    assert np.allclose(basis @ basis.T, np.eye(3))
    assert np.allclose(basis @ covariance @ basis.T, np.diag(np.array([10, 80, 8]) ** 2 / 1e6))


def test_pc_matches_closed_form_for_centred_isotropic_case():
    # Centred isotropic Gaussian: Pc = 1 - exp(-R²/(2 sigma²)).
    sigma, radius = 0.05, 0.02
    pc = collision_probability([0.0, 0.0], np.eye(2) * sigma**2, radius)
    assert pc == pytest.approx(1 - np.exp(-(radius**2) / (2 * sigma**2)), rel=1e-9)


def test_pc_agrees_with_chan_and_monte_carlo(result):
    assert result["pc_chan"] == pytest.approx(result["pc"], rel=0.05)
    sigma = result["combined_sigma_m"]
    # Both satellites are moved by their own errors along their own radial, forward and side
    # directions. They then pass each other on straight lines. Nothing here uses the covariance,
    # the plane or the integral of the program.
    primary, secondary = encounter_states(DESIGN)
    rng, count = np.random.default_rng(7), 4_000_000
    gap = np.tile((secondary[:3] - primary[:3]) * 1000, (count, 1))
    for state, errors, sign in (
        (primary, DESIGN.primary_sigma_m, -1),
        (secondary, DESIGN.secondary_sigma_m, 1),
    ):
        up, forward = (part / np.linalg.norm(part) for part in (state[:3], state[3:]))
        for direction, error in zip((up, forward, np.cross(up, forward)), errors, strict=True):
            gap += sign * error * rng.normal(size=(count, 1)) * direction
    course = secondary[3:] - primary[3:]
    course /= np.linalg.norm(course)
    closest = np.linalg.norm(np.cross(gap, course), axis=1)
    hits = np.mean(closest < DESIGN.hard_body_radius_m)
    assert hits == pytest.approx(result["pc"], rel=0.04)
    assert sigma[0] < sigma[1]


def test_dilution_peak_is_maximum_over_scales(result):
    dilution = result["dilution"]
    assert dilution["max_pc"] >= result["pc"]
    assert dilution["max_pc"] == pytest.approx(max(dilution["pc"]))


def test_required_delta_v_meets_threshold_and_is_minimal():
    gains = np.array([[0.1, 0.05]])  # km per m/s
    miss, covariance, radius = np.array([0.05, 0.0]), np.diag([0.04**2, 0.3**2]), 0.015
    dv = required_delta_v(miss, gains, covariance, radius, 1e-4)[0]
    best = min(
        collision_probability(miss + sign * dv * gains[0], covariance, radius) for sign in (1, -1)
    )
    assert best <= 1e-4 * (1 + 1e-6)
    smaller = min(
        collision_probability(miss + sign * 0.98 * dv * gains[0], covariance, radius)
        for sign in (1, -1)
    )
    assert smaller > 1e-4


def test_avoidance_burn_linear_and_exact_agree(result):
    plan = result["maneuver"]["chosen"]
    assert plan["pc_after"] <= DESIGN.pc_threshold
    assert np.allclose(plan["linear_miss_m"], plan["exact_miss_m"], atol=2.0)
    # A burn of a few mm/s, 12 h ahead, moves the miss by most of a kilometre.
    assert 0.001 < abs(plan["delta_v_m_s"]) < 0.05
    along = [x for x in result["maneuver"]["along_track_m_s"] if x is not None]
    assert along[0] > along[-1]  # earlier burns are cheaper


def test_burn_reproduced_by_direct_propagation(result):
    plan = result["maneuver"]["chosen"]
    primary0 = np.array(result["states_at_epoch"]["primary_km_km_s"])
    burn_s = (result["hours_to_tca"] - DESIGN.lead_hours) * 3600
    at_burn = propagate_universal(primary0, burn_s, EARTH_MU)[0]
    at_burn[3:] += plan["delta_v_m_s"] / 1000 * rtn_basis(at_burn)[1]
    # The burn also shifts TCA slightly; compare at the new closest approach.
    coast = DESIGN.lead_hours * 3600 + plan["exact_tca_shift_s"]
    moved = propagate_universal(at_burn, coast, EARTH_MU)[0]
    secondary = propagate_universal(
        np.array(result["states_at_epoch"]["secondary_km_km_s"]),
        result["hours_to_tca"] * 3600 + plan["exact_tca_shift_s"],
        EARTH_MU,
    )[0]
    assert np.linalg.norm(secondary[:3] - moved[:3]) * 1000 == pytest.approx(
        plan["exact_miss_distance_m"], abs=5
    )


def test_invalid_designs():
    with pytest.raises(ValidationError):
        replace(DESIGN, secondary_inclination_deg=53.0, secondary_raan_deg=0.0).validate()
    with pytest.raises(ValidationError):
        replace(DESIGN, lead_hours=40).validate()
    with pytest.raises(ValidationError):
        replace(DESIGN, burn_direction="normal").validate()


def test_route():
    client = TestClient(app)
    response = client.post(
        "/api/v1/conjunction/assess",
        json={"primary_sigma_m": [10, 80, 8], "burn_direction": "radial", "lead_hours": 6},
    )
    assert response.status_code == 200
    assert response.json()["maneuver"]["chosen"]["direction"] == "radial"
    assert (
        client.post("/api/v1/conjunction/assess", json={"hard_body_radius_m": 0}).status_code == 422
    )
    assert (
        client.post("/api/v1/conjunction/assess", json={"primary_sigma_m": [1, 2]}).status_code
        == 422
    )


def test_close_up_keeps_the_miss_and_the_cloud_sizes(result):
    scene = result["close_up"]
    distance = np.linalg.norm(scene["other_km"], axis=1)
    assert distance.min() * 1000 == pytest.approx(result["miss_distance_m"], abs=0.5)
    step = np.diff(scene["other_km"], axis=0)[0] / np.diff(scene["seconds"])[0]
    assert np.linalg.norm(step) == pytest.approx(result["relative_speed_km_s"], rel=1e-3)
    # Own errors are 10, 80 and 8 m (radial, along, cross), so three sigma reaches 240 m along.
    own = np.abs(np.concatenate(scene["own_cloud_km"]))
    assert own.max(axis=0) * 1000 == pytest.approx([240, 24, 30], rel=0.03)
    after = np.linalg.norm(scene["other_after_burn_km"], axis=1).min() * 1000
    assert after == pytest.approx(result["maneuver"]["chosen"]["exact_miss_distance_m"], rel=0.02)
